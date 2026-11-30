from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models import TaskCategory


def owned_category(db, user_id, category_id):
    category = db.scalar(
        select(TaskCategory).where(
            TaskCategory.user_id == user_id, TaskCategory.id == category_id
        )
    )
    if category is None:
        raise HTTPException(404, "Task category not found.")
    return category


def category_for_name(db, user_id, name):
    """Called under the owner lock by name-based task writes."""
    name = name.strip()
    query = select(TaskCategory).where(
        TaskCategory.user_id == user_id, TaskCategory.name_key == name.casefold()
    )
    category = db.scalar(query)
    if category is None:
        try:
            with db.begin_nested():
                category = TaskCategory(
                    user_id=user_id, name=name, name_key=name.casefold()
                )
                db.add(category)
                db.flush()
        except IntegrityError:
            category = db.scalar(query)
            if category is None:
                raise
    return category


def category_values(db, user_id, values):
    updated = dict(values)
    category_id = updated.get("category_id")
    if category_id is not None:
        category = owned_category(db, user_id, category_id)
        updated["category"] = category.name
        updated["category_id"] = category.id
        return updated
    if "category" in updated and updated["category"] is not None:
        category = category_for_name(db, user_id, updated["category"])
        updated["category"] = category.name
        updated["category_id"] = category.id
    return updated
