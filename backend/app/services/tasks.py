from datetime import UTC, date, datetime
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import selectinload

from app.models import (
    DashboardTask,
    DashboardTransaction,
    TaskHistoryEntry,
    TaskNote,
    TaskSubtask,
    User,
)

SCALAR_FIELDS = {
    "title",
    "description",
    "category",
    "category_id",
    "priority",
    "status",
    "start_date",
    "due_date",
    "due_time",
    "bucket",
}
DETAIL_DEFAULTS = {
    "tags": [],
    "estimated_minutes": 0,
    "planned_budget": Decimal(0),
    "attachments": [],
    "links": [],
    "reminder": "None",
    "recurrence": "None",
    "dependencies": [],
    "milestones": [],
}


def utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def iso_or_none(value: datetime | None) -> str | None:
    return utc(value).isoformat() if value is not None else None


def elapsed(task: DashboardTask) -> int:
    return task.tracked_seconds + (
        max(0, int((datetime.now(UTC) - utc(task.timer_started_at)).total_seconds()))
        if task.timer_started_at
        else 0
    )


def stop_timer(task: DashboardTask) -> None:
    task.tracked_seconds = elapsed(task)
    task.timer_started_at = None


def lock_owner(db, user_id: int) -> None:
    db.scalar(select(User.id).where(User.id == user_id).with_for_update())


def task_query_options():
    return (
        selectinload(DashboardTask.subtasks_rel),
        selectinload(DashboardTask.notes_rel),
        selectinload(DashboardTask.history_rel),
    )


def owned_task(db, user_id: int, task_id: int) -> DashboardTask:
    task = db.scalar(
        select(DashboardTask)
        .options(*task_query_options())
        .where(DashboardTask.user_id == user_id, DashboardTask.id == task_id)
    )
    if task is None:
        raise HTTPException(404, "Task not found.")
    return task


def validate_dependencies(
    db, user_id: int, dependencies: list[int], task_id=None
) -> None:
    if not dependencies and task_id is None:
        return
    rows = db.scalars(
        select(DashboardTask).where(DashboardTask.user_id == user_id)
    ).all()
    graph = {
        row.id: [int(dep) for dep in (row.details or {}).get("dependencies", [])]
        for row in rows
    }
    deps = [int(dep) for dep in dependencies]
    if any(dep not in graph for dep in deps):
        raise HTTPException(404, "Task dependency not found.")
    if task_id is None:
        return
    target = int(task_id)
    visited = set()
    pending = list(deps)
    while pending:
        node = pending.pop()
        if node == target:
            raise HTTPException(422, "Task dependencies cannot form a cycle.")
        if node not in visited:
            visited.add(node)
            pending.extend(graph.get(node, []))


def record_history(
    db,
    task: DashboardTask,
    action: str,
    summary: str,
    changes: dict | None = None,
    when: datetime | None = None,
) -> None:
    db.add(
        TaskHistoryEntry(
            task_id=task.id,
            user_id=task.user_id,
            action=action,
            summary=summary,
            changes=changes or {},
            created_at=when or datetime.now(UTC),
        )
    )


def extract_detail_fields(payload_json: dict) -> dict:
    return {key: payload_json[key] for key in DETAIL_DEFAULTS if key in payload_json}


def sync_subtasks(db, task: DashboardTask, items: list[dict], now: datetime) -> None:
    existing = {row.id: row for row in list(task.subtasks_rel)}
    kept_ids: set[int] = set()
    for pos, item in enumerate(items):
        sub_id = item.get("id")
        if sub_id is not None:
            row = existing.get(sub_id)
            if row is None:
                raise HTTPException(404, "Subtask not found.")
            kept_ids.add(sub_id)
            if row.title != item["title"] or row.completed != item["completed"]:
                row.updated_at = now
            row.title = item["title"]
            row.completed = bool(item["completed"])
            row.position = pos
        else:
            task.subtasks_rel.append(
                TaskSubtask(
                    task_id=task.id,
                    user_id=task.user_id,
                    title=item["title"],
                    completed=bool(item["completed"]),
                    position=pos,
                    created_at=now,
                    updated_at=now,
                )
            )
    for sub_id, row in existing.items():
        if sub_id not in kept_ids:
            task.subtasks_rel.remove(row)
            db.delete(row)


def sync_notes(db, task: DashboardTask, items: list[dict], now: datetime) -> None:
    existing = {row.id: row for row in list(task.notes_rel)}
    kept_ids: set[int] = set()
    for pos, item in enumerate(items):
        note_id = item.get("id")
        if note_id is not None:
            row = existing.get(note_id)
            if row is None:
                raise HTTPException(404, "Note not found.")
            kept_ids.add(note_id)
            if row.content != item["content"]:
                row.updated_at = now
            row.content = item["content"]
            row.position = pos
        else:
            task.notes_rel.append(
                TaskNote(
                    task_id=task.id,
                    user_id=task.user_id,
                    content=item["content"],
                    position=pos,
                    created_at=now,
                    updated_at=now,
                )
            )
    for note_id, row in existing.items():
        if note_id not in kept_ids:
            task.notes_rel.remove(row)
            db.delete(row)


