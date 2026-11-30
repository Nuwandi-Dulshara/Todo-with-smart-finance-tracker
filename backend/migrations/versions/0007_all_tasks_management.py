"""Add task schedule fields and relational subtasks, notes, and history tables.

Preserves all existing tasks, migrating legacy JSON subtasks/notes/description/due_time
into dedicated columns and owned relational tables, and normalizing legacy 'Done'
status values to 'Completed'.
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0007_all_tasks_management"
down_revision = "0006_integer_ids"
branch_labels = None
depends_on = None


def _utc(value):
    if value is None:
        return datetime.now(UTC)
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def upgrade():
    op.execute("UPDATE dashboard_tasks SET status = 'Completed' WHERE status = 'Done'")

    with op.batch_alter_table("dashboard_tasks") as batch:
        batch.add_column(
            sa.Column(
                "description", sa.String(10000), nullable=False, server_default=""
            )
        )
        batch.add_column(sa.Column("start_date", sa.Date(), nullable=True))
        batch.add_column(
            sa.Column("due_time", sa.String(5), nullable=False, server_default="")
        )
        batch.add_column(
            sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch.add_column(
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch.alter_column(
            "priority",
            existing_type=sa.String(6),
            type_=sa.String(10),
            existing_nullable=False,
        )
        batch.alter_column(
            "status",
            existing_type=sa.String(11),
            type_=sa.String(20),
            existing_nullable=False,
        )
        batch.drop_constraint("ck_task_priority", type_="check")
        batch.create_check_constraint(
            "ck_task_priority",
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
        )
        batch.create_check_constraint(
            "ck_task_status",
            "status IN ('To Do', 'In Progress', 'On Hold', 'Completed', 'Cancelled')",
        )
        batch.create_check_constraint(
            "ck_task_bucket",
            "bucket IN ('active', 'archived', 'deleted')",
        )

    subtasks_table = op.create_table(
        "task_subtasks",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("completed", sa.Boolean(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_subtask_owned_task",
            ondelete="CASCADE",
        ),
    )
    op.create_index("ix_task_subtasks_task_id", "task_subtasks", ["task_id"])
    op.create_index("ix_task_subtasks_user_id", "task_subtasks", ["user_id"])

    notes_table = op.create_table(
        "task_notes",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("content", sa.String(5000), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_note_owned_task",
            ondelete="CASCADE",
        ),
    )
    op.create_index("ix_task_notes_task_id", "task_notes", ["task_id"])
    op.create_index("ix_task_notes_user_id", "task_notes", ["user_id"])

    history_table = op.create_table(
        "task_history",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("summary", sa.String(500), nullable=False),
        sa.Column("changes", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_history_owned_task",
            ondelete="CASCADE",
        ),
    )
    op.create_index("ix_task_history_task_id", "task_history", ["task_id"])
    op.create_index("ix_task_history_user_id", "task_history", ["user_id"])

    connection = op.get_bind()
    tasks = sa.table(
        "dashboard_tasks",
        sa.column("id", sa.Integer()),
        sa.column("user_id", sa.Integer()),
        sa.column("description", sa.String(10000)),
        sa.column("due_time", sa.String(5)),
        sa.column("bucket", sa.String(8)),
        sa.column("archived_at", sa.DateTime(timezone=True)),
        sa.column("deleted_at", sa.DateTime(timezone=True)),
        sa.column("details", sa.JSON()),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    existing = (
        connection.execute(sa.select(tasks).order_by(tasks.c.id)).mappings().all()
    )
    for row in existing:
        details = dict(row["details"] or {})
        created = _utc(row["created_at"])
        updated = _utc(row["updated_at"])
        desc = str(details.get("description") or "")[:10000]
        due_time = str(details.get("due_time") or details.get("dueTime") or "")[:5]
        updates = {"description": desc, "due_time": due_time}
        if row["bucket"] == "archived" and row["archived_at"] is None:
            updates["archived_at"] = updated
        if row["bucket"] == "deleted" and row["deleted_at"] is None:
            updates["deleted_at"] = updated
        connection.execute(
            tasks.update().where(tasks.c.id == row["id"]).values(**updates)
        )
        for pos, sub in enumerate(details.get("subtasks") or []):
            if isinstance(sub, dict) and str(sub.get("title") or "").strip():
                connection.execute(
                    subtasks_table.insert().values(
                        task_id=row["id"],
                        user_id=row["user_id"],
                        title=str(sub["title"]).strip()[:255],
                        completed=bool(sub.get("completed", sub.get("done", False))),
                        position=pos,
                        created_at=created,
                        updated_at=updated,
                    )
                )
        raw_notes = details.get("notes")
        note_items = []
        if isinstance(raw_notes, str) and raw_notes.strip():
            note_items = [raw_notes.strip()]
        elif isinstance(raw_notes, list):
            for item in raw_notes:
                text = (
                    item.get("content", "")
                    if isinstance(item, dict)
                    else str(item or "")
                )
                if str(text).strip():
                    note_items.append(str(text).strip())
        for pos, content in enumerate(note_items):
            connection.execute(
                notes_table.insert().values(
                    task_id=row["id"],
                    user_id=row["user_id"],
                    content=content[:5000],
                    position=pos,
                    created_at=created,
                    updated_at=updated,
                )
            )
        connection.execute(
            history_table.insert().values(
                task_id=row["id"],
                user_id=row["user_id"],
                action="created",
                summary="Task created",
                changes={},
                created_at=created,
            )
        )

    with op.batch_alter_table("dashboard_tasks") as batch:
        batch.alter_column("description", server_default=None)
        batch.alter_column("due_time", server_default=None)


def downgrade():
    op.drop_table("task_history")
    op.drop_table("task_notes")
    op.drop_table("task_subtasks")
    with op.batch_alter_table("dashboard_tasks") as batch:
        batch.drop_constraint("ck_task_bucket", type_="check")
        batch.drop_constraint("ck_task_status", type_="check")
        batch.drop_constraint("ck_task_priority", type_="check")
    op.execute("UPDATE dashboard_tasks SET status = 'Done' WHERE status = 'Completed'")
    op.execute(
        "UPDATE dashboard_tasks SET status = 'To Do' WHERE status IN ('On Hold', 'Cancelled')"
    )
    op.execute("UPDATE dashboard_tasks SET priority = 'High' WHERE priority = 'Urgent'")
    with op.batch_alter_table("dashboard_tasks") as batch:
        batch.create_check_constraint(
            "ck_task_priority",
            "priority IN ('High', 'Medium', 'Low')",
        )
        batch.alter_column(
            "status",
            existing_type=sa.String(20),
            type_=sa.String(11),
            existing_nullable=False,
        )
        batch.alter_column(
            "priority",
            existing_type=sa.String(10),
            type_=sa.String(6),
            existing_nullable=False,
        )
        batch.drop_column("deleted_at")
        batch.drop_column("archived_at")
        batch.drop_column("due_time")
        batch.drop_column("start_date")
        batch.drop_column("description")
