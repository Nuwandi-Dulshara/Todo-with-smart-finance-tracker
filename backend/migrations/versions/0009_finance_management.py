"""Add complete Finance & Expense Management schema and extend dashboard_transactions.

Preserves all existing users, tasks, transactions, and monthly budgets.
"""

import unicodedata
from datetime import UTC, datetime
from decimal import Decimal

import sqlalchemy as sa
from alembic import op

revision = "0009_finance_management"
down_revision = "0008_advanced_task_management"
branch_labels = None
depends_on = None


def _name_key(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).split()).casefold()


def upgrade():
    op.create_table(
        "finance_currencies",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("code", sa.String(10), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("symbol", sa.String(10), nullable=False),
        sa.Column(
            "exchange_rate",
            sa.Numeric(18, 8),
            nullable=False,
            server_default="1.00000000",
        ),
        sa.Column(
            "decimal_precision", sa.Integer(), nullable=False, server_default="2"
        ),
        sa.Column(
            "is_default", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
        sa.Column(
            "rate_source", sa.String(20), nullable=False, server_default="Manual"
        ),
        sa.Column("status", sa.String(12), nullable=False, server_default="Active"),
        sa.Column("last_updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_finance_currencies_id_user"),
        sa.UniqueConstraint("user_id", "code", name="uq_finance_currencies_owner_code"),
        sa.CheckConstraint("exchange_rate > 0", name="ck_finance_currency_rate"),
        sa.CheckConstraint(
            "decimal_precision >= 0 AND decimal_precision <= 6",
            name="ck_finance_currency_precision",
        ),
        sa.CheckConstraint(
            "status IN ('Active', 'Inactive')", name="ck_finance_currency_status"
        ),
    )
    op.create_index("ix_finance_currencies_user_id", "finance_currencies", ["user_id"])

    op.create_table(
        "exchange_rate_history",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "currency_id",
            sa.Integer(),
            sa.ForeignKey("finance_currencies.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("currency_code", sa.String(10), nullable=False),
        sa.Column(
            "base_currency_code", sa.String(10), nullable=False, server_default="USD"
        ),
        sa.Column("rate", sa.Numeric(18, 8), nullable=False),
        sa.Column("source", sa.String(20), nullable=False, server_default="Manual"),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("rate > 0", name="ck_exchange_history_rate"),
    )
    op.create_index(
        "ix_exchange_rate_history_user_id", "exchange_rate_history", ["user_id"]
    )
    op.create_index(
        "ix_exchange_rate_history_currency_id",
        "exchange_rate_history",
        ["currency_id"],
    )
    op.create_index(
        "ix_exchange_rate_history_currency_code",
        "exchange_rate_history",
        ["currency_code"],
    )
    op.create_index(
        "ix_exchange_rate_history_recorded_at",
        "exchange_rate_history",
        ["recorded_at"],
    )

    op.create_table(
        "transaction_categories",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("name_key", sa.String(180), nullable=False),
        sa.Column("transaction_type", sa.String(10), nullable=False),
        sa.Column("description", sa.String(2000), nullable=False, server_default=""),
        sa.Column("color", sa.String(20), nullable=False, server_default="#6366f1"),
        sa.Column("icon", sa.String(40), nullable=False, server_default="Tag"),
        sa.Column("status", sa.String(12), nullable=False, server_default="Active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_tx_categories_id_user"),
        sa.UniqueConstraint(
            "user_id",
            "transaction_type",
            "name_key",
            name="uq_tx_categories_owner_type_name",
        ),
        sa.CheckConstraint(
            "transaction_type IN ('income', 'expense')", name="ck_tx_category_type"
        ),
        sa.CheckConstraint(
            "status IN ('Active', 'Inactive')", name="ck_tx_category_status"
        ),
    )
    op.create_index(
        "ix_transaction_categories_user_id", "transaction_categories", ["user_id"]
    )
    op.create_index(
        "ix_transaction_categories_transaction_type",
        "transaction_categories",
        ["transaction_type"],
    )

    op.create_table(
        "finance_accounts",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("name_key", sa.String(180), nullable=False),
        sa.Column("account_type", sa.String(30), nullable=False, server_default="Cash"),
        sa.Column("currency_code", sa.String(10), nullable=False, server_default="USD"),
        sa.Column(
            "opening_balance",
            sa.Numeric(14, 2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column("institution", sa.String(120), nullable=False, server_default=""),
        sa.Column(
            "account_number_masked", sa.String(30), nullable=False, server_default=""
        ),
        sa.Column("color", sa.String(20), nullable=False, server_default="#3b82f6"),
        sa.Column(
            "is_default", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
        sa.Column("description", sa.String(2000), nullable=False, server_default=""),
        sa.Column("status", sa.String(12), nullable=False, server_default="Active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_finance_accounts_id_user"),
        sa.UniqueConstraint(
            "user_id", "name_key", name="uq_finance_accounts_owner_name"
        ),
        sa.CheckConstraint(
            "account_type IN ('Cash', 'Bank Account', 'Credit Card', 'Digital Wallet', 'Savings Account', 'Other')",
            name="ck_finance_account_type",
        ),
        sa.CheckConstraint(
            "status IN ('Active', 'Inactive')", name="ck_finance_account_status"
        ),
    )
    op.create_index("ix_finance_accounts_user_id", "finance_accounts", ["user_id"])

    op.create_table(
        "payment_methods",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("name_key", sa.String(180), nullable=False),
        sa.Column("method_type", sa.String(30), nullable=False, server_default="Cash"),
        sa.Column(
            "linked_account_id",
            sa.Integer(),
            sa.ForeignKey("finance_accounts.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("description", sa.String(2000), nullable=False, server_default=""),
        sa.Column("status", sa.String(12), nullable=False, server_default="Active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_payment_methods_id_user"),
        sa.UniqueConstraint(
            "user_id", "name_key", name="uq_payment_methods_owner_name"
        ),
        sa.CheckConstraint(
            "method_type IN ('Cash', 'Debit Card', 'Credit Card', 'Bank Transfer', 'Mobile Payment', 'Digital Wallet', 'Other')",
            name="ck_payment_method_type",
        ),
        sa.CheckConstraint(
            "status IN ('Active', 'Inactive')", name="ck_payment_method_status"
        ),
    )
    op.create_index("ix_payment_methods_user_id", "payment_methods", ["user_id"])
    op.create_index(
        "ix_payment_methods_linked_account_id",
        "payment_methods",
        ["linked_account_id"],
    )

    op.create_table(
        "finance_attachments",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("original_name", sa.String(255), nullable=False),
        sa.Column("stored_name", sa.String(255), nullable=False),
        sa.Column("content_type", sa.String(100), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_finance_attachments_id_user"),
    )
    op.create_index(
        "ix_finance_attachments_user_id", "finance_attachments", ["user_id"]
    )

    op.create_table(
        "account_transfers",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "from_account_id",
            sa.Integer(),
            sa.ForeignKey("finance_accounts.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "to_account_id",
            sa.Integer(),
            sa.ForeignKey("finance_accounts.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("from_currency", sa.String(10), nullable=False),
        sa.Column("to_currency", sa.String(10), nullable=False),
        sa.Column("exchange_rate", sa.Numeric(18, 8), nullable=False),
        sa.Column("converted_amount", sa.Numeric(14, 2), nullable=False),
        sa.Column(
            "fee_amount", sa.Numeric(14, 2), nullable=False, server_default="0.00"
        ),
        sa.Column("transfer_date", sa.Date(), nullable=False),
        sa.Column(
            "reference_number", sa.String(100), nullable=False, server_default=""
        ),
        sa.Column("description", sa.String(2000), nullable=False, server_default=""),
        sa.Column("outflow_tx_id", sa.Integer(), nullable=True),
        sa.Column("inflow_tx_id", sa.Integer(), nullable=True),
        sa.Column("fee_tx_id", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(15), nullable=False, server_default="Completed"),
        sa.Column("bucket", sa.String(10), nullable=False, server_default="active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_account_transfers_id_user"),
        sa.CheckConstraint("amount > 0", name="ck_transfer_amount"),
        sa.CheckConstraint("exchange_rate > 0", name="ck_transfer_rate"),
        sa.CheckConstraint("converted_amount > 0", name="ck_transfer_converted"),
        sa.CheckConstraint("fee_amount >= 0", name="ck_transfer_fee"),
        sa.CheckConstraint(
            "from_account_id != to_account_id", name="ck_transfer_distinct_accounts"
        ),
        sa.CheckConstraint(
            "status IN ('Completed', 'Cancelled')", name="ck_transfer_status"
        ),
        sa.CheckConstraint(
            "bucket IN ('active', 'deleted')", name="ck_transfer_bucket"
        ),
    )
    op.create_index("ix_account_transfers_user_id", "account_transfers", ["user_id"])
    op.create_index(
        "ix_account_transfers_from_account_id",
        "account_transfers",
        ["from_account_id"],
    )
    op.create_index(
        "ix_account_transfers_to_account_id", "account_transfers", ["to_account_id"]
    )
    op.create_index(
        "ix_account_transfers_transfer_date", "account_transfers", ["transfer_date"]
    )

    op.create_table(
        "recurring_transactions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("type", sa.String(10), nullable=False),
        sa.Column(
            "category_id",
            sa.Integer(),
            sa.ForeignKey("transaction_categories.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("category", sa.String(60), nullable=False),
        sa.Column(
            "account_id",
            sa.Integer(),
            sa.ForeignKey("finance_accounts.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "payment_method_id",
            sa.Integer(),
            sa.ForeignKey("payment_methods.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("currency_code", sa.String(10), nullable=False, server_default="USD"),
        sa.Column("party", sa.String(160), nullable=False, server_default=""),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("frequency", sa.String(15), nullable=False),
        sa.Column("repeat_interval", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "repeat_unit", sa.String(10), nullable=False, server_default="months"
        ),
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
        sa.Column(
            "auto_complete", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
        sa.Column(
            "reminder_days_before", sa.Integer(), nullable=False, server_default="0"
        ),
        sa.Column("description", sa.String(5000), nullable=False, server_default=""),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="UTC"),
        sa.Column("status", sa.String(12), nullable=False, server_default="Active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_recurring_tx_id_user"),
        sa.CheckConstraint("amount > 0", name="ck_recurring_tx_amount"),
        sa.CheckConstraint(
            "type IN ('income', 'expense')", name="ck_recurring_tx_type"
        ),
        sa.CheckConstraint(
            "frequency IN ('Daily', 'Weekly', 'Monthly', 'Quarterly', 'Yearly', 'Custom')",
            name="ck_recurring_tx_frequency",
        ),
        sa.CheckConstraint(
            "repeat_unit IN ('days', 'weeks', 'months', 'years')",
            name="ck_recurring_tx_unit",
        ),
        sa.CheckConstraint("repeat_interval >= 1", name="ck_recurring_tx_interval"),
        sa.CheckConstraint(
            "end_type IN ('never', 'on_date', 'after_count')",
            name="ck_recurring_tx_end_type",
        ),
        sa.CheckConstraint(
            "status IN ('Active', 'Paused', 'Completed', 'Stopped')",
            name="ck_recurring_tx_status",
        ),
    )
    op.create_index(
        "ix_recurring_transactions_user_id", "recurring_transactions", ["user_id"]
    )
    op.create_index(
        "ix_recurring_transactions_category_id",
        "recurring_transactions",
        ["category_id"],
    )
    op.create_index(
        "ix_recurring_transactions_account_id",
        "recurring_transactions",
        ["account_id"],
    )
    op.create_index(
        "ix_recurring_transactions_next_occurrence_date",
        "recurring_transactions",
        ["next_occurrence_date"],
    )

    op.create_table(
        "finance_bills",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column(
            "category_id",
            sa.Integer(),
            sa.ForeignKey("transaction_categories.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("category", sa.String(60), nullable=False),
        sa.Column("payee", sa.String(160), nullable=False, server_default=""),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column(
            "paid_amount", sa.Numeric(14, 2), nullable=False, server_default="0.00"
        ),
        sa.Column("currency_code", sa.String(10), nullable=False, server_default="USD"),
        sa.Column(
            "expected_account_id",
            sa.Integer(),
            sa.ForeignKey("finance_accounts.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "payment_method_id",
            sa.Integer(),
            sa.ForeignKey("payment_methods.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("issue_date", sa.Date(), nullable=True),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column("priority", sa.String(10), nullable=False, server_default="Medium"),
        sa.Column(
            "reference_number", sa.String(100), nullable=False, server_default=""
        ),
        sa.Column(
            "is_recurring", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
        sa.Column("recurrence_frequency", sa.String(20), nullable=True),
        sa.Column(
            "next_bill_created", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
        sa.Column(
            "reminder_days_before", sa.Integer(), nullable=False, server_default="3"
        ),
        sa.Column("reminder_date", sa.Date(), nullable=True),
        sa.Column(
            "attachment_id",
            sa.Integer(),
            sa.ForeignKey("finance_attachments.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("description", sa.String(5000), nullable=False, server_default=""),
        sa.Column("status", sa.String(20), nullable=False, server_default="Unpaid"),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("bucket", sa.String(10), nullable=False, server_default="active"),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_finance_bills_id_user"),
        sa.CheckConstraint("amount > 0", name="ck_finance_bill_amount"),
        sa.CheckConstraint("paid_amount >= 0", name="ck_finance_bill_paid"),
        sa.CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_finance_bill_priority",
        ),
        sa.CheckConstraint(
            "status IN ('Unpaid', 'Partially Paid', 'Paid', 'Cancelled')",
            name="ck_finance_bill_status",
        ),
        sa.CheckConstraint(
            "bucket IN ('active', 'deleted')", name="ck_finance_bill_bucket"
        ),
    )
    op.create_index("ix_finance_bills_user_id", "finance_bills", ["user_id"])
    op.create_index("ix_finance_bills_category_id", "finance_bills", ["category_id"])
    op.create_index(
        "ix_finance_bills_expected_account_id",
        "finance_bills",
        ["expected_account_id"],
    )
    op.create_index("ix_finance_bills_due_date", "finance_bills", ["due_date"])

    now_default = datetime.now(UTC).isoformat()
    with op.batch_alter_table("dashboard_transactions") as batch:
        batch.alter_column(
            "amount",
            existing_type=sa.Numeric(12, 2),
            type_=sa.Numeric(14, 2),
            existing_nullable=False,
        )
        batch.add_column(sa.Column("category_id", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("account_id", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("payment_method_id", sa.Integer(), nullable=True))
        batch.add_column(
            sa.Column(
                "currency_code", sa.String(10), nullable=False, server_default="USD"
            )
        )
        batch.add_column(
            sa.Column(
                "account_currency_code",
                sa.String(10),
                nullable=False,
                server_default="USD",
            )
        )
        batch.add_column(sa.Column("account_amount", sa.Numeric(14, 2), nullable=True))
        batch.add_column(
            sa.Column(
                "exchange_rate",
                sa.Numeric(18, 8),
                nullable=False,
                server_default="1.00000000",
            )
        )
        batch.add_column(
            sa.Column(
                "reporting_currency",
                sa.String(10),
                nullable=False,
                server_default="USD",
            )
        )
        batch.add_column(
            sa.Column("converted_amount", sa.Numeric(14, 2), nullable=True)
        )
        batch.add_column(
            sa.Column(
                "transaction_time", sa.String(5), nullable=False, server_default=""
            )
        )
        batch.add_column(
            sa.Column(
                "status", sa.String(20), nullable=False, server_default="Completed"
            )
        )
        batch.add_column(
            sa.Column(
                "reference_number", sa.String(100), nullable=False, server_default=""
            )
        )
        batch.add_column(
            sa.Column("description", sa.String(5000), nullable=False, server_default="")
        )
        batch.add_column(
            sa.Column("party", sa.String(160), nullable=False, server_default="")
        )
        batch.add_column(
            sa.Column("notes", sa.String(5000), nullable=False, server_default="")
        )
        batch.add_column(sa.Column("attachment_id", sa.Integer(), nullable=True))
        batch.add_column(
            sa.Column(
                "is_transfer", sa.Boolean(), nullable=False, server_default=sa.false()
            )
        )
        batch.add_column(sa.Column("transfer_id", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("transfer_direction", sa.String(10), nullable=True))
        batch.add_column(sa.Column("recurring_tx_id", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("occurrence_date", sa.Date(), nullable=True))
        batch.add_column(sa.Column("bill_id", sa.Integer(), nullable=True))
        batch.add_column(
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch.add_column(
            sa.Column(
                "is_archived", sa.Boolean(), nullable=False, server_default=sa.false()
            )
        )
        batch.add_column(
            sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch.add_column(
            sa.Column("bucket", sa.String(10), nullable=False, server_default="active")
        )
        batch.add_column(sa.Column("previous_status", sa.String(20), nullable=True))
        batch.add_column(sa.Column("previous_bucket", sa.String(10), nullable=True))
        batch.add_column(
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch.add_column(
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=now_default,
            )
        )
        batch.create_unique_constraint(
            "uq_dashboard_transactions_id_user", ["id", "user_id"]
        )
        batch.create_unique_constraint(
            "uq_dashboard_transactions_recurring_occurrence",
            ["recurring_tx_id", "occurrence_date"],
        )
        batch.create_check_constraint(
            "ck_transaction_status",
            "status IN ('Completed', 'Pending', 'Cancelled')",
        )
        batch.create_check_constraint(
            "ck_transaction_bucket",
            "bucket IN ('active', 'archived', 'deleted')",
        )
        batch.create_foreign_key(
            "fk_tx_category",
            "transaction_categories",
            ["category_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_foreign_key(
            "fk_tx_account",
            "finance_accounts",
            ["account_id"],
            ["id"],
            ondelete="RESTRICT",
        )
        batch.create_foreign_key(
            "fk_tx_payment_method",
            "payment_methods",
            ["payment_method_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_foreign_key(
            "fk_tx_attachment",
            "finance_attachments",
            ["attachment_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_foreign_key(
            "fk_tx_transfer",
            "account_transfers",
            ["transfer_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_foreign_key(
            "fk_tx_recurring",
            "recurring_transactions",
            ["recurring_tx_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_foreign_key(
            "fk_tx_bill",
            "finance_bills",
            ["bill_id"],
            ["id"],
            ondelete="SET NULL",
        )

    op.create_index(
        "ix_dashboard_transactions_type", "dashboard_transactions", ["type"]
    )
    op.create_index(
        "ix_dashboard_transactions_category_id",
        "dashboard_transactions",
        ["category_id"],
    )
    op.create_index(
        "ix_dashboard_transactions_account_id",
        "dashboard_transactions",
        ["account_id"],
    )
    op.create_index(
        "ix_dashboard_transactions_payment_method_id",
        "dashboard_transactions",
        ["payment_method_id"],
    )
    op.create_index(
        "ix_dashboard_transactions_date", "dashboard_transactions", ["date"]
    )
    op.create_index(
        "ix_dashboard_transactions_status", "dashboard_transactions", ["status"]
    )
    op.create_index(
        "ix_dashboard_transactions_task_id", "dashboard_transactions", ["task_id"]
    )
    op.create_index(
        "ix_dashboard_transactions_is_transfer",
        "dashboard_transactions",
        ["is_transfer"],
    )
    op.create_index(
        "ix_dashboard_transactions_transfer_id",
        "dashboard_transactions",
        ["transfer_id"],
    )
    op.create_index(
        "ix_dashboard_transactions_recurring_tx_id",
        "dashboard_transactions",
        ["recurring_tx_id"],
    )
    op.create_index(
        "ix_dashboard_transactions_bill_id", "dashboard_transactions", ["bill_id"]
    )
    op.create_index(
        "ix_dashboard_transactions_bucket", "dashboard_transactions", ["bucket"]
    )

    op.create_table(
        "finance_bill_payments",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("request_id", sa.Uuid(), nullable=False),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "bill_id",
            sa.Integer(),
            sa.ForeignKey("finance_bills.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "transaction_id",
            sa.Integer(),
            sa.ForeignKey("dashboard_transactions.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("currency_code", sa.String(10), nullable=False, server_default="USD"),
        sa.Column(
            "account_id",
            sa.Integer(),
            sa.ForeignKey("finance_accounts.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "payment_method_id",
            sa.Integer(),
            sa.ForeignKey("payment_methods.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("payment_date", sa.Date(), nullable=False),
        sa.Column(
            "reference_number", sa.String(100), nullable=False, server_default=""
        ),
        sa.Column("notes", sa.String(2000), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "request_id", name="uq_bill_payments_request"),
        sa.CheckConstraint("amount > 0", name="ck_bill_payment_amount"),
    )
    op.create_index(
        "ix_finance_bill_payments_user_id", "finance_bill_payments", ["user_id"]
    )
    op.create_index(
        "ix_finance_bill_payments_bill_id", "finance_bill_payments", ["bill_id"]
    )
    op.create_index(
        "ix_finance_bill_payments_transaction_id",
        "finance_bill_payments",
        ["transaction_id"],
    )
    op.create_index(
        "ix_finance_bill_payments_account_id", "finance_bill_payments", ["account_id"]
    )

    op.create_table(
        "finance_budgets",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column(
            "category_id",
            sa.Integer(),
            sa.ForeignKey("transaction_categories.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "account_id",
            sa.Integer(),
            sa.ForeignKey("finance_accounts.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("currency_code", sa.String(10), nullable=False, server_default="USD"),
        sa.Column(
            "period_type", sa.String(15), nullable=False, server_default="Monthly"
        ),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("alert_threshold", sa.Integer(), nullable=False, server_default="80"),
        sa.Column(
            "notifications_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column(
            "auto_renew", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
        sa.Column("renewed_to_id", sa.Integer(), nullable=True),
        sa.Column("threshold_alerted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("exceeded_alerted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("description", sa.String(2000), nullable=False, server_default=""),
        sa.Column("status", sa.String(15), nullable=False, server_default="Active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_finance_budgets_id_user"),
        sa.CheckConstraint("amount > 0", name="ck_finance_budget_amount"),
        sa.CheckConstraint(
            "alert_threshold >= 1 AND alert_threshold <= 100",
            name="ck_finance_budget_threshold",
        ),
        sa.CheckConstraint(
            "period_type IN ('Weekly', 'Monthly', 'Quarterly', 'Yearly', 'Custom')",
            name="ck_finance_budget_period",
        ),
        sa.CheckConstraint(
            "status IN ('Active', 'Expired', 'Archived')",
            name="ck_finance_budget_status",
        ),
    )
    op.create_index("ix_finance_budgets_user_id", "finance_budgets", ["user_id"])
    op.create_index(
        "ix_finance_budgets_category_id", "finance_budgets", ["category_id"]
    )
    op.create_index("ix_finance_budgets_account_id", "finance_budgets", ["account_id"])
    op.create_index("ix_finance_budgets_start_date", "finance_budgets", ["start_date"])
    op.create_index("ix_finance_budgets_end_date", "finance_budgets", ["end_date"])

    op.create_table(
        "transaction_history",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "record_type", sa.String(30), nullable=False, server_default="transaction"
        ),
        sa.Column("record_id", sa.Integer(), nullable=True),
        sa.Column(
            "transaction_id",
            sa.Integer(),
            sa.ForeignKey("dashboard_transactions.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("display_id", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("record_title", sa.String(160), nullable=False, server_default=""),
        sa.Column("account_name", sa.String(80), nullable=False, server_default=""),
        sa.Column("category_name", sa.String(60), nullable=False, server_default=""),
        sa.Column("activity_type", sa.String(60), nullable=False),
        sa.Column("description", sa.String(500), nullable=False),
        sa.Column("previous_value", sa.String(1000), nullable=False, server_default=""),
        sa.Column("new_value", sa.String(1000), nullable=False, server_default=""),
        sa.Column("changed_fields", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column(
            "performed_by", sa.String(120), nullable=False, server_default="User"
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_transaction_history_user_id", "transaction_history", ["user_id"]
    )
    op.create_index(
        "ix_transaction_history_record_type", "transaction_history", ["record_type"]
    )
    op.create_index(
        "ix_transaction_history_record_id", "transaction_history", ["record_id"]
    )
    op.create_index(
        "ix_transaction_history_transaction_id",
        "transaction_history",
        ["transaction_id"],
    )
    op.create_index(
        "ix_transaction_history_display_id", "transaction_history", ["display_id"]
    )
    op.create_index(
        "ix_transaction_history_activity_type",
        "transaction_history",
        ["activity_type"],
    )
    op.create_index(
        "ix_transaction_history_created_at", "transaction_history", ["created_at"]
    )

    op.create_table(
        "saved_financial_reports",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(140), nullable=False),
        sa.Column("report_type", sa.String(60), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("account_id", sa.Integer(), nullable=True),
        sa.Column("category_id", sa.Integer(), nullable=True),
        sa.Column(
            "transaction_type", sa.String(20), nullable=False, server_default="all"
        ),
        sa.Column(
            "reporting_currency", sa.String(10), nullable=False, server_default="USD"
        ),
        sa.Column(
            "include_charts", sa.Boolean(), nullable=False, server_default=sa.true()
        ),
        sa.Column(
            "include_details", sa.Boolean(), nullable=False, server_default=sa.true()
        ),
        sa.Column(
            "include_summary", sa.Boolean(), nullable=False, server_default=sa.true()
        ),
        sa.Column(
            "preferred_format", sa.String(10), nullable=False, server_default="PDF"
        ),
        sa.Column("filters_json", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("snapshot_json", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("generated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "user_id", name="uq_saved_fin_reports_id_user"),
        sa.CheckConstraint(
            "preferred_format IN ('PDF', 'Excel', 'CSV')",
            name="ck_saved_fin_report_format",
        ),
    )
    op.create_index(
        "ix_saved_financial_reports_user_id", "saved_financial_reports", ["user_id"]
    )
    op.create_index(
        "ix_saved_financial_reports_report_type",
        "saved_financial_reports",
        ["report_type"],
    )

    # Backfill existing dashboard_transactions cleanly so every existing row has valid FKs & amounts
    bind = op.get_bind()
    now_dt = datetime.now(UTC)
    tx_rows = (
        bind.execute(
            sa.text(
                "SELECT id, user_id, title, amount, type, category, created_at FROM dashboard_transactions ORDER BY id"
            )
        )
        .mappings()
        .all()
    )

    if tx_rows:
        currencies_tbl = sa.table(
            "finance_currencies",
            sa.column("id", sa.Integer),
            sa.column("user_id", sa.Integer),
            sa.column("code", sa.String),
            sa.column("name", sa.String),
            sa.column("symbol", sa.String),
            sa.column("exchange_rate", sa.Numeric(18, 8)),
            sa.column("decimal_precision", sa.Integer),
            sa.column("is_default", sa.Boolean),
            sa.column("rate_source", sa.String),
            sa.column("status", sa.String),
            sa.column("last_updated_at", sa.DateTime(timezone=True)),
            sa.column("created_at", sa.DateTime(timezone=True)),
        )
        accounts_tbl = sa.table(
            "finance_accounts",
            sa.column("id", sa.Integer),
            sa.column("user_id", sa.Integer),
            sa.column("name", sa.String),
            sa.column("name_key", sa.String),
            sa.column("account_type", sa.String),
            sa.column("currency_code", sa.String),
            sa.column("opening_balance", sa.Numeric(14, 2)),
            sa.column("institution", sa.String),
            sa.column("account_number_masked", sa.String),
            sa.column("color", sa.String),
            sa.column("is_default", sa.Boolean),
            sa.column("description", sa.String),
            sa.column("status", sa.String),
            sa.column("created_at", sa.DateTime(timezone=True)),
            sa.column("updated_at", sa.DateTime(timezone=True)),
        )
        cats_tbl = sa.table(
            "transaction_categories",
            sa.column("id", sa.Integer),
            sa.column("user_id", sa.Integer),
            sa.column("name", sa.String),
            sa.column("name_key", sa.String),
            sa.column("transaction_type", sa.String),
            sa.column("description", sa.String),
            sa.column("color", sa.String),
            sa.column("icon", sa.String),
            sa.column("status", sa.String),
            sa.column("created_at", sa.DateTime(timezone=True)),
            sa.column("updated_at", sa.DateTime(timezone=True)),
        )
        tx_tbl = sa.table(
            "dashboard_transactions",
            sa.column("id", sa.Integer),
            sa.column("category_id", sa.Integer),
            sa.column("account_id", sa.Integer),
            sa.column("account_amount", sa.Numeric(14, 2)),
            sa.column("converted_amount", sa.Numeric(14, 2)),
            sa.column("completed_at", sa.DateTime(timezone=True)),
            sa.column("updated_at", sa.DateTime(timezone=True)),
        )

        user_accounts: dict[int, int] = {}
        user_cats: dict[tuple[int, str, str], int] = {}
        seen_users = {int(r["user_id"]) for r in tx_rows}
        for uid in sorted(seen_users):
            bind.execute(
                currencies_tbl.insert().values(
                    user_id=uid,
                    code="USD",
                    name="US Dollar",
                    symbol="$",
                    exchange_rate=Decimal("1.00000000"),
                    decimal_precision=2,
                    is_default=True,
                    rate_source="System",
                    status="Active",
                    last_updated_at=now_dt,
                    created_at=now_dt,
                )
            )
            bind.execute(
                accounts_tbl.insert().values(
                    user_id=uid,
                    name="Cash Wallet",
                    name_key="cash wallet",
                    account_type="Cash",
                    currency_code="USD",
                    opening_balance=Decimal("0.00"),
                    institution="",
                    account_number_masked="",
                    color="#10b981",
                    is_default=True,
                    description="Default cash account",
                    status="Active",
                    created_at=now_dt,
                    updated_at=now_dt,
                )
            )
            acc_id = bind.execute(
                sa.select(accounts_tbl.c.id).where(accounts_tbl.c.user_id == uid)
            ).scalar_one()
            user_accounts[uid] = int(acc_id)

        for row in tx_rows:
            uid = int(row["user_id"])
            tx_type = str(row["type"])
            cat_name = str(row["category"] or "General").strip()[:60] or "General"
            ckey = _name_key(cat_name)
            cat_id = user_cats.get((uid, tx_type, ckey))
            if cat_id is None:
                bind.execute(
                    cats_tbl.insert().values(
                        user_id=uid,
                        name=cat_name,
                        name_key=ckey,
                        transaction_type=tx_type,
                        description="",
                        color="#10b981" if tx_type == "income" else "#ef4444",
                        icon="Wallet" if tx_type == "income" else "Receipt",
                        status="Active",
                        created_at=now_dt,
                        updated_at=now_dt,
                    )
                )
                cat_id = int(
                    bind.execute(
                        sa.select(cats_tbl.c.id).where(
                            cats_tbl.c.user_id == uid,
                            cats_tbl.c.transaction_type == tx_type,
                            cats_tbl.c.name_key == ckey,
                        )
                    ).scalar_one()
                )
                user_cats[(uid, tx_type, ckey)] = cat_id

            amt = Decimal(str(row["amount"]))
            bind.execute(
                tx_tbl.update()
                .where(tx_tbl.c.id == int(row["id"]))
                .values(
                    category_id=cat_id,
                    account_id=user_accounts[uid],
                    account_amount=amt,
                    converted_amount=amt,
                    completed_at=now_dt,
                    updated_at=now_dt,
                )
            )


def downgrade():
    op.drop_index(
        "ix_saved_financial_reports_report_type", table_name="saved_financial_reports"
    )
    op.drop_index(
        "ix_saved_financial_reports_user_id", table_name="saved_financial_reports"
    )
    op.drop_table("saved_financial_reports")

    op.drop_index("ix_transaction_history_created_at", table_name="transaction_history")
    op.drop_index(
        "ix_transaction_history_activity_type", table_name="transaction_history"
    )
    op.drop_index("ix_transaction_history_display_id", table_name="transaction_history")
    op.drop_index(
        "ix_transaction_history_transaction_id", table_name="transaction_history"
    )
    op.drop_index("ix_transaction_history_record_id", table_name="transaction_history")
    op.drop_index(
        "ix_transaction_history_record_type", table_name="transaction_history"
    )
    op.drop_index("ix_transaction_history_user_id", table_name="transaction_history")
    op.drop_table("transaction_history")

    op.drop_index("ix_finance_budgets_end_date", table_name="finance_budgets")
    op.drop_index("ix_finance_budgets_start_date", table_name="finance_budgets")
    op.drop_index("ix_finance_budgets_account_id", table_name="finance_budgets")
    op.drop_index("ix_finance_budgets_category_id", table_name="finance_budgets")
    op.drop_index("ix_finance_budgets_user_id", table_name="finance_budgets")
    op.drop_table("finance_budgets")

    op.drop_index(
        "ix_finance_bill_payments_account_id", table_name="finance_bill_payments"
    )
    op.drop_index(
        "ix_finance_bill_payments_transaction_id", table_name="finance_bill_payments"
    )
    op.drop_index(
        "ix_finance_bill_payments_bill_id", table_name="finance_bill_payments"
    )
    op.drop_index(
        "ix_finance_bill_payments_user_id", table_name="finance_bill_payments"
    )
    op.drop_table("finance_bill_payments")

    op.drop_index(
        "ix_dashboard_transactions_bucket", table_name="dashboard_transactions"
    )
    op.drop_index(
        "ix_dashboard_transactions_bill_id", table_name="dashboard_transactions"
    )
    op.drop_index(
        "ix_dashboard_transactions_recurring_tx_id",
        table_name="dashboard_transactions",
    )
    op.drop_index(
        "ix_dashboard_transactions_transfer_id", table_name="dashboard_transactions"
    )
    op.drop_index(
        "ix_dashboard_transactions_is_transfer", table_name="dashboard_transactions"
    )
    op.drop_index(
        "ix_dashboard_transactions_task_id", table_name="dashboard_transactions"
    )
    op.drop_index(
        "ix_dashboard_transactions_status", table_name="dashboard_transactions"
    )
    op.drop_index("ix_dashboard_transactions_date", table_name="dashboard_transactions")
    op.drop_index(
        "ix_dashboard_transactions_payment_method_id",
        table_name="dashboard_transactions",
    )
    op.drop_index(
        "ix_dashboard_transactions_account_id", table_name="dashboard_transactions"
    )
    op.drop_index(
        "ix_dashboard_transactions_category_id", table_name="dashboard_transactions"
    )
    op.drop_index("ix_dashboard_transactions_type", table_name="dashboard_transactions")

    with op.batch_alter_table("dashboard_transactions") as batch:
        batch.drop_constraint("fk_tx_bill", type_="foreignkey")
        batch.drop_constraint("fk_tx_recurring", type_="foreignkey")
        batch.drop_constraint("fk_tx_transfer", type_="foreignkey")
        batch.drop_constraint("fk_tx_attachment", type_="foreignkey")
        batch.drop_constraint("fk_tx_payment_method", type_="foreignkey")
        batch.drop_constraint("fk_tx_account", type_="foreignkey")
        batch.drop_constraint("fk_tx_category", type_="foreignkey")
        batch.drop_constraint("ck_transaction_bucket", type_="check")
        batch.drop_constraint("ck_transaction_status", type_="check")
        batch.drop_constraint(
            "uq_dashboard_transactions_recurring_occurrence", type_="unique"
        )
        batch.drop_constraint("uq_dashboard_transactions_id_user", type_="unique")
        batch.drop_column("updated_at")
        batch.drop_column("deleted_at")
        batch.drop_column("previous_bucket")
        batch.drop_column("previous_status")
        batch.drop_column("bucket")
        batch.drop_column("archived_at")
        batch.drop_column("is_archived")
        batch.drop_column("completed_at")
        batch.drop_column("bill_id")
        batch.drop_column("occurrence_date")
        batch.drop_column("recurring_tx_id")
        batch.drop_column("transfer_direction")
        batch.drop_column("transfer_id")
        batch.drop_column("is_transfer")
        batch.drop_column("attachment_id")
        batch.drop_column("notes")
        batch.drop_column("party")
        batch.drop_column("description")
        batch.drop_column("reference_number")
        batch.drop_column("status")
        batch.drop_column("transaction_time")
        batch.drop_column("converted_amount")
        batch.drop_column("reporting_currency")
        batch.drop_column("exchange_rate")
        batch.drop_column("account_amount")
        batch.drop_column("account_currency_code")
        batch.drop_column("currency_code")
        batch.drop_column("payment_method_id")
        batch.drop_column("account_id")
        batch.drop_column("category_id")
        batch.alter_column(
            "amount",
            existing_type=sa.Numeric(14, 2),
            type_=sa.Numeric(12, 2),
            existing_nullable=False,
        )

    op.drop_index("ix_finance_bills_due_date", table_name="finance_bills")
    op.drop_index("ix_finance_bills_expected_account_id", table_name="finance_bills")
    op.drop_index("ix_finance_bills_category_id", table_name="finance_bills")
    op.drop_index("ix_finance_bills_user_id", table_name="finance_bills")
    op.drop_table("finance_bills")

    op.drop_index(
        "ix_recurring_transactions_next_occurrence_date",
        table_name="recurring_transactions",
    )
    op.drop_index(
        "ix_recurring_transactions_account_id", table_name="recurring_transactions"
    )
    op.drop_index(
        "ix_recurring_transactions_category_id", table_name="recurring_transactions"
    )
    op.drop_index(
        "ix_recurring_transactions_user_id", table_name="recurring_transactions"
    )
    op.drop_table("recurring_transactions")

    op.drop_index("ix_account_transfers_transfer_date", table_name="account_transfers")
    op.drop_index("ix_account_transfers_to_account_id", table_name="account_transfers")
    op.drop_index(
        "ix_account_transfers_from_account_id", table_name="account_transfers"
    )
    op.drop_index("ix_account_transfers_user_id", table_name="account_transfers")
    op.drop_table("account_transfers")

    op.drop_index("ix_finance_attachments_user_id", table_name="finance_attachments")
    op.drop_table("finance_attachments")

    op.drop_index("ix_payment_methods_linked_account_id", table_name="payment_methods")
    op.drop_index("ix_payment_methods_user_id", table_name="payment_methods")
    op.drop_table("payment_methods")

    op.drop_index("ix_finance_accounts_user_id", table_name="finance_accounts")
    op.drop_table("finance_accounts")

    op.drop_index(
        "ix_transaction_categories_transaction_type",
        table_name="transaction_categories",
    )
    op.drop_index(
        "ix_transaction_categories_user_id", table_name="transaction_categories"
    )
    op.drop_table("transaction_categories")

    op.drop_index(
        "ix_exchange_rate_history_recorded_at", table_name="exchange_rate_history"
    )
    op.drop_index(
        "ix_exchange_rate_history_currency_code", table_name="exchange_rate_history"
    )
    op.drop_index(
        "ix_exchange_rate_history_currency_id", table_name="exchange_rate_history"
    )
    op.drop_index(
        "ix_exchange_rate_history_user_id", table_name="exchange_rate_history"
    )
    op.drop_table("exchange_rate_history")

    op.drop_index("ix_finance_currencies_user_id", table_name="finance_currencies")
    op.drop_table("finance_currencies")
