import uuid
from datetime import UTC, date, datetime
from datetime import date as dt_date
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.models import ai_workspace as ai_workspace
from app.models import task_finance as task_finance


class User(Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("email", name="uq_users_email"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    full_name: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )


class TaskCategory(Base):
    __tablename__ = "task_categories"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_task_categories_id_user"),
        UniqueConstraint("user_id", "name_key", name="uq_task_categories_owner_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(60))
    name_key: Mapped[str] = mapped_column(String(180))
    description: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )

    tasks: Mapped[list["DashboardTask"]] = relationship(
        "DashboardTask",
        back_populates="category_rel",
        overlaps="category_rel",
    )


class RecurringTask(Base):
    __tablename__ = "recurring_tasks"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_recurring_tasks_id_user"),
        ForeignKeyConstraint(
            ["category_id", "user_id"],
            ["task_categories.id", "task_categories.user_id"],
            name="fk_recurring_owned_category",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_recurring_priority",
        ),
        CheckConstraint(
            "recurrence_type IN ('Daily', 'Weekly', 'Monthly', 'Yearly', 'Custom')",
            name="ck_recurring_type",
        ),
        CheckConstraint(
            "repeat_unit IN ('days', 'weeks', 'months', 'years')",
            name="ck_recurring_unit",
        ),
        CheckConstraint("repeat_interval >= 1", name="ck_recurring_interval"),
        CheckConstraint(
            "end_type IN ('never', 'on_date', 'after_count')",
            name="ck_recurring_end_type",
        ),
        CheckConstraint(
            "status IN ('Active', 'Paused', 'Completed', 'Stopped')",
            name="ck_recurring_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(String(10000), default="")
    category: Mapped[str] = mapped_column(String(60))
    category_id: Mapped[int] = mapped_column(Integer, index=True)
    priority: Mapped[str] = mapped_column(String(10), default="Medium")
    start_date: Mapped[date] = mapped_column(Date)
    due_time: Mapped[str] = mapped_column(String(5), default="")
    recurrence_type: Mapped[str] = mapped_column(String(12))
    repeat_interval: Mapped[int] = mapped_column(Integer, default=1)
    repeat_unit: Mapped[str] = mapped_column(String(10), default="days")
    days_of_week: Mapped[list] = mapped_column(JSON, default=list)
    day_of_month: Mapped[int | None] = mapped_column(Integer, nullable=True)
    end_type: Mapped[str] = mapped_column(String(12), default="never")
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    max_occurrences: Mapped[int | None] = mapped_column(Integer, nullable=True)
    occurrences_generated: Mapped[int] = mapped_column(Integer, default=0)
    next_occurrence_date: Mapped[date | None] = mapped_column(
        Date, nullable=True, index=True
    )
    last_generated_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(12), default="Active")
    template_subtasks: Mapped[list] = mapped_column(JSON, default=list)
    template_notes: Mapped[list] = mapped_column(JSON, default=list)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )

    generated_tasks: Mapped[list["DashboardTask"]] = relationship(
        "DashboardTask",
        back_populates="recurring_rule",
    )


