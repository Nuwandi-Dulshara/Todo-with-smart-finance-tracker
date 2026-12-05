"""Persistent records for the authenticated automation workspace."""

from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base


def utc_now():
    return datetime.now(UTC)


class OwnedRecord:
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )


class AIConversation(OwnedRecord, Base):
    __tablename__ = "ai_conversations"
    name: Mapped[str] = mapped_column(String(120))


class AIMessage(OwnedRecord, Base):
    __tablename__ = "ai_messages"
    conversation_id: Mapped[int] = mapped_column(
        ForeignKey("ai_conversations.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str] = mapped_column(String(12))
    content: Mapped[str] = mapped_column(Text)
    action: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str | None] = mapped_column(String(16), nullable=True)


class ScannedDocument(OwnedRecord, Base):
    __tablename__ = "scanned_documents"
    __table_args__ = (UniqueConstraint("user_id", "digest"),)
    attachment_id: Mapped[int] = mapped_column(ForeignKey("finance_attachments.id"))
    transaction_id: Mapped[int | None] = mapped_column(
        ForeignKey("dashboard_transactions.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(String(180))
    digest: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(20), index=True)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    extracted_text: Mapped[str] = mapped_column(Text, default="")
    error: Mapped[str] = mapped_column(Text, default="")


class SavingsGoal(OwnedRecord, Base):
    __tablename__ = "savings_goals"
    name: Mapped[str] = mapped_column(String(120))
    currency_code: Mapped[str] = mapped_column(String(10))
    target: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    saved: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=0)


class AutomationRule(OwnedRecord, Base):
    __tablename__ = "automation_rules"
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    trigger: Mapped[str] = mapped_column(String(40))
    condition: Mapped[dict] = mapped_column(JSON, default=dict)
    action: Mapped[dict] = mapped_column(JSON)
    frequency: Mapped[str] = mapped_column(String(16))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    last_executed: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)


class AutomationRun(OwnedRecord, Base):
    __tablename__ = "automation_execution_history"
    __table_args__ = (UniqueConstraint("rule_id", "event_key"),)
    rule_id: Mapped[int] = mapped_column(ForeignKey("automation_rules.id"), index=True)
    event_key: Mapped[str] = mapped_column(String(160))
    trigger: Mapped[str] = mapped_column(String(40))
    action: Mapped[dict] = mapped_column(JSON)
    event: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(16), index=True)
    result: Mapped[str] = mapped_column(Text)


class AIRecommendation(OwnedRecord, Base):
    __tablename__ = "ai_recommendations"
    __table_args__ = (UniqueConstraint("user_id", "dedupe_key"),)
    dedupe_key: Mapped[str] = mapped_column(String(160))
    title: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(20), index=True)
    priority: Mapped[str] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(String(16), index=True)
    data: Mapped[dict] = mapped_column(JSON)
    helpful: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
