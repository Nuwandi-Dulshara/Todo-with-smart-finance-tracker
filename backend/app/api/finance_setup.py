import re
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path as FsPath
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Path, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.auth import get_current_user
from app.core.config import settings
from app.db.database import get_db
from app.models import (
    AccountTransfer,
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
    TransactionCategory,
    User,
)
from app.models.shared_finance import PersonalFinanceRecord
from app.schemas import MAX_RECORD_ID
from app.schemas.finance import (
    AccountBalanceAdjustRequest,
    AccountTransferCreate,
    AccountTransferResponse,
    CurrencyConvertRequest,
    CurrencyConvertResponse,
    CurrencyCreate,
    CurrencyResponse,
    CurrencyUpdate,
    ExchangeRateHistoryResponse,
    FinanceAccountCreate,
    FinanceAccountResponse,
    FinanceAccountUpdate,
    FinanceAttachmentResponse,
    FinanceWorkspaceBootstrapResponse,
    LiveRatesSyncResponse,
    PaymentMethodCreate,
    PaymentMethodResponse,
    PaymentMethodUpdate,
    TransactionCategoryCreate,
    TransactionCategoryResponse,
    TransactionCategoryUpdate,
)
from app.services.finance.ledger import (
    ONE_RATE,
    ZERO,
    compute_account_metrics,
    convert_amount,
    create_account_transfer,
    create_finance_transaction,
    ensure_default_currency,
    ensure_finance_defaults,
    get_currency_map,
    lock_finance_owner,
    name_key,
    q_money,
    q_rate,
    record_finance_activity,
    serialize_account,
    serialize_attachment,
    soft_delete_transaction,
    sync_live_exchange_rates,
    tx_amount_in_currency,
    utc_iso,
)

router = APIRouter(prefix="/api/v1/finance", tags=["finance-setup"])
CurrentUser = Annotated[User, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]
PathId = Annotated[int, Path(ge=1, le=MAX_RECORD_ID)]

ALLOWED_MIME_TYPES = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
}
ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp"}
MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024


def _storage_dir() -> FsPath:
    base = FsPath(__file__).resolve().parents[2] / settings.FINANCE_STORAGE_DIR
    base.mkdir(parents=True, exist_ok=True)
    return base


def _serialize_currency(
    curr: FinanceCurrency,
    base_code: str,
    tx_counts: dict[str, int],
    acc_counts: dict[str, int],
) -> dict:
    code = curr.code.upper()
    return {
        "id": curr.id,
        "code": code,
        "name": curr.name,
        "symbol": curr.symbol,
        "exchange_rate": float(curr.exchange_rate),
        "decimal_precision": curr.decimal_precision,
        "is_default": bool(curr.is_default),
        "rate_source": curr.rate_source or "Manual",
        "status": curr.status,
        "base_currency_code": base_code,
        "transaction_count": tx_counts.get(code, 0),
        "account_count": acc_counts.get(code, 0),
        "last_updated_at": utc_iso(curr.last_updated_at) or "",
        "created_at": utc_iso(curr.created_at) or "",
    }


def _currency_usage_counts(
    db: Session, user_id: int
) -> tuple[dict[str, int], dict[str, int]]:
    tx_rows = db.execute(
        select(DashboardTransaction.currency_code, func.count(DashboardTransaction.id))
        .where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.bucket != "deleted",
        )
        .group_by(DashboardTransaction.currency_code)
    ).all()
    acc_rows = db.execute(
        select(FinanceAccount.currency_code, func.count(FinanceAccount.id))
        .where(FinanceAccount.user_id == user_id)
        .group_by(FinanceAccount.currency_code)
    ).all()
    return (
        {(c or "").upper(): int(n) for c, n in tx_rows},
        {(c or "").upper(): int(n) for c, n in acc_rows},
    )


def _list_serialized_categories(db: Session, user_id: int) -> list[dict]:
    default_curr = ensure_default_currency(db, user_id)
    currencies = get_currency_map(db, user_id)
    rep_code = default_curr.code.upper()
    prec = default_curr.decimal_precision

    cats = db.scalars(
        select(TransactionCategory)
        .where(TransactionCategory.user_id == user_id)
        .order_by(
            TransactionCategory.transaction_type.asc(), TransactionCategory.name.asc()
        )
    ).all()
    txs = db.scalars(
        select(DashboardTransaction).where(
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.bucket != "deleted",
            DashboardTransaction.is_transfer.is_(False),
        )
    ).all()
    budget_counts = dict(
        db.execute(
            select(FinanceBudget.category_id, func.count(FinanceBudget.id))
            .where(FinanceBudget.user_id == user_id)
            .group_by(FinanceBudget.category_id)
        ).all()
    )

    stats: dict[int, tuple[int, Decimal]] = {}
    for tx in txs:
        if tx.category_id is None:
            continue
        cnt, tot = stats.get(tx.category_id, (0, ZERO))
        add_amt = (
            tx_amount_in_currency(tx, rep_code, currencies)
            if tx.status == "Completed"
            else ZERO
        )
        stats[tx.category_id] = (cnt + 1, q_money(tot + add_amt, prec))

    return [
        {
            "id": c.id,
            "name": c.name,
            "transaction_type": c.transaction_type,
            "description": c.description or "",
            "color": c.color or "#6366f1",
            "icon": c.icon or "Tag",
            "status": c.status,
            "transaction_count": stats.get(c.id, (0, ZERO))[0],
            "total_amount": float(stats.get(c.id, (0, ZERO))[1]),
            "reporting_currency": rep_code,
            "budget_count": int(budget_counts.get(c.id, 0)),
            "created_at": utc_iso(c.created_at) or "",
            "updated_at": utc_iso(c.updated_at) or "",
        }
        for c in cats
    ]


