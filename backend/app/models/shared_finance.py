from datetime import UTC, datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base


class PersonalFinanceRecord(Base):
    __tablename__ = "personal_finance_records"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "kind", "request_key", name="uq_personal_finance_create"
        ),
    )

    request_key: Mapped[str | None] = mapped_column(String(36))
    create_request: Mapped[dict] = mapped_column(JSON)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(16))
    details: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class PersonalFinanceEntry(Base):
    __tablename__ = "personal_finance_entries"
    __table_args__ = (
        UniqueConstraint(
            "record_id", "request_key", name="uq_personal_finance_request"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    record_id: Mapped[int] = mapped_column(
        ForeignKey("personal_finance_records.id", ondelete="CASCADE"), index=True
    )
    transfer_id: Mapped[int | None] = mapped_column(
        ForeignKey("account_transfers.id"), unique=True
    )
    request_key: Mapped[str] = mapped_column(String(36))
    kind: Mapped[str] = mapped_column(String(16))
    details: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class ExpenseGroupAccess(Base):
    __tablename__ = "expense_group_access"
    __table_args__ = (
        UniqueConstraint("record_id", "user_id", name="uq_expense_group_access_user"),
        UniqueConstraint(
            "record_id", "member_name", name="uq_expense_group_access_member"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    record_id: Mapped[int] = mapped_column(
        ForeignKey("personal_finance_records.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    member_name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(16))
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    accepted: Mapped[bool] = mapped_column(default=False)


class PersonalFinanceLedgerLink(Base):
    __tablename__ = "personal_finance_ledger_links"

    transaction_id: Mapped[int] = mapped_column(
        ForeignKey("dashboard_transactions.id", ondelete="CASCADE"), primary_key=True
    )
    record_id: Mapped[int] = mapped_column(
        ForeignKey("personal_finance_records.id", ondelete="CASCADE"), index=True
    )
