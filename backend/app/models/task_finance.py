from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base


def now():
    return datetime.now(UTC)


class Owned:
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, onupdate=now
    )


class TaskAllocation(Owned, Base):
    __tablename__ = "task_transaction_links"
    __table_args__ = (
        UniqueConstraint("task_id", "transaction_id", name="uq_task_transaction_link"),
        CheckConstraint("amount > 0", name="ck_task_link_amount"),
    )
    task_id: Mapped[int] = mapped_column(
        ForeignKey("dashboard_tasks.id", ondelete="CASCADE"), index=True
    )
    transaction_id: Mapped[int] = mapped_column(
        ForeignKey("dashboard_transactions.id", ondelete="CASCADE"), index=True
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    notes: Mapped[str] = mapped_column(Text, default="")


class TaskBudget(Owned, Base):
    __tablename__ = "task_budgets"
    __table_args__ = (
        UniqueConstraint("task_id", name="uq_task_budget_task"),
        CheckConstraint(
            "amount >= 0 AND hourly_rate >= 0", name="ck_task_budget_values"
        ),
        CheckConstraint("threshold BETWEEN 1 AND 100", name="ck_task_budget_threshold"),
    )
    task_id: Mapped[int] = mapped_column(
        ForeignKey("dashboard_tasks.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    currency_code: Mapped[str] = mapped_column(String(10))
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    threshold: Mapped[int] = mapped_column(default=80)
    notify: Mapped[bool] = mapped_column(Boolean, default=True)
    description: Mapped[str] = mapped_column(Text, default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    track_time: Mapped[bool] = mapped_column(Boolean, default=False)
    hourly_rate: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=0)
    hourly_currency_code: Mapped[str] = mapped_column(String(10))
    labour_adjustment: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=0)
    adjustment_reason: Mapped[str] = mapped_column(Text, default="")
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)


class TaskCost(Owned, Base):
    __tablename__ = "task_costs"
    __table_args__ = (
        CheckConstraint("estimated >= 0 AND actual >= 0", name="ck_task_cost_amounts"),
    )
    task_id: Mapped[int] = mapped_column(
        ForeignKey("dashboard_tasks.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(80))
    cost_type: Mapped[str] = mapped_column(String(30))
    currency_code: Mapped[str] = mapped_column(String(10))
    estimated: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    actual: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    cost_date: Mapped[date] = mapped_column(Date, index=True)
    unpaid: Mapped[bool] = mapped_column(Boolean, default=False)
    allocation_id: Mapped[int | None] = mapped_column(
        ForeignKey("task_transaction_links.id", ondelete="SET NULL"), index=True
    )
    attachment_id: Mapped[int | None] = mapped_column(
        ForeignKey("finance_attachments.id", ondelete="SET NULL")
    )
    description: Mapped[str] = mapped_column(Text, default="")
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)


class TaskFinanceHistory(Owned, Base):
    __tablename__ = "task_finance_history"
    task_id: Mapped[int | None] = mapped_column(
        ForeignKey("dashboard_tasks.id", ondelete="SET NULL"), index=True
    )
    entity: Mapped[str] = mapped_column(String(20))
    record_id: Mapped[int]
    operation: Mapped[str] = mapped_column(String(20))
    previous: Mapped[dict | None] = mapped_column(JSON)
    current: Mapped[dict | None] = mapped_column(JSON)
    reason: Mapped[str] = mapped_column(Text, default="")


class ProjectTask(Owned, Base):
    __tablename__ = "project_tasks"
    __table_args__ = (
        UniqueConstraint("project_id", "task_id", name="uq_project_task"),
    )
    project_id: Mapped[int] = mapped_column(
        ForeignKey("workspace_projects.id", ondelete="CASCADE"), index=True
    )
    task_id: Mapped[int] = mapped_column(
        ForeignKey("dashboard_tasks.id", ondelete="CASCADE"), index=True
    )


class ProjectFinanceSettings(Owned, Base):
    __tablename__ = "project_finance_settings"
    project_id: Mapped[int] = mapped_column(
        ForeignKey("workspace_projects.id", ondelete="CASCADE"), unique=True
    )
    start_date: Mapped[date | None] = mapped_column(Date)
    currency_code: Mapped[str] = mapped_column(String(10))
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
