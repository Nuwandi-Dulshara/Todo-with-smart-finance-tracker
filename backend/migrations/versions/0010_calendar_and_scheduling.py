"""Add WorkspaceProject, CalendarEvent, ScheduleReminder, and CalendarNotification tables.

Preserves all existing users, tasks, categories, and financial records.
"""

import sqlalchemy as sa
from alembic import op

revision = "0010_calendar_and_scheduling"
down_revision = "0009_finance_management"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "workspace_projects",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("name_key", sa.String(180), nullable=False),
        sa.Column("description", sa.String(3000), nullable=False, server_default=""),
        sa.Column("color", sa.String(20), nullable=False, server_default="#ec4899"),
        sa.Column("target_date", sa.Date(), nullable=True),
        sa.Column("priority", sa.String(10), nullable=False, server_default="Medium"),
        sa.Column("status", sa.String(15), nullable=False, server_default="Active"),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_workspace_projects_id_user"),
        sa.UniqueConstraint(
            "user_id", "name_key", name="uq_workspace_projects_owner_name"
        ),
        sa.CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_workspace_project_priority",
        ),
        sa.CheckConstraint(
            "status IN ('Active', 'On Hold', 'Completed', 'Cancelled')",
            name="ck_workspace_project_status",
        ),
    )
    op.create_index("ix_workspace_projects_user_id", "workspace_projects", ["user_id"])
    op.create_index(
        "ix_workspace_projects_target_date", "workspace_projects", ["target_date"]
    )

    op.create_table(
        "calendar_events",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.String(140), nullable=False),
        sa.Column(
            "event_type",
            sa.String(40),
            nullable=False,
            server_default="Personal Events",
        ),
        sa.Column("description", sa.String(5000), nullable=False, server_default=""),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("start_time", sa.String(5), nullable=False, server_default=""),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("end_time", sa.String(5), nullable=False, server_default=""),
        sa.Column("all_day", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("color", sa.String(20), nullable=False, server_default="#8b5cf6"),
        sa.Column("priority", sa.String(10), nullable=False, server_default="Medium"),
        sa.Column("status", sa.String(15), nullable=False, server_default="Scheduled"),
        sa.Column("location", sa.String(255), nullable=False, server_default=""),
        sa.Column("category_name", sa.String(60), nullable=False, server_default=""),
        sa.Column(
            "linked_task_id",
            sa.Integer(),
            sa.ForeignKey("dashboard_tasks.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "linked_project_id",
            sa.Integer(),
            sa.ForeignKey("workspace_projects.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "linked_transaction_id",
            sa.Integer(),
            sa.ForeignKey("dashboard_transactions.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "recurrence_type", sa.String(15), nullable=False, server_default="None"
        ),
        sa.Column("repeat_interval", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("repeat_unit", sa.String(10), nullable=False, server_default="days"),
        sa.Column("recurrence_end_date", sa.Date(), nullable=True),
        sa.Column(
            "completed_occurrences", sa.JSON(), nullable=False, server_default="[]"
        ),
        sa.Column("reminder_minutes_before", sa.Integer(), nullable=True),
        sa.Column("notes", sa.String(5000), nullable=False, server_default=""),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_calendar_events_id_user"),
        sa.CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_calendar_event_priority",
        ),
        sa.CheckConstraint(
            "status IN ('Scheduled', 'In Progress', 'Completed', 'Cancelled')",
            name="ck_calendar_event_status",
        ),
        sa.CheckConstraint(
            "recurrence_type IN ('None', 'Daily', 'Weekly', 'Monthly', 'Yearly', 'Custom')",
            name="ck_calendar_event_recurrence",
        ),
        sa.CheckConstraint("repeat_interval >= 1", name="ck_calendar_event_interval"),
    )
    op.create_index("ix_calendar_events_user_id", "calendar_events", ["user_id"])
    op.create_index("ix_calendar_events_event_type", "calendar_events", ["event_type"])
    op.create_index("ix_calendar_events_start_date", "calendar_events", ["start_date"])
    op.create_index("ix_calendar_events_end_date", "calendar_events", ["end_date"])
    op.create_index("ix_calendar_events_status", "calendar_events", ["status"])
    op.create_index(
        "ix_calendar_events_linked_task_id", "calendar_events", ["linked_task_id"]
    )
    op.create_index(
        "ix_calendar_events_linked_project_id",
        "calendar_events",
        ["linked_project_id"],
    )
    op.create_index(
        "ix_calendar_events_linked_transaction_id",
        "calendar_events",
        ["linked_transaction_id"],
    )

    op.create_table(
        "schedule_reminders",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(140), nullable=False),
        sa.Column(
            "reminder_type",
            sa.String(30),
            nullable=False,
            server_default="Personal Reminder",
        ),
        sa.Column("description", sa.String(5000), nullable=False, server_default=""),
        sa.Column("scheduled_date", sa.Date(), nullable=False),
        sa.Column(
            "scheduled_time", sa.String(5), nullable=False, server_default="09:00"
        ),
        sa.Column("next_trigger_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("snoozed_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("priority", sa.String(10), nullable=False, server_default="Medium"),
        sa.Column("linked_record_type", sa.String(25), nullable=True),
        sa.Column("linked_record_id", sa.Integer(), nullable=True),
        sa.Column(
            "linked_event_id",
            sa.Integer(),
            sa.ForeignKey("calendar_events.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("frequency", sa.String(15), nullable=False, server_default="Once"),
        sa.Column("repeat_interval", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("repeat_unit", sa.String(10), nullable=False, server_default="days"),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column(
            "notification_method",
            sa.String(30),
            nullable=False,
            server_default="In-App",
        ),
        sa.Column("status", sa.String(15), nullable=False, server_default="Active"),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="UTC"),
        sa.Column("last_notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_schedule_reminders_id_user"),
        sa.CheckConstraint(
            "reminder_type IN ('Personal Reminder', 'Task Reminder', 'Project Reminder', 'Bill Reminder', 'Transaction Reminder', 'Budget Reminder', 'Custom Reminder')",
            name="ck_schedule_reminder_type",
        ),
        sa.CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_schedule_reminder_priority",
        ),
        sa.CheckConstraint(
            "frequency IN ('Once', 'Daily', 'Weekly', 'Monthly', 'Yearly', 'Custom')",
            name="ck_schedule_reminder_frequency",
        ),
        sa.CheckConstraint(
            "repeat_interval >= 1", name="ck_schedule_reminder_interval"
        ),
        sa.CheckConstraint(
            "status IN ('Active', 'Paused', 'Snoozed', 'Completed', 'Missed')",
            name="ck_schedule_reminder_status",
        ),
    )
    op.create_index("ix_schedule_reminders_user_id", "schedule_reminders", ["user_id"])
    op.create_index(
        "ix_schedule_reminders_reminder_type",
        "schedule_reminders",
        ["reminder_type"],
    )
    op.create_index(
        "ix_schedule_reminders_scheduled_date",
        "schedule_reminders",
        ["scheduled_date"],
    )
    op.create_index(
        "ix_schedule_reminders_next_trigger_at",
        "schedule_reminders",
        ["next_trigger_at"],
    )
    op.create_index(
        "ix_schedule_reminders_linked_event_id",
        "schedule_reminders",
        ["linked_event_id"],
    )
    op.create_index("ix_schedule_reminders_status", "schedule_reminders", ["status"])

    op.create_table(
        "calendar_notifications",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("dedupe_key", sa.String(160), nullable=False),
        sa.Column("notification_type", sa.String(40), nullable=False),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("message", sa.String(600), nullable=False),
        sa.Column("priority", sa.String(10), nullable=False, server_default="Medium"),
        sa.Column(
            "reminder_id",
            sa.Integer(),
            sa.ForeignKey("schedule_reminders.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("target_route", sa.String(200), nullable=True),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("triggered_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "user_id", "dedupe_key", name="uq_calendar_notifications_dedupe"
        ),
    )
    op.create_index(
        "ix_calendar_notifications_user_id", "calendar_notifications", ["user_id"]
    )
    op.create_index(
        "ix_calendar_notifications_notification_type",
        "calendar_notifications",
        ["notification_type"],
    )
    op.create_index(
        "ix_calendar_notifications_reminder_id",
        "calendar_notifications",
        ["reminder_id"],
    )
    op.create_index(
        "ix_calendar_notifications_is_read", "calendar_notifications", ["is_read"]
    )
    op.create_index(
        "ix_calendar_notifications_triggered_at",
        "calendar_notifications",
        ["triggered_at"],
    )


def downgrade():
    op.drop_index(
        "ix_calendar_notifications_triggered_at", table_name="calendar_notifications"
    )
    op.drop_index(
        "ix_calendar_notifications_is_read", table_name="calendar_notifications"
    )
    op.drop_index(
        "ix_calendar_notifications_reminder_id", table_name="calendar_notifications"
    )
    op.drop_index(
        "ix_calendar_notifications_notification_type",
        table_name="calendar_notifications",
    )
    op.drop_index(
        "ix_calendar_notifications_user_id", table_name="calendar_notifications"
    )
    op.drop_table("calendar_notifications")

    op.drop_index("ix_schedule_reminders_status", table_name="schedule_reminders")
    op.drop_index(
        "ix_schedule_reminders_linked_event_id", table_name="schedule_reminders"
    )
    op.drop_index(
        "ix_schedule_reminders_next_trigger_at", table_name="schedule_reminders"
    )
    op.drop_index(
        "ix_schedule_reminders_scheduled_date", table_name="schedule_reminders"
    )
    op.drop_index(
        "ix_schedule_reminders_reminder_type", table_name="schedule_reminders"
    )
    op.drop_index("ix_schedule_reminders_user_id", table_name="schedule_reminders")
    op.drop_table("schedule_reminders")

    op.drop_index(
        "ix_calendar_events_linked_transaction_id", table_name="calendar_events"
    )
    op.drop_index("ix_calendar_events_linked_project_id", table_name="calendar_events")
    op.drop_index("ix_calendar_events_linked_task_id", table_name="calendar_events")
    op.drop_index("ix_calendar_events_status", table_name="calendar_events")
    op.drop_index("ix_calendar_events_end_date", table_name="calendar_events")
    op.drop_index("ix_calendar_events_start_date", table_name="calendar_events")
    op.drop_index("ix_calendar_events_event_type", table_name="calendar_events")
    op.drop_index("ix_calendar_events_user_id", table_name="calendar_events")
    op.drop_table("calendar_events")

    op.drop_index("ix_workspace_projects_target_date", table_name="workspace_projects")
    op.drop_index("ix_workspace_projects_user_id", table_name="workspace_projects")
    op.drop_table("workspace_projects")
