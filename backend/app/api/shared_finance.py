import csv
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from hashlib import sha256
from io import StringIO
from secrets import token_urlsafe
from typing import Annotated, Literal
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.auth import get_current_user
from app.db.database import get_db
from app.models import CalendarNotification, FinanceAccount, FinanceCurrency, User
from app.models.ai_workspace import ScannedDocument
from app.models.shared_finance import (
    ExpenseGroupAccess,
    PersonalFinanceEntry,
    PersonalFinanceLedgerLink,
    PersonalFinanceRecord,
)
from app.services.finance.ledger import (
    compute_account_metrics,
    create_account_transfer,
    create_finance_transaction,
    ensure_default_currency,
    ensure_finance_defaults,
    lock_finance_owner,
    resolve_owned_account,
    resolve_owned_attachment,
)
from app.services.finance.recurrence import step_next_occurrence
from app.services.personal_finance_summary import financial_summaries, financial_trends
from app.services.shared_finance import (
    group_balances,
    interest,
    invalid,
    minor_units,
    simplify,
    split_amount,
)

router = APIRouter(prefix="/api/v1/personal-finance", tags=["personal-finance"])
Database = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]
Kind = Literal["savings", "loans", "groups"]
Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]
Amount = Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=6)]
Positive = Annotated[Decimal, Field(gt=0, max_digits=14, decimal_places=6)]
SplitMethod = Literal["equal", "exact", "percentage", "shares"]


class RecordInput(BaseModel):
    request_key: UUID | None = None
    name: Name
    currency: str = Field(pattern=r"^[A-Z]{3,10}$")
    notes: str = Field(default="", max_length=2000)


class SavingsInput(RecordInput):
    category: Name
    target: Positive
    initial_savings: Amount = Decimal(0)
    account_id: int | None = Field(default=None, gt=0)
    destination_account_id: int | None = Field(default=None, gt=0)
    target_date: date
    priority: Literal["Low", "Medium", "High"] = "Medium"


class LoanInput(RecordInput):
    attachment_id: int | None = Field(default=None, gt=0)
    contact_id: int | None = Field(default=None, gt=0)
    direction: Literal["Lending", "Borrowing"]
    principal: Positive
    account_id: int | None = Field(default=None, gt=0)
    start_date: date
    due_date: date
    installments: int = Field(default=1, ge=1, le=120)
    installment_days: int = Field(default=30, ge=1, le=365)
    interest_type: Literal["none", "fixed", "simple"] = "none"
    interest_value: Amount = Decimal(0)
    email: str = Field(default="", max_length=254)
    phone: str = Field(default="", max_length=40)


class GroupInput(RecordInput):
    contact_ids: list[int] = Field(default_factory=list, max_length=60)
    category: Name
    members: list[Name] = Field(min_length=2, max_length=60)
    owner_member_name: Name | None = None


class Movement(BaseModel):
    request_key: UUID
    amount: Positive
    date: date
    notes: str = Field(default="", max_length=2000)


class RepaymentInput(Movement):
    principal_portion: Amount | None = None
    interest_portion: Amount | None = None
    attachment_id: int | None = Field(default=None, gt=0)
    reference: str = Field(default="", max_length=120)


class ExpenseInput(Movement):
    title: Name
    category: Name = "Shared Expense"
    account_id: int | None = Field(default=None, gt=0)
    task_id: int | None = Field(default=None, gt=0)
    scan_id: int | None = Field(default=None, gt=0)
    method: SplitMethod
    payers: dict[Name, Positive] = Field(min_length=1, max_length=60)
    participants: dict[Name, Amount] = Field(min_length=1, max_length=60)


class SettlementInput(Movement):
    sender: Name
    recipient: Name
    account_id: int | None = Field(default=None, gt=0)


def record_query(user, kind):
    responsible = PersonalFinanceRecord.user_id == user.id
    if kind == "groups":
        membership = (
            select(ExpenseGroupAccess.id)
            .where(
                ExpenseGroupAccess.record_id == PersonalFinanceRecord.id,
                ExpenseGroupAccess.user_id == user.id,
                ExpenseGroupAccess.accepted.is_(True),
            )
            .exists()
        )
        responsible = or_(responsible, membership)
    return select(PersonalFinanceRecord).where(
        responsible, PersonalFinanceRecord.kind == kind
    )


def group_role(db, user, record):
    if record.user_id == user.id:
        return "Owner"
    return db.scalar(
        select(ExpenseGroupAccess.role).where(
            ExpenseGroupAccess.record_id == record.id,
            ExpenseGroupAccess.user_id == user.id,
            ExpenseGroupAccess.accepted.is_(True),
        )
    )


def find_record(db, user, kind, record_id, *, lock=False, roles=None):
    query = record_query(user, kind).where(PersonalFinanceRecord.id == record_id)
    record = db.scalar(query.with_for_update() if lock else query)
    if record is None:
        raise HTTPException(404, "Financial record not found.")
    if (
        kind == "groups"
        and lock
        and group_role(db, user, record) not in (roles or {"Owner"})
    ):
        raise HTTPException(403, "Your group role does not allow this operation.")
    return record


def entries_for(db, record):
    return list(
        db.scalars(
            select(PersonalFinanceEntry)
            .where(PersonalFinanceEntry.record_id == record.id)
            .order_by(PersonalFinanceEntry.id)
        )
    )


