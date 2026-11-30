from datetime import UTC, date, datetime
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query
from pydantic import StrictBool
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.auth import get_current_user
from app.db.database import get_db
from app.models import (
    DashboardTask,
    DashboardTransaction,
    DashboardWidget,
    MonthlyBudget,
    User,
)
from app.schemas import MAX_RECORD_ID
from app.schemas.dashboard import (
    WIDGET_KEYS,
    BudgetResponse,
    BudgetUpdate,
    DashboardResponse,
    Month,
    TaskCreate,
    TaskResponse,
    TaskUpdate,
    TransactionCreate,
    TransactionResponse,
    WidgetKey,
)
from app.services.finance.ledger import (
    ensure_finance_defaults,
    evaluate_budgets_for_user,
    get_or_create_tx_category,
    record_finance_activity,
    resolve_owned_account,
)
from app.services.task_categories import category_values
from app.services.tasks import change_task, lock_owner, record_history

router = APIRouter(prefix="/api/v1/dashboard", tags=["dashboard"])
CurrentUser = Annotated[User, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]
RequestKey = Annotated[UUID | None, Header(alias="Idempotency-Key")]
# Integer record IDs in URLs; values outside the INTEGER range are rejected as 422.
PathId = Annotated[int, Path(ge=1, le=MAX_RECORD_ID)]


def create_once(
    db: Session, model, user_id: int, values: dict, request_key: UUID | None
):
    """Replay a committed submission when a response was lost, scoped to its owner."""
    compare_values = dict(values)
    if model is DashboardTask:
        lock_owner(db, user_id)
        values = category_values(db, user_id, values)
    key = request_key or uuid4()
    query = select(model).where(model.user_id == user_id, model.request_id == key)
    existing = db.scalar(query)
    if existing is None:
        insert_values = dict(values)
        acc_name = ""
        if model is DashboardTransaction:
            lock_owner(db, user_id)
            default_curr = ensure_finance_defaults(db, user_id)
            cat = get_or_create_tx_category(
                db, user_id, values["type"], category_name=values["category"]
            )
            acc = resolve_owned_account(db, user_id, None, require_active=False)
            acc_name = acc.name
            now = datetime.now(UTC)
            insert_values.update(
                {
                    "category": cat.name,
                    "category_id": cat.id,
                    "account_id": acc.id,
                    "currency_code": default_curr.code,
                    "account_currency_code": acc.currency_code,
                    "account_amount": values["amount"],
                    "reporting_currency": default_curr.code,
                    "converted_amount": values["amount"],
                    "status": "Completed",
                    "completed_at": now,
                    "bucket": "active",
                    "updated_at": now,
                }
            )
            compare_values["category"] = cat.name
        record = model(user_id=user_id, request_id=key, **insert_values)
        db.add(record)
        try:
            db.flush()
            if model is DashboardTask:
                record_history(
                    db,
                    record,
                    "created",
                    "Task created",
                    {
                        "status": record.status,
                        "priority": record.priority,
                        "category": record.category,
                    },
                )
            elif model is DashboardTransaction:
                record_finance_activity(
                    db,
                    user_id=user_id,
                    record_type="transaction",
                    record_id=record.id,
                    transaction_id=record.id,
                    display_id=record.id,
                    record_title=record.title,
                    account_name=acc_name,
                    category_name=record.category,
                    activity_type="Transaction Created",
                    description=f"Created {record.type} transaction '{record.title}' ({record.amount} {record.currency_code}).",
                    new_value=f"{record.amount} {record.currency_code}",
                )
                if record.type == "expense":
                    evaluate_budgets_for_user(db, user_id)
            db.commit()
            db.refresh(record)
            return record
        except IntegrityError:
            db.rollback()
            # A concurrent request may have inserted this same key first.
            existing = db.scalar(query)
            if existing is None:
                raise
    if any(
        getattr(existing, field) != value for field, value in compare_values.items()
    ):
        raise HTTPException(
            409,
            "This submission was already saved with different values. Reload your workspace before submitting again.",
        )
    return existing


def widget_settings(db: Session, user_id: int) -> dict[str, bool]:
    result = dict.fromkeys(WIDGET_KEYS, True)
    rows = db.scalars(select(DashboardWidget).where(DashboardWidget.user_id == user_id))
    result.update({row.key: row.visible for row in rows})
    return result


@router.get("", response_model=DashboardResponse)
def read_dashboard(
    user: CurrentUser, db: Database, month: Annotated[Month | None, Query()] = None
):
    month = month or date.today().strftime("%Y-%m")
    budget = db.get(MonthlyBudget, (user.id, month))
    return {
        "user": user,
        "tasks": db.scalars(
            select(DashboardTask)
            .where(DashboardTask.user_id == user.id, DashboardTask.bucket == "active")
            .order_by(DashboardTask.created_at.desc())
        ).all(),
        "transactions": db.scalars(
            select(DashboardTransaction)
            .where(
                DashboardTransaction.user_id == user.id,
                DashboardTransaction.bucket != "deleted",
                DashboardTransaction.is_transfer.is_(False),
                DashboardTransaction.status == "Completed",
            )
            .order_by(DashboardTransaction.created_at.desc())
        ).all(),
        "monthly_budget": budget.amount if budget else 0,
        "widgets": widget_settings(db, user.id),
    }


@router.post("/tasks", response_model=TaskResponse, status_code=201)
def create_task(
    payload: TaskCreate, user: CurrentUser, db: Database, request_key: RequestKey = None
):
    return create_once(db, DashboardTask, user.id, payload.model_dump(), request_key)


@router.patch("/tasks/{task_id}", response_model=TaskResponse)
def update_task(task_id: PathId, payload: TaskUpdate, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    task = db.scalar(
        select(DashboardTask).where(
            DashboardTask.id == task_id, DashboardTask.user_id == user.id
        )
    )
    if task is None:
        raise HTTPException(404, "Task not found.")
    change_task(
        db,
        task,
        {"status": "Completed" if payload.completed else "To Do"},
    )
    db.commit()
    db.refresh(task)
    return task


@router.post("/transactions", response_model=TransactionResponse, status_code=201)
def create_transaction(
    payload: TransactionCreate,
    user: CurrentUser,
    db: Database,
    request_key: RequestKey = None,
):
    if payload.task_id is not None:
        owned_task = db.scalar(
            select(DashboardTask.id).where(
                DashboardTask.id == payload.task_id,
                DashboardTask.user_id == user.id,
            )
        )
        if owned_task is None:
            raise HTTPException(404, "Task not found.")
    return create_once(
        db, DashboardTransaction, user.id, payload.model_dump(), request_key
    )


@router.put("/budget", response_model=BudgetResponse)
def update_budget(payload: BudgetUpdate, user: CurrentUser, db: Database):
    # Serialize per-user setting writes, including the first insert.
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    budget = db.get(MonthlyBudget, (user.id, payload.month))
    if budget is None:
        budget = MonthlyBudget(
            user_id=user.id, month=payload.month, amount=payload.amount
        )
        db.add(budget)
    else:
        budget.amount = payload.amount
    db.commit()
    return payload.model_dump()


@router.patch("/widgets", response_model=dict[WidgetKey, bool])
def update_widgets(
    payload: dict[WidgetKey, StrictBool], user: CurrentUser, db: Database
):
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    for key, visible in payload.items():
        row = db.get(DashboardWidget, (user.id, key))
        if row is None:
            db.add(DashboardWidget(user_id=user.id, key=key, visible=visible))
        else:
            row.visible = visible
    db.commit()
    return widget_settings(db, user.id)
