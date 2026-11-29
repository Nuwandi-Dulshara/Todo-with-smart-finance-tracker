# Organix AI

## Run on Windows

Open Docker Desktop, then double-click **run.cmd**. Or run this from PowerShell:

```powershell
.\run.cmd
```

The launcher starts PostgreSQL and Redis, applies database migrations, starts the
backend and frontend, and opens http://localhost:5173. Keep its window open;
press Ctrl+C to stop the app servers. Docker services remain running.

Requires Python, Node.js, Docker Desktop, and configured `backend/.env` and
`infrastructure/.env` files. See [backend setup](backend/README.md) for initial
configuration. Existing database volumes retain their original password even if
`infrastructure/.env` changes. The backend URL must use that original password,
URL-encoded, with host `127.0.0.1` and port `5433` for the included Compose setup.

Startup output is saved to `backend.log`, `backend-error.log`, `frontend.log`,
and `frontend-error.log`. Close existing servers on ports 8000 and 5173 before
launching another instance.

To verify startup and shut the app servers down automatically:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1 -SmokeTest
```