def installment_schedule(loan, entries):
    count = loan.get("installments", 1)
    interval = loan.get("installment_days", 30)
    last_date = date.fromisoformat(loan["due_date"])
    outstanding_principal = sum(entry.details["principal"] for entry in entries)
    outstanding_interest = sum(entry.details["interest"] for entry in entries)
    installments = []
    for index in range(count):
        due = last_date - timedelta(days=(count - index - 1) * interval)
        principal, extra_principal = divmod(loan["principal"], count)
        agreed_interest, extra_interest = divmod(loan["interest"], count)
        principal += int(index < extra_principal)
        agreed_interest += int(index < extra_interest)
        paid_principal = min(outstanding_principal, principal)
        paid_interest = min(outstanding_interest, agreed_interest)
        outstanding_principal -= paid_principal
        outstanding_interest -= paid_interest
        total = principal + agreed_interest
        paid = paid_principal + paid_interest
        remaining = total - paid
        installments.append(
            {
                "number": index + 1,
                "date": due.isoformat(),
                "principal": principal,
                "interest": agreed_interest,
                "total": total,
                "paid": paid,
                "remaining": remaining,
                "status": "Paid"
                if not remaining
                else "Overdue"
                if due < date.today()
                else "Partially Paid"
                if paid
                else "Pending",
            }
        )
    return installments


def serialize(record, entries):
    result = {
        "id": record.id,
        **{key: value for key, value in record.details.items() if key != "contact_ids"},
    }
    result["history"] = [
        {
            "id": entry.id,
            "kind": entry.kind,
            **entry.details,
            "request": {
                key: value
                for key, value in entry.details["request"].items()
                if key in {"date", "notes", "title", "method", "category"}
            },
        }
        for entry in entries
    ]
    if record.kind == "savings":
        result["current"] = sum(entry.details["amount"] for entry in entries)
        result["remaining"] = max(0, result["target"] - result["current"])
    elif record.kind == "loans":
        result["repaid"] = sum(entry.details["amount"] for entry in entries)
        result["outstanding"] = (
            0
            if result["status"] == "Cancelled"
            else result["principal"] + result["interest"] - result["repaid"]
        )
        result["installment_schedule"] = (
            []
            if result["status"] == "Cancelled"
            else installment_schedule(result, entries)
        )
        deadline = next(
            (
                item["date"]
                for item in result["installment_schedule"]
                if item["remaining"]
            ),
            result["due_date"],
        )
        result["deadline"] = (
            "Cancelled"
            if result["status"] == "Cancelled"
            else "Settled"
            if not result["outstanding"]
            else "Overdue"
            if deadline < date.today().isoformat()
            else "Due Today"
            if deadline == date.today().isoformat()
            else "Upcoming"
        )
    else:
        result["balances"] = group_balances(result["members"], entries)
        result["debts"] = simplify(result["balances"])
    return result


def replay_creation(db, user, kind, payload):
    lock_finance_owner(db, user.id)
    if payload.request_key is None:
        return None
    record = db.scalar(
        select(PersonalFinanceRecord).where(
            PersonalFinanceRecord.user_id == user.id,
            PersonalFinanceRecord.kind == kind,
            PersonalFinanceRecord.request_key == str(payload.request_key),
        )
    )
    if record is None:
        return None
    if record.create_request != payload.model_dump(mode="json"):
        raise HTTPException(
            409, "This request key was already used for another record."
        )
    return serialize(record, entries_for(db, record))


def create_record(db, user, kind, payload, **fields):
    currency = db.scalar(
        select(FinanceCurrency).where(
            FinanceCurrency.user_id == user.id,
            FinanceCurrency.code == payload.currency,
            FinanceCurrency.status == "Active",
        )
    )
    if currency is None:
        invalid("Select an active currency from Currency Management.")
    precision = currency.decimal_precision
    details = payload.model_dump(mode="json", exclude={"request_key"})
    details.update(status="Active", precision=precision)
    details.update(
        {
            key: minor_units(value, precision) if isinstance(value, Decimal) else value
            for key, value in fields.items()
        }
    )
    record = PersonalFinanceRecord(
        user_id=user.id,
        kind=kind,
        details=details,
        create_request=payload.model_dump(mode="json"),
        request_key=str(payload.request_key) if payload.request_key else None,
    )
    db.add(record)
    db.flush()
    return record


@router.get("/accounts")
def accounts(db: Database, user: CurrentUser):
    lock_finance_owner(db, user.id)
    ensure_finance_defaults(db, user.id)
    db.commit()
    rows = db.scalars(
        select(FinanceAccount)
        .where(
            FinanceAccount.user_id == user.id,
            FinanceAccount.status == "Active",
        )
        .order_by(FinanceAccount.name)
    )
    return [
        {"id": row.id, "name": row.name, "currency": row.currency_code} for row in rows
    ]


@router.get("/currencies")
def currencies(db: Database, user: CurrentUser):
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    ensure_default_currency(db, user.id)
    db.commit()
    return list(
        db.scalars(
            select(FinanceCurrency.code)
            .where(
                FinanceCurrency.user_id == user.id,
                FinanceCurrency.status == "Active",
            )
            .order_by(FinanceCurrency.code)
        )
    )


class SavingsCalculation(BaseModel):
    currency: str = Field(pattern=r"^[A-Z]{3,10}$")
    target: Positive
    current: Amount
    target_date: date
    monthly_contribution: Amount = Decimal(0)