@router.get("/bootstrap", response_model=FinanceWorkspaceBootstrapResponse)
def get_finance_bootstrap(user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    default_curr = ensure_finance_defaults(db, user.id)
    db.commit()

    currencies_map = get_currency_map(db, user.id)
    tx_counts, acc_counts = _currency_usage_counts(db, user.id)
    curr_rows = db.scalars(
        select(FinanceCurrency)
        .where(FinanceCurrency.user_id == user.id)
        .order_by(FinanceCurrency.is_default.desc(), FinanceCurrency.code.asc())
    ).all()
    ser_currs = [
        _serialize_currency(c, default_curr.code, tx_counts, acc_counts)
        for c in curr_rows
    ]
    ser_default = next((c for c in ser_currs if c["is_default"]), ser_currs[0])

    acc_metrics = compute_account_metrics(db, user.id)
    pm_counts = dict(
        db.execute(
            select(PaymentMethod.linked_account_id, func.count(PaymentMethod.id))
            .where(
                PaymentMethod.user_id == user.id,
                PaymentMethod.linked_account_id.is_not(None),
            )
            .group_by(PaymentMethod.linked_account_id)
        ).all()
    )
    accs = db.scalars(
        select(FinanceAccount)
        .where(FinanceAccount.user_id == user.id)
        .order_by(FinanceAccount.is_default.desc(), FinanceAccount.id.asc())
    ).all()
    acc_by_id = {a.id: a.name for a in accs}

    pm_tx_counts = dict(
        db.execute(
            select(
                DashboardTransaction.payment_method_id,
                func.count(DashboardTransaction.id),
            )
            .where(
                DashboardTransaction.user_id == user.id,
                DashboardTransaction.bucket != "deleted",
                DashboardTransaction.payment_method_id.is_not(None),
            )
            .group_by(DashboardTransaction.payment_method_id)
        ).all()
    )
    pms = db.scalars(
        select(PaymentMethod)
        .where(PaymentMethod.user_id == user.id)
        .order_by(PaymentMethod.id.asc())
    ).all()
    tasks = db.scalars(
        select(DashboardTask)
        .where(DashboardTask.user_id == user.id, DashboardTask.bucket == "active")
        .order_by(DashboardTask.id.desc())
    ).all()

    return {
        "default_currency": ser_default,
        "currencies": ser_currs,
        "categories": _list_serialized_categories(db, user.id),
        "accounts": [
            serialize_account(
                a, acc_metrics, currencies_map, default_curr.code, pm_counts
            )
            for a in accs
        ],
        "payment_methods": [
            {
                "id": p.id,
                "name": p.name,
                "method_type": p.method_type,
                "linked_account_id": p.linked_account_id,
                "linked_account_name": acc_by_id.get(p.linked_account_id, "")
                if p.linked_account_id
                else "",
                "description": p.description or "",
                "status": p.status,
                "transaction_count": int(pm_tx_counts.get(p.id, 0)),
                "created_at": utc_iso(p.created_at) or "",
                "updated_at": utc_iso(p.updated_at) or "",
            }
            for p in pms
        ],
        "tasks": [{"id": t.id, "title": t.title, "status": t.status} for t in tasks],
    }


# 1. Currency Management Endpoints
@router.get("/currencies", response_model=list[CurrencyResponse])
def list_currencies(user: CurrentUser, db: Database):
    default_curr = ensure_default_currency(db, user.id)
    db.commit()
    tx_counts, acc_counts = _currency_usage_counts(db, user.id)
    rows = db.scalars(
        select(FinanceCurrency)
        .where(FinanceCurrency.user_id == user.id)
        .order_by(FinanceCurrency.is_default.desc(), FinanceCurrency.code.asc())
    ).all()
    return [
        _serialize_currency(c, default_curr.code, tx_counts, acc_counts) for c in rows
    ]


@router.post("/currencies", response_model=CurrencyResponse, status_code=201)
def create_currency(payload: CurrencyCreate, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    default_curr = ensure_default_currency(db, user.id)
    code = payload.code.upper()

    dup = db.scalar(
        select(FinanceCurrency.id).where(
            FinanceCurrency.user_id == user.id, FinanceCurrency.code == code
        )
    )
    if dup is not None:
        raise HTTPException(409, f"Currency '{code}' already exists in your account.")

    now = datetime.now(UTC)
    rate = ONE_RATE if payload.is_default else q_rate(payload.exchange_rate)
    curr = FinanceCurrency(
        user_id=user.id,
        code=code,
        name=payload.name.strip(),
        symbol=payload.symbol.strip(),
        exchange_rate=rate,
        decimal_precision=payload.decimal_precision,
        is_default=False,
        rate_source="Manual",
        status="Active" if payload.is_default else payload.status,
        last_updated_at=now,
        created_at=now,
    )
    db.add(curr)
    db.flush()

    if payload.is_default:
        _switch_default_currency(db, user.id, curr, payload.exchange_rate)
        default_curr = curr

    db.add(
        ExchangeRateHistory(
            user_id=user.id,
            currency_id=curr.id,
            currency_code=curr.code,
            base_currency_code=default_curr.code,
            rate=curr.exchange_rate,
            source="Manual",
            recorded_at=now,
        )
    )
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="currency",
        record_id=curr.id,
        display_id=curr.id,
        record_title=f"{curr.code} ({curr.name})",
        activity_type="Currency Rate Updated",
        description=f"Added currency {curr.code} ({curr.symbol}) at rate {curr.exchange_rate}.",
        new_value=f"1 {curr.code} = {curr.exchange_rate} {default_curr.code}",
        when=now,
    )
    db.commit()
    tx_counts, acc_counts = _currency_usage_counts(db, user.id)
    return _serialize_currency(curr, default_curr.code, tx_counts, acc_counts)


def _switch_default_currency(
    db: Session,
    user_id: int,
    new_default: FinanceCurrency,
    supplied_old_rate: Decimal | None = None,
) -> None:
    """Rebase all user currencies so new_default has rate 1.00000000 and relative cross-rates stay exact."""
    pivot = q_rate(
        supplied_old_rate
        if (
            supplied_old_rate
            and supplied_old_rate > 0
            and new_default.exchange_rate == ONE_RATE
        )
        else new_default.exchange_rate
    )
    if pivot <= 0:
        pivot = ONE_RATE

    now = datetime.now(UTC)
    all_currs = db.scalars(
        select(FinanceCurrency).where(FinanceCurrency.user_id == user_id)
    ).all()
    for c in all_currs:
        if c.id == new_default.id:
            c.is_default = True
            c.exchange_rate = ONE_RATE
            c.status = "Active"
            c.last_updated_at = now
        else:
            c.is_default = False
            c.exchange_rate = q_rate(Decimal(c.exchange_rate) / pivot)
            c.last_updated_at = now
            db.add(
                ExchangeRateHistory(
                    user_id=user_id,
                    currency_id=c.id,
                    currency_code=c.code,
                    base_currency_code=new_default.code,
                    rate=c.exchange_rate,
                    source="System Rebase",
                    recorded_at=now,
                )
            )
    db.flush()


@router.get("/currencies/history/all", response_model=list[ExchangeRateHistoryResponse])
def list_exchange_rate_history(
    user: CurrentUser,
    db: Database,
    currency_id: Annotated[
        int | None, Query(alias="currencyId", ge=1, le=MAX_RECORD_ID)
    ] = None,
):
    conds = [ExchangeRateHistory.user_id == user.id]
    if currency_id is not None:
        conds.append(ExchangeRateHistory.currency_id == currency_id)
    rows = db.scalars(
        select(ExchangeRateHistory)
        .where(*conds)
        .order_by(ExchangeRateHistory.recorded_at.desc(), ExchangeRateHistory.id.desc())
        .limit(100)
    ).all()
    return [
        {
            "id": r.id,
            "currency_id": r.currency_id,
            "currency_code": r.currency_code,
            "base_currency_code": r.base_currency_code,
            "rate": float(r.rate),
            "source": r.source,
            "recorded_at": utc_iso(r.recorded_at) or "",
        }
        for r in rows
    ]


@router.post("/currencies/sync-rates", response_model=LiveRatesSyncResponse)
def sync_rates_endpoint(user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    result = sync_live_exchange_rates(db, user.id)
    db.commit()
    return result


@router.post("/currencies/convert", response_model=CurrencyConvertResponse)
def convert_currency_endpoint(
    payload: CurrencyConvertRequest, user: CurrentUser, db: Database
):
    currencies = get_currency_map(db, user.id)
    src = payload.from_currency.strip().upper()
    dst = payload.to_currency.strip().upper()
    conv_amt, rate_used = convert_amount(payload.amount, src, dst, currencies)
    prec = currencies[dst].decimal_precision if dst in currencies else 2
    return {
        "from_currency": src,
        "to_currency": dst,
        "amount": float(payload.amount),
        "converted_amount": float(conv_amt),
        "exchange_rate_used": float(rate_used),
        "precision": prec,
    }


@router.get("/currencies/{currency_id}", response_model=CurrencyResponse)
def get_currency(currency_id: PathId, user: CurrentUser, db: Database):
    default_curr = ensure_default_currency(db, user.id)
    curr = db.scalar(
        select(FinanceCurrency).where(
            FinanceCurrency.id == currency_id, FinanceCurrency.user_id == user.id
        )
    )
    if curr is None:
        raise HTTPException(404, "Currency not found.")
    tx_counts, acc_counts = _currency_usage_counts(db, user.id)
    return _serialize_currency(curr, default_curr.code, tx_counts, acc_counts)


@router.patch("/currencies/{currency_id}", response_model=CurrencyResponse)
def update_currency(
    currency_id: PathId, payload: CurrencyUpdate, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    curr = db.scalar(
        select(FinanceCurrency).where(
            FinanceCurrency.id == currency_id, FinanceCurrency.user_id == user.id
        )
    )
    if curr is None:
        raise HTTPException(404, "Currency not found.")

    if curr.is_default and payload.status == "Inactive":
        raise HTTPException(422, "Cannot deactivate your default currency.")
    if curr.is_default and payload.is_default is False:
        raise HTTPException(
            422,
            "Select another currency as Default instead of unsetting the current default.",
        )

    now = datetime.now(UTC)
    old_rate = curr.exchange_rate
    if payload.name is not None:
        curr.name = payload.name.strip()
    if payload.symbol is not None:
        curr.symbol = payload.symbol.strip()
    if payload.decimal_precision is not None:
        curr.decimal_precision = payload.decimal_precision
    if payload.status is not None and not curr.is_default:
        curr.status = payload.status

    if payload.is_default is True and not curr.is_default:
        _switch_default_currency(db, user.id, curr, payload.exchange_rate)
    elif payload.exchange_rate is not None and not curr.is_default:
        curr.exchange_rate = q_rate(payload.exchange_rate)
        curr.rate_source = "Manual"
        curr.last_updated_at = now

    default_curr = ensure_default_currency(db, user.id)
    if old_rate != curr.exchange_rate:
        db.add(
            ExchangeRateHistory(
                user_id=user.id,
                currency_id=curr.id,
                currency_code=curr.code,
                base_currency_code=default_curr.code,
                rate=curr.exchange_rate,
                source="Manual",
                recorded_at=now,
            )
        )
        record_finance_activity(
            db,
            user_id=user.id,
            record_type="currency",
            record_id=curr.id,
            display_id=curr.id,
            record_title=f"{curr.code} ({curr.name})",
            activity_type="Currency Rate Updated",
            description=f"Exchange rate for {curr.code} updated from {old_rate} to {curr.exchange_rate}.",
            previous_value=str(old_rate),
            new_value=str(curr.exchange_rate),
            when=now,
        )
    db.commit()
    tx_counts, acc_counts = _currency_usage_counts(db, user.id)
    return _serialize_currency(curr, default_curr.code, tx_counts, acc_counts)


@router.post("/currencies/{currency_id}/set-default", response_model=CurrencyResponse)
def set_default_currency_endpoint(currency_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    curr = db.scalar(
        select(FinanceCurrency).where(
            FinanceCurrency.id == currency_id, FinanceCurrency.user_id == user.id
        )
    )
    if curr is None:
        raise HTTPException(404, "Currency not found.")
    if not curr.is_default:
        _switch_default_currency(db, user.id, curr)
        record_finance_activity(
            db,
            user_id=user.id,
            record_type="currency",
            record_id=curr.id,
            display_id=curr.id,
            record_title=f"{curr.code} ({curr.name})",
            activity_type="Currency Rate Updated",
            description=f"Set {curr.code} as default workspace currency.",
            new_value=curr.code,
        )
        db.commit()
    tx_counts, acc_counts = _currency_usage_counts(db, user.id)
    return _serialize_currency(curr, curr.code, tx_counts, acc_counts)


@router.delete("/currencies/{currency_id}", status_code=204)
def delete_currency(currency_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    curr = db.scalar(
        select(FinanceCurrency).where(
            FinanceCurrency.id == currency_id, FinanceCurrency.user_id == user.id
        )
    )
    if curr is None:
        raise HTTPException(404, "Currency not found.")
    if curr.is_default:
        raise HTTPException(409, "Cannot delete your default currency.")

    code = curr.code.upper()
    in_acc = db.scalar(
        select(FinanceAccount.id).where(
            FinanceAccount.user_id == user.id, FinanceAccount.currency_code == code
        )
    )
    in_tx = db.scalar(
        select(DashboardTransaction.id).where(
            DashboardTransaction.user_id == user.id,
            DashboardTransaction.currency_code == code,
        )
    )
    in_budget = db.scalar(
        select(FinanceBudget.id).where(
            FinanceBudget.user_id == user.id, FinanceBudget.currency_code == code
        )
    )
    in_bill = db.scalar(
        select(FinanceBill.id).where(
            FinanceBill.user_id == user.id, FinanceBill.currency_code == code
        )
    )
    if any(x is not None for x in (in_acc, in_tx, in_budget, in_bill)):
        raise HTTPException(
            409,
            f"Currency '{code}' is used by existing accounts, transactions, budgets, or bills. Set it to Inactive instead.",
        )
    from app.models.task_finance import ProjectFinanceSettings, TaskBudget, TaskCost

    for model, condition in (
        (
            TaskBudget,
            (TaskBudget.currency_code == code)
            | (TaskBudget.hourly_currency_code == code),
        ),
        (TaskCost, TaskCost.currency_code == code),
        (ProjectFinanceSettings, ProjectFinanceSettings.currency_code == code),
    ):
        if (
            db.scalar(
                select(model.id).where(model.user_id == user.id, condition).limit(1)
            )
            is not None
        ):
            raise HTTPException(
                409, "This currency is used by task or project finance records."
            )
    db.delete(curr)
    db.commit()


# 2. Transaction Categories Endpoints
@router.get("/categories", response_model=list[TransactionCategoryResponse])
def list_transaction_categories(
    user: CurrentUser,
    db: Database,
    transaction_type: Annotated[
        str | None, Query(alias="type", pattern=r"^(income|expense)$")
    ] = None,
):
    ensure_finance_defaults(db, user.id)
    db.commit()
    items = _list_serialized_categories(db, user.id)
    if transaction_type:
        items = [c for c in items if c["transaction_type"] == transaction_type]
    return items


@router.post("/categories", response_model=TransactionCategoryResponse, status_code=201)
def create_transaction_category(
    payload: TransactionCategoryCreate, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    ensure_default_currency(db, user.id)
    ckey = name_key(payload.name)
    dup = db.scalar(
        select(TransactionCategory.id).where(
            TransactionCategory.user_id == user.id,
            TransactionCategory.transaction_type == payload.transaction_type,
            TransactionCategory.name_key == ckey,
        )
    )
    if dup is not None:
        raise HTTPException(
            409,
            f"A {payload.transaction_type} category named '{payload.name.strip()}' already exists.",
        )

    now = datetime.now(UTC)
    cat = TransactionCategory(
        user_id=user.id,
        name=payload.name.strip(),
        name_key=ckey,
        transaction_type=payload.transaction_type,
        description=payload.description.strip(),
        color=payload.color.strip() or "#6366f1",
        icon=payload.icon.strip() or "Tag",
        status=payload.status,
        created_at=now,
        updated_at=now,
    )
    db.add(cat)
    db.commit()
    all_cats = _list_serialized_categories(db, user.id)
    return next(c for c in all_cats if c["id"] == cat.id)


@router.get("/categories/{category_id}", response_model=TransactionCategoryResponse)
def get_transaction_category(category_id: PathId, user: CurrentUser, db: Database):
    items = _list_serialized_categories(db, user.id)
    match = next((c for c in items if c["id"] == category_id), None)
    if match is None:
        raise HTTPException(404, "Transaction category not found.")
    return match


@router.patch("/categories/{category_id}", response_model=TransactionCategoryResponse)
def update_transaction_category(
    category_id: PathId,
    payload: TransactionCategoryUpdate,
    user: CurrentUser,
    db: Database,
):
    lock_finance_owner(db, user.id)
    cat = db.scalar(
        select(TransactionCategory).where(
            TransactionCategory.id == category_id,
            TransactionCategory.user_id == user.id,
        )
    )
    if cat is None:
        raise HTTPException(404, "Transaction category not found.")

    new_type = payload.transaction_type or cat.transaction_type
    if new_type != cat.transaction_type:
        used_tx = db.scalar(
            select(DashboardTransaction.id).where(
                DashboardTransaction.user_id == user.id,
                DashboardTransaction.category_id == cat.id,
            )
        )
        if used_tx is not None:
            raise HTTPException(
                409,
                "Cannot switch transaction type of a category that already has transactions.",
            )

    new_name = payload.name.strip() if payload.name is not None else cat.name
    ckey = name_key(new_name)
    dup = db.scalar(
        select(TransactionCategory.id).where(
            TransactionCategory.user_id == user.id,
            TransactionCategory.transaction_type == new_type,
            TransactionCategory.name_key == ckey,
            TransactionCategory.id != cat.id,
        )
    )
    if dup is not None:
        raise HTTPException(
            409, f"A {new_type} category named '{new_name}' already exists."
        )

    old_name = cat.name
    cat.name = new_name
    cat.name_key = ckey
    cat.transaction_type = new_type
    if payload.description is not None:
        cat.description = payload.description.strip()
    if payload.color is not None:
        cat.color = payload.color.strip()
    if payload.icon is not None:
        cat.icon = payload.icon.strip()
    if payload.status is not None:
        cat.status = payload.status
    cat.updated_at = datetime.now(UTC)

    if old_name != new_name:
        tx_rows = db.scalars(
            select(DashboardTransaction).where(
                DashboardTransaction.user_id == user.id,
                DashboardTransaction.category_id == cat.id,
            )
        ).all()
        for t in tx_rows:
            t.category = new_name
    db.commit()
    all_cats = _list_serialized_categories(db, user.id)
    return next(c for c in all_cats if c["id"] == cat.id)


@router.delete("/categories/{category_id}", status_code=204)
def delete_transaction_category(category_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    cat = db.scalar(
        select(TransactionCategory).where(
            TransactionCategory.id == category_id,
            TransactionCategory.user_id == user.id,
        )
    )
    if cat is None:
        raise HTTPException(404, "Transaction category not found.")

    used_tx = db.scalar(
        select(DashboardTransaction.id).where(
            DashboardTransaction.user_id == user.id,
            DashboardTransaction.category_id == cat.id,
        )
    )
    used_budget = db.scalar(
        select(FinanceBudget.id).where(
            FinanceBudget.user_id == user.id, FinanceBudget.category_id == cat.id
        )
    )
    used_rec = db.scalar(
        select(RecurringTransaction.id).where(
            RecurringTransaction.user_id == user.id,
            RecurringTransaction.category_id == cat.id,
        )
    )
    used_bill = db.scalar(
        select(FinanceBill.id).where(
            FinanceBill.user_id == user.id, FinanceBill.category_id == cat.id
        )
    )
    if any(x is not None for x in (used_tx, used_budget, used_rec, used_bill)):
        raise HTTPException(
            409,
            f"Category '{cat.name}' is assigned to existing transactions, budgets, recurring schedules, or bills. Reassign those records or set the category to Inactive.",
        )
    db.delete(cat)
    db.commit()


# 3. Accounts, Payment Methods & Transfers Endpoints
@router.get("/accounts", response_model=list[FinanceAccountResponse])
def list_accounts(user: CurrentUser, db: Database):
    default_curr = ensure_finance_defaults(db, user.id)
    db.commit()
    currencies = get_currency_map(db, user.id)
    metrics = compute_account_metrics(db, user.id)
    pm_counts = dict(
        db.execute(
            select(PaymentMethod.linked_account_id, func.count(PaymentMethod.id))
            .where(
                PaymentMethod.user_id == user.id,
                PaymentMethod.linked_account_id.is_not(None),
            )
            .group_by(PaymentMethod.linked_account_id)
        ).all()
    )
    rows = db.scalars(
        select(FinanceAccount)
        .where(FinanceAccount.user_id == user.id)
        .order_by(FinanceAccount.is_default.desc(), FinanceAccount.id.asc())
    ).all()
    return [
        serialize_account(a, metrics, currencies, default_curr.code, pm_counts)
        for a in rows
    ]


@router.post("/accounts", response_model=FinanceAccountResponse, status_code=201)
def create_account(payload: FinanceAccountCreate, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    default_curr = ensure_default_currency(db, user.id)
    currencies = get_currency_map(db, user.id)
    curr_code = payload.currency_code.upper()
    if curr_code not in currencies:
        raise HTTPException(
            422,
            f"Currency '{curr_code}' is not configured. Add it in Currency Management first.",
        )

    akey = name_key(payload.name)
    dup = db.scalar(
        select(FinanceAccount.id).where(
            FinanceAccount.user_id == user.id, FinanceAccount.name_key == akey
        )
    )
    if dup is not None:
        raise HTTPException(
            409, f"An account named '{payload.name.strip()}' already exists."
        )

    now = datetime.now(UTC)
    if payload.is_default:
        for existing_acc in db.scalars(
            select(FinanceAccount).where(FinanceAccount.user_id == user.id)
        ).all():
            existing_acc.is_default = False

    acc = FinanceAccount(
        user_id=user.id,
        name=payload.name.strip(),
        name_key=akey,
        account_type=payload.account_type,
        currency_code=curr_code,
        opening_balance=q_money(
            payload.opening_balance, currencies[curr_code].decimal_precision
        ),
        institution=payload.institution.strip(),
        account_number_masked=payload.account_number_masked.strip(),
        color=payload.color.strip() or "#3b82f6",
        is_default=payload.is_default,
        description=payload.description.strip(),
        status=payload.status,
        created_at=now,
        updated_at=now,
    )
    db.add(acc)
    db.commit()
    metrics = compute_account_metrics(db, user.id)
    return serialize_account(acc, metrics, currencies, default_curr.code)


@router.get("/accounts/{account_id}", response_model=FinanceAccountResponse)
def get_account(account_id: PathId, user: CurrentUser, db: Database):
    default_curr = ensure_default_currency(db, user.id)
    currencies = get_currency_map(db, user.id)
    acc = db.scalar(
        select(FinanceAccount).where(
            FinanceAccount.id == account_id, FinanceAccount.user_id == user.id
        )
    )
    if acc is None:
        raise HTTPException(404, "Financial account not found.")
    metrics = compute_account_metrics(db, user.id)
    return serialize_account(acc, metrics, currencies, default_curr.code)


def account_used_by_personal_finance(db: Session, user_id: int, account_id: int) -> bool:
    return db.scalar(
        select(PersonalFinanceRecord.id)
        .where(
            PersonalFinanceRecord.user_id == user_id,
            PersonalFinanceRecord.kind.in_(("savings", "loans")),
            (PersonalFinanceRecord.details["account_id"].as_integer() == account_id)
            | (PersonalFinanceRecord.details["destination_account_id"].as_integer() == account_id),
        )
        .limit(1)
    ) is not None


@router.patch("/accounts/{account_id}", response_model=FinanceAccountResponse)
def update_account(
    account_id: PathId, payload: FinanceAccountUpdate, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    default_curr = ensure_default_currency(db, user.id)
    currencies = get_currency_map(db, user.id)
    acc = db.scalar(
        select(FinanceAccount).where(
            FinanceAccount.id == account_id, FinanceAccount.user_id == user.id
        )
    )
    if acc is None:
        raise HTTPException(404, "Financial account not found.")

    if payload.name is not None:
        akey = name_key(payload.name)
        dup = db.scalar(
            select(FinanceAccount.id).where(
                FinanceAccount.user_id == user.id,
                FinanceAccount.name_key == akey,
                FinanceAccount.id != acc.id,
            )
        )
        if dup is not None:
            raise HTTPException(
                409, f"An account named '{payload.name.strip()}' already exists."
            )
        acc.name = payload.name.strip()
        acc.name_key = akey

    if (
        payload.currency_code is not None
        and payload.currency_code.upper() != acc.currency_code
    ):
        has_tx = db.scalar(
            select(DashboardTransaction.id).where(
                DashboardTransaction.user_id == user.id,
                DashboardTransaction.account_id == acc.id,
            )
        )
        if has_tx is not None:
            raise HTTPException(
                409,
                "Cannot change the currency of an account that already has recorded transactions.",
            )
        if account_used_by_personal_finance(db, user.id, acc.id):
            raise HTTPException(409, "This account is linked to a savings goal or loan.")
        new_c = payload.currency_code.upper()
        if new_c not in currencies:
            raise HTTPException(422, f"Currency '{new_c}' is not configured.")
        acc.currency_code = new_c

    if payload.account_type is not None:
        acc.account_type = payload.account_type
    if payload.opening_balance is not None:
        acc.opening_balance = q_money(
            payload.opening_balance, currencies[acc.currency_code].decimal_precision
        )
    if payload.institution is not None:
        acc.institution = payload.institution.strip()
    if payload.account_number_masked is not None:
        acc.account_number_masked = payload.account_number_masked.strip()
    if payload.color is not None:
        acc.color = payload.color.strip()
    if payload.description is not None:
        acc.description = payload.description.strip()
    if payload.status is not None:
        acc.status = payload.status
    if payload.is_default is True:
        for other in db.scalars(
            select(FinanceAccount).where(FinanceAccount.user_id == user.id)
        ).all():
            other.is_default = other.id == acc.id
    elif payload.is_default is False:
        acc.is_default = False

    acc.updated_at = datetime.now(UTC)
    db.commit()
    metrics = compute_account_metrics(db, user.id)
    return serialize_account(acc, metrics, currencies, default_curr.code)


@router.post(
    "/accounts/{account_id}/adjust-balance", response_model=FinanceAccountResponse
)
def adjust_account_balance(
    account_id: PathId,
    payload: AccountBalanceAdjustRequest,
    user: CurrentUser,
    db: Database,
):
    lock_finance_owner(db, user.id)
    default_curr = ensure_finance_defaults(db, user.id)
    currencies = get_currency_map(db, user.id)
    acc = db.scalar(
        select(FinanceAccount).where(
            FinanceAccount.id == account_id, FinanceAccount.user_id == user.id
        )
    )
    if acc is None:
        raise HTTPException(404, "Financial account not found.")
    if acc.status != "Active":
        raise HTTPException(
            422, "Activate the account before recording a balance adjustment."
        )

    metrics = compute_account_metrics(db, user.id)
    ser = serialize_account(acc, metrics, currencies, default_curr.code)
    prec = currencies[acc.currency_code].decimal_precision
    current_bal = q_money(ser["current_balance"], prec)
    target_bal = q_money(payload.target_balance, prec)
    delta = q_money(target_bal - current_bal, prec)

    if delta == ZERO:
        return ser

    tx_type = "income" if delta > ZERO else "expense"
    adj_amt = abs(delta)
    adj_date = payload.adjustment_date or date.today()
    tx = create_finance_transaction(
        db,
        user.id,
        {
            "title": f"Balance Adjustment ({acc.name})",
            "type": tx_type,
            "category": "Balance Adjustment",
            "account_id": acc.id,
            "amount": adj_amt,
            "currency_code": acc.currency_code,
            "date": adj_date,
            "status": "Completed",
            "description": payload.reason,
        },
    )
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="account",
        record_id=acc.id,
        transaction_id=tx.id,
        display_id=acc.id,
        record_title=acc.name,
        account_name=acc.name,
        category_name="Balance Adjustment",
        activity_type="Account Balance Adjusted",
        description=f"Adjusted '{acc.name}' balance from {current_bal} {acc.currency_code} to {target_bal} {acc.currency_code}.",
        previous_value=f"{current_bal} {acc.currency_code}",
        new_value=f"{target_bal} {acc.currency_code}",
    )
    db.commit()
    new_metrics = compute_account_metrics(db, user.id)
    return serialize_account(acc, new_metrics, currencies, default_curr.code)


@router.delete("/accounts/{account_id}", status_code=204)
def delete_account(account_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    acc = db.scalar(
        select(FinanceAccount).where(
            FinanceAccount.id == account_id, FinanceAccount.user_id == user.id
        )
    )
    if acc is None:
        raise HTTPException(404, "Financial account not found.")

    used_tx = db.scalar(
        select(DashboardTransaction.id).where(
            DashboardTransaction.user_id == user.id,
            DashboardTransaction.account_id == acc.id,
        )
    )
    used_transfer = db.scalar(
        select(AccountTransfer.id).where(
            AccountTransfer.user_id == user.id,
            (AccountTransfer.from_account_id == acc.id)
            | (AccountTransfer.to_account_id == acc.id),
        )
    )
    used_rec = db.scalar(
        select(RecurringTransaction.id).where(
            RecurringTransaction.user_id == user.id,
            RecurringTransaction.account_id == acc.id,
        )
    )
    if account_used_by_personal_finance(db, user.id, acc.id):
        raise HTTPException(409, "This account is linked to a savings goal or loan.")
    if any(x is not None for x in (used_tx, used_transfer, used_rec)):
        raise HTTPException(
            409,
            f"Account '{acc.name}' has linked transactions, transfers, or recurring schedules. Set its status to Inactive instead of deleting.",
        )
    db.delete(acc)
    db.commit()


# Payment Methods
@router.get("/payment-methods", response_model=list[PaymentMethodResponse])
def list_payment_methods(user: CurrentUser, db: Database):
    ensure_finance_defaults(db, user.id)
    db.commit()
    accs = {
        a.id: a.name
        for a in db.scalars(
            select(FinanceAccount).where(FinanceAccount.user_id == user.id)
        ).all()
    }
    tx_counts = dict(
        db.execute(
            select(
                DashboardTransaction.payment_method_id,
                func.count(DashboardTransaction.id),
            )
            .where(
                DashboardTransaction.user_id == user.id,
                DashboardTransaction.bucket != "deleted",
                DashboardTransaction.payment_method_id.is_not(None),
            )
            .group_by(DashboardTransaction.payment_method_id)
        ).all()
    )
    rows = db.scalars(
        select(PaymentMethod)
        .where(PaymentMethod.user_id == user.id)
        .order_by(PaymentMethod.id.asc())
    ).all()
    return [
        {
            "id": p.id,
            "name": p.name,
            "method_type": p.method_type,
            "linked_account_id": p.linked_account_id,
            "linked_account_name": accs.get(p.linked_account_id, "")
            if p.linked_account_id
            else "",
            "description": p.description or "",
            "status": p.status,
            "transaction_count": int(tx_counts.get(p.id, 0)),
            "created_at": utc_iso(p.created_at) or "",
            "updated_at": utc_iso(p.updated_at) or "",
        }
        for p in rows
    ]


@router.post("/payment-methods", response_model=PaymentMethodResponse, status_code=201)
def create_payment_method(
    payload: PaymentMethodCreate, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    pkey = name_key(payload.name)
    dup = db.scalar(
        select(PaymentMethod.id).where(
            PaymentMethod.user_id == user.id, PaymentMethod.name_key == pkey
        )
    )
    if dup is not None:
        raise HTTPException(
            409, f"Payment method '{payload.name.strip()}' already exists."
        )

    linked_name = ""
    if payload.linked_account_id is not None:
        acc = db.scalar(
            select(FinanceAccount).where(
                FinanceAccount.id == payload.linked_account_id,
                FinanceAccount.user_id == user.id,
            )
        )
        if acc is None:
            raise HTTPException(404, "Linked account not found.")
        linked_name = acc.name

    now = datetime.now(UTC)
    pm = PaymentMethod(
        user_id=user.id,
        name=payload.name.strip(),
        name_key=pkey,
        method_type=payload.method_type,
        linked_account_id=payload.linked_account_id,
        description=payload.description.strip(),
        status=payload.status,
        created_at=now,
        updated_at=now,
    )
    db.add(pm)
    db.commit()
    return {
        "id": pm.id,
        "name": pm.name,
        "method_type": pm.method_type,
        "linked_account_id": pm.linked_account_id,
        "linked_account_name": linked_name,
        "description": pm.description or "",
        "status": pm.status,
        "transaction_count": 0,
        "created_at": utc_iso(pm.created_at) or "",
        "updated_at": utc_iso(pm.updated_at) or "",
    }


@router.patch("/payment-methods/{method_id}", response_model=PaymentMethodResponse)
def update_payment_method(
    method_id: PathId, payload: PaymentMethodUpdate, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    pm = db.scalar(
        select(PaymentMethod).where(
            PaymentMethod.id == method_id, PaymentMethod.user_id == user.id
        )
    )
    if pm is None:
        raise HTTPException(404, "Payment method not found.")

    if payload.name is not None:
        pkey = name_key(payload.name)
        dup = db.scalar(
            select(PaymentMethod.id).where(
                PaymentMethod.user_id == user.id,
                PaymentMethod.name_key == pkey,
                PaymentMethod.id != pm.id,
            )
        )
        if dup is not None:
            raise HTTPException(
                409, f"Payment method '{payload.name.strip()}' already exists."
            )
        pm.name = payload.name.strip()
        pm.name_key = pkey

    if payload.method_type is not None:
        pm.method_type = payload.method_type
    if payload.clear_linked_account:
        pm.linked_account_id = None
    elif payload.linked_account_id is not None:
        acc = db.scalar(
            select(FinanceAccount).where(
                FinanceAccount.id == payload.linked_account_id,
                FinanceAccount.user_id == user.id,
            )
        )
        if acc is None:
            raise HTTPException(404, "Linked account not found.")
        pm.linked_account_id = acc.id
    if payload.description is not None:
        pm.description = payload.description.strip()
    if payload.status is not None:
        pm.status = payload.status
    pm.updated_at = datetime.now(UTC)
    db.commit()

    linked_acc = (
        db.get(FinanceAccount, pm.linked_account_id) if pm.linked_account_id else None
    )
    tx_cnt = (
        db.scalar(
            select(func.count(DashboardTransaction.id)).where(
                DashboardTransaction.user_id == user.id,
                DashboardTransaction.bucket != "deleted",
                DashboardTransaction.payment_method_id == pm.id,
            )
        )
        or 0
    )
    return {
        "id": pm.id,
        "name": pm.name,
        "method_type": pm.method_type,
        "linked_account_id": pm.linked_account_id,
        "linked_account_name": linked_acc.name if linked_acc else "",
        "description": pm.description or "",
        "status": pm.status,
        "transaction_count": int(tx_cnt),
        "created_at": utc_iso(pm.created_at) or "",
        "updated_at": utc_iso(pm.updated_at) or "",
    }


@router.delete("/payment-methods/{method_id}", status_code=204)
def delete_payment_method(method_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    pm = db.scalar(
        select(PaymentMethod).where(
            PaymentMethod.id == method_id, PaymentMethod.user_id == user.id
        )
    )
    if pm is None:
        raise HTTPException(404, "Payment method not found.")
    used = db.scalar(
        select(DashboardTransaction.id).where(
            DashboardTransaction.user_id == user.id,
            DashboardTransaction.payment_method_id == pm.id,
        )
    )
    if used is not None:
        raise HTTPException(
            409,
            f"Payment method '{pm.name}' is referenced by existing transactions. Set it to Inactive instead.",
        )
    db.delete(pm)
    db.commit()


# Account Transfers
@router.get("/transfers", response_model=list[AccountTransferResponse])
def list_account_transfers(user: CurrentUser, db: Database):
    accs = {
        a.id: a.name
        for a in db.scalars(
            select(FinanceAccount).where(FinanceAccount.user_id == user.id)
        ).all()
    }
    rows = db.scalars(
        select(AccountTransfer)
        .where(
            AccountTransfer.user_id == user.id,
            AccountTransfer.bucket == "active",
        )
        .order_by(AccountTransfer.transfer_date.desc(), AccountTransfer.id.desc())
    ).all()
    return [
        {
            "id": tr.id,
            "from_account_id": tr.from_account_id,
            "from_account_name": accs.get(tr.from_account_id, ""),
            "to_account_id": tr.to_account_id,
            "to_account_name": accs.get(tr.to_account_id, ""),
            "amount": float(tr.amount),
            "from_currency": tr.from_currency,
            "to_currency": tr.to_currency,
            "exchange_rate": float(tr.exchange_rate),
            "converted_amount": float(tr.converted_amount),
            "fee_amount": float(tr.fee_amount),
            "transfer_date": tr.transfer_date.isoformat(),
            "reference_number": tr.reference_number or "",
            "description": tr.description or "",
            "outflow_tx_id": tr.outflow_tx_id,
            "inflow_tx_id": tr.inflow_tx_id,
            "fee_tx_id": tr.fee_tx_id,
            "status": tr.status,
            "created_at": utc_iso(tr.created_at) or "",
        }
        for tr in rows
    ]


@router.post("/transfers", response_model=AccountTransferResponse, status_code=201)
def create_transfer_endpoint(
    payload: AccountTransferCreate, user: CurrentUser, db: Database
):
    tr = create_account_transfer(db, user.id, payload.model_dump())
    db.commit()
    accs = {
        a.id: a.name
        for a in db.scalars(
            select(FinanceAccount).where(FinanceAccount.user_id == user.id)
        ).all()
    }
    return {
        "id": tr.id,
        "from_account_id": tr.from_account_id,
        "from_account_name": accs.get(tr.from_account_id, ""),
        "to_account_id": tr.to_account_id,
        "to_account_name": accs.get(tr.to_account_id, ""),
        "amount": float(tr.amount),
        "from_currency": tr.from_currency,
        "to_currency": tr.to_currency,
        "exchange_rate": float(tr.exchange_rate),
        "converted_amount": float(tr.converted_amount),
        "fee_amount": float(tr.fee_amount),
        "transfer_date": tr.transfer_date.isoformat(),
        "reference_number": tr.reference_number or "",
        "description": tr.description or "",
        "outflow_tx_id": tr.outflow_tx_id,
        "inflow_tx_id": tr.inflow_tx_id,
        "fee_tx_id": tr.fee_tx_id,
        "status": tr.status,
        "created_at": utc_iso(tr.created_at) or "",
    }


@router.delete("/transfers/{transfer_id}", status_code=204)
def delete_transfer_endpoint(transfer_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    tr = db.scalar(
        select(AccountTransfer).where(
            AccountTransfer.id == transfer_id,
            AccountTransfer.user_id == user.id,
            AccountTransfer.bucket == "active",
        )
    )
    if tr is None:
        raise HTTPException(404, "Transfer not found.")
    leg = db.scalar(
        select(DashboardTransaction).where(
            DashboardTransaction.user_id == user.id,
            DashboardTransaction.transfer_id == tr.id,
        )
    )
    if leg is not None:
        soft_delete_transaction(db, user.id, leg)
    else:
        tr.bucket = "deleted"
    db.commit()


# 4. Authenticated Receipt / Invoice Attachments
@router.post("/attachments", response_model=FinanceAttachmentResponse, status_code=201)
async def upload_attachment(
    user: CurrentUser,
    db: Database,
    file: Annotated[UploadFile, File(...)],
):
    raw_name = (file.filename or "attachment").strip()
    safe_base = (
        re.sub(r"[^A-Za-z0-9._-]", "_", FsPath(raw_name).name)[:180] or "receipt"
    )
    ext = FsPath(safe_base).suffix.lower()
    ctype = (file.content_type or "").lower()
    if ext not in ALLOWED_EXTENSIONS and ctype not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            422,
            "Unsupported attachment format. Upload a PDF, PNG, JPG, or WEBP file.",
        )
    if not ext:
        ext = ALLOWED_MIME_TYPES.get(ctype, ".pdf")
        safe_base = f"{safe_base}{ext}"

    data = await file.read(MAX_ATTACHMENT_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(422, "Uploaded file cannot be empty.")
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(422, "Attachment exceeds the 5 MB maximum file size.")

    stored_name = f"u{user.id}_{uuid4().hex}{ext}"
    dest = _storage_dir() / stored_name
    dest.write_bytes(data)

    att = FinanceAttachment(
        user_id=user.id,
        original_name=safe_base,
        stored_name=stored_name,
        content_type=ctype
        if ctype in ALLOWED_MIME_TYPES
        else "application/octet-stream",
        size_bytes=len(data),
        created_at=datetime.now(UTC),
    )
    db.add(att)
    db.commit()
    db.refresh(att)
    return serialize_attachment(att)


@router.get("/attachments/{attachment_id}/download")
def download_attachment(attachment_id: PathId, user: CurrentUser, db: Database):
    att = db.scalar(
        select(FinanceAttachment).where(
            FinanceAttachment.id == attachment_id,
            FinanceAttachment.user_id == user.id,
        )
    )
    if att is None:
        raise HTTPException(404, "Attachment not found.")
    path = _storage_dir() / FsPath(att.stored_name).name
    if not path.is_file():
        raise HTTPException(404, "Stored attachment file is missing.")
    return Response(
        content=path.read_bytes(),
        media_type=att.content_type or "application/octet-stream",
        headers={
            "Content-Disposition": f'inline; filename="{att.original_name}"',
            "X-Content-Type-Options": "nosniff",
        },
    )
