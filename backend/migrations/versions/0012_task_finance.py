"""Add task finance allocations, cost tracking, and project associations."""

import sqlalchemy as sa
from alembic import op

revision = "0012_task_finance"
down_revision = "0011_ai_workspace"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "task_transaction_links",
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("transaction_id", sa.Integer(), nullable=False),
        sa.Column("amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("amount > 0", name="ck_task_link_amount"),
        sa.ForeignKeyConstraint(
            ["task_id"], ["dashboard_tasks.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["transaction_id"], ["dashboard_transactions.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "task_id", "transaction_id", name="uq_task_transaction_link"
        ),
    )
    op.create_index(
        op.f("ix_task_transaction_links_task_id"),
        "task_transaction_links",
        ["task_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_task_transaction_links_transaction_id"),
        "task_transaction_links",
        ["transaction_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_task_transaction_links_user_id"),
        "task_transaction_links",
        ["user_id"],
        unique=False,
    )
    op.create_table(
        "task_budgets",
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("currency_code", sa.String(length=10), nullable=False),
        sa.Column("amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=True),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("threshold", sa.Integer(), nullable=False),
        sa.Column("notify", sa.Boolean(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("track_time", sa.Boolean(), nullable=False),
        sa.Column("hourly_rate", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("hourly_currency_code", sa.String(length=10), nullable=False),
        sa.Column(
            "labour_adjustment", sa.Numeric(precision=14, scale=2), nullable=False
        ),
        sa.Column("adjustment_reason", sa.Text(), nullable=False),
        sa.Column("deleted", sa.Boolean(), nullable=False),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "amount >= 0 AND hourly_rate >= 0", name="ck_task_budget_values"
        ),
        sa.CheckConstraint(
            "threshold BETWEEN 1 AND 100", name="ck_task_budget_threshold"
        ),
        sa.ForeignKeyConstraint(
            ["task_id"], ["dashboard_tasks.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("task_id", name="uq_task_budget_task"),
    )
    op.create_index(
        op.f("ix_task_budgets_task_id"), "task_budgets", ["task_id"], unique=False
    )
    op.create_index(
        op.f("ix_task_budgets_user_id"), "task_budgets", ["user_id"], unique=False
    )
    op.create_table(
        "task_costs",
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("category", sa.String(length=80), nullable=False),
        sa.Column("cost_type", sa.String(length=30), nullable=False),
        sa.Column("currency_code", sa.String(length=10), nullable=False),
        sa.Column("estimated", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("actual", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("cost_date", sa.Date(), nullable=False),
        sa.Column("unpaid", sa.Boolean(), nullable=False),
        sa.Column("allocation_id", sa.Integer(), nullable=True),
        sa.Column("attachment_id", sa.Integer(), nullable=True),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("deleted", sa.Boolean(), nullable=False),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "estimated >= 0 AND actual >= 0", name="ck_task_cost_amounts"
        ),
        sa.ForeignKeyConstraint(
            ["allocation_id"], ["task_transaction_links.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["attachment_id"], ["finance_attachments.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["task_id"], ["dashboard_tasks.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_task_costs_allocation_id"),
        "task_costs",
        ["allocation_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_task_costs_cost_date"), "task_costs", ["cost_date"], unique=False
    )
    op.create_index(
        op.f("ix_task_costs_task_id"), "task_costs", ["task_id"], unique=False
    )
    op.create_index(
        op.f("ix_task_costs_user_id"), "task_costs", ["user_id"], unique=False
    )
    op.create_table(
        "task_finance_history",
        sa.Column("task_id", sa.Integer(), nullable=True),
        sa.Column("entity", sa.String(length=20), nullable=False),
        sa.Column("record_id", sa.Integer(), nullable=False),
        sa.Column("operation", sa.String(length=20), nullable=False),
        sa.Column("previous", sa.JSON(), nullable=True),
        sa.Column("current", sa.JSON(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["task_id"], ["dashboard_tasks.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_task_finance_history_task_id"),
        "task_finance_history",
        ["task_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_task_finance_history_user_id"),
        "task_finance_history",
        ["user_id"],
        unique=False,
    )
    op.create_table(
        "project_tasks",
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("task_id", sa.Integer(), nullable=False),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"], ["workspace_projects.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["task_id"], ["dashboard_tasks.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "task_id", name="uq_project_task"),
    )
    op.create_index(
        op.f("ix_project_tasks_project_id"),
        "project_tasks",
        ["project_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_project_tasks_task_id"), "project_tasks", ["task_id"], unique=False
    )
    op.create_index(
        op.f("ix_project_tasks_user_id"), "project_tasks", ["user_id"], unique=False
    )
    op.create_table(
        "project_finance_settings",
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=True),
        sa.Column("currency_code", sa.String(length=10), nullable=False),
        sa.Column("archived", sa.Boolean(), nullable=False),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"], ["workspace_projects.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id"),
    )
    op.create_index(
        op.f("ix_project_finance_settings_user_id"),
        "project_finance_settings",
        ["user_id"],
        unique=False,
    )


def downgrade():
    op.drop_table("project_finance_settings")
    op.drop_table("project_tasks")
    op.drop_table("task_finance_history")
    op.drop_table("task_costs")
    op.drop_table("task_budgets")
    op.drop_table("task_transaction_links")