@router.post("/savings/calculator")
def calculate_savings(payload: SavingsCalculation, db: Database, user: CurrentUser):
    currency = db.scalar(
        select(FinanceCurrency).where(
            FinanceCurrency.user_id == user.id,
            FinanceCurrency.code == payload.currency,
            FinanceCurrency.status == "Active",
        )
    )
    if currency is None:
        invalid("Select an active currency from Currency Management.")
    precision = currency.decimal_precision
    target = minor_units(payload.target, precision)
    current = minor_units(payload.current, precision)
    monthly = minor_units(payload.monthly_contribution, precision)
    remaining = max(0, target - current)
    days = (payload.target_date - date.today()).days
    estimate = (remaining + monthly - 1) // monthly if monthly else None
    return {
        "remaining": remaining,
        "precision": precision,
        "currency": payload.currency,
        "daily": (remaining + days - 1) // days if days > 0 else None,
        "weekly": (remaining * 7 + days - 1) // days if days > 0 else None,
        "monthly": (remaining * 30 + days - 1) // days if days > 0 else None,
        "progress": min(100, current * 100 // target),
        "estimated_months": 0 if not remaining else estimate,
    }


class ContactInput(BaseModel):
    name: Name
    email: str = Field(default="", max_length=254)
    phone: str = Field(default="", max_length=40)
    relationship: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=2000)


@router.get("/contacts")
def contacts(db: Database, user: CurrentUser):
    rows = db.scalars(
        record_query(user, "contacts").order_by(PersonalFinanceRecord.id.desc())
    )
    return [{"id": row.id, **row.details} for row in rows]


@router.post("/contacts", status_code=201)
def create_contact(payload: ContactInput, db: Database, user: CurrentUser):
    row = PersonalFinanceRecord(
        user_id=user.id,
        kind="contacts",
        details=payload.model_dump(),
        create_request={},
    )
    db.add(row)
    db.commit()
    return {"id": row.id, **row.details}


@router.put("/contacts/{record_id}")
def update_contact(
    record_id: int, payload: ContactInput, db: Database, user: CurrentUser
):
    row = find_record(db, user, "contacts", record_id, lock=True)
    row.details = payload.model_dump()
    db.commit()
    return {"id": row.id, **row.details}


@router.get("/contacts/{record_id}")
def contact_details(record_id: int, db: Database, user: CurrentUser):
    row = find_record(db, user, "contacts", record_id)
    loans = [
        serialize(record, entries_for(db, record))
        for record in db.scalars(record_query(user, "loans"))
        if record.details.get("contact_id") == row.id
    ]
    groups = [
        {"id": record.id, "name": record.details["name"]}
        for record in db.scalars(record_query(user, "groups"))
        if record.user_id == user.id and row.id in record.details.get("contact_ids", [])
    ]
    return {"id": row.id, **row.details, "loans": loans, "groups": groups}


@router.get("/overview")
def overview(db: Database, user: CurrentUser):
    return financial_summaries(db, user.id, date.today())


@router.get("/{kind}/summary")
def summary(kind: Kind, db: Database, user: CurrentUser):
    return financial_summaries(db, user.id, date.today(), kind=kind)


@router.get("/{kind}/trends")
def trends(kind: Kind, db: Database, user: CurrentUser):
    return financial_trends(db, user.id, kind)


@router.get("/{kind}/report.csv")
def export(kind: Kind, db: Database, user: CurrentUser):
    stream = StringIO()
    rows = summary(kind, db, user)
    if rows:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    return Response(
        stream.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{kind}-summary.csv"'},
    )


@router.get("/{kind}")
def list_records(kind: Kind, db: Database, user: CurrentUser):
    records = db.scalars(
        record_query(user, kind).order_by(PersonalFinanceRecord.id.desc())
    )
    return [
        serialize(record, entries_for(db, record))
        | ({"role": group_role(db, user, record)} if kind == "groups" else {})
        for record in records
    ]


@router.post("/savings", status_code=201)
def create_savings(payload: SavingsInput, db: Database, user: CurrentUser):
    previous = replay_creation(db, user, "savings", payload)
    if previous:
        return previous
    if payload.account_id is not None:
        account = resolve_owned_account(
            db, user.id, payload.account_id, require_active=True
        )
        if account.currency_code != payload.currency:
            invalid("The account currency must match the savings goal.")
    if payload.destination_account_id is not None:
        if (
            payload.account_id is None
            or payload.destination_account_id == payload.account_id
        ):
            invalid("Choose two different accounts for savings transfers.")
        destination = resolve_owned_account(
            db, user.id, payload.destination_account_id, require_active=True
        )
        if destination.currency_code != payload.currency:
            invalid("Both savings transfer accounts must use the goal currency.")
    record = create_record(db, user, "savings", payload, target=payload.target)
    if payload.initial_savings:
        return savings_movement(
            record.id,
            "contributions",
            Movement(
                request_key=uuid4(),
                amount=payload.initial_savings,
                date=date.today(),
                notes="Initial savings",
            ),
            db,
            user,
        )
    db.commit()
    return serialize(record, [])


def ledger_money(amount, precision):
    value = Decimal(abs(amount)).scaleb(-precision)
    if value != value.quantize(Decimal("0.01")):
        invalid(
            "Linked account postings support amounts with up to two decimal places."
        )
    return value