def change_task(
    db,
    task: DashboardTask,
    changes: dict,
    *,
    history_action: str | None = None,
    history_summary: str | None = None,
) -> None:
    eff_start = changes.get("start_date", task.start_date)
    eff_due = changes.get("due_date", task.due_date)
    if eff_start is not None and eff_due is not None and eff_due < eff_start:
        raise HTTPException(422, "Due date cannot be earlier than start date.")

    now = datetime.now(UTC)
    before_status = task.status
    before_bucket = task.bucket
    changed_fields: list[str] = []

    details = dict(task.details or {})
    for key, value in changes.items():
        if key in {"subtasks", "notes"}:
            continue
        if key in SCALAR_FIELDS:
            if getattr(task, key) != value:
                changed_fields.append(key)
                setattr(task, key, value)
        elif key in DETAIL_DEFAULTS and details.get(key) != value:
            changed_fields.append(key)
            details[key] = value

    if "subtasks" in changes:
        sync_subtasks(db, task, changes["subtasks"], now)
        changed_fields.append("subtasks")
    if "notes" in changes:
        sync_notes(db, task, changes["notes"], now)
        changed_fields.append("notes")

    task.completed = task.status == "Completed"
    if task.completed or task.bucket != "active":
        stop_timer(task)

    if before_bucket != task.bucket:
        if task.bucket == "archived":
            task.archived_at = now
            task.deleted_at = None
        elif task.bucket == "deleted":
            task.deleted_at = now
        else:
            task.archived_at = None
            task.deleted_at = None

    task.updated_at = now
    task.details = details

    if before_bucket != task.bucket:
        if task.bucket == "archived":
            record_history(
                db,
                task,
                "archived",
                "Task archived",
                {"from": before_bucket, "to": "archived"},
                now,
            )
        elif task.bucket == "deleted":
            record_history(
                db,
                task,
                "deleted",
                "Task moved to Deleted Tasks",
                {"from": before_bucket, "to": "deleted"},
                now,
            )
        else:
            record_history(
                db,
                task,
                "restored",
                "Task restored to My Tasks",
                {"from": before_bucket, "to": "active"},
                now,
            )
    elif before_status != task.status:
        record_history(
            db,
            task,
            "status_changed",
            f"Status changed from {before_status} to {task.status}",
            {"from": before_status, "to": task.status, "fields": changed_fields},
            now,
        )
    elif changed_fields or history_action:
        record_history(
            db,
            task,
            history_action or "updated",
            history_summary or "Task updated",
            {"fields": changed_fields},
            now,
        )


def expense_totals(
    db, user_id: int, task_ids: list[int] | None = None
) -> dict[int, Decimal]:
    if task_ids is not None and not task_ids:
        return {}
    conditions = [
        DashboardTransaction.user_id == user_id,
        DashboardTransaction.type == "expense",
        DashboardTransaction.task_id.is_not(None),
    ]
    if task_ids is not None:
        conditions.append(DashboardTransaction.task_id.in_(task_ids))
    return dict(
        db.execute(
            select(DashboardTransaction.task_id, func.sum(DashboardTransaction.amount))
            .where(*conditions)
            .group_by(DashboardTransaction.task_id)
        ).all()
    )


def response_task(task: DashboardTask, expenses: Decimal | int = 0) -> dict:
    raw_details = task.details or {}
    subtasks = sorted(task.subtasks_rel, key=lambda item: (item.position, item.id))
    notes = sorted(task.notes_rel, key=lambda item: (item.position, item.id))
    history = sorted(
        task.history_rel, key=lambda item: (utc(item.created_at), item.id), reverse=True
    )
    return {
        "id": task.id,
        "title": task.title,
        "description": task.description or "",
        "category_id": task.category_id,
        "category": task.category,
        "priority": task.priority,
        "status": task.status,
        "start_date": task.start_date,
        "due_date": task.due_date,
        "due_time": task.due_time or "",
        "completed": task.completed,
        "bucket": task.bucket,
        "subtasks": [
            {"id": item.id, "title": item.title, "completed": item.completed}
            for item in subtasks
        ],
        "notes": [
            {
                "id": item.id,
                "content": item.content,
                "created_at": utc(item.created_at).isoformat(),
                "updated_at": utc(item.updated_at).isoformat(),
            }
            for item in notes
        ],
        "history": [
            {
                "id": item.id,
                "action": item.action,
                "summary": item.summary,
                "changes": item.changes or {},
                "created_at": utc(item.created_at).isoformat(),
            }
            for item in history
        ],
        "tags": list(raw_details.get("tags", [])),
        "estimated_minutes": int(raw_details.get("estimated_minutes", 0)),
        "planned_budget": Decimal(str(raw_details.get("planned_budget", 0))),
        "attachments": list(raw_details.get("attachments", [])),
        "links": list(raw_details.get("links", [])),
        "reminder": str(raw_details.get("reminder", "None")),
        "recurrence": str(raw_details.get("recurrence", "None")),
        "dependencies": [int(dep) for dep in raw_details.get("dependencies", [])],
        "milestones": list(raw_details.get("milestones", [])),
        "tracked_seconds": elapsed(task),
        "linked_expenses": Decimal(str(expenses)),
        "archived_at": iso_or_none(task.archived_at),
        "deleted_at": iso_or_none(task.deleted_at),
        "created_at": utc(task.created_at).isoformat(),
        "updated_at": utc(task.updated_at).isoformat(),
    }


