import unicodedata
from calendar import monthrange
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID, uuid4

import httpx
from fastapi import HTTPException
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import (
    AccountTransfer,
    BillPayment,
    DashboardTask,
    DashboardTransaction,
    ExchangeRateHistory,
    FinanceAccount,
    FinanceAttachment,
    FinanceBill,
    FinanceBudget,
    FinanceCurrency,
    PaymentMethod,
    RecurringTransaction,
    TransactionActivity,
    TransactionCategory,
    User,
)

CENT = Decimal("0.01")
RATE_PREC = Decimal("0.00000001")
ZERO = Decimal("0.00")
ONE_RATE = Decimal("1.00000000")

ALL_FINANCE_ACTIVITY_TYPES = [
    "Transaction Created",
    "Transaction Updated",
    "Transaction Deleted",
    "Transaction Restored",
    "Transaction Permanently Deleted",
    "Transaction Archived",
    "Transaction Unarchived",
    "Transaction Status Changed",
    "Category Changed",
    "Account Changed",
    "Amount Updated",
    "Currency Changed",
    "Receipt Uploaded",
    "Receipt Removed",
    "Transfer Created",
    "Transfer Cancelled",
    "Budget Created",
    "Budget Updated",
    "Budget Deleted",
    "Budget Threshold Reached",
    "Budget Exceeded",
    "Recurring Transaction Created",
    "Recurring Transaction Updated",
    "Recurring Transaction Paused",
    "Recurring Transaction Resumed",
    "Recurring Transaction Generated",
    "Bill Created",
    "Bill Paid",
    "Bill Partially Paid",
    "Bill Rescheduled",
    "Bill Cancelled",
    "Currency Rate Updated",
    "Account Balance Adjusted",
]

STARTER_CATEGORIES: list[tuple[str, str, str, str, str]] = [
    ("Salary", "income", "#10b981", "Briefcase", "Employment salary and wages"),
    ("Freelance", "income", "#06b6d4", "Laptop", "Client projects and consulting"),
    (
        "Investments",
        "income",
        "#8b5cf6",
        "TrendingUp",
        "Dividends, interest, and returns",
    ),
    ("Other Income", "income", "#22c55e", "PlusCircle", "Miscellaneous income"),
    (
        "Food & Dining",
        "expense",
        "#f97316",
        "Utensils",
        "Groceries, restaurants, and coffee",
    ),
    (
        "Housing & Utilities",
        "expense",
        "#ef4444",
        "Home",
        "Rent, electricity, water, internet",
    ),
    ("Transportation", "expense", "#eab308", "Car", "Fuel, transit, and maintenance"),
    ("Software & Tools", "expense", "#6366f1", "Cpu", "Subscriptions and work tools"),
    (
        "Healthcare",
        "expense",
        "#ec4899",
        "HeartPulse",
        "Medical, pharmacy, and wellness",
    ),
    (
        "Other Expense",
        "expense",
        "#64748b",
        "Receipt",
        "General and miscellaneous expenses",
    ),
]


def name_key(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).split()).casefold()


def utc_iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    dt = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    return dt.isoformat()


def q_money(value: Decimal | float | str, precision: int = 2) -> Decimal:
    dec = value if isinstance(value, Decimal) else Decimal(str(value))
    quantum = Decimal(10) ** (-max(0, min(6, precision)))
    return dec.quantize(quantum, rounding=ROUND_HALF_UP)


def q_rate(value: Decimal | float | str) -> Decimal:
    dec = value if isinstance(value, Decimal) else Decimal(str(value))
    return dec.quantize(RATE_PREC, rounding=ROUND_HALF_UP)


def actor_name(db: Session, user_id: int) -> str:
    name = db.scalar(select(User.full_name).where(User.id == user_id))
    return name or "User"


def lock_finance_owner(db: Session, user_id: int) -> None:
    db.scalar(select(User.id).where(User.id == user_id).with_for_update())


def record_finance_activity(
    db: Session,
    *,
    user_id: int,
    activity_type: str,
    description: str,
    record_type: str = "transaction",
    record_id: int | None = None,
    transaction_id: int | None = None,
    display_id: int = 0,
    record_title: str = "",
    account_name: str = "",
    category_name: str = "",
    previous_value: str = "",
    new_value: str = "",
    changed_fields: dict | None = None,
    performed_by: str | None = None,
    when: datetime | None = None,
) -> TransactionActivity:
    performer = performed_by or actor_name(db, user_id)
    entry = TransactionActivity(
        user_id=user_id,
        record_type=record_type,
        record_id=record_id,
        transaction_id=transaction_id,
        display_id=display_id or (record_id or 0),
        record_title=(record_title or "")[:160],
        account_name=(account_name or "")[:80],
        category_name=(category_name or "")[:60],
        activity_type=activity_type[:60],
        description=description[:500],
        previous_value=str(previous_value or "")[:1000],
        new_value=str(new_value or "")[:1000],
        changed_fields=changed_fields or {},
        performed_by=performer[:120],
        created_at=when or datetime.now(UTC),
    )
    db.add(entry)
    return entry


# ---------------------------------------------------------------------------
# Bootstrap & Currency Engine
# ---------------------------------------------------------------------------
def ensure_default_currency(db: Session, user_id: int) -> FinanceCurrency:
    default_curr = db.scalar(
        select(FinanceCurrency).where(
            FinanceCurrency.user_id == user_id,
            FinanceCurrency.is_default.is_(True),
        )
    )
    if default_curr is not None:
        return default_curr

    first_curr = db.scalar(
        select(FinanceCurrency)
        .where(FinanceCurrency.user_id == user_id)
        .order_by(FinanceCurrency.id.asc())
    )
    if first_curr is not None:
        first_curr.is_default = True
        first_curr.exchange_rate = ONE_RATE
        first_curr.status = "Active"
        db.flush()
        return first_curr

    now = datetime.now(UTC)
    usd = FinanceCurrency(
        user_id=user_id,
        code="USD",
        name="US Dollar",
        symbol="$",
        exchange_rate=ONE_RATE,
        decimal_precision=2,
        is_default=True,
        rate_source="System",
        status="Active",
        last_updated_at=now,
        created_at=now,
    )
    db.add(usd)
    db.flush()
    db.add(
        ExchangeRateHistory(
            user_id=user_id,
            currency_id=usd.id,
            currency_code="USD",
            base_currency_code="USD",
            rate=ONE_RATE,
            source="System",
            recorded_at=now,
        )
    )
    db.flush()
    return usd


def ensure_finance_defaults(db: Session, user_id: int) -> FinanceCurrency:
    """Ensure the user has a default currency, starter categories, default Cash account, and Cash payment method."""
    default_curr = ensure_default_currency(db, user_id)
    now = datetime.now(UTC)

    has_cat = db.scalar(
        select(TransactionCategory.id).where(TransactionCategory.user_id == user_id)
    )
    if has_cat is None:
        for cname, ctype, color, icon, desc in STARTER_CATEGORIES:
            db.add(
                TransactionCategory(
                    user_id=user_id,
                    name=cname,
                    name_key=name_key(cname),
                    transaction_type=ctype,
                    description=desc,
                    color=color,
                    icon=icon,
                    status="Active",
                    created_at=now,
                    updated_at=now,
                )
            )
        db.flush()

    has_acc = db.scalar(
        select(FinanceAccount.id).where(FinanceAccount.user_id == user_id)
    )
    if has_acc is None:
        acc = FinanceAccount(
            user_id=user_id,
            name="Cash Wallet",
            name_key=name_key("Cash Wallet"),
            account_type="Cash",
            currency_code=default_curr.code,
            opening_balance=ZERO,
            institution="",
            account_number_masked="",
            color="#10b981",
            is_default=True,
            description="Primary cash wallet",
            status="Active",
            created_at=now,
            updated_at=now,
        )
        db.add(acc)
        db.flush()

        has_pm = db.scalar(
            select(PaymentMethod.id).where(PaymentMethod.user_id == user_id)
        )
        if has_pm is None:
            db.add(
                PaymentMethod(
                    user_id=user_id,
                    name="Cash",
                    name_key=name_key("Cash"),
                    method_type="Cash",
                    linked_account_id=acc.id,
                    description="Direct cash payment",
                    status="Active",
                    created_at=now,
                    updated_at=now,
                )
            )
            db.flush()

    return default_curr


def get_currency_map(db: Session, user_id: int) -> dict[str, FinanceCurrency]:
    ensure_default_currency(db, user_id)
    rows = db.scalars(
        select(FinanceCurrency).where(FinanceCurrency.user_id == user_id)
    ).all()
    return {row.code.upper(): row for row in rows}


def resolve_cross_rate(
    currencies: dict[str, FinanceCurrency],
    from_code: str,
    to_code: str,
) -> Decimal:
    """Return exact Decimal rate R such that 1 unit of from_code = R units of to_code.

    In finance_currencies, 1 unit of currency C = C.exchange_rate units of Default Currency.
    Therefore 1 from_code = (rate_from / rate_to) to_code.
    """
    src = from_code.strip().upper()
    dst = to_code.strip().upper()
    if src == dst:
        return ONE_RATE
    src_curr = currencies.get(src)
    dst_curr = currencies.get(dst)
    if src_curr is None:
        raise HTTPException(
            422,
            f"Exchange rate for currency '{src}' is not configured. Add '{src}' in Currency Management first.",
        )
    if dst_curr is None:
        raise HTTPException(
            422,
            f"Exchange rate for currency '{dst}' is not configured. Add '{dst}' in Currency Management first.",
        )
    if src_curr.exchange_rate <= 0 or dst_curr.exchange_rate <= 0:
        raise HTTPException(422, "Currency exchange rate must be greater than zero.")
    return q_rate(Decimal(src_curr.exchange_rate) / Decimal(dst_curr.exchange_rate))


