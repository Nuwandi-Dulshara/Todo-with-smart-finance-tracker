"""Create personal finance records and their append-only entries."""

import sqlalchemy as sa
from alembic import op

revision = "0013_shared_finance"
down_revision = "0012_task_finance"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "personal_finance_records",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("request_key", sa.String(36)),
        sa.Column("create_request", sa.JSON(), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "user_id", "kind", "request_key", name="uq_personal_finance_create"
        ),
    )
    op.create_index(
        "ix_personal_finance_records_user_id", "personal_finance_records", ["user_id"]
    )
    op.create_table(
        "personal_finance_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "record_id",
            sa.Integer(),
            sa.ForeignKey("personal_finance_records.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "transfer_id",
            sa.Integer(),
            sa.ForeignKey("account_transfers.id"),
            unique=True,
        ),
        sa.Column("request_key", sa.String(36), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "record_id", "request_key", name="uq_personal_finance_request"
        ),
    )
    op.create_index(
        "ix_personal_finance_entries_record_id",
        "personal_finance_entries",
        ["record_id"],
    )

    op.create_table(
        "expense_group_access",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "record_id",
            sa.Integer(),
            sa.ForeignKey("personal_finance_records.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("member_name", sa.String(120), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("token_hash", sa.String(64), unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted", sa.Boolean(), nullable=False),
        sa.UniqueConstraint(
            "record_id", "user_id", name="uq_expense_group_access_user"
        ),
        sa.UniqueConstraint(
            "record_id", "member_name", name="uq_expense_group_access_member"
        ),
    )
    op.create_index(
        "ix_expense_group_access_record_id", "expense_group_access", ["record_id"]
    )

    op.create_table(
        "personal_finance_ledger_links",
        sa.Column(
            "transaction_id",
            sa.Integer(),
            sa.ForeignKey("dashboard_transactions.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "record_id",
            sa.Integer(),
            sa.ForeignKey("personal_finance_records.id", ondelete="CASCADE"),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_personal_finance_ledger_links_record_id",
        "personal_finance_ledger_links",
        ["record_id"],
    )


def downgrade():
    op.drop_table("personal_finance_ledger_links")
    op.drop_table("expense_group_access")
    op.drop_table("personal_finance_entries")
    op.drop_table("personal_finance_records")
