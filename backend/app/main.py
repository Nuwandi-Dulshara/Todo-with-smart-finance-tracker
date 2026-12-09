import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.api.ai_workspace import router as ai_workspace_router
from app.api.auth import router as auth_router
from app.api.calendar import router as calendar_router
from app.api.dashboard import router as dashboard_router
from app.api.finance_operations import router as finance_operations_router
from app.api.finance_setup import router as finance_setup_router
from app.api.recurring_tasks import router as recurring_tasks_router
from app.api.shared_finance import process_personal_finance_schedules
from app.api.shared_finance import router as shared_finance_router
from app.api.task_categories import router as task_categories_router
from app.api.task_finance import router as task_finance_router
from app.api.task_history import router as task_history_router
from app.api.tasks import router as tasks_router
from app.api.time_tracking import router as time_tracking_router
from app.core.config import settings
from app.db.database import SessionLocal, get_db
from app.services.calendar_scheduling import process_due_reminders_and_notifications
from app.services.finance.recurrence import process_due_recurring_transactions
from app.services.recurring_tasks import process_due_recurring_tasks
from app.services.smart_automation import process_automations
from app.services.task_finance import budget_alerts, project_cost_alerts

logger = logging.getLogger(__name__)


async def _recurrence_worker_loop() -> None:
    cycles = 0
    while True:
        try:
            with SessionLocal() as db:
                process_due_recurring_tasks(db)
                process_due_recurring_transactions(db)
                process_due_reminders_and_notifications(db)
            with SessionLocal() as db:
                process_personal_finance_schedules(db)
            with SessionLocal() as db:
                process_automations(db)
            with SessionLocal() as db:
                budget_alerts(db)
            if cycles % 10 == 0:
                with SessionLocal() as db:
                    project_cost_alerts(db)
        except SQLAlchemyError as exc:
            logger.warning("Recurring worker skipped cycle: %s", exc)
        cycles += 1
        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    worker_task: asyncio.Task | None = None
    if (
        settings.APP_ENV.lower() not in {"test", "testing"}
        and get_db not in _app.dependency_overrides
    ):
        worker_task = asyncio.create_task(_recurrence_worker_loop())
    try:
        yield
    finally:
        if worker_task is not None:
            worker_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await worker_task


app = FastAPI(
    title="Organix AI API",
    version="1.0.0",
    description="Backend API for Organix AI",
    lifespan=lifespan,
)

allowed_origins = [settings.FRONTEND_URL]
if settings.APP_ENV.lower() == "development":
    allowed_origins.extend(
        [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:5174",
            "http://127.0.0.1:5174",
        ]
    )

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(dict.fromkeys(allowed_origins)),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(auth_router)
app.include_router(ai_workspace_router)
app.include_router(dashboard_router)
app.include_router(calendar_router)
app.include_router(finance_setup_router)
app.include_router(finance_operations_router)
app.include_router(tasks_router)
app.include_router(task_categories_router)
app.include_router(recurring_tasks_router)
app.include_router(time_tracking_router)
app.include_router(task_history_router)
app.include_router(task_finance_router)
app.include_router(shared_finance_router)


@app.exception_handler(SQLAlchemyError)
async def database_unavailable(_request, _error):
    return JSONResponse(
        status_code=503,
        content={
            "detail": "The database is temporarily unavailable. Please try again shortly.",
        },
    )


@app.get("/api/v1/health")
def health_check():
    return {
        "status": "ok",
        "service": "Organix AI API",
    }
