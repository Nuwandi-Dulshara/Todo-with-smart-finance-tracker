# Organix AI

Organix AI is a full-stack productivity, task, scheduling, and financial management platform built with **React 19**, **TypeScript**, **Vite**, **FastAPI**, **SQLAlchemy 2**, **Alembic**, and **PostgreSQL 17**.

## Core Capabilities

- **Authentication & User Isolation**: HttpOnly JWT session cookies, Argon2id password hashing, and strict per-user authorization across every database record.
- **Interactive Dashboard**: Real-time task progress, monthly spending limits, customizable widgets, and linked task/expense summaries.
- **Task Management**: Task Categories, My Tasks (with subtasks, notes, and priorities), Kanban Board, Today & Upcoming, Recurring Tasks (background scheduler), Time Tracking (live timer + manual logs + analytics), Achieved Tasks, Deleted Tasks, and immutable Task History.
- **Finance & Expense Management**: Multi-Currency Management & Converter, Transaction Categories, Accounts & Payment Methods (with atomic cross-currency transfers & balance reconciliation), All Transactions, Income & Expense Management (with receipt uploads & task linking), Budget Management, Recurring Transactions, Bills & Upcoming Obligations (partial & full payments), Achieved & Deleted Transactions, Transaction History, Financial Analytics, and Financial Reports (PDF, Excel `.xlsx`, and CSV exports).
- **Calendar & Scheduling**: Monthly / Weekly / Daily / Agenda Calendar with drag-and-drop rescheduling and overlap lanes, Today & Upcoming (List & Timeline views across Overdue, Today, Tomorrow, Next 7 Days, Next 30 Days, Later, and Completed), Project Deadlines, Reminders & Schedules (recurring schedules, 6 snooze presets, pause/resume), and live In-App Notifications.
- **AI & Smart Automation**: Local Ollama chat, receipt scanning with local OCR, scheduled automation rules, and recommendations based on workspace data.
- **Task and Expenses Integration**: Allocate income and expenses across tasks, track task budgets and labour costs, and export project financial reports.
- **Savings, Lending & Shared Finance**: Savings goals and contributions, lending and repayment tracking, shared expense groups, split previews, settlements, and CSV summaries.

## Project Structure

```text
├── backend/                  # FastAPI application, SQLAlchemy models, Alembic migrations, pytest suite
├── frontend/                 # React + TypeScript + Vite SPA and Node test suite
├── infrastructure/           # Docker Compose setup (PostgreSQL 17 on port 5433, Redis 7)
├── run.cmd / run.ps1         # One-click Windows launcher and smoke-test runner
└── README.md
```

## Quick Start (Windows)

1. Ensure **Docker Desktop**, **Python 3.11+**, and **Node.js 20+** are installed.
2. Copy `infrastructure/.env.example` to `infrastructure/.env`, `backend/.env.example` to `backend/.env`, and `frontend/.env.example` to `frontend/.env`, then set matching database credentials (see [backend/README.md](backend/README.md)).
3. Launch the full stack:

```powershell
.\run.cmd
```

The launcher starts PostgreSQL and Redis, runs Alembic migrations, starts the FastAPI backend (`http://127.0.0.1:8000`) and Vite frontend (`http://localhost:5173`), and opens your browser. Press `Ctrl+C` to stop the app servers.

To run an automated startup smoke test and shut the app servers down cleanly:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1 -SmokeTest
```

## Development & Verification

- **Backend**: see [backend/README.md](backend/README.md) (`ruff check .` and `pytest -q`).
- **Frontend**: see [frontend/README.md](frontend/README.md) (`npm run build`, `npm run lint`, and `npm test`).
