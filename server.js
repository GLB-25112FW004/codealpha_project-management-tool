require("dotenv").config();
const express = require("express");
const http = require("http");
const path = require("path");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const db = require("./src/database");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || "development_secret_change_me";

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Authentication required." });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Session expired. Please sign in again." });
  }
}
function makeToken(user) {
  return jwt.sign({ id: user.id, name: user.name, email: user.email }, SECRET, { expiresIn: "7d" });
}
function notify(projectId, event, payload) {
  io.to(`project:${projectId}`).emit(event, payload);
}
function projectMember(projectId, userId) {
  return !!db.prepare("SELECT 1 FROM project_members WHERE project_id=? AND user_id=?").get(projectId, userId);
}
function requireMember(req, res, next) {
  const projectId = Number(req.params.projectId || req.body.project_id || req.params.id);
  if (!projectId || !projectMember(projectId, req.user.id)) return res.status(403).json({ error: "You are not a member of this project." });
  req.projectId = projectId;
  next();
}

app.post("/api/auth/register", (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 6) return res.status(400).json({ error: "Name, email and a password of at least 6 characters are required." });
  try {
    const hash = bcrypt.hashSync(password, 10);
    const info = db.prepare("INSERT INTO users(name,email,password) VALUES(?,?,?)").run(name.trim(), email.toLowerCase().trim(), hash);
    const user = { id: Number(info.lastInsertRowid), name: name.trim(), email: email.toLowerCase().trim() };
    res.status(201).json({ token: makeToken(user), user });
  } catch (e) {
    res.status(409).json({ error: "An account with that email already exists." });
  }
});
app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare("SELECT * FROM users WHERE email=?").get((email || "").toLowerCase().trim());
  if (!user || !bcrypt.compareSync(password || "", user.password)) return res.status(401).json({ error: "Invalid email or password." });
  const safeUser = { id: user.id, name: user.name, email: user.email };
  res.json({ token: makeToken(safeUser), user: safeUser });
});
app.get("/api/me", auth, (req, res) => res.json(db.prepare("SELECT id,name,email FROM users WHERE id=?").get(req.user.id)));