def convert_amount(
    amount: Decimal,
    from_code: str,
    to_code: str,
    currencies: dict[str, FinanceCurrency],
    explicit_rate: Decimal | None = None,
) -> tuple[Decimal, Decimal]:
    """Convert amount from from_code to to_code. Returns (converted_amount, rate_used)."""
    src = from_code.strip().upper()
    dst = to_code.strip().upper()
    dst_curr = currencies.get(dst)
    precision = dst_curr.decimal_precision if dst_curr is not None else 2
    if src == dst and explicit_rate is None:
        return q_money(amount, precision), ONE_RATE
    rate = (
        q_rate(explicit_rate)
        if explicit_rate is not None
        else resolve_cross_rate(currencies, src, dst)
    )
    return q_money(Decimal(amount) * rate, precision), rate


def tx_amount_in_currency(
    tx: DashboardTransaction,
    target_currency: str,
    currencies: dict[str, FinanceCurrency],
) -> Decimal:
    """Convert a recorded transaction into target_currency while preserving its historical rate."""
    target = target_currency.strip().upper()
    tx_curr = (tx.currency_code or "USD").upper()
    dst_curr = currencies.get(target)
    precision = dst_curr.decimal_precision if dst_curr is not None else 2

    if tx_curr == target:
        return q_money(tx.amount, precision)
    rep_curr = (tx.reporting_currency or "").upper()
    if rep_curr == target and tx.converted_amount is not None:
        return q_money(tx.converted_amount, precision)
    acc_curr = (tx.account_currency_code or "").upper()
    if acc_curr == target and tx.account_amount is not None:
        return q_money(tx.account_amount, precision)

    # Convert via stored reporting_currency snapshot first if available, else direct cross-rate
    if (
        rep_curr
        and tx.converted_amount is not None
        and rep_curr in currencies
        and target in currencies
    ):
        rate = resolve_cross_rate(currencies, rep_curr, target)
        return q_money(Decimal(tx.converted_amount) * rate, precision)
    if tx_curr in currencies and target in currencies:
        rate = resolve_cross_rate(currencies, tx_curr, target)
        return q_money(Decimal(tx.amount) * rate, precision)
    return q_money(tx.amount, precision)


def sync_live_exchange_rates(db: Session, user_id: int) -> dict:
    """Fetch live exchange rates against user's default currency; preserve valid rates on failure."""
    default_curr = ensure_default_currency(db, user_id)
    base_code = default_curr.code.upper()
    others = db.scalars(
        select(FinanceCurrency).where(
            FinanceCurrency.user_id == user_id,
            FinanceCurrency.id != default_curr.id,
            FinanceCurrency.status == "Active",
        )
    ).all()
    if not others:
        return {
            "updated_count": 0,
            "base_currency": base_code,
            "source": "API",
            "updated_codes": [],
            "message": f"Only default currency ({base_code}) is active. Add additional currencies to sync live rates.",
        }

    base_url = settings.EXCHANGE_RATE_API_URL.rstrip("/")
    url = f"{base_url}/{base_code}"
    headers: dict[str, str] = {}
    if settings.EXCHANGE_RATE_API_KEY:
        headers["Authorization"] = f"Bearer {settings.EXCHANGE_RATE_API_KEY}"

    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.get(url, headers=headers)
            resp.raise_for_status()
            payload = resp.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(
            502,
            f"Unable to fetch live exchange rates from provider ({exc.__class__.__name__}). Last valid exchange rates were preserved.",
        ) from exc

    rates_map = payload.get("rates") or payload.get("conversion_rates")
    if not isinstance(rates_map, dict):
        raise HTTPException(
            502,
            "Exchange rate provider returned an unexpected response. Last valid exchange rates were preserved.",
        )

    now = datetime.now(UTC)
    updated_codes: list[str] = []
    for curr in others:
        raw_api_rate = rates_map.get(curr.code.upper())
        if raw_api_rate is None:
            continue
        api_dec = Decimal(str(raw_api_rate))
        if api_dec <= 0:
            continue
        # Provider gives: 1 BASE = api_dec CURR -> therefore 1 CURR = (1 / api_dec) BASE
        new_rate = q_rate(Decimal(1) / api_dec)
        old_rate = q_rate(curr.exchange_rate)
        curr.exchange_rate = new_rate
        curr.rate_source = "API"
        curr.last_updated_at = now
        updated_codes.append(curr.code)
        db.add(
            ExchangeRateHistory(
                user_id=user_id,
                currency_id=curr.id,
                currency_code=curr.code,
                base_currency_code=base_code,
                rate=new_rate,
                source="API",
                recorded_at=now,
            )
        )
        if old_rate != new_rate:
            record_finance_activity(
                db,
                user_id=user_id,
                record_type="currency",
                record_id=curr.id,
                display_id=curr.id,
                record_title=f"{curr.code} ({curr.name})",
                activity_type="Currency Rate Updated",
                description=f"Live exchange rate synced for {curr.code}: 1 {curr.code} = {new_rate} {base_code}.",
                previous_value=str(old_rate),
                new_value=str(new_rate),
                when=now,
            )

    return {
        "updated_count": len(updated_codes),
        "base_currency": base_code,
        "source": "API",
        "updated_codes": updated_codes,
        "message": (
            f"Synced {len(updated_codes)} currency rate(s) against {base_code}."
            if updated_codes
            else f"No matching provider rates found for your configured currencies against {base_code}."
        ),
    }


# ---------------------------------------------------------------------------
# Account Balance Calculation Engine (Exact Decimal, Zero Drift)
# ---------------------------------------------------------------------------
def compute_account_metrics(
    db: Session, user_id: int
) -> dict[int, dict[str, Decimal | int]]:
    """Calculate inflow, outflow, and transaction count per account from completed, non-deleted transactions."""
    rows = db.execute(
        select(
            DashboardTransaction.account_id,
            DashboardTransaction.type,
            DashboardTransaction.status,
            func.coalesce(
                func.sum(
                    func.coalesce(
                        DashboardTransaction.account_amount,
                        DashboardTransaction.amount,
                    )
                ),
                0,
            ),
            func.count(DashboardTransaction.id),
        )
        .where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.bucket != "deleted",
            DashboardTransaction.account_id.is_not(None),
        )
        .group_by(
            DashboardTransaction.account_id,
            DashboardTransaction.type,
            DashboardTransaction.status,
        )
    ).all()

    metrics: dict[int, dict[str, Decimal | int]] = {}
    for acc_id, tx_type, tx_status, total_amt, tx_cnt in rows:
        if acc_id is None:
            continue
        entry = metrics.setdefault(
            int(acc_id),
            {
                "inflow": ZERO,
                "outflow": ZERO,
                "tx_count": 0,
            },
        )
        entry["tx_count"] = int(entry["tx_count"]) + int(tx_cnt)
        if tx_status == "Completed":
            amt = q_money(total_amt)
            if tx_type == "income":
                entry["inflow"] = q_money(Decimal(entry["inflow"]) + amt)
            elif tx_type == "expense":
                entry["outflow"] = q_money(Decimal(entry["outflow"]) + amt)
    return metrics


def serialize_account(
    acc: FinanceAccount,
    metrics: dict[int, dict[str, Decimal | int]],
    currencies: dict[str, FinanceCurrency],
    default_code: str,
    pm_counts: dict[int, int] | None = None,
) -> dict:
    m = metrics.get(acc.id, {"inflow": ZERO, "outflow": ZERO, "tx_count": 0})
    inflow = Decimal(m["inflow"])
    outflow = Decimal(m["outflow"])
    curr_obj = currencies.get(acc.currency_code.upper())
    prec = curr_obj.decimal_precision if curr_obj else 2
    symbol = curr_obj.symbol if curr_obj else "$"
    opening = q_money(acc.opening_balance, prec)
    current_bal = q_money(opening + inflow - outflow, prec)
    if acc.currency_code.upper() == default_code.upper():
        converted_bal = current_bal
    elif acc.currency_code.upper() in currencies and default_code.upper() in currencies:
        rate = resolve_cross_rate(currencies, acc.currency_code, default_code)
        default_prec = currencies[default_code.upper()].decimal_precision
        converted_bal = q_money(current_bal * rate, default_prec)
    else:
        converted_bal = current_bal

    return {
        "id": acc.id,
        "name": acc.name,
        "account_type": acc.account_type,
        "currency_code": acc.currency_code,
        "currency_symbol": symbol,
        "opening_balance": float(opening),
        "current_balance": float(current_bal),
        "converted_balance": float(converted_bal),
        "reporting_currency": default_code,
        "inflow_total": float(inflow),
        "outflow_total": float(outflow),
        "institution": acc.institution or "",
        "account_number_masked": acc.account_number_masked or "",
        "color": acc.color or "#3b82f6",
        "is_default": bool(acc.is_default),
        "description": acc.description or "",
        "status": acc.status,
        "transaction_count": int(m["tx_count"]),
        "payment_method_count": int((pm_counts or {}).get(acc.id, 0)),
        "created_at": utc_iso(acc.created_at) or "",
        "updated_at": utc_iso(acc.updated_at) or "",
    }


# ---------------------------------------------------------------------------
# Category Resolution
# ---------------------------------------------------------------------------
def get_or_create_tx_category(
    db: Session,
    user_id: int,
    tx_type: str,
    category_id: int | None = None,
    category_name: str | None = None,
) -> TransactionCategory:
    if category_id is not None:
        cat = db.scalar(
            select(TransactionCategory).where(
                TransactionCategory.id == category_id,
                TransactionCategory.user_id == user_id,
            )
        )
        if cat is None:
            raise HTTPException(404, "Transaction category not found.")
        if cat.transaction_type != tx_type:
            raise HTTPException(
                422,
                f"Category '{cat.name}' belongs to {cat.transaction_type} transactions, not {tx_type}.",
            )
        return cat

    clean_name = (
        category_name or ("Other Income" if tx_type == "income" else "Other Expense")
    ).strip()[:60]
    if not clean_name:
        raise HTTPException(422, "Transaction category is required.")
    ckey = name_key(clean_name)
    existing = db.scalar(
        select(TransactionCategory).where(
            TransactionCategory.user_id == user_id,
            TransactionCategory.transaction_type == tx_type,
            TransactionCategory.name_key == ckey,
        )
    )
    if existing is not None:
        return existing

    now = datetime.now(UTC)
    created = TransactionCategory(
        user_id=user_id,
        name=clean_name,
        name_key=ckey,
        transaction_type=tx_type,
        description="",
        color="#10b981" if tx_type == "income" else "#ef4444",
        icon="Wallet" if tx_type == "income" else "Receipt",
        status="Active",
        created_at=now,
        updated_at=now,
    )
    db.add(created)
    db.flush()
    return created


