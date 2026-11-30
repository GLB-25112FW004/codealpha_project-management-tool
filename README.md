# FlowBoard — Collaborative Project Management Tool

A full-stack Trello-inspired project management application built for **Task 3**. It includes authentication, project boards, task assignment, comments, a SQLite database, and real-time updates using Socket.IO.

## Features

- User registration and login with hashed passwords and JWT authentication
- Create and view group projects
- Invite existing registered users to a project by email
- Three-column project board: To do, In progress, Done
- Create, edit, assign, prioritize, update and delete tasks
- Optional task descriptions and due dates
- Task comments and conversation threads
- Real-time task, comment and project-member updates with Socket.IO
- SQLite database for users, projects, memberships, tasks and comments
- Responsive interface for desktop and mobile

## Requirements

- Node.js 18 or newer
- npm (comes with Node.js)

## Run locally

1. Extract the ZIP file.
2. Open the extracted `project-management-tool` folder in VS Code.
3. Open Terminal → New Terminal.
4. Install dependencies:

   ```bash
   npm install
   ```

5. Create your environment file by copying `.env.example` to `.env`.

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

6. Open `.env` and replace `JWT_SECRET` with a long random secret.
7. Start the application:

   ```bash
   npm start
   ```

8. Open **http://localhost:3000** in Chrome.
9. Create an account. To collaborate, create another account in a separate browser/incognito window, then invite that account by its registered email.

The SQLite database is automatically created at `data/project-tool.sqlite` on first run. The `data/` folder is ignored by Git so your local database and test accounts are not uploaded.

## Project structure

```text
project-management-tool/
├── public/
│   ├── index.html       # Application pages and dialogs
│   ├── styles.css       # Responsive styling
│   └── app.js           # Frontend logic and API calls
├── src/
│   └── database.js      # SQLite schema and initialization
├── .env.example         # Environment variable template
├── .gitignore
├── package.json
├── README.md
└── server.js            # Express API and Socket.IO server
```

## Upload to your GitHub repository

1. Open your existing repository on GitHub.
2. Select **Add file → Upload files**.
3. Extract this ZIP on your computer first.
4. Open the extracted `project-management-tool` folder.
5. Upload the contents of that folder (including `public`, `src`, `server.js`, `package.json`, `.gitignore`, `.env.example`, and `README.md`) into your repository.
6. Do **not** upload `node_modules`, `.env`, or your `data` folder.
7. Add a commit message such as `Add full-stack project management tool`.
8. Click **Commit changes**.

Alternatively, use Git from the project folder:

```bash
git init
git add .
git commit -m "Add project management tool"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git
git push -u origin main
```

If the repository is already connected to your local folder, skip `git remote add origin` and use `git push`.

## Main API routes

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create account |
| POST | `/api/auth/login` | Sign in |
| GET | `/api/me` | Current user |
| GET / POST | `/api/projects` | List / create projects |
| POST | `/api/projects/:id/members` | Add a project member |
| GET | `/api/projects/:projectId/board` | Load project board |
| POST | `/api/projects/:projectId/tasks` | Create task |
| PATCH / DELETE | `/api/tasks/:id` | Update / delete task |
| POST | `/api/tasks/:id/comments` | Add task comment |

## Notes

- This is a local-development-ready project. For public deployment, set a strong `JWT_SECRET`, use HTTPS, configure allowed origins, and use a persistent disk for the SQLite database (or migrate to a managed database).
- Real-time updates are delivered to authenticated project members who join that project's Socket.IO room.
- Users must register before they can be invited by email.