def _sort_expression(sort_by: str):
    if sort_by == "id":
        return DashboardTask.id
    if sort_by == "title":
        return func.lower(DashboardTask.title)
    if sort_by == "category":
        return func.lower(DashboardTask.category)
    if sort_by == "priority":
        return case(
            (DashboardTask.priority == "Low", 1),
            (DashboardTask.priority == "Medium", 2),
            (DashboardTask.priority == "High", 3),
            (DashboardTask.priority == "Urgent", 4),
            else_=0,
        )
    if sort_by == "status":
        return case(
            (DashboardTask.status == "To Do", 1),
            (DashboardTask.status == "In Progress", 2),
            (DashboardTask.status == "On Hold", 3),
            (DashboardTask.status == "Completed", 4),
            (DashboardTask.status == "Cancelled", 5),
            else_=0,
        )
    if sort_by == "start_date":
        return DashboardTask.start_date
    if sort_by == "due_date":
        return DashboardTask.due_date
    if sort_by == "updated_at":
        return DashboardTask.updated_at
    return DashboardTask.created_at


def list_user_tasks(
    db,
    user,
    *,
    bucket: str | None = None,
    search: str = "",
    category: str = "",
    category_id: int | None = None,
    priority: str | None = None,
    status: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    sort_by: str = "created_at",
    sort_dir: str = "desc",
    page: int = 1,
    page_size: int = 50,
) -> dict:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "Start date filter must be on or before end date.")

    conditions = [DashboardTask.user_id == user.id]
    if bucket is not None:
        conditions.append(DashboardTask.bucket == bucket)
    if search.strip():
        needle = search.strip().lower()
        conditions.append(
            or_(
                func.lower(DashboardTask.title).contains(needle, autoescape=True),
                func.lower(DashboardTask.description).contains(needle, autoescape=True),
            )
        )
    if category_id is not None:
        conditions.append(DashboardTask.category_id == category_id)
    elif category.strip():
        conditions.append(
            func.lower(DashboardTask.category) == category.strip().lower()
        )
    if priority is not None:
        conditions.append(DashboardTask.priority == priority)
    if status is not None:
        conditions.append(DashboardTask.status == status)
    if date_from is not None:
        effective_end = func.coalesce(DashboardTask.due_date, DashboardTask.start_date)
        conditions.append(effective_end >= date_from)
    if date_to is not None:
        effective_start = func.coalesce(
            DashboardTask.start_date, DashboardTask.due_date
        )
        conditions.append(effective_start <= date_to)

    total = (
        db.scalar(select(func.count()).select_from(DashboardTask).where(*conditions))
        or 0
    )

    expr = _sort_expression(sort_by)
    ordered = expr.asc() if sort_dir == "asc" else expr.desc()
    if sort_by in {"start_date", "due_date"}:
        ordered = ordered.nulls_last()
    tie_breaker = (
        DashboardTask.id.asc() if sort_dir == "asc" else DashboardTask.id.desc()
    )

    rows = db.scalars(
        select(DashboardTask)
        .options(*task_query_options())
        .where(*conditions)
        .order_by(ordered, tie_breaker)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    totals = expense_totals(db, user.id, [row.id for row in rows])
    timer_id = db.scalar(
        select(DashboardTask.id).where(
            DashboardTask.user_id == user.id,
            DashboardTask.timer_started_at.is_not(None),
        )
    )
    serialized = [response_task(row, totals.get(row.id, 0)) for row in rows]
    return {
        "user": user,
        "items": serialized,
        "tasks": serialized,
        "total": total,
        "page": page,
        "page_size": page_size,
        "timer_id": timer_id,
    }


def patch_values(payload) -> dict:
    values = payload.model_dump(mode="json", exclude_unset=True)
    if "start_date" in values:
        values["start_date"] = payload.start_date
    if "due_date" in values:
        values["due_date"] = payload.due_date
    return values


def full_update_values(payload) -> dict:
    values = payload.model_dump(mode="json")
    values["start_date"] = payload.start_date
    values["due_date"] = payload.due_date
    return values