def resolve_owned_account(
    db: Session, user_id: int, account_id: int | None, *, require_active: bool = True
) -> FinanceAccount:
    if account_id is not None:
        acc = db.scalar(
            select(FinanceAccount).where(
                FinanceAccount.id == account_id,
                FinanceAccount.user_id == user_id,
            )
        )
        if acc is None:
            raise HTTPException(404, "Financial account not found.")
        if require_active and acc.status != "Active":
            raise HTTPException(
                422,
                f"Account '{acc.name}' is inactive and cannot accept new transactions.",
            )
        return acc

    ensure_finance_defaults(db, user_id)
    default_acc = db.scalar(
        select(FinanceAccount)
        .where(
            FinanceAccount.user_id == user_id,
            FinanceAccount.status == "Active",
        )
        .order_by(FinanceAccount.is_default.desc(), FinanceAccount.id.asc())
    )
    if default_acc is None:
        default_acc = db.scalar(
            select(FinanceAccount)
            .where(FinanceAccount.user_id == user_id)
            .order_by(FinanceAccount.id.asc())
        )
    if default_acc is None:
        raise HTTPException(422, "Create an active financial account first.")
    return default_acc


def resolve_owned_payment_method(
    db: Session, user_id: int, payment_method_id: int | None
) -> PaymentMethod | None:
    if payment_method_id is None:
        return None
    pm = db.scalar(
        select(PaymentMethod).where(
            PaymentMethod.id == payment_method_id,
            PaymentMethod.user_id == user_id,
        )
    )
    if pm is None:
        raise HTTPException(404, "Payment method not found.")
    return pm


def resolve_owned_attachment(
    db: Session, user_id: int, attachment_id: int | None
) -> FinanceAttachment | None:
    if attachment_id is None:
        return None
    att = db.scalar(
        select(FinanceAttachment).where(
            FinanceAttachment.id == attachment_id,
            FinanceAttachment.user_id == user_id,
        )
    )
    if att is None:
        raise HTTPException(404, "Attachment not found.")
    return att


def serialize_attachment(att: FinanceAttachment | None) -> dict | None:
    if att is None:
        return None
    return {
        "id": att.id,
        "original_name": att.original_name,
        "content_type": att.content_type,
        "size_bytes": att.size_bytes,
        "download_url": f"/api/v1/finance/attachments/{att.id}/download",
        "created_at": utc_iso(att.created_at) or "",
    }


# ---------------------------------------------------------------------------
# Budget Evaluation & Alert Tracking
# ---------------------------------------------------------------------------
def advance_budget_period(
    period_type: str, start_date: date, end_date: date
) -> tuple[date, date]:
    next_start = end_date + timedelta(days=1)
    if period_type == "Weekly":
        return next_start, next_start + timedelta(days=6)
    if period_type == "Monthly":
        last_day = monthrange(next_start.year, next_start.month)[1]
        return next_start, date(next_start.year, next_start.month, last_day)
    if period_type == "Quarterly":
        month_idx = next_start.month - 1 + 3
        yr = next_start.year + month_idx // 12
        mo = month_idx % 12 + 1
        last_day = monthrange(yr, mo)[1]
        return next_start, date(yr, mo, min(next_start.day, last_day)) - timedelta(
            days=1
        ) if next_start.day == 1 else date(yr, mo, last_day)
    if period_type == "Yearly":
        try:
            end = date(
                next_start.year + 1, next_start.month, next_start.day
            ) - timedelta(days=1)
        except ValueError:
            end = date(next_start.year + 1, 2, 28)
        return next_start, end
    span = max(1, (end_date - start_date).days + 1)
    return next_start, next_start + timedelta(days=span - 1)


def ensure_no_overlapping_budget(
    db: Session,
    *,
    user_id: int,
    category_id: int,
    account_id: int | None,
    start_date: date,
    end_date: date,
    exclude_budget_id: int | None = None,
) -> None:
    conditions = [
        FinanceBudget.user_id == user_id,
        FinanceBudget.category_id == category_id,
        FinanceBudget.status == "Active",
        FinanceBudget.start_date <= end_date,
        FinanceBudget.end_date >= start_date,
    ]
    if account_id is None:
        conditions.append(FinanceBudget.account_id.is_(None))
    else:
        conditions.append(FinanceBudget.account_id == account_id)
    if exclude_budget_id is not None:
        conditions.append(FinanceBudget.id != exclude_budget_id)

    conflict = db.scalar(select(FinanceBudget.id).where(*conditions))
    if conflict is not None:
        raise HTTPException(
            409,
            "An active budget already exists for this category, account scope, and overlapping date range.",
        )


def evaluate_budgets_for_user(db: Session, user_id: int) -> list[dict]:
    """Auto-renew or expire elapsed budgets, compute exact spent amounts, and log threshold/exceeded alerts."""
    currencies = get_currency_map(db, user_id)
    default_curr = ensure_default_currency(db, user_id)
    today = date.today()
    now = datetime.now(UTC)

    budgets = db.scalars(
        select(FinanceBudget)
        .where(FinanceBudget.user_id == user_id)
        .order_by(FinanceBudget.start_date.desc(), FinanceBudget.id.desc())
    ).all()

    changed = False
    for b in list(budgets):
        if b.status == "Active" and b.end_date < today:
            b.status = "Expired"
            b.updated_at = now
            changed = True
            if b.auto_renew and b.renewed_to_id is None:
                n_start, n_end = advance_budget_period(
                    b.period_type, b.start_date, b.end_date
                )
                renewed = FinanceBudget(
                    user_id=user_id,
                    name=b.name,
                    category_id=b.category_id,
                    account_id=b.account_id,
                    amount=b.amount,
                    currency_code=b.currency_code,
                    period_type=b.period_type,
                    start_date=n_start,
                    end_date=n_end,
                    alert_threshold=b.alert_threshold,
                    notifications_enabled=b.notifications_enabled,
                    auto_renew=b.auto_renew,
                    description=b.description,
                    status="Active",
                    created_at=now,
                    updated_at=now,
                )
                db.add(renewed)
                db.flush()
                b.renewed_to_id = renewed.id
                budgets.insert(0, renewed)

    categories = {
        c.id: c
        for c in db.scalars(
            select(TransactionCategory).where(TransactionCategory.user_id == user_id)
        ).all()
    }
    accounts = {
        a.id: a
        for a in db.scalars(
            select(FinanceAccount).where(FinanceAccount.user_id == user_id)
        ).all()
    }

    # Fetch all completed, non-deleted, non-transfer expenses once for fast exact calculation
    expenses = db.scalars(
        select(DashboardTransaction).where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.type == "expense",
            DashboardTransaction.status == "Completed",
            DashboardTransaction.bucket != "deleted",
            DashboardTransaction.is_transfer.is_(False),
        )
    ).all()

    results: list[dict] = []
    for b in budgets:
        b_curr = b.currency_code.upper()
        curr_obj = currencies.get(b_curr)
        prec = curr_obj.decimal_precision if curr_obj else 2
        symbol = curr_obj.symbol if curr_obj else "$"
        cat = categories.get(b.category_id)
        cat_name = cat.name if cat else "Unknown"
        cat_color = cat.color if cat else "#6366f1"
        acc = accounts.get(b.account_id) if b.account_id else None

        matching = [
            tx
            for tx in expenses
            if (
                tx.category_id == b.category_id
                or name_key(tx.category) == name_key(cat_name)
            )
            and b.start_date <= tx.date <= b.end_date
            and (b.account_id is None or tx.account_id == b.account_id)
        ]

        spent = ZERO
        for tx in matching:
            spent = q_money(spent + tx_amount_in_currency(tx, b_curr, currencies), prec)

        budget_amt = q_money(b.amount, prec)
        remaining = q_money(budget_amt - spent, prec)
        usage_pct = (
            float(
                (spent / budget_amt * Decimal(100)).quantize(
                    CENT, rounding=ROUND_HALF_UP
                )
            )
            if budget_amt > 0
            else 0.0
        )

        if b.status == "Archived":
            health = "Archived"
        elif b.status == "Expired":
            health = "Exceeded" if spent > budget_amt else "Expired"
        elif spent > budget_amt:
            health = "Exceeded"
        elif usage_pct >= b.alert_threshold:
            health = "Near Limit"
        else:
            health = "Healthy"

        if b.notifications_enabled and b.status == "Active":
            if usage_pct >= b.alert_threshold and b.threshold_alerted_at is None:
                b.threshold_alerted_at = now
                changed = True
                record_finance_activity(
                    db,
                    user_id=user_id,
                    record_type="budget",
                    record_id=b.id,
                    display_id=b.id,
                    record_title=b.name,
                    category_name=cat_name,
                    account_name=acc.name if acc else "All Accounts",
                    activity_type="Budget Threshold Reached",
                    description=f"Budget '{b.name}' reached {usage_pct:.1f}% of its {symbol}{budget_amt} limit.",
                    previous_value=f"{b.alert_threshold}% threshold",
                    new_value=f"{usage_pct:.1f}% used ({symbol}{spent})",
                    when=now,
                )
            if spent > budget_amt and b.exceeded_alerted_at is None:
                b.exceeded_alerted_at = now
                changed = True
                record_finance_activity(
                    db,
                    user_id=user_id,
                    record_type="budget",
                    record_id=b.id,
                    display_id=b.id,
                    record_title=b.name,
                    category_name=cat_name,
                    account_name=acc.name if acc else "All Accounts",
                    activity_type="Budget Exceeded",
                    description=f"Budget '{b.name}' exceeded its {symbol}{budget_amt} limit (spent {symbol}{spent}).",
                    previous_value=f"{symbol}{budget_amt}",
                    new_value=f"{symbol}{spent}",
                    when=now,
                )

        def_code = default_curr.code.upper()
        def_prec = default_curr.decimal_precision
        if b_curr == def_code:
            conv_amt = budget_amt
            conv_spent = spent
        elif b_curr in currencies and def_code in currencies:
            rate = resolve_cross_rate(currencies, b_curr, def_code)
            conv_amt = q_money(budget_amt * rate, def_prec)
            conv_spent = q_money(spent * rate, def_prec)
        else:
            conv_amt = budget_amt
            conv_spent = spent

        results.append(
            {
                "id": b.id,
                "name": b.name,
                "category_id": b.category_id,
                "category_name": cat_name,
                "category_color": cat_color,
                "account_id": b.account_id,
                "account_name": acc.name if acc else "All Accounts",
                "amount": float(budget_amt),
                "spent_amount": float(spent),
                "remaining_amount": float(remaining),
                "usage_percent": usage_pct,
                "currency_code": b_curr,
                "currency_symbol": symbol,
                "converted_amount": float(conv_amt),
                "converted_spent": float(conv_spent),
                "reporting_currency": def_code,
                "period_type": b.period_type,
                "start_date": b.start_date.isoformat(),
                "end_date": b.end_date.isoformat(),
                "alert_threshold": b.alert_threshold,
                "notifications_enabled": b.notifications_enabled,
                "auto_renew": b.auto_renew,
                "health_status": health,
                "status": b.status,
                "description": b.description or "",
                "matching_transaction_count": len(matching),
                "created_at": utc_iso(b.created_at) or "",
                "updated_at": utc_iso(b.updated_at) or "",
            }
        )

    if changed:
        db.flush()
    return results