class DashboardTask(Base):
    __tablename__ = "dashboard_tasks"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_dashboard_tasks_id_user"),
        UniqueConstraint("user_id", "request_id", name="uq_dashboard_tasks_request"),
        UniqueConstraint(
            "recurring_task_id",
            "occurrence_date",
            name="uq_dashboard_tasks_recurring_occurrence",
        ),
        ForeignKeyConstraint(
            ["category_id", "user_id"],
            ["task_categories.id", "task_categories.user_id"],
            name="fk_task_owned_category",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_task_priority",
        ),
        CheckConstraint(
            "status IN ('To Do', 'In Progress', 'On Hold', 'Completed', 'Cancelled')",
            name="ck_task_status",
        ),
        CheckConstraint(
            "bucket IN ('active', 'archived', 'deleted')",
            name="ck_task_bucket",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[uuid.UUID] = mapped_column(Uuid, default=uuid.uuid4)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(String(10000), default="")
    category: Mapped[str] = mapped_column(String(60))
    category_id: Mapped[int] = mapped_column(Integer, index=True)
    priority: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(20), default="To Do")
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    due_time: Mapped[str] = mapped_column(String(5), default="")
    completed: Mapped[bool] = mapped_column(Boolean, default=False)
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False)
    bucket: Mapped[str] = mapped_column(String(8), default="active")
    previous_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    previous_bucket: Mapped[str | None] = mapped_column(String(8), nullable=True)
    kanban_order: Mapped[int] = mapped_column(Integer, default=0, index=True)
    recurring_task_id: Mapped[int | None] = mapped_column(
        ForeignKey("recurring_tasks.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    occurrence_date: Mapped[dt_date | None] = mapped_column(Date, nullable=True)
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    tracked_seconds: Mapped[int] = mapped_column(Integer, default=0)
    timer_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    archived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )

    category_rel: Mapped["TaskCategory"] = relationship(
        "TaskCategory",
        back_populates="tasks",
        foreign_keys=[category_id, user_id],
        overlaps="tasks",
    )
    recurring_rule: Mapped["RecurringTask | None"] = relationship(
        "RecurringTask",
        back_populates="generated_tasks",
    )
    subtasks_rel: Mapped[list["TaskSubtask"]] = relationship(
        "TaskSubtask",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="TaskSubtask.position, TaskSubtask.id",
    )
    notes_rel: Mapped[list["TaskNote"]] = relationship(
        "TaskNote",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="TaskNote.position, TaskNote.id",
    )
    history_rel: Mapped[list["TaskHistoryEntry"]] = relationship(
        "TaskHistoryEntry",
        back_populates="task",
        passive_deletes=True,
        order_by="TaskHistoryEntry.created_at.desc(), TaskHistoryEntry.id.desc()",
    )
    time_entries_rel: Mapped[list["TimeEntry"]] = relationship(
        "TimeEntry",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="TimeEntry.start_time.desc(), TimeEntry.id.desc()",
    )


class TaskSubtask(Base):
    __tablename__ = "task_subtasks"
    __table_args__ = (
        ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_subtask_owned_task",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(Integer, index=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(255))
    completed: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )

    task: Mapped["DashboardTask"] = relationship(
        "DashboardTask",
        back_populates="subtasks_rel",
        foreign_keys=[task_id, user_id],
        overlaps="subtasks_rel",
    )


class TaskNote(Base):
    __tablename__ = "task_notes"
    __table_args__ = (
        ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_note_owned_task",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(Integer, index=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    content: Mapped[str] = mapped_column(String(5000))
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )

    task: Mapped["DashboardTask"] = relationship(
        "DashboardTask",
        back_populates="notes_rel",
        foreign_keys=[task_id, user_id],
        overlaps="notes_rel",
    )


class ActiveTimerSession(Base):
    __tablename__ = "active_timers"
    __table_args__ = (
        UniqueConstraint("user_id", name="uq_active_timers_user"),
        ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_active_timer_owned_task",
            ondelete="CASCADE",
        ),
        CheckConstraint(
            "status IN ('running', 'paused')",
            name="ck_active_timer_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    task_id: Mapped[int] = mapped_column(Integer, index=True)
    status: Mapped[str] = mapped_column(String(10), default="running")
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    resumed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    accumulated_seconds: Mapped[int] = mapped_column(Integer, default=0)
    description: Mapped[str] = mapped_column(String(500), default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class TimeEntry(Base):
    __tablename__ = "time_entries"
    __table_args__ = (
        ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_time_entry_owned_task",
            ondelete="CASCADE",
        ),
        CheckConstraint(
            "duration_seconds > 0",
            name="ck_time_entry_positive_duration",
        ),
        CheckConstraint(
            "entry_type IN ('Automatic', 'Manual')",
            name="ck_time_entry_type",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(Integer, index=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    entry_date: Mapped[date] = mapped_column(Date, index=True)
    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    duration_seconds: Mapped[int] = mapped_column(Integer)
    entry_type: Mapped[str] = mapped_column(String(12), default="Manual")
    description: Mapped[str] = mapped_column(String(1000), default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )

    task: Mapped["DashboardTask"] = relationship(
        "DashboardTask",
        back_populates="time_entries_rel",
        foreign_keys=[task_id, user_id],
        overlaps="time_entries_rel",
    )


class TaskHistoryEntry(Base):
    __tablename__ = "task_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    task_id: Mapped[int | None] = mapped_column(
        ForeignKey("dashboard_tasks.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    task_display_id: Mapped[int] = mapped_column(Integer, default=0, index=True)
    task_name: Mapped[str] = mapped_column(String(150), default="")
    category_name: Mapped[str] = mapped_column(String(60), default="")
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    activity_type: Mapped[str] = mapped_column(
        String(50), default="Task Updated", index=True
    )
    action: Mapped[str] = mapped_column(String(40))
    summary: Mapped[str] = mapped_column(String(500))
    previous_value: Mapped[str] = mapped_column(String(1000), default="")
    new_value: Mapped[str] = mapped_column(String(1000), default="")
    performed_by: Mapped[str] = mapped_column(String(120), default="User")
    changes: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), index=True
    )

    task: Mapped["DashboardTask | None"] = relationship(
        "DashboardTask",
        back_populates="history_rel",
    )


class FinanceCurrency(Base):
    __tablename__ = "finance_currencies"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_finance_currencies_id_user"),
        UniqueConstraint("user_id", "code", name="uq_finance_currencies_owner_code"),
        CheckConstraint("exchange_rate > 0", name="ck_finance_currency_rate"),
        CheckConstraint(
            "decimal_precision >= 0 AND decimal_precision <= 6",
            name="ck_finance_currency_precision",
        ),
        CheckConstraint(
            "status IN ('Active', 'Inactive')", name="ck_finance_currency_status"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    code: Mapped[str] = mapped_column(String(10))
    name: Mapped[str] = mapped_column(String(80))
    symbol: Mapped[str] = mapped_column(String(10))
    exchange_rate: Mapped[Decimal] = mapped_column(
        Numeric(18, 8), default=Decimal("1.00000000")
    )
    decimal_precision: Mapped[int] = mapped_column(Integer, default=2)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    rate_source: Mapped[str] = mapped_column(String(20), default="Manual")
    status: Mapped[str] = mapped_column(String(12), default="Active")
    last_updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )

    rate_history: Mapped[list["ExchangeRateHistory"]] = relationship(
        "ExchangeRateHistory",
        back_populates="currency",
        cascade="all, delete-orphan",
        order_by="ExchangeRateHistory.recorded_at.desc(), ExchangeRateHistory.id.desc()",
    )


class ExchangeRateHistory(Base):
    __tablename__ = "exchange_rate_history"
    __table_args__ = (CheckConstraint("rate > 0", name="ck_exchange_history_rate"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    currency_id: Mapped[int] = mapped_column(
        ForeignKey("finance_currencies.id", ondelete="CASCADE"), index=True
    )
    currency_code: Mapped[str] = mapped_column(String(10), index=True)
    base_currency_code: Mapped[str] = mapped_column(String(10), default="USD")
    rate: Mapped[Decimal] = mapped_column(Numeric(18, 8))
    source: Mapped[str] = mapped_column(String(20), default="Manual")
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), index=True
    )

    currency: Mapped["FinanceCurrency"] = relationship(
        "FinanceCurrency", back_populates="rate_history"
    )


class TransactionCategory(Base):
    __tablename__ = "transaction_categories"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_tx_categories_id_user"),
        UniqueConstraint(
            "user_id",
            "transaction_type",
            "name_key",
            name="uq_tx_categories_owner_type_name",
        ),
        CheckConstraint(
            "transaction_type IN ('income', 'expense')", name="ck_tx_category_type"
        ),
        CheckConstraint(
            "status IN ('Active', 'Inactive')", name="ck_tx_category_status"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(60))
    name_key: Mapped[str] = mapped_column(String(180))
    transaction_type: Mapped[str] = mapped_column(String(10), index=True)
    description: Mapped[str] = mapped_column(String(2000), default="")
    color: Mapped[str] = mapped_column(String(20), default="#6366f1")
    icon: Mapped[str] = mapped_column(String(40), default="Tag")
    status: Mapped[str] = mapped_column(String(12), default="Active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class FinanceAccount(Base):
    __tablename__ = "finance_accounts"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_finance_accounts_id_user"),
        UniqueConstraint("user_id", "name_key", name="uq_finance_accounts_owner_name"),
        CheckConstraint(
            "account_type IN ('Cash', 'Bank Account', 'Credit Card', 'Digital Wallet', 'Savings Account', 'Other')",
            name="ck_finance_account_type",
        ),
        CheckConstraint(
            "status IN ('Active', 'Inactive')", name="ck_finance_account_status"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    name_key: Mapped[str] = mapped_column(String(180))
    account_type: Mapped[str] = mapped_column(String(30), default="Cash")
    currency_code: Mapped[str] = mapped_column(String(10), default="USD")
    opening_balance: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), default=Decimal("0.00")
    )
    institution: Mapped[str] = mapped_column(String(120), default="")
    account_number_masked: Mapped[str] = mapped_column(String(30), default="")
    color: Mapped[str] = mapped_column(String(20), default="#3b82f6")
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    description: Mapped[str] = mapped_column(String(2000), default="")
    status: Mapped[str] = mapped_column(String(12), default="Active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class PaymentMethod(Base):
    __tablename__ = "payment_methods"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_payment_methods_id_user"),
        UniqueConstraint("user_id", "name_key", name="uq_payment_methods_owner_name"),
        CheckConstraint(
            "method_type IN ('Cash', 'Debit Card', 'Credit Card', 'Bank Transfer', 'Mobile Payment', 'Digital Wallet', 'Other')",
            name="ck_payment_method_type",
        ),
        CheckConstraint(
            "status IN ('Active', 'Inactive')", name="ck_payment_method_status"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    name_key: Mapped[str] = mapped_column(String(180))
    method_type: Mapped[str] = mapped_column(String(30), default="Cash")
    linked_account_id: Mapped[int | None] = mapped_column(
        ForeignKey("finance_accounts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    description: Mapped[str] = mapped_column(String(2000), default="")
    status: Mapped[str] = mapped_column(String(12), default="Active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class FinanceAttachment(Base):
    __tablename__ = "finance_attachments"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_finance_attachments_id_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    original_name: Mapped[str] = mapped_column(String(255))
    stored_name: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class AccountTransfer(Base):
    __tablename__ = "account_transfers"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_account_transfers_id_user"),
        CheckConstraint("amount > 0", name="ck_transfer_amount"),
        CheckConstraint("exchange_rate > 0", name="ck_transfer_rate"),
        CheckConstraint("converted_amount > 0", name="ck_transfer_converted"),
        CheckConstraint("fee_amount >= 0", name="ck_transfer_fee"),
        CheckConstraint(
            "from_account_id != to_account_id", name="ck_transfer_distinct_accounts"
        ),
        CheckConstraint(
            "status IN ('Completed', 'Cancelled')", name="ck_transfer_status"
        ),
        CheckConstraint("bucket IN ('active', 'deleted')", name="ck_transfer_bucket"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    from_account_id: Mapped[int] = mapped_column(
        ForeignKey("finance_accounts.id", ondelete="RESTRICT"), index=True
    )
    to_account_id: Mapped[int] = mapped_column(
        ForeignKey("finance_accounts.id", ondelete="RESTRICT"), index=True
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    from_currency: Mapped[str] = mapped_column(String(10))
    to_currency: Mapped[str] = mapped_column(String(10))
    exchange_rate: Mapped[Decimal] = mapped_column(Numeric(18, 8))
    converted_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    fee_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"))
    transfer_date: Mapped[date] = mapped_column(Date, index=True)
    reference_number: Mapped[str] = mapped_column(String(100), default="")
    description: Mapped[str] = mapped_column(String(2000), default="")
    outflow_tx_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    inflow_tx_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fee_tx_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(15), default="Completed")
    bucket: Mapped[str] = mapped_column(String(10), default="active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class RecurringTransaction(Base):
    __tablename__ = "recurring_transactions"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_recurring_tx_id_user"),
        CheckConstraint("amount > 0", name="ck_recurring_tx_amount"),
        CheckConstraint("type IN ('income', 'expense')", name="ck_recurring_tx_type"),
        CheckConstraint(
            "frequency IN ('Daily', 'Weekly', 'Monthly', 'Quarterly', 'Yearly', 'Custom')",
            name="ck_recurring_tx_frequency",
        ),
        CheckConstraint(
            "repeat_unit IN ('days', 'weeks', 'months', 'years')",
            name="ck_recurring_tx_unit",
        ),
        CheckConstraint("repeat_interval >= 1", name="ck_recurring_tx_interval"),
        CheckConstraint(
            "end_type IN ('never', 'on_date', 'after_count')",
            name="ck_recurring_tx_end_type",
        ),
        CheckConstraint(
            "status IN ('Active', 'Paused', 'Completed', 'Stopped')",
            name="ck_recurring_tx_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(10))
    category_id: Mapped[int | None] = mapped_column(
        ForeignKey("transaction_categories.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    category: Mapped[str] = mapped_column(String(60))
    account_id: Mapped[int | None] = mapped_column(
        ForeignKey("finance_accounts.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    payment_method_id: Mapped[int | None] = mapped_column(
        ForeignKey("payment_methods.id", ondelete="SET NULL"), nullable=True
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    currency_code: Mapped[str] = mapped_column(String(10), default="USD")
    party: Mapped[str] = mapped_column(String(160), default="")
    start_date: Mapped[date] = mapped_column(Date)
    frequency: Mapped[str] = mapped_column(String(15))
    repeat_interval: Mapped[int] = mapped_column(Integer, default=1)
    repeat_unit: Mapped[str] = mapped_column(String(10), default="months")
    days_of_week: Mapped[list] = mapped_column(JSON, default=list)
    day_of_month: Mapped[int | None] = mapped_column(Integer, nullable=True)
    end_type: Mapped[str] = mapped_column(String(12), default="never")
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    max_occurrences: Mapped[int | None] = mapped_column(Integer, nullable=True)
    occurrences_generated: Mapped[int] = mapped_column(Integer, default=0)
    next_occurrence_date: Mapped[date | None] = mapped_column(
        Date, nullable=True, index=True
    )
    last_generated_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    auto_complete: Mapped[bool] = mapped_column(Boolean, default=False)
    reminder_days_before: Mapped[int] = mapped_column(Integer, default=0)
    description: Mapped[str] = mapped_column(String(5000), default="")
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    status: Mapped[str] = mapped_column(String(12), default="Active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class FinanceBill(Base):
    __tablename__ = "finance_bills"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_finance_bills_id_user"),
        CheckConstraint("amount > 0", name="ck_finance_bill_amount"),
        CheckConstraint("paid_amount >= 0", name="ck_finance_bill_paid"),
        CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_finance_bill_priority",
        ),
        CheckConstraint(
            "status IN ('Unpaid', 'Partially Paid', 'Paid', 'Cancelled')",
            name="ck_finance_bill_status",
        ),
        CheckConstraint(
            "bucket IN ('active', 'deleted')", name="ck_finance_bill_bucket"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    category_id: Mapped[int | None] = mapped_column(
        ForeignKey("transaction_categories.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    category: Mapped[str] = mapped_column(String(60))
    payee: Mapped[str] = mapped_column(String(160), default="")
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    paid_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), default=Decimal("0.00")
    )
    currency_code: Mapped[str] = mapped_column(String(10), default="USD")
    expected_account_id: Mapped[int | None] = mapped_column(
        ForeignKey("finance_accounts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    payment_method_id: Mapped[int | None] = mapped_column(
        ForeignKey("payment_methods.id", ondelete="SET NULL"), nullable=True
    )
    issue_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    due_date: Mapped[date] = mapped_column(Date, index=True)
    priority: Mapped[str] = mapped_column(String(10), default="Medium")
    reference_number: Mapped[str] = mapped_column(String(100), default="")
    is_recurring: Mapped[bool] = mapped_column(Boolean, default=False)
    recurrence_frequency: Mapped[str | None] = mapped_column(String(20), nullable=True)
    next_bill_created: Mapped[bool] = mapped_column(Boolean, default=False)
    reminder_days_before: Mapped[int] = mapped_column(Integer, default=3)
    reminder_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    attachment_id: Mapped[int | None] = mapped_column(
        ForeignKey("finance_attachments.id", ondelete="SET NULL"), nullable=True
    )
    description: Mapped[str] = mapped_column(String(5000), default="")
    status: Mapped[str] = mapped_column(String(20), default="Unpaid")
    paid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    bucket: Mapped[str] = mapped_column(String(10), default="active")
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class DashboardTransaction(Base):
    __tablename__ = "dashboard_transactions"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_dashboard_transactions_id_user"),
        UniqueConstraint(
            "user_id", "request_id", name="uq_dashboard_transactions_request"
        ),
        UniqueConstraint(
            "recurring_tx_id",
            "occurrence_date",
            name="uq_dashboard_transactions_recurring_occurrence",
        ),
        ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_transaction_owned_task",
        ),
        CheckConstraint("amount > 0", name="ck_transaction_amount"),
        CheckConstraint("type IN ('income', 'expense')", name="ck_transaction_type"),
        CheckConstraint(
            "status IN ('Completed', 'Pending', 'Cancelled')",
            name="ck_transaction_status",
        ),
        CheckConstraint(
            "bucket IN ('active', 'archived', 'deleted')",
            name="ck_transaction_bucket",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[uuid.UUID] = mapped_column(Uuid, default=uuid.uuid4)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(120))
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    type: Mapped[str] = mapped_column(String(7), index=True)
    category: Mapped[str] = mapped_column(String(60))
    category_id: Mapped[int | None] = mapped_column(
        ForeignKey("transaction_categories.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    account_id: Mapped[int | None] = mapped_column(
        ForeignKey("finance_accounts.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    payment_method_id: Mapped[int | None] = mapped_column(
        ForeignKey("payment_methods.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    currency_code: Mapped[str] = mapped_column(String(10), default="USD")
    account_currency_code: Mapped[str] = mapped_column(String(10), default="USD")
    account_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2), nullable=True
    )
    exchange_rate: Mapped[Decimal] = mapped_column(
        Numeric(18, 8), default=Decimal("1.00000000")
    )
    reporting_currency: Mapped[str] = mapped_column(String(10), default="USD")
    converted_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2), nullable=True
    )
    date: Mapped[date] = mapped_column(Date, index=True)
    transaction_time: Mapped[str] = mapped_column(String(5), default="")
    status: Mapped[str] = mapped_column(String(20), default="Completed", index=True)
    reference_number: Mapped[str] = mapped_column(String(100), default="")
    description: Mapped[str] = mapped_column(String(5000), default="")
    party: Mapped[str] = mapped_column(String(160), default="")
    notes: Mapped[str] = mapped_column(String(5000), default="")
    attachment_id: Mapped[int | None] = mapped_column(
        ForeignKey("finance_attachments.id", ondelete="SET NULL"), nullable=True
    )
    task_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    is_transfer: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    transfer_id: Mapped[int | None] = mapped_column(
        ForeignKey("account_transfers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    transfer_direction: Mapped[str | None] = mapped_column(String(10), nullable=True)
    recurring_tx_id: Mapped[int | None] = mapped_column(
        ForeignKey("recurring_transactions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    occurrence_date: Mapped[dt_date | None] = mapped_column(Date, nullable=True)
    bill_id: Mapped[int | None] = mapped_column(
        ForeignKey("finance_bills.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False)
    archived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    bucket: Mapped[str] = mapped_column(String(10), default="active", index=True)
    previous_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    previous_bucket: Mapped[str | None] = mapped_column(String(10), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class BillPayment(Base):
    __tablename__ = "finance_bill_payments"
    __table_args__ = (
        UniqueConstraint("user_id", "request_id", name="uq_bill_payments_request"),
        CheckConstraint("amount > 0", name="ck_bill_payment_amount"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[uuid.UUID] = mapped_column(Uuid, default=uuid.uuid4)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    bill_id: Mapped[int] = mapped_column(
        ForeignKey("finance_bills.id", ondelete="CASCADE"), index=True
    )
    transaction_id: Mapped[int | None] = mapped_column(
        ForeignKey("dashboard_transactions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    currency_code: Mapped[str] = mapped_column(String(10), default="USD")
    account_id: Mapped[int] = mapped_column(
        ForeignKey("finance_accounts.id", ondelete="RESTRICT"), index=True
    )
    payment_method_id: Mapped[int | None] = mapped_column(
        ForeignKey("payment_methods.id", ondelete="SET NULL"), nullable=True
    )
    payment_date: Mapped[date] = mapped_column(Date)
    reference_number: Mapped[str] = mapped_column(String(100), default="")
    notes: Mapped[str] = mapped_column(String(2000), default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class FinanceBudget(Base):
    __tablename__ = "finance_budgets"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_finance_budgets_id_user"),
        CheckConstraint("amount > 0", name="ck_finance_budget_amount"),
        CheckConstraint(
            "alert_threshold >= 1 AND alert_threshold <= 100",
            name="ck_finance_budget_threshold",
        ),
        CheckConstraint(
            "period_type IN ('Weekly', 'Monthly', 'Quarterly', 'Yearly', 'Custom')",
            name="ck_finance_budget_period",
        ),
        CheckConstraint(
            "status IN ('Active', 'Expired', 'Archived')",
            name="ck_finance_budget_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    category_id: Mapped[int] = mapped_column(
        ForeignKey("transaction_categories.id", ondelete="RESTRICT"), index=True
    )
    account_id: Mapped[int | None] = mapped_column(
        ForeignKey("finance_accounts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    currency_code: Mapped[str] = mapped_column(String(10), default="USD")
    period_type: Mapped[str] = mapped_column(String(15), default="Monthly")
    start_date: Mapped[date] = mapped_column(Date, index=True)
    end_date: Mapped[date] = mapped_column(Date, index=True)
    alert_threshold: Mapped[int] = mapped_column(Integer, default=80)
    notifications_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    auto_renew: Mapped[bool] = mapped_column(Boolean, default=False)
    renewed_to_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    threshold_alerted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    exceeded_alerted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    description: Mapped[str] = mapped_column(String(2000), default="")
    status: Mapped[str] = mapped_column(String(15), default="Active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class TransactionActivity(Base):
    __tablename__ = "transaction_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    record_type: Mapped[str] = mapped_column(
        String(30), default="transaction", index=True
    )
    record_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    transaction_id: Mapped[int | None] = mapped_column(
        ForeignKey("dashboard_transactions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    display_id: Mapped[int] = mapped_column(Integer, default=0, index=True)
    record_title: Mapped[str] = mapped_column(String(160), default="")
    account_name: Mapped[str] = mapped_column(String(80), default="")
    category_name: Mapped[str] = mapped_column(String(60), default="")
    activity_type: Mapped[str] = mapped_column(String(60), index=True)
    description: Mapped[str] = mapped_column(String(500))
    previous_value: Mapped[str] = mapped_column(String(1000), default="")
    new_value: Mapped[str] = mapped_column(String(1000), default="")
    changed_fields: Mapped[dict] = mapped_column(JSON, default=dict)
    performed_by: Mapped[str] = mapped_column(String(120), default="User")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), index=True
    )


class SavedFinancialReport(Base):
    __tablename__ = "saved_financial_reports"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_saved_fin_reports_id_user"),
        CheckConstraint(
            "preferred_format IN ('PDF', 'Excel', 'CSV')",
            name="ck_saved_fin_report_format",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(140))
    report_type: Mapped[str] = mapped_column(String(60), index=True)
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    account_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    category_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    transaction_type: Mapped[str] = mapped_column(String(20), default="all")
    reporting_currency: Mapped[str] = mapped_column(String(10), default="USD")
    include_charts: Mapped[bool] = mapped_column(Boolean, default=True)
    include_details: Mapped[bool] = mapped_column(Boolean, default=True)
    include_summary: Mapped[bool] = mapped_column(Boolean, default=True)
    preferred_format: Mapped[str] = mapped_column(String(10), default="PDF")
    filters_json: Mapped[dict] = mapped_column(JSON, default=dict)
    snapshot_json: Mapped[dict] = mapped_column(JSON, default=dict)
    generated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class MonthlyBudget(Base):
    __tablename__ = "monthly_budgets"
    __table_args__ = (CheckConstraint("amount >= 0", name="ck_budget_amount"),)

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    month: Mapped[str] = mapped_column(String(7), primary_key=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))


class DashboardWidget(Base):
    __tablename__ = "dashboard_widgets"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    key: Mapped[str] = mapped_column(String(20), primary_key=True)
    visible: Mapped[bool] = mapped_column(Boolean)


class WorkspaceProject(Base):
    __tablename__ = "workspace_projects"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_workspace_projects_id_user"),
        UniqueConstraint(
            "user_id", "name_key", name="uq_workspace_projects_owner_name"
        ),
        CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_workspace_project_priority",
        ),
        CheckConstraint(
            "status IN ('Active', 'On Hold', 'Completed', 'Cancelled')",
            name="ck_workspace_project_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    name_key: Mapped[str] = mapped_column(String(180))
    description: Mapped[str] = mapped_column(String(3000), default="")
    color: Mapped[str] = mapped_column(String(20), default="#ec4899")
    target_date: Mapped[dt_date | None] = mapped_column(Date, nullable=True, index=True)
    priority: Mapped[str] = mapped_column(String(10), default="Medium")
    status: Mapped[str] = mapped_column(String(15), default="Active")
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class CalendarEvent(Base):
    __tablename__ = "calendar_events"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_calendar_events_id_user"),
        CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_calendar_event_priority",
        ),
        CheckConstraint(
            "status IN ('Scheduled', 'In Progress', 'Completed', 'Cancelled')",
            name="ck_calendar_event_status",
        ),
        CheckConstraint(
            "recurrence_type IN ('None', 'Daily', 'Weekly', 'Monthly', 'Yearly', 'Custom')",
            name="ck_calendar_event_recurrence",
        ),
        CheckConstraint("repeat_interval >= 1", name="ck_calendar_event_interval"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(140))
    event_type: Mapped[str] = mapped_column(
        String(40), default="Personal Events", index=True
    )
    description: Mapped[str] = mapped_column(String(5000), default="")
    start_date: Mapped[dt_date] = mapped_column(Date, index=True)
    start_time: Mapped[str] = mapped_column(String(5), default="")
    end_date: Mapped[dt_date] = mapped_column(Date, index=True)
    end_time: Mapped[str] = mapped_column(String(5), default="")
    all_day: Mapped[bool] = mapped_column(Boolean, default=False)
    color: Mapped[str] = mapped_column(String(20), default="#8b5cf6")
    priority: Mapped[str] = mapped_column(String(10), default="Medium")
    status: Mapped[str] = mapped_column(String(15), default="Scheduled", index=True)
    location: Mapped[str] = mapped_column(String(255), default="")
    category_name: Mapped[str] = mapped_column(String(60), default="")
    linked_task_id: Mapped[int | None] = mapped_column(
        ForeignKey("dashboard_tasks.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    linked_project_id: Mapped[int | None] = mapped_column(
        ForeignKey("workspace_projects.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    linked_transaction_id: Mapped[int | None] = mapped_column(
        ForeignKey("dashboard_transactions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    recurrence_type: Mapped[str] = mapped_column(String(15), default="None")
    repeat_interval: Mapped[int] = mapped_column(Integer, default=1)
    repeat_unit: Mapped[str] = mapped_column(String(10), default="days")
    recurrence_end_date: Mapped[dt_date | None] = mapped_column(Date, nullable=True)
    completed_occurrences: Mapped[list] = mapped_column(JSON, default=list)
    reminder_minutes_before: Mapped[int | None] = mapped_column(Integer, nullable=True)
    notes: Mapped[str] = mapped_column(String(5000), default="")
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class ScheduleReminder(Base):
    __tablename__ = "schedule_reminders"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_schedule_reminders_id_user"),
        CheckConstraint(
            "reminder_type IN ('Personal Reminder', 'Task Reminder', 'Project Reminder', 'Bill Reminder', 'Transaction Reminder', 'Budget Reminder', 'Custom Reminder')",
            name="ck_schedule_reminder_type",
        ),
        CheckConstraint(
            "priority IN ('Low', 'Medium', 'High', 'Urgent')",
            name="ck_schedule_reminder_priority",
        ),
        CheckConstraint(
            "frequency IN ('Once', 'Daily', 'Weekly', 'Monthly', 'Yearly', 'Custom')",
            name="ck_schedule_reminder_frequency",
        ),
        CheckConstraint("repeat_interval >= 1", name="ck_schedule_reminder_interval"),
        CheckConstraint(
            "status IN ('Active', 'Paused', 'Snoozed', 'Completed', 'Missed')",
            name="ck_schedule_reminder_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(140))
    reminder_type: Mapped[str] = mapped_column(
        String(30), default="Personal Reminder", index=True
    )
    description: Mapped[str] = mapped_column(String(5000), default="")
    scheduled_date: Mapped[dt_date] = mapped_column(Date, index=True)
    scheduled_time: Mapped[str] = mapped_column(String(5), default="09:00")
    next_trigger_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    snoozed_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    priority: Mapped[str] = mapped_column(String(10), default="Medium")
    linked_record_type: Mapped[str | None] = mapped_column(String(25), nullable=True)
    linked_record_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    linked_event_id: Mapped[int | None] = mapped_column(
        ForeignKey("calendar_events.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    frequency: Mapped[str] = mapped_column(String(15), default="Once")
    repeat_interval: Mapped[int] = mapped_column(Integer, default=1)
    repeat_unit: Mapped[str] = mapped_column(String(10), default="days")
    end_date: Mapped[dt_date | None] = mapped_column(Date, nullable=True)
    notification_method: Mapped[str] = mapped_column(String(30), default="In-App")
    status: Mapped[str] = mapped_column(String(15), default="Active", index=True)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    last_notified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class CalendarNotification(Base):
    __tablename__ = "calendar_notifications"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "dedupe_key", name="uq_calendar_notifications_dedupe"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    dedupe_key: Mapped[str] = mapped_column(String(160))
    notification_type: Mapped[str] = mapped_column(String(40), index=True)
    title: Mapped[str] = mapped_column(String(160))
    message: Mapped[str] = mapped_column(String(600))
    priority: Mapped[str] = mapped_column(String(10), default="Medium")
    reminder_id: Mapped[int | None] = mapped_column(
        ForeignKey("schedule_reminders.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    target_route: Mapped[str | None] = mapped_column(String(200), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    triggered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
