import uuid
from datetime import UTC, date, datetime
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
    occurrence_date: Mapped[date | None] = mapped_column(Date, nullable=True)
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


class DashboardTransaction(Base):
    __tablename__ = "dashboard_transactions"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "request_id", name="uq_dashboard_transactions_request"
        ),
        ForeignKeyConstraint(
            ["task_id", "user_id"],
            ["dashboard_tasks.id", "dashboard_tasks.user_id"],
            name="fk_transaction_owned_task",
        ),
        CheckConstraint("amount > 0", name="ck_transaction_amount"),
        CheckConstraint("type IN ('income', 'expense')", name="ck_transaction_type"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[uuid.UUID] = mapped_column(Uuid, default=uuid.uuid4)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(120))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    type: Mapped[str] = mapped_column(String(7))
    category: Mapped[str] = mapped_column(String(60))
    date: Mapped[date] = mapped_column(Date)
    task_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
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