# ---------------------------------------------------------------------------
# Transaction Creation, Mutation, Archiving, Soft/Permanent Deletion
# ---------------------------------------------------------------------------
def build_lookup_maps(db: Session, user_id: int) -> dict:
    currencies = get_currency_map(db, user_id)
    default_curr = ensure_default_currency(db, user_id)
    categories = {
        c.id: c
        for c in db.scalars(
            select(TransactionCategory).where(TransactionCategory.user_id == user_id)
        ).all()
    }
    accounts = {
        a.id: a
        for a in db.scalars(
            select(FinanceAccount).where(FinanceAccount.user_id == user_id)
        ).all()
    }
    payment_methods = {
        p.id: p
        for p in db.scalars(
            select(PaymentMethod).where(PaymentMethod.user_id == user_id)
        ).all()
    }
    attachments = {
        att.id: att
        for att in db.scalars(
            select(FinanceAttachment).where(FinanceAttachment.user_id == user_id)
        ).all()
    }
    tasks = {
        t.id: t.title
        for t in db.scalars(
            select(DashboardTask).where(DashboardTask.user_id == user_id)
        ).all()
    }
    recurring = {
        r.id: r.title
        for r in db.scalars(
            select(RecurringTransaction).where(RecurringTransaction.user_id == user_id)
        ).all()
    }
    bills = {
        b.id: b.name
        for b in db.scalars(
            select(FinanceBill).where(FinanceBill.user_id == user_id)
        ).all()
    }
    return {
        "currencies": currencies,
        "default_currency": default_curr,
        "categories": categories,
        "accounts": accounts,
        "payment_methods": payment_methods,
        "attachments": attachments,
        "tasks": tasks,
        "recurring": recurring,
        "bills": bills,
    }


def serialize_transaction(tx: DashboardTransaction, lookups: dict) -> dict:
    currencies: dict[str, FinanceCurrency] = lookups["currencies"]
    default_curr: FinanceCurrency = lookups["default_currency"]
    cat = lookups["categories"].get(tx.category_id) if tx.category_id else None
    acc = lookups["accounts"].get(tx.account_id) if tx.account_id else None
    pm = (
        lookups["payment_methods"].get(tx.payment_method_id)
        if tx.payment_method_id
        else None
    )
    att = lookups["attachments"].get(tx.attachment_id) if tx.attachment_id else None

    curr_code = (tx.currency_code or default_curr.code).upper()
    curr_obj = currencies.get(curr_code)
    symbol = curr_obj.symbol if curr_obj else "$"
    rep_code = default_curr.code.upper()
    conv_amt = tx_amount_in_currency(tx, rep_code, currencies)
    acc_amt = tx.account_amount if tx.account_amount is not None else tx.amount

    return {
        "id": tx.id,
        "title": tx.title,
        "type": tx.type,
        "category": cat.name if cat else tx.category,
        "category_id": tx.category_id,
        "category_color": cat.color
        if cat
        else ("#10b981" if tx.type == "income" else "#ef4444"),
        "account_id": tx.account_id,
        "account_name": acc.name if acc else "Unassigned",
        "payment_method_id": tx.payment_method_id,
        "payment_method_name": pm.name if pm else "",
        "amount": float(tx.amount),
        "currency_code": curr_code,
        "currency_symbol": symbol,
        "account_currency_code": tx.account_currency_code
        or (acc.currency_code if acc else curr_code),
        "account_amount": float(acc_amt),
        "exchange_rate": float(tx.exchange_rate or ONE_RATE),
        "reporting_currency": rep_code,
        "converted_amount": float(conv_amt),
        "date": tx.date.isoformat(),
        "transaction_time": tx.transaction_time or "",
        "status": tx.status or "Completed",
        "reference_number": tx.reference_number or "",
        "description": tx.description or "",
        "party": tx.party or "",
        "notes": tx.notes or "",
        "attachment": serialize_attachment(att),
        "task_id": tx.task_id,
        "task_title": lookups["tasks"].get(tx.task_id, "") if tx.task_id else "",
        "is_transfer": bool(tx.is_transfer),
        "transfer_id": tx.transfer_id,
        "transfer_direction": tx.transfer_direction,
        "recurring_tx_id": tx.recurring_tx_id,
        "recurring_title": lookups["recurring"].get(tx.recurring_tx_id, "")
        if tx.recurring_tx_id
        else "",
        "bill_id": tx.bill_id,
        "bill_name": lookups["bills"].get(tx.bill_id, "") if tx.bill_id else "",
        "completed_at": utc_iso(tx.completed_at),
        "is_archived": bool(tx.is_archived),
        "archived_at": utc_iso(tx.archived_at),
        "bucket": tx.bucket or "active",
        "previous_status": tx.previous_status,
        "previous_bucket": tx.previous_bucket,
        "deleted_at": utc_iso(tx.deleted_at),
        "created_at": utc_iso(tx.created_at) or "",
        "updated_at": utc_iso(tx.updated_at or tx.created_at) or "",
    }


def create_finance_transaction(
    db: Session,
    user_id: int,
    data: dict,
    *,
    request_key: UUID | None = None,
    performed_by: str | None = None,
) -> DashboardTransaction:
    lock_finance_owner(db, user_id)
    default_curr = ensure_finance_defaults(db, user_id)
    currencies = get_currency_map(db, user_id)

    key = request_key or uuid4()
    existing = db.scalar(
        select(DashboardTransaction).where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.request_id == key,
        )
    )
    if existing is not None:
        return existing

    tx_type = data["type"]
    task_id = data.get("task_id")
    if task_id is not None:
        if tx_type != "expense":
            raise HTTPException(
                422, "Only expense transactions can be linked to a task."
            )
        owned_task = db.scalar(
            select(DashboardTask.id).where(
                DashboardTask.id == task_id,
                DashboardTask.user_id == user_id,
            )
        )
        if owned_task is None:
            raise HTTPException(404, "Linked task not found.")

    cat = get_or_create_tx_category(
        db,
        user_id,
        tx_type,
        category_id=data.get("category_id"),
        category_name=data.get("category"),
    )
    acc = resolve_owned_account(
        db, user_id, data.get("account_id"), require_active=True
    )
    pm = resolve_owned_payment_method(db, user_id, data.get("payment_method_id"))
    att = resolve_owned_attachment(db, user_id, data.get("attachment_id"))

    curr_code = (
        (data.get("currency_code") or acc.currency_code or default_curr.code)
        .strip()
        .upper()
    )
    if curr_code not in currencies:
        raise HTTPException(
            422,
            f"Currency '{curr_code}' is not configured. Add it in Currency Management first.",
        )

    curr_obj = currencies[curr_code]
    amount = q_money(data["amount"], curr_obj.decimal_precision)
    if amount <= 0:
        raise HTTPException(422, "Transaction amount must be greater than zero.")

    # Convert into reporting currency (default_curr)
    converted_amt, rep_rate = convert_amount(
        amount,
        curr_code,
        default_curr.code,
        currencies,
        explicit_rate=data.get("exchange_rate"),
    )
    # Convert into account's own currency so account balance is exact
    acc_amt, _ = convert_amount(
        amount,
        curr_code,
        acc.currency_code,
        currencies,
        explicit_rate=data.get("account_exchange_rate"),
    )

    status = data.get("status") or "Completed"
    now = datetime.now(UTC)
    tx = DashboardTransaction(
        request_id=key,
        user_id=user_id,
        title=data["title"].strip(),
        amount=amount,
        type=tx_type,
        category=cat.name,
        category_id=cat.id,
        account_id=acc.id,
        payment_method_id=pm.id if pm else None,
        currency_code=curr_code,
        account_currency_code=acc.currency_code,
        account_amount=acc_amt,
        exchange_rate=rep_rate,
        reporting_currency=default_curr.code,
        converted_amount=converted_amt,
        date=data["date"],
        transaction_time=data.get("transaction_time") or "",
        status=status,
        reference_number=(data.get("reference_number") or "").strip(),
        description=(data.get("description") or "").strip(),
        party=(data.get("party") or "").strip(),
        notes=(data.get("notes") or "").strip(),
        attachment_id=att.id if att else None,
        task_id=task_id,
        is_transfer=bool(data.get("is_transfer", False)),
        transfer_id=data.get("transfer_id"),
        transfer_direction=data.get("transfer_direction"),
        recurring_tx_id=data.get("recurring_tx_id"),
        occurrence_date=data.get("occurrence_date"),
        bill_id=data.get("bill_id"),
        completed_at=now if status == "Completed" else None,
        is_archived=False,
        bucket="active",
        created_at=now,
        updated_at=now,
    )
    db.add(tx)
    db.flush()

    if not tx.is_transfer:
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transaction",
            record_id=tx.id,
            transaction_id=tx.id,
            display_id=tx.id,
            record_title=tx.title,
            account_name=acc.name,
            category_name=cat.name,
            activity_type="Transaction Created",
            description=f"Created {tx_type} transaction '{tx.title}' ({curr_obj.symbol}{amount} {curr_code}).",
            new_value=f"{curr_obj.symbol}{amount} {curr_code} ({status})",
            changed_fields={
                "status": status,
                "amount": str(amount),
                "currency": curr_code,
            },
            performed_by=performed_by,
            when=now,
        )
        if att is not None:
            record_finance_activity(
                db,
                user_id=user_id,
                record_type="transaction",
                record_id=tx.id,
                transaction_id=tx.id,
                display_id=tx.id,
                record_title=tx.title,
                account_name=acc.name,
                category_name=cat.name,
                activity_type="Receipt Uploaded",
                description=f"Attached receipt '{att.original_name}' to transaction #{tx.id}.",
                new_value=att.original_name,
                performed_by=performed_by,
                when=now,
            )

    if tx.type == "expense" and tx.status == "Completed" and not tx.is_transfer:
        evaluate_budgets_for_user(db, user_id)

    return tx


