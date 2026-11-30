from calendar import monthrange
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    DashboardTransaction,
    FinanceAccount,
    RecurringTransaction,
    TransactionCategory,
)
from app.services.finance.ledger import (
    convert_amount,
    ensure_default_currency,
    evaluate_budgets_for_user,
    get_currency_map,
    q_money,
    record_finance_activity,
    resolve_cross_rate,
    utc_iso,
)

WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
MAX_CATCHUP_OCCURRENCES = 120


def _resolve_tz(tz_name: str | None) -> ZoneInfo:
    if not tz_name:
        return ZoneInfo("UTC")
    try:
        return ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        return ZoneInfo("UTC")


def _today_in_tz(tz_name: str | None) -> date:
    return datetime.now(_resolve_tz(tz_name)).date()


def _add_months(base: date, months: int, preferred_day: int | None = None) -> date:
    total_months = (base.year * 12 + (base.month - 1)) + months
    year = total_months // 12
    month = (total_months % 12) + 1
    max_day = monthrange(year, month)[1]
    target_day = preferred_day if preferred_day is not None else base.day
    return date(year, month, min(target_day, max_day))


def _add_years(base: date, years: int, preferred_day: int | None = None) -> date:
    year = base.year + years
    max_day = monthrange(year, base.month)[1]
    target_day = preferred_day if preferred_day is not None else base.day
    return date(year, base.month, min(target_day, max_day))


def first_occurrence_on_or_after(
    start_date: date,
    frequency: str,
    days_of_week: list[int] | None,
    day_of_month: int | None,
) -> date:
    if frequency == "Weekly" and days_of_week:
        valid_days = sorted({d for d in days_of_week if 0 <= d <= 6})
        for offset in range(7):
            cand = start_date + timedelta(days=offset)
            if cand.weekday() in valid_days:
                return cand
    if frequency in {"Monthly", "Quarterly"} and day_of_month:
        max_day = monthrange(start_date.year, start_date.month)[1]
        cand = date(start_date.year, start_date.month, min(day_of_month, max_day))
        if cand >= start_date:
            return cand
        return _add_months(start_date, 1, day_of_month)
    return start_date


def step_next_occurrence(
    current: date,
    *,
    frequency: str,
    repeat_interval: int,
    repeat_unit: str,
    days_of_week: list[int] | None,
    day_of_month: int | None,
) -> date:
    interval = max(1, repeat_interval)
    if frequency == "Daily":
        return current + timedelta(days=interval)
    if frequency == "Weekly":
        valid_days = sorted({d for d in (days_of_week or []) if 0 <= d <= 6})
        if valid_days:
            for d in valid_days:
                if d > current.weekday():
                    return current + timedelta(days=(d - current.weekday()))
            days_to_monday = 7 - current.weekday()
            next_week_start = current + timedelta(
                days=days_to_monday + (interval - 1) * 7
            )
            return next_week_start + timedelta(days=valid_days[0])
        return current + timedelta(weeks=interval)
    if frequency == "Monthly":
        return _add_months(current, interval, day_of_month or current.day)
    if frequency == "Quarterly":
        return _add_months(current, 3 * interval, day_of_month or current.day)
    if frequency == "Yearly":
        return _add_years(current, interval, day_of_month or current.day)

    # Custom
    if repeat_unit == "days":
        return current + timedelta(days=interval)
    if repeat_unit == "weeks":
        return current + timedelta(weeks=interval)
    if repeat_unit == "years":
        return _add_years(current, interval, day_of_month)
    return _add_months(current, interval, day_of_month)


def within_end_limits(
    rule: RecurringTransaction, candidate_date: date, generated_count: int
) -> bool:
    if rule.end_type == "on_date" and rule.end_date and candidate_date > rule.end_date:
        return False
    return not (
        rule.end_type == "after_count"
        and rule.max_occurrences
        and generated_count >= rule.max_occurrences
    )