def post_loan_cashflow(
    db,
    user,
    record,
    day,
    principal,
    agreed_interest,
    *,
    origination=False,
    reversal=False,
    attachment_id=None,
    reference="",
):
    data = record.details
    account_id = data.get("account_id")
    if account_id is None:
        return
    account = resolve_owned_account(db, user.id, account_id, require_active=True)
    if account.currency_code != data["currency"]:
        invalid("The linked account currency must match the loan.")
    lending = data["direction"] == "Lending"
    outgoing = lending if origination else not lending
    if reversal:
        outgoing = not outgoing
    if outgoing:
        check_account_reservation(
            db, user, record, principal + agreed_interest, account_id=account.id
        )
    principal_category = (
        ("Loan Receivable" if lending else "Loan Liability")
        if origination
        else ("Receivable Repayment" if lending else "Liability Repayment")
    )
    if reversal:
        principal_category += " Reversal"
    for amount, category, ordinary in (
        (principal, principal_category, False),
        (agreed_interest, "Loan Interest", True),
    ):
        if not amount:
            continue
        tx = create_finance_transaction(
            db,
            user.id,
            {
                "title": f"{category}: {data['name']}"[:120],
                "type": "expense" if outgoing else "income",
                "amount": ledger_money(amount, data["precision"]),
                "category": category,
                "account_id": account_id,
                "currency_code": data["currency"],
                "date": day,
                "is_transfer": not ordinary,
                "attachment_id": attachment_id,
                "reference_number": reference,
            },
            performed_by=user.full_name,
        )
        db.add(PersonalFinanceLedgerLink(transaction_id=tx.id, record_id=record.id))


@router.post("/loans", status_code=201)
def create_loan(payload: LoanInput, db: Database, user: CurrentUser):
    previous = replay_creation(db, user, "loans", payload)
    if previous:
        return previous
    if payload.contact_id is not None:
        find_record(db, user, "contacts", payload.contact_id)
    resolve_owned_attachment(db, user.id, payload.attachment_id)
    days = (payload.due_date - payload.start_date).days
    if days < 0:
        invalid("The repayment due date must be on or after the transaction date.")
    if days < (payload.installments - 1) * payload.installment_days:
        invalid("The installment schedule starts before the loan date.")
    agreed = Decimal(0)
    if payload.interest_type == "fixed":
        agreed = payload.interest_value
    elif payload.interest_type == "simple":
        # Round once at the configured currency precision.
        currency = db.scalar(
            select(FinanceCurrency).where(
                FinanceCurrency.user_id == user.id,
                FinanceCurrency.code == payload.currency,
            )
        )
        if currency is None:
            invalid("Select an active currency from Currency Management.")
        principal = minor_units(payload.principal, currency.decimal_precision)
        agreed = Decimal(interest(principal, payload.interest_value, days)).scaleb(
            -currency.decimal_precision
        )
    lock_finance_owner(db, user.id)
    record = create_record(
        db, user, "loans", payload, principal=payload.principal, interest=agreed
    )
    post_loan_cashflow(
        db,
        user,
        record,
        payload.start_date,
        record.details["principal"],
        0,
        origination=True,
        attachment_id=payload.attachment_id,
    )
    db.commit()
    return serialize(record, [])


@router.post("/groups", status_code=201)
def create_group(payload: GroupInput, db: Database, user: CurrentUser):
    previous = replay_creation(db, user, "groups", payload)
    if previous:
        return previous | {"role": "Owner"}
    if any(
        find_record(db, user, "contacts", contact_id).details["name"]
        not in payload.members
        for contact_id in payload.contact_ids
    ):
        invalid("Each selected contact must also be a named group member.")
    if len({name.casefold() for name in payload.members}) != len(payload.members):
        invalid("Member names must be unique within a group.")
    if (
        payload.owner_member_name is not None
        and payload.owner_member_name not in payload.members
    ):
        invalid("Your member name must match a member on the group.")
    record = create_record(db, user, "groups", payload)
    db.commit()
    return serialize(record, []) | {"role": "Owner"}