def owned_transaction(db: Session, user_id: int, tx_id: int) -> DashboardTransaction:
    tx = db.scalar(
        select(DashboardTransaction).where(
            DashboardTransaction.id == tx_id,
            DashboardTransaction.user_id == user_id,
        )
    )
    if tx is None:
        raise HTTPException(404, "Transaction not found.")
    return tx


def update_finance_transaction(
    db: Session,
    user_id: int,
    tx: DashboardTransaction,
    changes: dict,
    *,
    performed_by: str | None = None,
) -> DashboardTransaction:
    if tx.bucket == "deleted":
        raise HTTPException(
            409, "Deleted transactions cannot be edited. Restore it first."
        )
    if tx.is_transfer:
        raise HTTPException(
            409,
            "Internal transfer legs cannot be edited individually. Manage them from Account Transfers.",
        )

    lock_finance_owner(db, user_id)
    default_curr = ensure_finance_defaults(db, user_id)
    currencies = get_currency_map(db, user_id)
    now = datetime.now(UTC)

    old_amount = tx.amount
    old_curr = tx.currency_code
    old_status = tx.status
    old_cat_name = tx.category
    old_acc_id = tx.account_id
    old_att_id = tx.attachment_id
    old_acc = (
        db.scalar(
            select(FinanceAccount).where(
                FinanceAccount.id == old_acc_id, FinanceAccount.user_id == user_id
            )
        )
        if old_acc_id
        else None
    )

    new_type = changes.get("type") or tx.type
    new_task_id = (
        None if changes.get("clear_task") else changes.get("task_id", tx.task_id)
    )
    if new_type == "income" and new_task_id is not None:
        raise HTTPException(422, "Only expense transactions can be linked to a task.")
    if new_task_id is not None and new_task_id != tx.task_id:
        owned_task = db.scalar(
            select(DashboardTask.id).where(
                DashboardTask.id == new_task_id, DashboardTask.user_id == user_id
            )
        )
        if owned_task is None:
            raise HTTPException(404, "Linked task not found.")

    if "category_id" in changes and changes["category_id"] is not None:
        cat = get_or_create_tx_category(
            db, user_id, new_type, category_id=changes["category_id"]
        )
    elif changes.get("category"):
        cat = get_or_create_tx_category(
            db, user_id, new_type, category_name=changes["category"]
        )
    elif new_type != tx.type:
        cat = get_or_create_tx_category(
            db, user_id, new_type, category_name=tx.category
        )
    else:
        cat = (
            db.scalar(
                select(TransactionCategory).where(
                    TransactionCategory.id == tx.category_id,
                    TransactionCategory.user_id == user_id,
                )
            )
            if tx.category_id
            else get_or_create_tx_category(
                db, user_id, new_type, category_name=tx.category
            )
        )

    new_acc_id = changes.get("account_id", tx.account_id)
    acc = resolve_owned_account(
        db,
        user_id,
        new_acc_id,
        require_active=(new_acc_id != tx.account_id),
    )

    if changes.get("clear_payment_method"):
        pm = None
    elif "payment_method_id" in changes and changes["payment_method_id"] is not None:
        pm = resolve_owned_payment_method(db, user_id, changes["payment_method_id"])
    else:
        pm = resolve_owned_payment_method(db, user_id, tx.payment_method_id)

    if changes.get("clear_attachment"):
        att = None
    elif "attachment_id" in changes and changes["attachment_id"] is not None:
        att = resolve_owned_attachment(db, user_id, changes["attachment_id"])
    else:
        att = resolve_owned_attachment(db, user_id, tx.attachment_id)

    new_curr = (
        (changes.get("currency_code") or tx.currency_code or default_curr.code)
        .strip()
        .upper()
    )
    if new_curr not in currencies:
        raise HTTPException(
            422,
            f"Currency '{new_curr}' is not configured. Add it in Currency Management first.",
        )
    curr_obj = currencies[new_curr]
    new_amount = q_money(
        changes["amount"] if changes.get("amount") is not None else tx.amount,
        curr_obj.decimal_precision,
    )

    recalc_rates = (
        new_curr != old_curr
        or new_amount != old_amount
        or acc.id != old_acc_id
        or changes.get("exchange_rate") is not None
        or changes.get("account_exchange_rate") is not None
    )
    if recalc_rates:
        explicit_rep_rate = changes.get("exchange_rate")
        if (
            explicit_rep_rate is None
            and new_curr == old_curr
            and tx.reporting_currency == default_curr.code
        ):
            explicit_rep_rate = tx.exchange_rate
        converted_amt, rep_rate = convert_amount(
            new_amount,
            new_curr,
            default_curr.code,
            currencies,
            explicit_rate=explicit_rep_rate,
        )
        acc_amt, _ = convert_amount(
            new_amount,
            new_curr,
            acc.currency_code,
            currencies,
            explicit_rate=changes.get("account_exchange_rate"),
        )
        tx.exchange_rate = rep_rate
        tx.reporting_currency = default_curr.code
        tx.converted_amount = converted_amt
        tx.account_currency_code = acc.currency_code
        tx.account_amount = acc_amt

    diffs: dict[str, dict[str, str]] = {}
    if changes.get("title") is not None and changes["title"].strip() != tx.title:
        diffs["title"] = {"previous": tx.title, "new": changes["title"].strip()}
        tx.title = changes["title"].strip()

    tx.type = new_type
    tx.category_id = cat.id
    tx.category = cat.name
    tx.account_id = acc.id
    tx.payment_method_id = pm.id if pm else None
    tx.currency_code = new_curr
    tx.amount = new_amount
    tx.task_id = new_task_id
    tx.attachment_id = att.id if att else None

    for field in (
        "date",
        "transaction_time",
        "reference_number",
        "description",
        "party",
        "notes",
    ):
        if field in changes and changes[field] is not None:
            old_v = getattr(tx, field)
            new_v = changes[field]
            if old_v != new_v:
                diffs[field] = {"previous": str(old_v), "new": str(new_v)}
                setattr(tx, field, new_v)

    new_status = changes.get("status") or tx.status
    if new_status != old_status:
        tx.status = new_status
        tx.completed_at = now if new_status == "Completed" else None

    tx.updated_at = now
    db.flush()

    # Granular audit trail entries (Section 11.2)
    if old_amount != new_amount:
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transaction",
            record_id=tx.id,
            transaction_id=tx.id,
            display_id=tx.id,
            record_title=tx.title,
            account_name=acc.name,
            category_name=cat.name,
            activity_type="Amount Updated",
            description=f"Amount changed from {old_amount} {old_curr} to {new_amount} {new_curr}.",
            previous_value=f"{old_amount} {old_curr}",
            new_value=f"{new_amount} {new_curr}",
            performed_by=performed_by,
            when=now,
        )
    if old_curr != new_curr:
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transaction",
            record_id=tx.id,
            transaction_id=tx.id,
            display_id=tx.id,
            record_title=tx.title,
            account_name=acc.name,
            category_name=cat.name,
            activity_type="Currency Changed",
            description=f"Currency changed from {old_curr} to {new_curr}.",
            previous_value=old_curr,
            new_value=new_curr,
            performed_by=performed_by,
            when=now,
        )
    if old_cat_name != cat.name:
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transaction",
            record_id=tx.id,
            transaction_id=tx.id,
            display_id=tx.id,
            record_title=tx.title,
            account_name=acc.name,
            category_name=cat.name,
            activity_type="Category Changed",
            description=f"Category changed from '{old_cat_name}' to '{cat.name}'.",
            previous_value=old_cat_name,
            new_value=cat.name,
            performed_by=performed_by,
            when=now,
        )
    if old_acc_id != acc.id:
        old_acc_label = old_acc.name if old_acc else "Unassigned"
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transaction",
            record_id=tx.id,
            transaction_id=tx.id,
            display_id=tx.id,
            record_title=tx.title,
            account_name=acc.name,
            category_name=cat.name,
            activity_type="Account Changed",
            description=f"Account changed from '{old_acc_label}' to '{acc.name}'.",
            previous_value=old_acc_label,
            new_value=acc.name,
            performed_by=performed_by,
            when=now,
        )
    if old_status != tx.status:
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transaction",
            record_id=tx.id,
            transaction_id=tx.id,
            display_id=tx.id,
            record_title=tx.title,
            account_name=acc.name,
            category_name=cat.name,
            activity_type="Transaction Status Changed",
            description=f"Status changed from {old_status} to {tx.status}.",
            previous_value=old_status,
            new_value=tx.status,
            performed_by=performed_by,
            when=now,
        )
    if old_att_id != tx.attachment_id:
        if tx.attachment_id is not None and att is not None:
            record_finance_activity(
                db,
                user_id=user_id,
                record_type="transaction",
                record_id=tx.id,
                transaction_id=tx.id,
                display_id=tx.id,
                record_title=tx.title,
                account_name=acc.name,
                category_name=cat.name,
                activity_type="Receipt Uploaded",
                description=f"Uploaded receipt '{att.original_name}'.",
                new_value=att.original_name,
                performed_by=performed_by,
                when=now,
            )
        elif old_att_id is not None and tx.attachment_id is None:
            record_finance_activity(
                db,
                user_id=user_id,
                record_type="transaction",
                record_id=tx.id,
                transaction_id=tx.id,
                display_id=tx.id,
                record_title=tx.title,
                account_name=acc.name,
                category_name=cat.name,
                activity_type="Receipt Removed",
                description=f"Removed receipt from transaction #{tx.id}.",
                previous_value=f"Attachment #{old_att_id}",
                performed_by=performed_by,
                when=now,
            )
    if diffs:
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transaction",
            record_id=tx.id,
            transaction_id=tx.id,
            display_id=tx.id,
            record_title=tx.title,
            account_name=acc.name,
            category_name=cat.name,
            activity_type="Transaction Updated",
            description=f"Updated transaction '{tx.title}'.",
            previous_value=", ".join(f"{k}: {v['previous']}" for k, v in diffs.items()),
            new_value=", ".join(f"{k}: {v['new']}" for k, v in diffs.items()),
            changed_fields=diffs,
            performed_by=performed_by,
            when=now,
        )

    # Sync linked bill if status changed to Cancelled or amount updated
    if tx.bill_id:
        recompute_bill_paid_state(db, user_id, tx.bill_id)

    evaluate_budgets_for_user(db, user_id)
    return tx


