from collections import defaultdict
from datetime import date

from sqlalchemy import select

from app.models.shared_finance import PersonalFinanceEntry, PersonalFinanceRecord


def financial_summaries(db, user_id, as_of: date, *, kind=None):
    iso_date = as_of.isoformat()
    month = iso_date[:7]
    query = select(PersonalFinanceRecord).where(
        PersonalFinanceRecord.user_id == user_id,
        PersonalFinanceRecord.kind.in_(("savings", "loans", "groups")),
    )
    if kind:
        query = query.where(PersonalFinanceRecord.kind == kind)
    records = list(db.scalars(query))
    if not records:
        return []
    by_record = defaultdict(list)
    for entry in db.scalars(
        select(PersonalFinanceEntry).where(
            PersonalFinanceEntry.record_id.in_([record.id for record in records])
        )
    ):
        by_record[entry.record_id].append(entry)

    totals = {}
    for record in records:
        data = record.details
        if data["status"] in {"Deleted", "Cancelled"}:
            continue
        key = (record.kind, data["currency"], data["precision"])
        summary = totals.setdefault(
            key,
            {
                "kind": key[0],
                "currency": key[1],
                "precision": key[2],
                "records": 0,
                "active": 0,
                "completed": 0,
                "total": 0,
                "target": 0,
                "remaining": 0,
                "month_activity": 0,
                "receivables": 0,
                "liabilities": 0,
                "lent": 0,
                "borrowed": 0,
                "overdue": 0,
            },
        )
        summary["records"] += 1
        summary["active"] += int(data["status"] in {"Active", "Partially Paid"})
        summary["completed"] += int(data["status"] in {"Completed", "Settled"})
        entries = by_record[record.id]
        kinds = {
            "savings": {"contributions", "withdrawals"},
            "loans": {"repayment"},
            "groups": {"expense"},
        }
        movements = [
            entry.details for entry in entries if entry.kind in kinds[record.kind]
        ]
        activity = sum(entry["amount"] for entry in movements)
        summary["month_activity"] += sum(
            entry["amount"]
            for entry in movements
            if entry["request"]["date"].startswith(month)
        )
        if record.kind == "savings":
            summary["total"] += activity
            summary["target"] += data["target"]
            summary["remaining"] += max(0, data["target"] - activity)
        elif record.kind == "loans":
            summary["total"] += activity
            outstanding = data["principal"] + data["interest"] - activity
            if data["direction"] == "Lending":
                summary["lent"] += data["principal"]
                summary["receivables"] += outstanding
            else:
                summary["borrowed"] += data["principal"]
                summary["liabilities"] += outstanding
            if data["due_date"] < iso_date:
                summary["overdue"] += outstanding
        else:
            summary["total"] += activity
    return sorted(totals.values(), key=lambda row: (row["kind"], row["currency"]))


def money_text(row, key):
    amount = row[key]
    precision = row["precision"]
    major, minor = divmod(abs(amount), 10**precision)
    number = f"{major}.{minor:0{precision}d}" if precision else str(major)
    sign = "-" if amount < 0 else ""
    return f"{row['currency']} {sign}{number}"


def financial_trends(db, user_id, kind):
    entry_kinds = {
        "savings": ("contributions", "withdrawals"),
        "loans": ("repayment",),
        "groups": ("expense",),
    }
    rows = db.execute(
        select(PersonalFinanceRecord.details, PersonalFinanceEntry.details)
        .join(
            PersonalFinanceEntry,
            PersonalFinanceEntry.record_id == PersonalFinanceRecord.id,
        )
        .where(
            PersonalFinanceRecord.user_id == user_id,
            PersonalFinanceRecord.kind == kind,
            PersonalFinanceEntry.kind.in_(entry_kinds[kind]),
        )
    )
    totals = defaultdict(int)
    for record, entry in rows:
        if record["status"] not in {"Deleted", "Cancelled"}:
            currency = record["currency"]
            precision = record["precision"]
            month = entry["request"]["date"][:7]
            totals[currency, precision, month] += entry["amount"]
    return [
        {"currency": currency, "precision": precision, "month": month, "amount": amount}
        for (currency, precision, month), amount in sorted(totals.items())
    ]
