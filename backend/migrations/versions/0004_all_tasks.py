"""Extend existing tasks for the All Tasks page without losing dashboard data."""

import sqlalchemy as sa
from alembic import op

revision = "0004_all_tasks"
down_revision = "0003_dashboard_request_keys"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("dashboard_tasks", "due_date", nullable=True)
    for column in (
        sa.Column("status", sa.String(11), nullable=False, server_default="To Do"),
        sa.Column("bucket", sa.String(8), nullable=False, server_default="active"),
        sa.Column("details", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("tracked_seconds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("timer_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    ):
        op.add_column("dashboard_tasks", column)
    op.execute(
        "UPDATE dashboard_tasks SET status = CASE WHEN completed THEN 'Done' ELSE 'To Do' END, updated_at = created_at"
    )
    for name in ("status", "bucket", "details", "tracked_seconds", "updated_at"):
        op.alter_column("dashboard_tasks", name, server_default=None)


def downgrade():
    op.execute(
        "UPDATE dashboard_tasks SET due_date = CURRENT_DATE WHERE due_date IS NULL"
    )
    op.alter_column("dashboard_tasks", "due_date", nullable=False)
    for name in (
        "updated_at",
        "timer_started_at",
        "tracked_seconds",
        "details",
        "bucket",
        "status",
    ):
        op.drop_column("dashboard_tasks", name)