def build_schedule_summary(rule: RecurringTransaction) -> str:
    if rule.frequency == "Daily":
        base = (
            "Every day"
            if rule.repeat_interval == 1
            else f"Every {rule.repeat_interval} days"
        )
    elif rule.frequency == "Weekly":
        days = [WEEKDAY_NAMES[d] for d in (rule.days_of_week or []) if 0 <= d <= 6]
        prefix = (
            "Weekly"
            if rule.repeat_interval == 1
            else f"Every {rule.repeat_interval} weeks"
        )
        base = f"{prefix} on {', '.join(days)}" if days else prefix
    elif rule.frequency == "Monthly":
        prefix = (
            "Monthly"
            if rule.repeat_interval == 1
            else f"Every {rule.repeat_interval} months"
        )
        base = f"{prefix} (day {rule.day_of_month})" if rule.day_of_month else prefix
    elif rule.frequency == "Quarterly":
        base = (
            "Every quarter"
            if rule.repeat_interval == 1
            else f"Every {rule.repeat_interval} quarters"
        )
    elif rule.frequency == "Yearly":
        base = (
            "Yearly"
            if rule.repeat_interval == 1
            else f"Every {rule.repeat_interval} years"
        )
    else:
        base = f"Every {rule.repeat_interval} {rule.repeat_unit}"

    if rule.end_type == "on_date" and rule.end_date:
        return f"{base} until {rule.end_date.isoformat()}"
    if rule.end_type == "after_count" and rule.max_occurrences:
        return (
            f"{base} ({rule.occurrences_generated}/{rule.max_occurrences} occurrences)"
        )
    return base


def preview_upcoming_dates(rule: RecurringTransaction, count: int = 5) -> list[str]:
    if rule.status in {"Completed", "Stopped"} or rule.next_occurrence_date is None:
        return []
    dates: list[str] = []
    curr = rule.next_occurrence_date
    sim_count = rule.occurrences_generated
    for _ in range(count):
        if not within_end_limits(rule, curr, sim_count):
            break
        dates.append(curr.isoformat())
        sim_count += 1
        curr = step_next_occurrence(
            curr,
            frequency=rule.frequency,
            repeat_interval=rule.repeat_interval,
            repeat_unit=rule.repeat_unit,
            days_of_week=rule.days_of_week,
            day_of_month=rule.day_of_month,
        )
    return dates


