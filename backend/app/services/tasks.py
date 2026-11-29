from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import func, select

from app.models import DashboardTask, DashboardTransaction, User
from app.schemas.tasks import TaskCreate

CORE_FIELDS = {"title", "category", "priority", "status", "due_date"}


def utc(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def elapsed(task):
    return task.tracked_seconds + (
        max(0, int((datetime.now(UTC) - utc(task.timer_started_at)).total_seconds()))
        if task.timer_started_at
        else 0
    )


def stop_timer(task):
    task.tracked_seconds = elapsed(task)
    task.timer_started_at = None


def lock_owner(db, user_id):
    db.scalar(select(User.id).where(User.id == user_id).with_for_update())


def owned_task(db, user_id, task_id):
    task = db.scalar(
        select(DashboardTask).where(
            DashboardTask.user_id == user_id, DashboardTask.id == task_id
        )
    )
    if task is None:
        raise HTTPException(404, "Task not found.")
    return task


def validate_dependencies(db, user_id, dependencies, task_id=None):
    rows = db.scalars(
        select(DashboardTask).where(DashboardTask.user_id == user_id)
    ).all()
    graph = {str(row.id): (row.details or {}).get("dependencies", []) for row in rows}
    deps = [str(dep) for dep in dependencies]
    if any(dep not in graph for dep in deps):
        raise HTTPException(404, "Task dependency not found.")
    if task_id is None:
        return
    target = str(task_id)
    visited = set()
    pending = list(deps)
    while pending:
        node = pending.pop()
        if node == target:
            raise HTTPException(422, "Task dependencies cannot form a cycle.")
        if node not in visited:
            visited.add(node)
            pending.extend(graph.get(node, []))


def create_values(payload):
    values = payload.model_dump()
    details = payload.model_dump(mode="json", exclude=CORE_FIELDS)
    details["activity"] = ["Task created"]
    if payload.status == "Done":
        details["subtasks"] = [{**item, "done": True} for item in details["subtasks"]]
    return {
        **{key: values[key] for key in CORE_FIELDS},
        "details": details,
        "completed": payload.status == "Done",
    }


def change_task(task, changes):
    details = dict(task.details or {})
    for key, value in changes.items():
        if key in CORE_FIELDS or key == "bucket":
            setattr(task, key, value)
        else:
            details[key] = value
    task.completed = task.status == "Done"
    if task.completed:
        details["subtasks"] = [
            {**item, "done": True} for item in details.get("subtasks", [])
        ]
    if task.completed or task.bucket != "active":
        stop_timer(task)
    task.updated_at = datetime.now(UTC)
    details["activity"] = [
        "Task updated at " + task.updated_at.isoformat(),
        *details.get("activity", []),
    ][:50]
    task.details = details


def response_task(task, expenses=0):
    defaults = TaskCreate(title=task.title).model_dump(mode="json")
    return {
        **defaults,
        **{
            key: value
            for key, value in (task.details or {}).items()
            if key in TaskCreate.model_fields
        },
        **{key: getattr(task, key) for key in CORE_FIELDS},
        "id": task.id,
        "bucket": task.bucket,
        "tracked_seconds": elapsed(task),
        "linked_expenses": expenses,
        "created_at": utc(task.created_at).isoformat(),
        "updated_at": utc(task.updated_at).isoformat(),
        "activity": (task.details or {}).get("activity", []),
    }


def collection(db, user):
    rows = db.scalars(
        select(DashboardTask)
        .where(DashboardTask.user_id == user.id)
        .order_by(DashboardTask.created_at.desc())
    ).all()
    totals = dict(
        db.execute(
            select(DashboardTransaction.task_id, func.sum(DashboardTransaction.amount))
            .where(
                DashboardTransaction.user_id == user.id,
                DashboardTransaction.type == "expense",
                DashboardTransaction.task_id.is_not(None),
            )
            .group_by(DashboardTransaction.task_id)
        ).all()
    )
    return {
        "user": user,
        "tasks": [response_task(row, totals.get(row.id, 0)) for row in rows],
        "timer_id": next((row.id for row in rows if row.timer_started_at), None),
    }


def patch_values(payload):
    values = payload.model_dump(mode="json", exclude_unset=True)
    if "due_date" in values:
        values["due_date"] = payload.due_date
    return values
