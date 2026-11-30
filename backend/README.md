# Organix AI — Backend API

FastAPI + SQLAlchemy 2 + Alembic backend serving `/api/v1`.

## Local Setup

1. Copy `.env.example` to `.env` and configure `DATABASE_URL` (URL-encode special characters in the password; Docker Compose publishes PostgreSQL on `127.0.0.1:5433`) and `JWT_SECRET_KEY`.
2. From the repository root, start PostgreSQL and Redis:

```powershell
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml up -d
```

3. From `backend/`, apply migrations and start the API server:

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

## API Modules

- **Auth (`/api/v1/auth`)**: Registration, login (`remember_me` support), logout, and current-session lookup via `HttpOnly` cookies.
- **Dashboard (`/api/v1/dashboard`)**: Workspace snapshot, quick tasks/transactions (with `Idempotency-Key` replay protection), monthly budget, and widget visibility.
- **Task Management (`/api/v1/tasks`, `/api/v1/task-categories`, `/api/v1/recurring-tasks`, `/api/v1/time-tracking`, `/api/v1/task-history`)**: Full task lifecycle, Kanban ordering, background recurrence scheduler, active/manual timers, soft/permanent deletion, and audit history.
- **Finance & Expense Management (`/api/v1/finance`)**: Exact `Decimal` multi-currency ledger, categories, accounts, payment methods, dual-leg transfers, income/expense CRUD, authenticated receipt attachments, budgets, recurring transactions, bills & partial/full payments, audit history, analytics, and PDF / Excel (`.xlsx`) / CSV report exports.
- **Calendar & Scheduling (`/api/v1/calendar`)**: Projects CRUD, Calendar Events CRUD with recurrence & companion reminders, unified cross-module schedule feed, record-type-aware rescheduling/completion/deletion, Reminders & Schedules with snooze/pause/resume, and deduplicated In-App Notifications.

## Quality Checks

```powershell
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m pytest -q
```
