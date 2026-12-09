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
- **Savings, Lending & Shared Finance (`/api/v1/personal-finance`)**: Savings goals, linked account contributions, loans, repayments, contacts, shared expense groups, settlements, and CSV summaries.

## Quality Checks

```powershell
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m pytest -q
```

## AI and Smart Automation

Use the existing Windows launcher to start the app and apply the Alembic migration.
Select **AI & Smart Automation** in the authenticated workspace sidebar.

- Start your local Ollama server and make sure the configured model is installed
  (`ollama list`). The default is `llama3.2:1b` at
  `http://127.0.0.1:11434`. Set `OLLAMA_MODEL` and `OLLAMA_URL` in
  `backend/.env` to use another local model or port. Chat sends workspace context
  to that configured server and waits for explicit confirmation before saving
  proposed changes. Voice entry depends on on-device browser speech recognition support.
- `OCR_ENGINE=auto` uses installed Windows OCR language packs on Windows. Other
  platforms use Tesseract and Poppler's `pdftoppm`. Those tools can also be selected
  on Windows with `OCR_ENGINE=tesseract`. Configure executable paths and language
  in `backend/.env` if needed. OCR reads up to the first five PDF pages and accepts
  files up to 5 MB. Review the extracted details before converting a receipt.
- The existing background worker checks enabled automation rules approximately
  every 30 seconds. Scheduled rules use the offset supplied by the browser when
  saved. The execution history records failures and provides retry controls.
- The minimal savings-goal API is `GET/POST /api/v1/ai/savings-goals` and
  `PUT /api/v1/ai/savings-goals/{id}`. Save a name, configured `currency_code`,
  positive `target`, and nonnegative `saved` amount. These records drive savings
  progress and the **Savings Goal Reached** trigger.

Migration `0011_ai_workspace` adds conversations, messages, scanned documents,
automation rules and executions, recommendations, and savings goals. Original
receipts reuse the existing finance attachment storage.