def _spawn_occurrence(
    db: Session,
    rule: RecurringTransaction,
    occ_date: date,
    *,
    performed_by: str = "System Scheduler",
) -> DashboardTransaction | None:
    existing = db.scalar(
        select(DashboardTransaction).where(
            DashboardTransaction.recurring_tx_id == rule.id,
            DashboardTransaction.occurrence_date == occ_date,
        )
    )
    if existing is not None:
        return None

    acc = (
        db.scalar(
            select(FinanceAccount).where(
                FinanceAccount.id == rule.account_id,
                FinanceAccount.user_id == rule.user_id,
            )
        )
        if rule.account_id
        else None
    )
    if acc is None:
        acc = db.scalar(
            select(FinanceAccount)
            .where(
                FinanceAccount.user_id == rule.user_id,
                FinanceAccount.status == "Active",
            )
            .order_by(FinanceAccount.is_default.desc(), FinanceAccount.id.asc())
        )
    if acc is None:
        return None

    default_curr = ensure_default_currency(db, rule.user_id)
    currencies = get_currency_map(db, rule.user_id)
    curr_code = (rule.currency_code or default_curr.code).upper()
    curr_obj = currencies.get(curr_code)
    prec = curr_obj.decimal_precision if curr_obj else 2
    amt = q_money(rule.amount, prec)

    conv_amt, rep_rate = (
        convert_amount(amt, curr_code, default_curr.code, currencies)
        if curr_code in currencies
        else (amt, Decimal("1.00000000"))
    )
    acc_amt, _ = (
        convert_amount(amt, curr_code, acc.currency_code, currencies)
        if curr_code in currencies and acc.currency_code.upper() in currencies
        else (amt, Decimal("1.00000000"))
    )

    cat = (
        db.scalar(
            select(TransactionCategory).where(
                TransactionCategory.id == rule.category_id,
                TransactionCategory.user_id == rule.user_id,
            )
        )
        if rule.category_id
        else None
    )
    status = "Completed" if rule.auto_complete else "Pending"
    now = datetime.now(UTC)

    tx = DashboardTransaction(
        request_id=uuid4(),
        user_id=rule.user_id,
        title=rule.title,
        amount=amt,
        type=rule.type,
        category=cat.name if cat else rule.category,
        category_id=cat.id if cat else rule.category_id,
        account_id=acc.id,
        payment_method_id=rule.payment_method_id,
        currency_code=curr_code,
        account_currency_code=acc.currency_code,
        account_amount=acc_amt,
        exchange_rate=rep_rate,
        reporting_currency=default_curr.code,
        converted_amount=conv_amt,
        date=occ_date,
        status=status,
        description=rule.description or "",
        party=rule.party or "",
        recurring_tx_id=rule.id,
        occurrence_date=occ_date,
        completed_at=now if status == "Completed" else None,
        bucket="active",
        created_at=now,
        updated_at=now,
    )
    try:
        with db.begin_nested():
            db.add(tx)
            db.flush()
    except IntegrityError:
        return None

    record_finance_activity(
        db,
        user_id=rule.user_id,
        record_type="recurring",
        record_id=rule.id,
        transaction_id=tx.id,
        display_id=tx.id,
        record_title=tx.title,
        account_name=acc.name,
        category_name=tx.category,
        activity_type="Recurring Transaction Generated",
        description=f"Generated {status.lower()} {rule.type} transaction #{tx.id} from recurring schedule '{rule.title}' for {occ_date.isoformat()}.",
        new_value=f"Transaction #{tx.id} ({amt} {curr_code}, {status})",
        performed_by=performed_by,
        when=now,
    )
    if status == "Completed" and rule.type == "expense":
        evaluate_budgets_for_user(db, rule.user_id)
    return tx


def process_due_recurring_transactions(db: Session, user_id: int | None = None) -> int:
    conditions = [
        RecurringTransaction.status == "Active",
        RecurringTransaction.next_occurrence_date.is_not(None),
    ]
    if user_id is not None:
        conditions.append(RecurringTransaction.user_id == user_id)

    rules = db.scalars(select(RecurringTransaction).where(*conditions)).all()
    created_total = 0
    now = datetime.now(UTC)

    for rule in rules:
        today = _today_in_tz(rule.timezone)
        loops = 0
        while (
            rule.status == "Active"
            and rule.next_occurrence_date is not None
            and rule.next_occurrence_date <= today
            and loops < MAX_CATCHUP_OCCURRENCES
        ):
            loops += 1
            occ_date = rule.next_occurrence_date
            if not within_end_limits(rule, occ_date, rule.occurrences_generated):
                rule.status = "Completed"
                rule.next_occurrence_date = None
                rule.updated_at = now
                break

            spawned = _spawn_occurrence(db, rule, occ_date)
            if spawned is not None:
                created_total += 1
                rule.occurrences_generated += 1
                rule.last_generated_date = occ_date

            nxt = step_next_occurrence(
                occ_date,
                frequency=rule.frequency,
                repeat_interval=rule.repeat_interval,
                repeat_unit=rule.repeat_unit,
                days_of_week=rule.days_of_week,
                day_of_month=rule.day_of_month,
            )
            if not within_end_limits(rule, nxt, rule.occurrences_generated):
                rule.status = "Completed"
                rule.next_occurrence_date = None
            else:
                rule.next_occurrence_date = nxt
            rule.updated_at = now

    if rules:
        db.commit()
    return created_total


