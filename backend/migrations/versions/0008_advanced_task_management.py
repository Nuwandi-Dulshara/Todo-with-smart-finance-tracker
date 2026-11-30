"""Add Kanban order, completion/deleted state, recurring tasks, time tracking, and rich history.

Preserves all existing users, categories, tasks, subtasks, notes, transactions, and history.
"""

import sqlalchemy as sa
from alembic import op

revision = "0008_advanced_task_management"
down_revision = "0007_all_tasks_management"
branch_labels = None
depends_on = None

ACTION_TO_ACTIVITY = {
    "created": "Task Created",
    "updated": "Task Updated",
    "status_changed": "Task Status Changed",
    "subtask_updated": "Subtask Updated",
    "archived": "Task Archived",
    "restored": "Task Restored",
    "deleted": "Task Deleted",
}


def upgrade():
    op.create_table(
        "recurring_tasks",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("description", sa.String(10000), nullable=False, server_default=""),
        sa.Column("category", sa.String(60), nullable=False),
        sa.Column("category_id", sa.Integer(), nullable=False),
        sa.Column("priority", sa.String(10), nullable=False, server_default="Medium"),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("due_time", sa.String(5), nullable=False, server_default=""),
        sa.Column("recurrence_type", sa.String(12), nullable=False),
        sa.Column("repeat_interval", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("repeat_unit", sa.String(10), nullable=False, server_default="days"),
        sa.Column("days_of_week", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("day_of_month", sa.Integer(), nullable=True),
        sa.Column("end_type", sa.String(12), nullable=False, server_default="never"),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("max_occurrences", sa.Integer(), nullable=True),
        sa.Column(
            "occurrences_generated", sa.Integer(), nullable=False, server_default="0"
        ),
        sa.Column("next_occurrence_date", sa.Date(), nullable=True),
        sa.Column("last_generated_date", sa.Date(), nullable=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="Active"),
        sa.Column("template_subtasks", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("template_notes", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="UTC"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_recurring_tasks_id_user"),
        sa.ForeignKeyConstraint(
            ["category_id", "user_id"],
            ["task_categories.id", "task_categories.user_id"],
            name="fk_recurring_owned_category",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_recurring_priority",
        ),
        sa.CheckConstraint(
            "recurrence_type IN ('Daily', 'Weekly', 'Monthly', 'Yearly', 'Custom')",
            name="ck_recurring_type",
        ),
        sa.CheckConstraint(
            "repeat_unit IN ('days', 'weeks', 'months', 'years')",
            name="ck_recurring_unit",
        ),
        sa.CheckConstraint("repeat_interval >= 1", name="ck_recurring_interval"),
        sa.CheckConstraint(
            "end_type IN ('never', 'on_date', 'after_count')",
            name="ck_recurring_end_type",
        ),
        sa.CheckConstraint(
            "status IN ('Active', 'Paused', 'Completed', 'Stopped')",
            name="ck_recurring_status",
        ),
    )
    op.create_index("ix_recurring_tasks_user_id", "recurring_tasks", ["user_id"])
    op.create_index(
        "ix_recurring_tasks_category_id", "recurring_tasks", ["category_id"]
    )
    op.create_index(
        "ix_recurring_tasks_next_occurrence_date",
        "recurring_tasks",
        ["next_occurrence_date"],
    )

    with op.batch_alter_table("dashboard_tasks") as batch:
        batch.add_column(
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch.add_column(
            sa.Column(
                "is_archived", sa.Boolean(), nullable=False, server_default=sa.false()
            )
        )
        batch.add_column(sa.Column("previous_status", sa.String(20), nullable=True))
        batch.add_column(sa.Column("previous_bucket", sa.String(8), nullable=True))
        batch.add_column(
            sa.Column("kanban_order", sa.Integer(), nullable=False, server_default="0")
        )
        batch.add_column(sa.Column("recurring_task_id", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("occurrence_date", sa.Date(), nullable=True))
        batch.create_foreign_key(
            "fk_task_recurring_rule",
            "recurring_tasks",
            ["recurring_task_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_unique_constraint(
            "uq_dashboard_tasks_recurring_occurrence",
            ["recurring_task_id", "occurrence_date"],
        )
        batch.create_index("ix_dashboard_tasks_kanban_order", ["kanban_order"])
        batch.create_index(
            "ix_dashboard_tasks_recurring_task_id", ["recurring_task_id"]
        )

    op.execute(
        "UPDATE dashboard_tasks SET completed_at = updated_at WHERE status = 'Completed' AND completed_at IS NULL"
    )
    op.execute(
        "UPDATE dashboard_tasks SET is_archived = TRUE WHERE bucket = 'archived'"
    )
    op.execute(
        "UPDATE dashboard_tasks SET previous_status = status, previous_bucket = 'active' WHERE bucket = 'deleted' AND previous_status IS NULL"
    )
    op.execute("UPDATE dashboard_tasks SET kanban_order = id WHERE kanban_order = 0")

    op.create_table(
        "active_timers",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="running"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "accumulated_seconds", sa.Integer(), nullable=False, server_default="0"
        ),
        sa.Column("description", sa.String(500), nullable=False, server_default=""),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", name="uq_active_timers_user"),
        sa.ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_active_timer_owned_task",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "status IN ('running', 'paused')",
            name="ck_active_timer_status",
        ),
    )
    op.create_index("ix_active_timers_user_id", "active_timers", ["user_id"])
    op.create_index("ix_active_timers_task_id", "active_timers", ["task_id"])

    op.create_table(
        "time_entries",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("entry_date", sa.Date(), nullable=False),
        sa.Column("start_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("end_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_seconds", sa.Integer(), nullable=False),
        sa.Column("entry_type", sa.String(12), nullable=False, server_default="Manual"),
        sa.Column("description", sa.String(1000), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_time_entry_owned_task",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "duration_seconds > 0",
            name="ck_time_entry_positive_duration",
        ),
        sa.CheckConstraint(
            "entry_type IN ('Automatic', 'Manual')",
            name="ck_time_entry_type",
        ),
    )
    op.create_index("ix_time_entries_task_id", "time_entries", ["task_id"])
    op.create_index("ix_time_entries_user_id", "time_entries", ["user_id"])
    op.create_index("ix_time_entries_entry_date", "time_entries", ["entry_date"])
    op.create_index("ix_time_entries_start_time", "time_entries", ["start_time"])

    with op.batch_alter_table("task_history") as batch:
        batch.drop_constraint("fk_history_owned_task", type_="foreignkey")
        batch.alter_column("task_id", existing_type=sa.Integer(), nullable=True)
        batch.add_column(
            sa.Column(
                "task_display_id", sa.Integer(), nullable=False, server_default="0"
            )
        )
        batch.add_column(
            sa.Column("task_name", sa.String(150), nullable=False, server_default="")
        )
        batch.add_column(
            sa.Column("category_name", sa.String(60), nullable=False, server_default="")
        )
        batch.add_column(
            sa.Column(
                "activity_type",
                sa.String(50),
                nullable=False,
                server_default="Task Updated",
            )
        )
        batch.add_column(
            sa.Column(
                "previous_value", sa.String(1000), nullable=False, server_default=""
            )
        )
        batch.add_column(
            sa.Column("new_value", sa.String(1000), nullable=False, server_default="")
        )
        batch.add_column(
            sa.Column(
                "performed_by", sa.String(120), nullable=False, server_default="User"
            )
        )
        batch.create_foreign_key(
            "fk_history_task_set_null",
            "dashboard_tasks",
            ["task_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_index("ix_task_history_task_display_id", ["task_display_id"])
        batch.create_index("ix_task_history_activity_type", ["activity_type"])
        batch.create_index("ix_task_history_created_at", ["created_at"])

    connection = op.get_bind()
    users_t = sa.table(
        "users", sa.column("id", sa.Integer()), sa.column("full_name", sa.String(100))
    )
    tasks_t = sa.table(
        "dashboard_tasks",
        sa.column("id", sa.Integer()),
        sa.column("title", sa.String(120)),
        sa.column("category", sa.String(60)),
    )
    hist_t = sa.table(
        "task_history",
        sa.column("id", sa.Integer()),
        sa.column("task_id", sa.Integer()),
        sa.column("user_id", sa.Integer()),
        sa.column("action", sa.String(40)),
        sa.column("task_display_id", sa.Integer()),
        sa.column("task_name", sa.String(150)),
        sa.column("category_name", sa.String(60)),
        sa.column("activity_type", sa.String(50)),
        sa.column("performed_by", sa.String(120)),
    )
    user_names = dict(
        connection.execute(sa.select(users_t.c.id, users_t.c.full_name)).all()
    )
    task_info = {
        row["id"]: (row["title"], row["category"])
        for row in connection.execute(sa.select(tasks_t)).mappings()
    }
    for h in connection.execute(sa.select(hist_t)).mappings().all():
        tid = h["task_id"] or 0
        t_title, t_cat = task_info.get(tid, (f"Task #{tid}", ""))
        connection.execute(
            hist_t.update()
            .where(hist_t.c.id == h["id"])
            .values(
                task_display_id=tid,
                task_name=t_title,
                category_name=t_cat,
                activity_type=ACTION_TO_ACTIVITY.get(h["action"], "Task Updated"),
                performed_by=user_names.get(h["user_id"], "User"),
            )
        )

    with op.batch_alter_table("dashboard_tasks") as batch:
        batch.alter_column("is_archived", server_default=None)
        batch.alter_column("kanban_order", server_default=None)


def downgrade():
    op.execute("DELETE FROM task_history WHERE task_id IS NULL")
    with op.batch_alter_table("task_history") as batch:
        batch.drop_index("ix_task_history_created_at")
        batch.drop_index("ix_task_history_activity_type")
        batch.drop_index("ix_task_history_task_display_id")
        batch.drop_constraint("fk_history_task_set_null", type_="foreignkey")
        batch.drop_column("performed_by")
        batch.drop_column("new_value")
        batch.drop_column("previous_value")
        batch.drop_column("activity_type")
        batch.drop_column("category_name")
        batch.drop_column("task_name")
        batch.drop_column("task_display_id")
        batch.alter_column("task_id", existing_type=sa.Integer(), nullable=False)
        batch.create_foreign_key(
            "fk_history_owned_task",
            "dashboard_tasks",
            ["task_id", "user_id"],
            ["id", "user_id"],
            ondelete="CASCADE",
        )

    op.drop_table("time_entries")
    op.drop_table("active_timers")

    with op.batch_alter_table("dashboard_tasks") as batch:
        batch.drop_index("ix_dashboard_tasks_recurring_task_id")
        batch.drop_index("ix_dashboard_tasks_kanban_order")
        batch.drop_constraint("uq_dashboard_tasks_recurring_occurrence", type_="unique")
        batch.drop_constraint("fk_task_recurring_rule", type_="foreignkey")
        batch.drop_column("occurrence_date")
        batch.drop_column("recurring_task_id")
        batch.drop_column("kanban_order")
        batch.drop_column("previous_bucket")
        batch.drop_column("previous_status")
        batch.drop_column("is_archived")
        batch.drop_column("completed_at")

    op.drop_table("recurring_tasks")