app.get("/api/users", auth, (req, res) => {
  res.json(db.prepare("SELECT id,name,email FROM users ORDER BY name").all());
});
app.get("/api/projects", auth, (req, res) => {
  const projects = db.prepare(`
    SELECT p.*, (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id) task_count
    FROM projects p JOIN project_members pm ON pm.project_id=p.id
    WHERE pm.user_id=? ORDER BY p.created_at DESC
  `).all(req.user.id);
  res.json(projects);
});
app.post("/api/projects", auth, (req, res) => {
  const { name, description = "" } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: "Project name is required." });
  const create = db.transaction(() => {
    const result = db.prepare("INSERT INTO projects(name,description,owner_id) VALUES(?,?,?)").run(name.trim(), description.trim(), req.user.id);
    const id = Number(result.lastInsertRowid);
    db.prepare("INSERT INTO project_members(project_id,user_id) VALUES(?,?)").run(id, req.user.id);
    return id;
  });
  const id = create();
  res.status(201).json(db.prepare("SELECT * FROM projects WHERE id=?").get(id));
});
app.post("/api/projects/:id/members", auth, (req, res) => {
  const projectId = Number(req.params.id);
  if (!projectMember(projectId, req.user.id)) return res.status(403).json({ error: "Project membership required." });
  const user = db.prepare("SELECT id,name,email FROM users WHERE email=?").get((req.body.email || "").toLowerCase().trim());
  if (!user) return res.status(404).json({ error: "No registered user found with that email." });
  db.prepare("INSERT OR IGNORE INTO project_members(project_id,user_id) VALUES(?,?)").run(projectId, user.id);
  notify(projectId, "project:changed", { message: `${user.name} joined the project.` });
  res.json({ message: `${user.name} added to project.` });
});
app.get("/api/projects/:projectId/board", auth, requireMember, (req, res) => {
  const project = db.prepare("SELECT * FROM projects WHERE id=?").get(req.projectId);
  const members = db.prepare("SELECT u.id,u.name,u.email FROM users u JOIN project_members pm ON pm.user_id=u.id WHERE pm.project_id=?").all(req.projectId);
  const tasks = db.prepare(`
    SELECT t.*, u.name AS assignee_name, creator.name AS creator_name
    FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id
    JOIN users creator ON creator.id=t.created_by
    WHERE t.project_id=? ORDER BY t.created_at DESC
  `).all(req.projectId);
  const comments = db.prepare(`
    SELECT c.*,u.name AS author_name FROM comments c JOIN users u ON u.id=c.user_id
    JOIN tasks t ON t.id=c.task_id WHERE t.project_id=? ORDER BY c.created_at ASC
  `).all(req.projectId);
  res.json({ project, members, tasks, comments });
});
app.post("/api/projects/:projectId/tasks", auth, requireMember, (req, res) => {
  const { title, description = "", status = "todo", priority = "medium", assignee_id = null, due_date = null } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: "Task title is required." });
  if (!["todo", "inprogress", "done"].includes(status)) return res.status(400).json({ error: "Invalid task status." });
  if (assignee_id && !projectMember(req.projectId, Number(assignee_id))) return res.status(400).json({ error: "Assignee must be a project member." });
  const result = db.prepare("INSERT INTO tasks(project_id,title,description,status,priority,assignee_id,due_date,created_by) VALUES(?,?,?,?,?,?,?,?)")
    .run(req.projectId, title.trim(), description.trim(), status, priority, assignee_id || null, due_date || null, req.user.id);
  const task = db.prepare("SELECT t.*,u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.id=?").get(Number(result.lastInsertRowid));
  notify(req.projectId, "task:created", task);
  res.status(201).json(task);
});
app.patch("/api/tasks/:id", auth, (req, res) => {
  const task = db.prepare("SELECT * FROM tasks WHERE id=?").get(Number(req.params.id));
  if (!task || !projectMember(task.project_id, req.user.id)) return res.status(404).json({ error: "Task not found." });
  const allowed = ["title", "description", "status", "priority", "assignee_id", "due_date"];
  const updates = Object.keys(req.body).filter(k => allowed.includes(k));
  if (!updates.length) return res.status(400).json({ error: "No editable fields provided." });
  if (req.body.status && !["todo", "inprogress", "done"].includes(req.body.status)) return res.status(400).json({ error: "Invalid status." });
  if (req.body.assignee_id && !projectMember(task.project_id, Number(req.body.assignee_id))) return res.status(400).json({ error: "Assignee must be a project member." });
  const sql = `UPDATE tasks SET ${updates.map(k => `${k}=?`).join(", ")}, updated_at=CURRENT_TIMESTAMP WHERE id=?`;
  db.prepare(sql).run(...updates.map(k => req.body[k] === "" ? null : req.body[k]), task.id);
  const updated = db.prepare("SELECT t.*,u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.id=?").get(task.id);
  notify(task.project_id, "task:updated", updated);
  res.json(updated);
});
app.delete("/api/tasks/:id", auth, (req, res) => {
  const task = db.prepare("SELECT * FROM tasks WHERE id=?").get(Number(req.params.id));
  if (!task || !projectMember(task.project_id, req.user.id)) return res.status(404).json({ error: "Task not found." });
  db.prepare("DELETE FROM tasks WHERE id=?").run(task.id);
  notify(task.project_id, "task:deleted", { id: task.id });
  res.json({ message: "Task deleted." });
});
app.post("/api/tasks/:id/comments", auth, (req, res) => {
  const task = db.prepare("SELECT * FROM tasks WHERE id=?").get(Number(req.params.id));
  if (!task || !projectMember(task.project_id, req.user.id)) return res.status(404).json({ error: "Task not found." });
  const body = (req.body.body || "").trim();
  if (!body) return res.status(400).json({ error: "Comment cannot be empty." });
  const result = db.prepare("INSERT INTO comments(task_id,user_id,body) VALUES(?,?,?)").run(task.id, req.user.id, body);
  const comment = db.prepare("SELECT c.*,u.name AS author_name FROM comments c JOIN users u ON u.id=c.user_id WHERE c.id=?").get(Number(result.lastInsertRowid));
  notify(task.project_id, "comment:created", { task_id: task.id, comment });
  res.status(201).json(comment);
});

io.on("connection", socket => {
  socket.on("project:join", ({ projectId, token }) => {
    try {
      const user = jwt.verify(token, SECRET);
      if (projectMember(Number(projectId), user.id)) socket.join(`project:${Number(projectId)}`);
    } catch {}
  });
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
server.listen(PORT, () => console.log(`Project tool running at http://localhost:${PORT}`));