class Invitation(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    member_name: Name
    role: Literal["Administrator", "Member", "Viewer"]


class GroupRoleInput(BaseModel):
    role: Literal["Administrator", "Member", "Viewer"]


@router.get("/groups/{record_id}/access")
def list_access(record_id: int, db: Database, user: CurrentUser):
    record = find_record(db, user, "groups", record_id)
    if group_role(db, user, record) != "Owner":
        raise HTTPException(403, "Only the owner can manage group access.")
    rows = db.scalars(
        select(ExpenseGroupAccess).where(ExpenseGroupAccess.record_id == record.id)
    )
    return [
        {
            "id": row.id,
            "member_name": row.member_name,
            "role": row.role,
            "accepted": row.accepted,
        }
        for row in rows
    ]


def find_access(db, user, record_id, access_id):
    record = find_record(db, user, "groups", record_id, lock=True)
    row = db.scalar(
        select(ExpenseGroupAccess)
        .where(
            ExpenseGroupAccess.record_id == record.id,
            ExpenseGroupAccess.id == access_id,
        )
        .with_for_update()
    )
    if row is None:
        raise HTTPException(404, "Group access record not found.")
    return row


@router.patch("/groups/{record_id}/access/{access_id}")
def change_access(
    record_id: int,
    access_id: int,
    payload: GroupRoleInput,
    db: Database,
    user: CurrentUser,
):
    row = find_access(db, user, record_id, access_id)
    row.role = payload.role
    db.commit()
    return {"role": row.role}


@router.delete("/groups/{record_id}/access/{access_id}")
def revoke_access(record_id: int, access_id: int, db: Database, user: CurrentUser):
    row = find_access(db, user, record_id, access_id)
    db.delete(row)
    db.commit()
    return {"removed": True}


class InviteResponse(BaseModel):
    token: str = Field(min_length=32, max_length=100)
    accept: bool = True


@router.post("/groups/{record_id}/invitations", status_code=201)
def invite(record_id: int, payload: Invitation, db: Database, user: CurrentUser):
    record = find_record(db, user, "groups", record_id, lock=True)
    if (
        record.details["status"] != "Active"
        or payload.member_name not in record.details["members"]
    ):
        invalid("Select a member from an active group.")
    invitee = db.scalar(select(User).where(User.email == payload.email.strip().lower()))
    if invitee is None or invitee.id == user.id:
        invalid("Enter another registered user's email address.")
    existing = db.scalar(
        select(ExpenseGroupAccess).where(
            ExpenseGroupAccess.record_id == record.id,
            or_(
                ExpenseGroupAccess.user_id == invitee.id,
                ExpenseGroupAccess.member_name == payload.member_name,
            ),
        )
    )
    if existing is not None:
        raise HTTPException(
            409, "This account or member already has a group invitation."
        )
    token = token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(days=7)
    db.add(
        ExpenseGroupAccess(
            record_id=record.id,
            user_id=invitee.id,
            member_name=payload.member_name,
            role=payload.role,
            token_hash=sha256(token.encode()).hexdigest(),
            expires_at=expires,
        )
    )
    db.commit()
    return {"token": token, "expires_at": expires}


@router.post("/groups/invitations/respond")
def respond(payload: InviteResponse, db: Database, user: CurrentUser):
    invitation = db.scalar(
        select(ExpenseGroupAccess)
        .where(
            ExpenseGroupAccess.token_hash == sha256(payload.token.encode()).hexdigest(),
            ExpenseGroupAccess.user_id == user.id,
            ExpenseGroupAccess.accepted.is_(False),
        )
        .with_for_update()
    )
    if invitation is None or invitation.expires_at.replace(tzinfo=UTC) <= datetime.now(
        UTC
    ):
        raise HTTPException(404, "Invitation unavailable.")
    if payload.accept:
        invitation.accepted = True
        invitation.token_hash = None
    else:
        db.delete(invitation)
    db.commit()
    return {"accepted": payload.accept}


def append(db, record, entries, key, kind, payload, *, transfer_id=None, **fields):
    request = payload.model_dump(mode="json")
    for entry in entries:
        if entry.request_key == str(key):
            if entry.kind != kind or entry.details["request"] != request:
                raise HTTPException(
                    409, "This request key was already used for a different operation."
                )
            return serialize(record, entries)
    entry = PersonalFinanceEntry(
        record_id=record.id,
        request_key=str(key),
        kind=kind,
        transfer_id=transfer_id,
        details={**fields, "request": request},
    )
    db.add(entry)
    db.flush()
    db.commit()
    return serialize(record, [*entries, entry])


def replay(record, entries, kind, payload):
    for entry in entries:
        if entry.request_key == str(payload.request_key):
            if entry.kind != kind or entry.details["request"] != payload.model_dump(
                mode="json"
            ):
                raise HTTPException(
                    409, "This request key was already used for a different operation."
                )
            return serialize(record, entries)
    if record.details["status"] in {"Archived", "Deleted", "Paused", "Cancelled"}:
        invalid("This record must be active before adding an entry.")
    return None


def check_account_reservation(db, user, record, amount, *, account_id):
    if account_id is None:
        return
    account = resolve_owned_account(db, user.id, account_id, require_active=True)
    if account.currency_code != record.details["currency"]:
        invalid("The savings account currency no longer matches this goal.")
    metrics = compute_account_metrics(db, user.id).get(account.id, {})
    balance = (
        account.opening_balance + metrics.get("inflow", 0) - metrics.get("outflow", 0)
    )
    precision = record.details["precision"]
    reservations = sum(
        Decimal(entry.details["amount"]).scaleb(-goal.details["precision"])
        for goal in db.scalars(record_query(user, "savings"))
        if goal.details.get("account_id") == account.id
        and not goal.details.get("destination_account_id")
        for entry in entries_for(db, goal)
    )
    if reservations + Decimal(amount).scaleb(-precision) > balance:
        invalid("The account does not have enough unreserved funds.")


@router.post("/savings/{record_id}/{action}")
def savings_movement(
    record_id: int,
    action: Literal["contributions", "withdrawals"],
    payload: Movement,
    db: Database,
    user: CurrentUser,
):
    lock_finance_owner(db, user.id)
    record = find_record(db, user, "savings", record_id, lock=True)
    entries = entries_for(db, record)
    previous = replay(record, entries, action, payload)
    if previous:
        return previous
    amount = minor_units(payload.amount, record.details["precision"])
    current = sum(entry.details["amount"] for entry in entries)
    if action == "withdrawals":
        amount = -amount

    if current + amount < 0:
        invalid("A withdrawal cannot exceed current savings.")
    source = record.details.get("account_id")
    destination = record.details.get("destination_account_id")
    transfer_id = None
    if amount > 0:
        check_account_reservation(db, user, record, amount, account_id=source)
    if destination is not None:
        if amount < 0:
            source, destination = destination, source
            check_account_reservation(db, user, record, -amount, account_id=source)
        receiving = resolve_owned_account(db, user.id, destination, require_active=True)
        if receiving.currency_code != record.details["currency"]:
            invalid("Both savings transfer accounts must use the goal currency.")
        transfer = create_account_transfer(
            db,
            user.id,
            {
                "from_account_id": source,
                "to_account_id": destination,
                "amount": ledger_money(amount, record.details["precision"]),
                "transfer_date": payload.date,
                "description": f"Savings goal: {record.details['name']}",
            },
            performed_by=user.full_name,
        )
        transfer_id = transfer.id
    milestones = set(record.details.get("milestones", []))
    for milestone in (25, 50, 75, 100):
        target = record.details["target"] * milestone
        if (
            milestone not in milestones
            and current * 100 < target <= (current + amount) * 100
        ):
            milestones.add(milestone)
            key = f"savings:{record.id}:{milestone}"
            existing = db.scalar(
                select(CalendarNotification.id).where(
                    CalendarNotification.user_id == user.id,
                    CalendarNotification.dedupe_key == key,
                )
            )
            if existing is None:
                db.add(
                    CalendarNotification(
                        user_id=user.id,
                        dedupe_key=key,
                        notification_type="savings-milestone",
                        title="Savings milestone",
                        message=f"{record.details['name']} reached {milestone}%.",
                        target_route="/savings-lending-shared-finance/savings-goals",
                    )
                )
    record.details = {**record.details, "milestones": sorted(milestones)}
    if current + amount >= record.details["target"]:
        record.details = {**record.details, "status": "Completed"}
    elif record.details["status"] == "Completed":
        record.details = {**record.details, "status": "Active"}
    return append(
        db,
        record,
        entries,
        payload.request_key,
        action,
        payload,
        transfer_id=transfer_id,
        amount=amount,
    )


@router.post("/loans/{record_id}/repayments")
def repay(record_id: int, payload: RepaymentInput, db: Database, user: CurrentUser):
    lock_finance_owner(db, user.id)
    record = find_record(db, user, "loans", record_id, lock=True)
    entries = entries_for(db, record)
    previous = replay(record, entries, "repayment", payload)
    if previous:
        return previous
    data = serialize(record, entries)
    if payload.date.isoformat() < data["start_date"]:
        invalid("A repayment date cannot precede the loan date.")
    amount = minor_units(payload.amount, data["precision"])
    if amount > data["outstanding"]:
        invalid("Repayment exceeds the outstanding balance.")
    interest_paid = sum(entry.details["interest"] for entry in entries)
    interest_remaining = data["interest"] - interest_paid
    principal_remaining = data["outstanding"] - interest_remaining
    applied_interest = min(amount, interest_remaining)
    if payload.principal_portion is not None or payload.interest_portion is not None:
        applied_interest = minor_units(
            payload.interest_portion or Decimal(0), data["precision"]
        )
        applied_principal = minor_units(
            payload.principal_portion or Decimal(0), data["precision"]
        )
        if applied_interest + applied_principal != amount:
            invalid("Principal and interest portions must add up to the repayment.")
        if (
            applied_interest > interest_remaining
            or applied_principal > principal_remaining
        ):
            invalid("A repayment portion exceeds the corresponding remaining balance.")
    resolve_owned_attachment(db, user.id, payload.attachment_id)
    post_loan_cashflow(
        db,
        user,
        record,
        payload.date,
        amount - applied_interest,
        applied_interest,
        attachment_id=payload.attachment_id,
        reference=payload.reference,
    )
    record.details = {
        **record.details,
        "status": "Settled" if amount == data["outstanding"] else "Partially Paid",
    }
    return append(
        db,
        record,
        entries,
        payload.request_key,
        "repayment",
        payload,
        amount=amount,
        interest=applied_interest,
        principal=amount - applied_interest,
        attachment_id=payload.attachment_id,
        reference=payload.reference,
    )


def expense_values(record, payload):
    members = set(record.details["members"])
    if not (payload.payers.keys() | payload.participants.keys()) <= members:
        invalid("Select payer and participant names from the group.")
    precision = record.details["precision"]
    amount = minor_units(payload.amount, precision)
    payers = {
        name: minor_units(value, precision) for name, value in payload.payers.items()
    }
    if sum(payers.values()) != amount:
        invalid("Payer contributions must add up to the expense.")
    return {
        "amount": amount,
        "payers": payers,
        "shares": split_amount(amount, payload.method, payload.participants, precision),
    }


@router.post("/groups/{record_id}/preview")
def preview(record_id: int, payload: ExpenseInput, db: Database, user: CurrentUser):
    record = find_record(db, user, "groups", record_id)
    values = expense_values(record, payload)
    balances = {
        name: values["payers"].get(name, 0) - values["shares"].get(name, 0)
        for name in record.details["members"]
    }
    return {**values, "balances": balances, "debts": simplify(balances)}


def post_group_cashflow(
    db,
    user,
    record,
    account_id,
    amount,
    day,
    category,
    *,
    ordinary=False,
    title=None,
    task_id=None,
    attachment_id=None,
):
    if not amount:
        return
    data = record.details
    account = resolve_owned_account(db, user.id, account_id, require_active=True)
    if account.currency_code != data["currency"]:
        invalid("The linked account currency must match the group.")
    tx = create_finance_transaction(
        db,
        user.id,
        {
            "title": (title or f"{category}: {data['name']}")[:120],
            "type": "income" if amount > 0 else "expense",
            "amount": ledger_money(amount, data["precision"]),
            "category": category,
            "account_id": account.id,
            "currency_code": data["currency"],
            "date": day,
            "is_transfer": not ordinary,
            "task_id": task_id,
            "attachment_id": attachment_id,
        },
        performed_by=user.full_name,
    )
    db.add(PersonalFinanceLedgerLink(transaction_id=tx.id, record_id=record.id))


def owner_group_member(record, user):
    member = record.details.get("owner_member_name")
    if record.user_id != user.id or not member:
        invalid(
            "Only a group owner with a personal member name can post to an account."
        )
    return member


@router.post("/groups/{record_id}/expenses")
def add_expense(record_id: int, payload: ExpenseInput, db: Database, user: CurrentUser):
    if payload.account_id is not None:
        lock_finance_owner(db, user.id)
    record = find_record(
        db,
        user,
        "groups",
        record_id,
        lock=True,
        roles={"Owner", "Administrator", "Member"},
    )
    entries = entries_for(db, record)
    previous = replay(record, entries, "expense", payload)
    if previous:
        return previous
    values = expense_values(record, payload)
    attachment_id = None
    if payload.scan_id is not None:
        scan = db.scalar(
            select(ScannedDocument).where(
                ScannedDocument.id == payload.scan_id,
                ScannedDocument.user_id == user.id,
                ScannedDocument.deleted.is_(False),
            )
        )
        if scan is None:
            invalid("Select a receipt from your own scan history.")
        attachment_id = scan.attachment_id
    if payload.account_id is not None:
        member = owner_group_member(record, user)
        share = values["shares"].get(member, 0)
        cash = values["payers"].get(member, 0)
        if cash:
            check_account_reservation(
                db, user, record, cash, account_id=payload.account_id
            )
        post_group_cashflow(
            db,
            user,
            record,
            payload.account_id,
            -share,
            payload.date,
            payload.category,
            ordinary=True,
            title=payload.title,
            task_id=payload.task_id,
            attachment_id=attachment_id,
        )
        post_group_cashflow(
            db,
            user,
            record,
            payload.account_id,
            share - cash,
            payload.date,
            "Shared Expense Clearing",
        )
    return append(
        db, record, entries, payload.request_key, "expense", payload, **values
    )


@router.post("/groups/{record_id}/settlements")
def settle(record_id: int, payload: SettlementInput, db: Database, user: CurrentUser):
    if payload.account_id is not None:
        lock_finance_owner(db, user.id)
    record = find_record(
        db,
        user,
        "groups",
        record_id,
        lock=True,
        roles={"Owner", "Administrator", "Member"},
    )
    entries = entries_for(db, record)
    previous = replay(record, entries, "settlement", payload)
    if previous:
        return previous
    balances = group_balances(record.details["members"], entries)
    amount = minor_units(payload.amount, record.details["precision"])
    if amount > min(
        -balances.get(payload.sender, 0), balances.get(payload.recipient, 0)
    ):
        invalid(
            "Settlement must be from a debtor to a creditor and within both outstanding balances."
        )
    if payload.account_id is not None:
        member = owner_group_member(record, user)
        if member not in {payload.sender, payload.recipient}:
            invalid("The linked account can only be used for your own settlement.")
        cash = -amount if member == payload.sender else amount
        if cash < 0:
            check_account_reservation(
                db, user, record, amount, account_id=payload.account_id
            )
        post_group_cashflow(
            db,
            user,
            record,
            payload.account_id,
            cash,
            payload.date,
            "Shared Settlement",
        )
    return append(
        db,
        record,
        entries,
        payload.request_key,
        "settlement",
        payload,
        amount=amount,
        sender=payload.sender,
        recipient=payload.recipient,
    )


class Reversal(BaseModel):
    request_key: UUID


@router.post("/groups/{record_id}/settlements/{entry_id}/reverse")
def reverse(
    record_id: int, entry_id: int, payload: Reversal, db: Database, user: CurrentUser
):
    lock_finance_owner(db, user.id)
    record = find_record(
        db, user, "groups", record_id, lock=True, roles={"Owner", "Administrator"}
    )
    entries = entries_for(db, record)
    previous = replay(record, entries, "reversal", payload)
    if previous:
        if not any(
            entry.request_key == str(payload.request_key)
            and entry.details["entry_id"] == entry_id
            for entry in entries
        ):
            raise HTTPException(409, "This request key belongs to another settlement.")
        return previous
    settlement = next(
        (
            entry
            for entry in entries
            if entry.id == entry_id and entry.kind == "settlement"
        ),
        None,
    )
    if settlement is None:
        raise HTTPException(404, "Settlement not found.")
    if any(
        entry.kind == "reversal" and entry.details["entry_id"] == entry_id
        for entry in entries
    ):
        invalid("This settlement was already reversed.")
    account_id = settlement.details["request"].get("account_id")
    if account_id is not None:
        member = owner_group_member(record, user)
        amount = settlement.details["amount"]
        cash = amount if member == settlement.details["sender"] else -amount
        if cash < 0:
            check_account_reservation(db, user, record, amount, account_id=account_id)
        post_group_cashflow(
            db,
            user,
            record,
            account_id,
            cash,
            date.today(),
            "Shared Settlement Reversal",
        )
    return append(
        db, record, entries, payload.request_key, "reversal", payload, entry_id=entry_id
    )


class LoanCancellation(BaseModel):
    date: date


@router.post("/loans/{record_id}/cancel")
def cancel_loan(
    record_id: int, payload: LoanCancellation, db: Database, user: CurrentUser
):
    lock_finance_owner(db, user.id)
    record = find_record(db, user, "loans", record_id, lock=True)
    entries = entries_for(db, record)
    if record.details["status"] == "Cancelled":
        return serialize(record, entries)
    if entries or record.details["status"] != "Active":
        invalid("Only an active loan without repayments can be cancelled.")
    if payload.date.isoformat() < record.details["start_date"]:
        invalid("A cancellation date cannot precede the loan date.")
    post_loan_cashflow(
        db,
        user,
        record,
        payload.date,
        record.details["principal"],
        0,
        origination=True,
        reversal=True,
    )
    record.details = {
        **record.details,
        "status": "Cancelled",
        "cancelled_on": payload.date.isoformat(),
    }
    db.commit()
    return serialize(record, entries)


class RecordUpdate(BaseModel):
    name: Name | None = None
    category: Name | None = None
    priority: Literal["Low", "Medium", "High"] | None = None
    target: Positive | None = None
    target_date: date | None = None
    add_members: list[Name] | None = Field(default=None, min_length=1, max_length=60)
    notes: str | None = Field(default=None, max_length=2000)
    status: Literal["Active", "Paused", "Archived", "Deleted"] | None = None


class ScheduleInput(BaseModel):
    frequency: Literal["Daily", "Weekly", "Monthly", "Custom"]
    next_date: date
    end_date: date | None = None
    interval: int = Field(default=1, ge=1, le=365)
    amount: Positive | None = None
    expense_id: int | None = None


@router.put("/{kind}/{record_id}/schedule")
def save_schedule(
    kind: Literal["savings", "groups"],
    record_id: int,
    payload: ScheduleInput,
    db: Database,
    user: CurrentUser,
):
    record = find_record(db, user, kind, record_id, lock=True)
    entries = entries_for(db, record)
    if payload.end_date and payload.end_date < payload.next_date:
        invalid("The end date must be on or after the first scheduled date.")
    if kind == "savings":
        if payload.amount is None:
            invalid("Enter a scheduled contribution amount.")
        minor_units(payload.amount, record.details["precision"])
    elif not any(
        entry.id == payload.expense_id and entry.kind == "expense" for entry in entries
    ):
        invalid("Choose an existing expense as the schedule template.")
    schedule = payload.model_dump(mode="json") | {
        "preferred_day": payload.next_date.day
    }
    record.details = {**record.details, "schedule": schedule}
    db.commit()
    result = serialize(record, entries)
    return result | ({"role": "Owner"} if kind == "groups" else {})


@router.delete("/{kind}/{record_id}/schedule")
def stop_schedule(
    kind: Literal["savings", "groups"], record_id: int, db: Database, user: CurrentUser
):
    record = find_record(db, user, kind, record_id, lock=True)
    record.details = {
        key: value for key, value in record.details.items() if key != "schedule"
    }
    db.commit()
    result = serialize(record, entries_for(db, record))
    return result | ({"role": "Owner"} if kind == "groups" else {})


def process_personal_finance_schedules(db: Session, today: date | None = None):
    day = today or date.today()
    candidates = list(
        db.execute(
            select(
                PersonalFinanceRecord.id,
                PersonalFinanceRecord.user_id,
                PersonalFinanceRecord.kind,
            ).where(
                PersonalFinanceRecord.details["schedule"]["next_date"].as_string()
                <= day.isoformat()
            )
        )
    )
    for record_id, user_id, kind in candidates:
        try:
            user = db.get(User, user_id)
            if user is None:
                continue
            lock_finance_owner(db, user.id)
            record = find_record(db, user, kind, record_id, lock=True)
            schedule = record.details.get("schedule")
            if (
                not schedule
                or record.details["status"] != "Active"
                or schedule["next_date"] > day.isoformat()
            ):
                db.rollback()
                continue
            due = date.fromisoformat(schedule["next_date"])
            following = step_next_occurrence(
                due,
                frequency=schedule["frequency"],
                repeat_interval=schedule["interval"],
                repeat_unit="days",
                days_of_week=None,
                day_of_month=schedule["preferred_day"],
            )
            updated = {
                **record.details,
                "schedule": {**schedule, "next_date": following.isoformat()},
            }
            if schedule["end_date"] and following.isoformat() > schedule["end_date"]:
                del updated["schedule"]
            record.details = updated
            key = uuid5(NAMESPACE_URL, f"organix-personal-finance:{record.id}:{due}")
            if any(entry.request_key == str(key) for entry in entries_for(db, record)):
                db.commit()
                continue
            if kind == "savings":
                savings_movement(
                    record.id,
                    "contributions",
                    Movement(
                        request_key=key,
                        date=due,
                        amount=schedule["amount"],
                        notes="Scheduled contribution",
                    ),
                    db,
                    user,
                )
            else:
                template = db.get(PersonalFinanceEntry, schedule["expense_id"])
                payload = ExpenseInput.model_validate(
                    {
                        **template.details["request"],
                        "request_key": key,
                        "date": due,
                        "scan_id": None,
                    }
                )
                add_expense(record.id, payload, db, user)
            db.commit()
        except HTTPException:
            db.rollback()


@router.patch("/{kind}/{record_id}")
def update(
    kind: Kind, record_id: int, payload: RecordUpdate, db: Database, user: CurrentUser
):
    record = find_record(db, user, kind, record_id, lock=True)
    entries = entries_for(db, record)
    changes = payload.model_dump(mode="json", exclude_none=True)
    if kind != "savings" and changes.keys() & {"priority", "target", "target_date"}:
        invalid("Savings target fields can only be used on savings goals.")
    if "add_members" in changes:
        if kind != "groups":
            invalid("Members can only be added to a shared expense group.")
        members = record.details["members"] + changes.pop("add_members")
        if len(members) > 60 or len({name.casefold() for name in members}) != len(
            members
        ):
            invalid("A group supports up to 60 members with distinct names.")
        changes["members"] = members
    if payload.target is not None:
        changes["target"] = minor_units(payload.target, record.details["precision"])
        if "status" not in changes and record.details["status"] in {
            "Active",
            "Completed",
        }:
            current = sum(entry.details["amount"] for entry in entries)
            changes["status"] = (
                "Completed" if changes["target"] <= current else "Active"
            )
    status = changes.get("status")
    if status and record.details["status"] == "Cancelled":
        invalid("A cancelled loan cannot be reopened.")
    if status in {"Paused", "Deleted"} and kind != "savings":
        invalid("This action is only available for savings goals.")
    if status == "Active":
        data = serialize(record, entries)
        if kind == "savings" and data["current"] >= changes.get(
            "target", data["target"]
        ):
            changes["status"] = "Completed"
        elif kind == "loans":
            changes["status"] = (
                "Settled"
                if not data["outstanding"]
                else "Partially Paid"
                if data["repaid"]
                else "Active"
            )
    record.details = {**record.details, **changes}
    db.commit()
    return serialize(record, entries)