def archive_transaction(
    db: Session,
    user_id: int,
    tx: DashboardTransaction,
    *,
    performed_by: str | None = None,
) -> DashboardTransaction:
    if tx.bucket == "deleted":
        raise HTTPException(409, "Cannot archive a deleted transaction.")
    if tx.status != "Completed":
        raise HTTPException(
            422,
            "Only Completed transactions can be archived to Achieved Transactions.",
        )
    if tx.bucket == "archived":
        return tx
    now = datetime.now(UTC)
    tx.bucket = "archived"
    tx.is_archived = True
    tx.archived_at = now
    tx.updated_at = now
    db.flush()
    record_finance_activity(
        db,
        user_id=user_id,
        record_type="transaction",
        record_id=tx.id,
        transaction_id=tx.id,
        display_id=tx.id,
        record_title=tx.title,
        category_name=tx.category,
        activity_type="Transaction Archived",
        description=f"Transaction '{tx.title}' moved to Achieved Transactions.",
        previous_value="Active",
        new_value="Achieved / Archived",
        performed_by=performed_by,
        when=now,
    )
    return tx


def unarchive_transaction(
    db: Session,
    user_id: int,
    tx: DashboardTransaction,
    *,
    performed_by: str | None = None,
) -> DashboardTransaction:
    if tx.bucket != "archived":
        raise HTTPException(409, "Transaction is not archived.")
    now = datetime.now(UTC)
    tx.bucket = "active"
    tx.is_archived = False
    tx.archived_at = None
    tx.updated_at = now
    db.flush()
    record_finance_activity(
        db,
        user_id=user_id,
        record_type="transaction",
        record_id=tx.id,
        transaction_id=tx.id,
        display_id=tx.id,
        record_title=tx.title,
        category_name=tx.category,
        activity_type="Transaction Unarchived",
        description=f"Transaction '{tx.title}' unarchived back to active lists.",
        previous_value="Archived",
        new_value="Active",
        performed_by=performed_by,
        when=now,
    )
    return tx


def soft_delete_transaction(
    db: Session,
    user_id: int,
    tx: DashboardTransaction,
    *,
    performed_by: str | None = None,
) -> DashboardTransaction:
    if tx.bucket == "deleted":
        return tx
    now = datetime.now(UTC)

    # Atomic handling of linked transfer legs!
    if tx.transfer_id is not None:
        legs = db.scalars(
            select(DashboardTransaction).where(
                DashboardTransaction.user_id == user_id,
                DashboardTransaction.transfer_id == tx.transfer_id,
            )
        ).all()
        transfer = db.scalar(
            select(AccountTransfer).where(
                AccountTransfer.id == tx.transfer_id,
                AccountTransfer.user_id == user_id,
            )
        )
        if transfer is not None:
            transfer.bucket = "deleted"
            transfer.updated_at = now
        for leg in legs:
            if leg.bucket != "deleted":
                leg.previous_status = leg.status
                leg.previous_bucket = "archived" if leg.is_archived else "active"
                leg.bucket = "deleted"
                leg.deleted_at = now
                leg.updated_at = now
        db.flush()
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transfer",
            record_id=tx.transfer_id,
            transaction_id=tx.id,
            display_id=tx.transfer_id,
            record_title=tx.title,
            category_name="Transfer",
            activity_type="Transaction Deleted",
            description=f"Soft-deleted linked account transfer #{tx.transfer_id} and reversed both account legs.",
            previous_value=tx.previous_status or "Completed",
            new_value="Deleted",
            performed_by=performed_by,
            when=now,
        )
        return tx

    tx.previous_status = tx.status
    tx.previous_bucket = (
        "archived" if tx.is_archived or tx.bucket == "archived" else "active"
    )
    tx.bucket = "deleted"
    tx.deleted_at = now
    tx.updated_at = now
    db.flush()

    if tx.bill_id:
        recompute_bill_paid_state(db, user_id, tx.bill_id)

    record_finance_activity(
        db,
        user_id=user_id,
        record_type="transaction",
        record_id=tx.id,
        transaction_id=tx.id,
        display_id=tx.id,
        record_title=tx.title,
        category_name=tx.category,
        activity_type="Transaction Deleted",
        description=f"Soft-deleted transaction '{tx.title}' and reversed its balance impact.",
        previous_value=tx.previous_status or "Completed",
        new_value="Deleted",
        performed_by=performed_by,
        when=now,
    )
    evaluate_budgets_for_user(db, user_id)
    return tx


def restore_transaction(
    db: Session,
    user_id: int,
    tx: DashboardTransaction,
    *,
    performed_by: str | None = None,
) -> DashboardTransaction:
    if tx.bucket != "deleted":
        raise HTTPException(409, "Transaction is not in Deleted Transactions.")
    now = datetime.now(UTC)

    # Validate target account(s) exist
    if tx.transfer_id is not None:
        legs = db.scalars(
            select(DashboardTransaction).where(
                DashboardTransaction.user_id == user_id,
                DashboardTransaction.transfer_id == tx.transfer_id,
            )
        ).all()
        for leg in legs:
            if leg.account_id:
                acc = db.scalar(
                    select(FinanceAccount).where(
                        FinanceAccount.id == leg.account_id,
                        FinanceAccount.user_id == user_id,
                    )
                )
                if acc is None:
                    raise HTTPException(
                        422,
                        "Cannot restore transfer because one of its accounts no longer exists.",
                    )
        transfer = db.scalar(
            select(AccountTransfer).where(
                AccountTransfer.id == tx.transfer_id,
                AccountTransfer.user_id == user_id,
            )
        )
        if transfer is not None:
            transfer.bucket = "active"
            transfer.updated_at = now
        for leg in legs:
            target_b = (
                leg.previous_bucket
                if leg.previous_bucket in {"active", "archived"}
                else "active"
            )
            leg.bucket = target_b
            leg.is_archived = target_b == "archived"
            leg.status = leg.previous_status or leg.status
            leg.deleted_at = None
            leg.previous_bucket = None
            leg.previous_status = None
            leg.updated_at = now
        db.flush()
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transfer",
            record_id=tx.transfer_id,
            transaction_id=tx.id,
            display_id=tx.transfer_id,
            record_title=tx.title,
            category_name="Transfer",
            activity_type="Transaction Restored",
            description=f"Restored linked account transfer #{tx.transfer_id} and reapplied both account legs.",
            previous_value="Deleted",
            new_value=tx.status,
            performed_by=performed_by,
            when=now,
        )
        return tx

    if tx.account_id is not None:
        acc = db.scalar(
            select(FinanceAccount).where(
                FinanceAccount.id == tx.account_id, FinanceAccount.user_id == user_id
            )
        )
        if acc is None:
            raise HTTPException(
                422,
                "Cannot restore transaction because its target account no longer exists.",
            )

    target_bucket = (
        tx.previous_bucket if tx.previous_bucket in {"active", "archived"} else "active"
    )
    tx.bucket = target_bucket
    tx.is_archived = target_bucket == "archived"
    tx.status = tx.previous_status or tx.status
    tx.deleted_at = None
    tx.previous_bucket = None
    tx.previous_status = None
    tx.updated_at = now
    db.flush()

    if tx.bill_id:
        recompute_bill_paid_state(db, user_id, tx.bill_id)

    record_finance_activity(
        db,
        user_id=user_id,
        record_type="transaction",
        record_id=tx.id,
        transaction_id=tx.id,
        display_id=tx.id,
        record_title=tx.title,
        category_name=tx.category,
        activity_type="Transaction Restored",
        description=f"Restored transaction '{tx.title}' from Deleted Transactions.",
        previous_value="Deleted",
        new_value=tx.status,
        performed_by=performed_by,
        when=now,
    )
    evaluate_budgets_for_user(db, user_id)
    return tx


