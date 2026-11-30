from datetime import UTC, date, datetime, time
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from app.api.dashboard import CurrentUser, Database, PathId
from app.models import DashboardTask, RecurringTask, TaskCategory, TaskHistoryEntry
from app.schemas.task_categories import (
    CategoryCollection,
    CategoryResponse,
    CategoryWrite,
)
from app.services.task_categories import owned_category
from app.services.tasks import lock_owner

router = APIRouter(prefix="/api/v1/task-categories", tags=["task categories"])


@router.get("", response_model=CategoryCollection)
def list_categories(
    user: CurrentUser,
    db: Database,
    search: str = "",
    created_from: date | None = None,
    created_to: date | None = None,
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
):
    if created_from and created_to and created_from > created_to:
        raise HTTPException(422, "Start date must be on or before end date.")
    conditions = [TaskCategory.user_id == user.id]
    if search.strip():
        conditions.append(
            TaskCategory.name_key.contains(search.strip().casefold(), autoescape=True)
        )
    if created_from:
        conditions.append(
            TaskCategory.created_at >= datetime.combine(created_from, time.min, UTC)
        )
    if created_to:
        conditions.append(
            TaskCategory.created_at <= datetime.combine(created_to, time.max, UTC)
        )
    total = db.scalar(select(func.count()).select_from(TaskCategory).where(*conditions))
    items = db.scalars(
        select(TaskCategory)
        .where(*conditions)
        .order_by(TaskCategory.name_key, TaskCategory.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/options")
def category_options(user: CurrentUser, db: Database):
    rows = db.scalars(
        select(TaskCategory)
        .where(TaskCategory.user_id == user.id)
        .order_by(TaskCategory.name_key, TaskCategory.id)
    )
    return [{"id": row.id, "name": row.name} for row in rows]


@router.get("/{category_id}", response_model=CategoryResponse)
def read_category(category_id: PathId, user: CurrentUser, db: Database):
    return owned_category(db, user.id, category_id)


def save_category(db, category):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409, "A task category with this name already exists."
        ) from None
    db.refresh(category)
    return category


@router.post("", response_model=CategoryResponse, status_code=201)
def create_category(payload: CategoryWrite, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    category = TaskCategory(
        user_id=user.id, name_key=payload.name.casefold(), **payload.model_dump()
    )
    db.add(category)
    return save_category(db, category)


@router.put("/{category_id}", response_model=CategoryResponse)
def update_category(
    category_id: PathId, payload: CategoryWrite, user: CurrentUser, db: Database
):
    lock_owner(db, user.id)
    category = owned_category(db, user.id, category_id)
    old_name = category.name
    category.name = payload.name
    category.name_key = payload.name.casefold()
    category.description = payload.description
    db.execute(
        update(DashboardTask)
        .where(
            DashboardTask.user_id == user.id, DashboardTask.category_id == category_id
        )
        .values(category=payload.name)
    )
    db.execute(
        update(RecurringTask)
        .where(
            RecurringTask.user_id == user.id, RecurringTask.category_id == category_id
        )
        .values(category=payload.name)
    )
    if old_name != payload.name:
        db.execute(
            update(TaskHistoryEntry)
            .where(
                TaskHistoryEntry.user_id == user.id,
                TaskHistoryEntry.category_name == old_name,
            )
            .values(category_name=payload.name)
        )
    return save_category(db, category)


@router.delete("/{category_id}")
def delete_category(category_id: PathId, user: CurrentUser, db: Database):
    lock_owner(db, user.id)
    category = owned_category(db, user.id, category_id)
    has_task = db.scalar(
        select(DashboardTask.id)
        .where(
            DashboardTask.user_id == user.id, DashboardTask.category_id == category_id
        )
        .limit(1)
    )
    has_recurring = db.scalar(
        select(RecurringTask.id)
        .where(
            RecurringTask.user_id == user.id, RecurringTask.category_id == category_id
        )
        .limit(1)
    )
    if has_task or has_recurring:
        raise HTTPException(
            409, "This category is associated with tasks and cannot be deleted."
        )
    db.delete(category)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409, "This category is associated with tasks and cannot be deleted."
        ) from None
    return {"message": "Task category deleted."}