def generate_recurring_tx_now(
    db: Session,
    user_id: int,
    rule: RecurringTransaction,
    *,
    performed_by: str,
) -> DashboardTransaction:
    if rule.status in {"Completed", "Stopped"} or rule.next_occurrence_date is None:
        raise HTTPException(
            409,
            "This recurring schedule has ended and has no next occurrence to generate.",
        )
    occ_date = rule.next_occurrence_date
    if not within_end_limits(rule, occ_date, rule.occurrences_generated):
        rule.status = "Completed"
        rule.next_occurrence_date = None
        db.commit()
        raise HTTPException(
            409, "This recurring schedule has already reached its end limit."
        )

    tx = _spawn_occurrence(db, rule, occ_date, performed_by=performed_by)
    if tx is None:
        raise HTTPException(
            409, f"An occurrence for {occ_date.isoformat()} has already been generated."
        )

    now = datetime.now(UTC)
    rule.occurrences_generated += 1
    rule.last_generated_date = occ_date
    nxt = step_next_occurrence(
        occ_date,
        frequency=rule.frequency,
        repeat_interval=rule.repeat_interval,
        repeat_unit=rule.repeat_unit,
        days_of_week=rule.days_of_week,
        day_of_month=rule.day_of_month,
    )
    if not within_end_limits(rule, nxt, rule.occurrences_generated):
        rule.status = "Completed"
        rule.next_occurrence_date = None
    else:
        rule.next_occurrence_date = nxt
    rule.updated_at = now
    db.commit()
    db.refresh(tx)
    return tx


def serialize_recurring_transaction(rule: RecurringTransaction, lookups: dict) -> dict:
    currencies = lookups["currencies"]
    default_curr = lookups["default_currency"]
    curr_code = (rule.currency_code or default_curr.code).upper()
    curr_obj = currencies.get(curr_code)
    prec = curr_obj.decimal_precision if curr_obj else 2
    symbol = curr_obj.symbol if curr_obj else "$"
    amt = q_money(rule.amount, prec)

    def_code = default_curr.code.upper()
    if curr_code == def_code:
        conv_amt = amt
    elif curr_code in currencies and def_code in currencies:
        rate = resolve_cross_rate(currencies, curr_code, def_code)
        conv_amt = q_money(amt * rate, default_curr.decimal_precision)
    else:
        conv_amt = amt

    acc = lookups["accounts"].get(rule.account_id) if rule.account_id else None
    pm = (
        lookups["payment_methods"].get(rule.payment_method_id)
        if rule.payment_method_id
        else None
    )
    cat = lookups["categories"].get(rule.category_id) if rule.category_id else None

    return {
        "id": rule.id,
        "title": rule.title,
        "type": rule.type,
        "category_id": rule.category_id,
        "category": cat.name if cat else rule.category,
        "account_id": rule.account_id,
        "account_name": acc.name if acc else "Unassigned",
        "payment_method_id": rule.payment_method_id,
        "payment_method_name": pm.name if pm else "",
        "amount": float(amt),
        "currency_code": curr_code,
        "currency_symbol": symbol,
        "converted_amount": float(conv_amt),
        "reporting_currency": def_code,
        "party": rule.party or "",
        "start_date": rule.start_date.isoformat(),
        "frequency": rule.frequency,
        "schedule_summary": build_schedule_summary(rule),
        "repeat_interval": rule.repeat_interval,
        "repeat_unit": rule.repeat_unit,
        "days_of_week": list(rule.days_of_week or []),
        "day_of_month": rule.day_of_month,
        "end_type": rule.end_type,
        "end_date": rule.end_date.isoformat() if rule.end_date else None,
        "max_occurrences": rule.max_occurrences,
        "occurrences_generated": rule.occurrences_generated,
        "next_occurrence_date": rule.next_occurrence_date.isoformat()
        if rule.next_occurrence_date
        else None,
        "last_generated_date": rule.last_generated_date.isoformat()
        if rule.last_generated_date
        else None,
        "auto_complete": bool(rule.auto_complete),
        "reminder_days_before": rule.reminder_days_before,
        "description": rule.description or "",
        "timezone": rule.timezone or "UTC",
        "status": rule.status,
        "upcoming_dates": preview_upcoming_dates(rule, 6),
        "created_at": utc_iso(rule.created_at) or "",
        "updated_at": utc_iso(rule.updated_at) or "",
    }