def permanently_delete_transaction(
    db: Session,
    user_id: int,
    tx: DashboardTransaction,
    *,
    performed_by: str | None = None,
) -> int:
    if tx.bucket != "deleted":
        raise HTTPException(
            409,
            "Move the transaction to Deleted Transactions before permanently deleting it.",
        )
    now = datetime.now(UTC)
    old_id = tx.id
    cat_name = tx.category

    if tx.transfer_id is not None:
        tid = tx.transfer_id
        legs = db.scalars(
            select(DashboardTransaction).where(
                DashboardTransaction.user_id == user_id,
                DashboardTransaction.transfer_id == tid,
            )
        ).all()
        leg_ids = [leg.id for leg in legs]
        db.execute(
            update(TransactionActivity)
            .where(
                TransactionActivity.user_id == user_id,
                or_(
                    TransactionActivity.transaction_id.in_(leg_ids),
                    (TransactionActivity.record_type == "transfer")
                    & (TransactionActivity.record_id == tid),
                ),
            )
            .values(
                transaction_id=None,
                record_id=None,
                record_title=f"Deleted Transfer #{tid}",
                description=f"Historical activity on permanently deleted Transfer #{tid}.",
                previous_value="",
                new_value="",
                changed_fields={},
            )
        )
        for leg in legs:
            db.delete(leg)
        transfer = db.scalar(
            select(AccountTransfer).where(
                AccountTransfer.id == tid, AccountTransfer.user_id == user_id
            )
        )
        if transfer is not None:
            db.delete(transfer)
        db.flush()
        record_finance_activity(
            db,
            user_id=user_id,
            record_type="transfer",
            record_id=None,
            transaction_id=None,
            display_id=tid,
            record_title=f"Deleted Transfer #{tid}",
            category_name="Transfer",
            activity_type="Transaction Permanently Deleted",
            description=f"Transfer #{tid} was permanently deleted.",
            previous_value="Soft Deleted",
            new_value="Permanently Deleted",
            performed_by=performed_by,
            when=now,
        )
        return old_id

    # Scrub sensitive notes/descriptions from retained audit history
    db.execute(
        update(TransactionActivity)
        .where(
            TransactionActivity.user_id == user_id,
            or_(
                TransactionActivity.transaction_id == old_id,
                (TransactionActivity.record_type == "transaction")
                & (TransactionActivity.record_id == old_id),
            ),
        )
        .values(
            transaction_id=None,
            record_id=None,
            record_title=f"Deleted Transaction #{old_id}",
            description=f"Historical activity on permanently deleted Transaction #{old_id}.",
            previous_value="",
            new_value="",
            changed_fields={},
        )
    )
    db.delete(tx)
    db.flush()

    record_finance_activity(
        db,
        user_id=user_id,
        record_type="transaction",
        record_id=None,
        transaction_id=None,
        display_id=old_id,
        record_title=f"Deleted Transaction #{old_id}",
        category_name=cat_name,
        activity_type="Transaction Permanently Deleted",
        description=f"Transaction #{old_id} was permanently deleted.",
        previous_value="Soft Deleted",
        new_value="Permanently Deleted",
        performed_by=performed_by,
        when=now,
    )
    return old_id


# ---------------------------------------------------------------------------
# Account Transfers
# ---------------------------------------------------------------------------
def create_account_transfer(
    db: Session,
    user_id: int,
    payload: dict,
    *,
    performed_by: str | None = None,
) -> AccountTransfer:
    lock_finance_owner(db, user_id)
    default_curr = ensure_finance_defaults(db, user_id)
    currencies = get_currency_map(db, user_id)
    now = datetime.now(UTC)

    from_acc = resolve_owned_account(
        db, user_id, payload["from_account_id"], require_active=True
    )
    to_acc = resolve_owned_account(
        db, user_id, payload["to_account_id"], require_active=True
    )
    if from_acc.id == to_acc.id:
        raise HTTPException(422, "Source and destination accounts must be different.")

    from_curr = from_acc.currency_code.upper()
    to_curr = to_acc.currency_code.upper()
    from_prec = (
        currencies[from_curr].decimal_precision if from_curr in currencies else 2
    )
    amount = q_money(payload["amount"], from_prec)
    fee = q_money(payload.get("fee_amount") or ZERO, from_prec)

    converted_amt, rate_used = convert_amount(
        amount,
        from_curr,
        to_curr,
        currencies,
        explicit_rate=payload.get("exchange_rate"),
    )

    transfer = AccountTransfer(
        user_id=user_id,
        from_account_id=from_acc.id,
        to_account_id=to_acc.id,
        amount=amount,
        from_currency=from_curr,
        to_currency=to_curr,
        exchange_rate=rate_used,
        converted_amount=converted_amt,
        fee_amount=fee,
        transfer_date=payload["transfer_date"],
        reference_number=(payload.get("reference_number") or "").strip(),
        description=(payload.get("description") or "").strip(),
        status="Completed",
        bucket="active",
        created_at=now,
        updated_at=now,
    )
    db.add(transfer)
    db.flush()

    out_cat = get_or_create_tx_category(
        db, user_id, "expense", category_name="Account Transfer"
    )
    in_cat = get_or_create_tx_category(
        db, user_id, "income", category_name="Account Transfer"
    )

    rep_out, rep_rate_out = convert_amount(
        amount, from_curr, default_curr.code, currencies
    )
    rep_in, rep_rate_in = convert_amount(
        converted_amt, to_curr, default_curr.code, currencies
    )

    out_tx = DashboardTransaction(
        request_id=uuid4(),
        user_id=user_id,
        title=f"Transfer to {to_acc.name}",
        amount=amount,
        type="expense",
        category=out_cat.name,
        category_id=out_cat.id,
        account_id=from_acc.id,
        currency_code=from_curr,
        account_currency_code=from_curr,
        account_amount=amount,
        exchange_rate=rep_rate_out,
        reporting_currency=default_curr.code,
        converted_amount=rep_out,
        date=payload["transfer_date"],
        status="Completed",
        reference_number=transfer.reference_number,
        description=transfer.description,
        party=to_acc.name,
        is_transfer=True,
        transfer_id=transfer.id,
        transfer_direction="out",
        completed_at=now,
        bucket="active",
        created_at=now,
        updated_at=now,
    )
    in_tx = DashboardTransaction(
        request_id=uuid4(),
        user_id=user_id,
        title=f"Transfer from {from_acc.name}",
        amount=converted_amt,
        type="income",
        category=in_cat.name,
        category_id=in_cat.id,
        account_id=to_acc.id,
        currency_code=to_curr,
        account_currency_code=to_curr,
        account_amount=converted_amt,
        exchange_rate=rep_rate_in,
        reporting_currency=default_curr.code,
        converted_amount=rep_in,
        date=payload["transfer_date"],
        status="Completed",
        reference_number=transfer.reference_number,
        description=transfer.description,
        party=from_acc.name,
        is_transfer=True,
        transfer_id=transfer.id,
        transfer_direction="in",
        completed_at=now,
        bucket="active",
        created_at=now,
        updated_at=now,
    )
    db.add(out_tx)
    db.add(in_tx)
    db.flush()
    transfer.outflow_tx_id = out_tx.id
    transfer.inflow_tx_id = in_tx.id

    if fee > 0:
        fee_cat = get_or_create_tx_category(
            db, user_id, "expense", category_name="Transfer Fee"
        )
        rep_fee, rep_rate_fee = convert_amount(
            fee, from_curr, default_curr.code, currencies
        )
        fee_tx = DashboardTransaction(
            request_id=uuid4(),
            user_id=user_id,
            title=f"Transfer Fee ({from_acc.name} → {to_acc.name})",
            amount=fee,
            type="expense",
            category=fee_cat.name,
            category_id=fee_cat.id,
            account_id=from_acc.id,
            currency_code=from_curr,
            account_currency_code=from_curr,
            account_amount=fee,
            exchange_rate=rep_rate_fee,
            reporting_currency=default_curr.code,
            converted_amount=rep_fee,
            date=payload["transfer_date"],
            status="Completed",
            reference_number=transfer.reference_number,
            description=f"Fee for transfer #{transfer.id}",
            party=from_acc.institution or from_acc.name,
            is_transfer=False,
            transfer_id=transfer.id,
            transfer_direction="fee",
            completed_at=now,
            bucket="active",
            created_at=now,
            updated_at=now,
        )
        db.add(fee_tx)
        db.flush()
        transfer.fee_tx_id = fee_tx.id

    record_finance_activity(
        db,
        user_id=user_id,
        record_type="transfer",
        record_id=transfer.id,
        transaction_id=out_tx.id,
        display_id=transfer.id,
        record_title=f"{from_acc.name} → {to_acc.name}",
        account_name=f"{from_acc.name} → {to_acc.name}",
        category_name="Transfer",
        activity_type="Transfer Created",
        description=f"Transferred {amount} {from_curr} from '{from_acc.name}' to '{to_acc.name}' ({converted_amt} {to_curr}).",
        new_value=f"{amount} {from_curr} → {converted_amt} {to_curr}",
        performed_by=performed_by,
        when=now,
    )
    return transfer


# ---------------------------------------------------------------------------
# Bills & Partial/Full Payment Sync
# ---------------------------------------------------------------------------
def recompute_bill_paid_state(
    db: Session, user_id: int, bill_id: int
) -> FinanceBill | None:
    bill = db.scalar(
        select(FinanceBill).where(
            FinanceBill.id == bill_id, FinanceBill.user_id == user_id
        )
    )
    if bill is None or bill.status == "Cancelled":
        return bill

    currencies = get_currency_map(db, user_id)
    b_curr = bill.currency_code.upper()
    prec = currencies[b_curr].decimal_precision if b_curr in currencies else 2

    linked_txs = db.scalars(
        select(DashboardTransaction).where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.bill_id == bill.id,
            DashboardTransaction.bucket != "deleted",
            DashboardTransaction.status == "Completed",
        )
    ).all()
    paid_sum = ZERO
    for tx in linked_txs:
        paid_sum = q_money(
            paid_sum + tx_amount_in_currency(tx, b_curr, currencies), prec
        )

    bill.paid_amount = paid_sum
    if paid_sum >= bill.amount:
        bill.status = "Paid"
        if bill.paid_at is None:
            bill.paid_at = datetime.now(UTC)
    elif paid_sum > ZERO:
        bill.status = "Partially Paid"
        bill.paid_at = None
    else:
        bill.status = "Unpaid"
        bill.paid_at = None
    bill.updated_at = datetime.now(UTC)
    db.flush()
    return bill


def next_bill_due_date(due_date: date, freq: str | None) -> date:
    if freq == "Weekly":
        return due_date + timedelta(days=7)
    if freq == "Quarterly":
        month_idx = due_date.month - 1 + 3
        yr = due_date.year + month_idx // 12
        mo = month_idx % 12 + 1
        return date(yr, mo, min(due_date.day, monthrange(yr, mo)[1]))
    if freq == "Yearly":
        try:
            return date(due_date.year + 1, due_date.month, due_date.day)
        except ValueError:
            return date(due_date.year + 1, 2, 28)
    month_idx = due_date.month - 1 + 1
    yr = due_date.year + month_idx // 12
    mo = month_idx % 12 + 1
    return date(yr, mo, min(due_date.day, monthrange(yr, mo)[1]))


def pay_finance_bill(
    db: Session,
    user_id: int,
    bill: FinanceBill,
    payload: dict,
    *,
    request_key: UUID | None = None,
    performed_by: str | None = None,
) -> FinanceBill:
    if bill.bucket == "deleted":
        raise HTTPException(404, "Bill not found.")
    if bill.status == "Cancelled":
        raise HTTPException(409, "Cancelled bills cannot be paid.")
    if bill.status == "Paid":
        raise HTTPException(409, "This bill is already fully paid.")

    lock_finance_owner(db, user_id)
    key = request_key or uuid4()
    existing_pay = db.scalar(
        select(BillPayment).where(
            BillPayment.user_id == user_id, BillPayment.request_id == key
        )
    )
    if existing_pay is not None:
        return bill

    currencies = get_currency_map(db, user_id)
    b_curr = bill.currency_code.upper()
    prec = currencies[b_curr].decimal_precision if b_curr in currencies else 2
    remaining = q_money(Decimal(bill.amount) - Decimal(bill.paid_amount), prec)
    pay_amt = q_money(payload["amount"], prec)

    if pay_amt <= ZERO:
        raise HTTPException(422, "Payment amount must be greater than zero.")
    if pay_amt > remaining:
        raise HTTPException(
            422,
            f"Payment amount ({pay_amt} {b_curr}) cannot exceed the remaining bill balance ({remaining} {b_curr}).",
        )

    now = datetime.now(UTC)
    tx = create_finance_transaction(
        db,
        user_id,
        {
            "title": f"Bill Payment: {bill.name}",
            "type": "expense",
            "category_id": bill.category_id,
            "category": bill.category,
            "account_id": payload["account_id"],
            "payment_method_id": payload.get("payment_method_id")
            or bill.payment_method_id,
            "amount": pay_amt,
            "currency_code": b_curr,
            "date": payload["payment_date"],
            "status": "Completed",
            "reference_number": payload.get("reference_number")
            or bill.reference_number,
            "description": payload.get("notes")
            or f"Payment toward bill #{bill.id} ({bill.name})",
            "party": bill.payee,
            "attachment_id": bill.attachment_id,
            "bill_id": bill.id,
        },
        performed_by=performed_by,
    )

    payment = BillPayment(
        request_id=key,
        user_id=user_id,
        bill_id=bill.id,
        transaction_id=tx.id,
        amount=pay_amt,
        currency_code=b_curr,
        account_id=payload["account_id"],
        payment_method_id=payload.get("payment_method_id") or bill.payment_method_id,
        payment_date=payload["payment_date"],
        reference_number=(payload.get("reference_number") or "").strip(),
        notes=(payload.get("notes") or "").strip(),
        created_at=now,
    )
    db.add(payment)
    db.flush()

    recompute_bill_paid_state(db, user_id, bill.id)

    acc = db.get(FinanceAccount, payload["account_id"])
    act_type = "Bill Paid" if bill.status == "Paid" else "Bill Partially Paid"
    record_finance_activity(
        db,
        user_id=user_id,
        record_type="bill",
        record_id=bill.id,
        transaction_id=tx.id,
        display_id=bill.id,
        record_title=bill.name,
        account_name=acc.name if acc else "",
        category_name=bill.category,
        activity_type=act_type,
        description=f"{act_type}: Paid {pay_amt} {b_curr} toward '{bill.name}' (Expense #{tx.id}).",
        previous_value=f"Remaining: {remaining} {b_curr}",
        new_value=f"Status: {bill.status} (Paid: {bill.paid_amount} {b_curr})",
        performed_by=performed_by,
        when=now,
    )

    # Auto-generate next recurring bill cycle once fully paid
    if bill.status == "Paid" and bill.is_recurring and not bill.next_bill_created:
        next_due = next_bill_due_date(bill.due_date, bill.recurrence_frequency)
        next_rem = next_due - timedelta(days=bill.reminder_days_before or 0)
        next_bill = FinanceBill(
            user_id=user_id,
            name=bill.name,
            category_id=bill.category_id,
            category=bill.category,
            payee=bill.payee,
            amount=bill.amount,
            paid_amount=ZERO,
            currency_code=bill.currency_code,
            expected_account_id=bill.expected_account_id,
            payment_method_id=bill.payment_method_id,
            issue_date=today if (today := date.today()) <= next_due else None,
            due_date=next_due,
            priority=bill.priority,
            reference_number="",
            is_recurring=True,
            recurrence_frequency=bill.recurrence_frequency,
            next_bill_created=False,
            reminder_days_before=bill.reminder_days_before,
            reminder_date=next_rem,
            description=bill.description,
            status="Unpaid",
            bucket="active",
            created_at=now,
            updated_at=now,
        )
        db.add(next_bill)
        bill.next_bill_created = True
        db.flush()

    return bill


def serialize_bill(
    bill: FinanceBill,
    lookups: dict,
    payments_by_bill: dict[int, list[BillPayment]],
) -> dict:
    currencies: dict[str, FinanceCurrency] = lookups["currencies"]
    default_curr: FinanceCurrency = lookups["default_currency"]
    b_curr = bill.currency_code.upper()
    curr_obj = currencies.get(b_curr)
    prec = curr_obj.decimal_precision if curr_obj else 2
    symbol = curr_obj.symbol if curr_obj else "$"

    amt = q_money(bill.amount, prec)
    paid = q_money(bill.paid_amount, prec)
    rem = q_money(max(ZERO, amt - paid), prec)

    def_code = default_curr.code.upper()
    if b_curr == def_code:
        conv_rem = rem
    elif b_curr in currencies and def_code in currencies:
        rate = resolve_cross_rate(currencies, b_curr, def_code)
        conv_rem = q_money(rem * rate, default_curr.decimal_precision)
    else:
        conv_rem = rem

    today = date.today()
    days_until = (bill.due_date - today).days
    if bill.status in {"Paid", "Cancelled"}:
        display_status = bill.status
    elif days_until < 0:
        display_status = "Overdue"
    elif days_until == 0:
        display_status = "Due Today"
    else:
        display_status = bill.status

    exp_acc = (
        lookups["accounts"].get(bill.expected_account_id)
        if bill.expected_account_id
        else None
    )
    pm = (
        lookups["payment_methods"].get(bill.payment_method_id)
        if bill.payment_method_id
        else None
    )
    att = lookups["attachments"].get(bill.attachment_id) if bill.attachment_id else None

    pay_items = []
    for p in payments_by_bill.get(bill.id, []):
        p_acc = lookups["accounts"].get(p.account_id)
        p_pm = (
            lookups["payment_methods"].get(p.payment_method_id)
            if p.payment_method_id
            else None
        )
        pay_items.append(
            {
                "id": p.id,
                "bill_id": p.bill_id,
                "transaction_id": p.transaction_id,
                "amount": float(p.amount),
                "currency_code": p.currency_code,
                "account_id": p.account_id,
                "account_name": p_acc.name if p_acc else "",
                "payment_method_id": p.payment_method_id,
                "payment_method_name": p_pm.name if p_pm else "",
                "payment_date": p.payment_date.isoformat(),
                "reference_number": p.reference_number or "",
                "notes": p.notes or "",
                "created_at": utc_iso(p.created_at) or "",
            }
        )

    return {
        "id": bill.id,
        "name": bill.name,
        "category_id": bill.category_id,
        "category": bill.category,
        "payee": bill.payee or "",
        "amount": float(amt),
        "paid_amount": float(paid),
        "remaining_balance": float(rem),
        "currency_code": b_curr,
        "currency_symbol": symbol,
        "converted_remaining": float(conv_rem),
        "reporting_currency": def_code,
        "expected_account_id": bill.expected_account_id,
        "expected_account_name": exp_acc.name if exp_acc else "",
        "payment_method_id": bill.payment_method_id,
        "payment_method_name": pm.name if pm else "",
        "issue_date": bill.issue_date.isoformat() if bill.issue_date else None,
        "due_date": bill.due_date.isoformat(),
        "days_until_due": days_until,
        "priority": bill.priority,
        "reference_number": bill.reference_number or "",
        "is_recurring": bool(bill.is_recurring),
        "recurrence_frequency": bill.recurrence_frequency,
        "reminder_days_before": bill.reminder_days_before,
        "reminder_date": bill.reminder_date.isoformat() if bill.reminder_date else None,
        "attachment": serialize_attachment(att),
        "description": bill.description or "",
        "status": bill.status,
        "display_status": display_status,
        "paid_at": utc_iso(bill.paid_at),
        "payments": pay_items,
        "created_at": utc_iso(bill.created_at) or "",
        "updated_at": utc_iso(bill.updated_at) or "",
    }
