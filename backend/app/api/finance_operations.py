import re
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query
from fastapi.responses import Response
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.auth import get_current_user
from app.db.database import get_db
from app.models import (
    BillPayment,
    DashboardTransaction,
    FinanceAccount,
    FinanceBill,
    FinanceBudget,
    RecurringTransaction,
    SavedFinancialReport,
    TransactionActivity,
    TransactionCategory,
    User,
)
from app.schemas import MAX_RECORD_ID
from app.schemas.finance import (
    BillPayRequest,
    BillRescheduleRequest,
    BillsOverviewResponse,
    BudgetSummaryResponse,
    BulkTransactionActionRequest,
    FinanceBillCreate,
    FinanceBillResponse,
    FinanceBillUpdate,
    FinanceBudgetCreate,
    FinanceBudgetResponse,
    FinanceBudgetUpdate,
    FinanceTransactionCreate,
    FinanceTransactionResponse,
    FinanceTransactionStatusPatch,
    FinanceTransactionUpdate,
    FinancialAnalyticsResponse,
    FinancialReportGenerateRequest,
    RecurringTransactionCreate,
    RecurringTransactionResponse,
    RecurringTransactionUpdate,
    ReportFormatLiteral,
    SavedFinancialReportResponse,
    TransactionActivityResponse,
    TransactionHistoryListResponse,
    TransactionListResponse,
)
from app.services.finance.analytics_reports import (
    build_financial_analytics,
    export_snapshot_csv,
    export_snapshot_pdf,
    export_snapshot_xlsx,
    generate_report_snapshot,
)
from app.services.finance.ledger import (
    ALL_FINANCE_ACTIVITY_TYPES,
    ZERO,
    actor_name,
    archive_transaction,
    build_lookup_maps,
    create_finance_transaction,
    ensure_finance_defaults,
    ensure_no_overlapping_budget,
    evaluate_budgets_for_user,
    get_currency_map,
    get_or_create_tx_category,
    lock_finance_owner,
    owned_transaction,
    pay_finance_bill,
    permanently_delete_transaction,
    q_money,
    record_finance_activity,
    resolve_owned_account,
    resolve_owned_attachment,
    resolve_owned_payment_method,
    restore_transaction,
    serialize_bill,
    serialize_transaction,
    soft_delete_transaction,
    tx_amount_in_currency,
    unarchive_transaction,
    update_finance_transaction,
    utc_iso,
)
from app.services.finance.recurrence import (
    first_occurrence_on_or_after,
    generate_recurring_tx_now,
    process_due_recurring_transactions,
    serialize_recurring_transaction,
    within_end_limits,
)

router = APIRouter(prefix="/api/v1/finance", tags=["finance-operations"])
CurrentUser = Annotated[User, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]
PathId = Annotated[int, Path(ge=1, le=MAX_RECORD_ID)]
RequestKey = Annotated[UUID | None, Header(alias="Idempotency-Key")]


# ---------------------------------------------------------------------------
# 4-6 & 10-11. Transactions (All, Income, Expense, Achieved, Deleted)
# ---------------------------------------------------------------------------
@router.get("/transactions", response_model=TransactionListResponse)
def list_transactions(
    user: CurrentUser,
    db: Database,
    bucket: Annotated[
        str, Query(pattern=r"^(active|archived|deleted|non_deleted|all)$")
    ] = "active",
    tx_type: Annotated[
        str | None, Query(alias="type", pattern=r"^(income|expense)$")
    ] = None,
    category_id: Annotated[
        int | None, Query(alias="categoryId", ge=1, le=MAX_RECORD_ID)
    ] = None,
    account_id: Annotated[
        int | None, Query(alias="accountId", ge=1, le=MAX_RECORD_ID)
    ] = None,
    payment_method_id: Annotated[
        int | None, Query(alias="paymentMethodId", ge=1, le=MAX_RECORD_ID)
    ] = None,
    currency_code: Annotated[str | None, Query(alias="currencyCode")] = None,
    status: Annotated[
        str | None, Query(pattern=r"^(Completed|Pending|Cancelled)$")
    ] = None,
    search: Annotated[str | None, Query(max_length=200)] = None,
    start_date: Annotated[date | None, Query(alias="startDate")] = None,
    end_date: Annotated[date | None, Query(alias="endDate")] = None,
    min_amount: Annotated[Decimal | None, Query(alias="minAmount", ge=0)] = None,
    max_amount: Annotated[Decimal | None, Query(alias="maxAmount", ge=0)] = None,
    has_receipt: Annotated[bool | None, Query(alias="hasReceipt")] = None,
    include_transfers: Annotated[bool, Query(alias="includeTransfers")] = True,
    sort_by: Annotated[
        str,
        Query(
            alias="sortBy",
            pattern=r"^(id|date|amount|title|category|status|created_at)$",
        ),
    ] = "date",
    sort_dir: Annotated[str, Query(alias="sortDir", pattern=r"^(asc|desc)$")] = "desc",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(alias="pageSize", ge=1, le=200)] = 25,
):
    process_due_recurring_transactions(db, user.id)
    default_curr = ensure_finance_defaults(db, user.id)
    db.commit()

    currencies = get_currency_map(db, user.id)
    rep_code = default_curr.code.upper()
    prec = default_curr.decimal_precision
    symbol = default_curr.symbol
    lookups = build_lookup_maps(db, user.id)

    # Compute workspace summary cards across non-deleted records (plus bucket counts)
    all_user_txs = db.scalars(
        select(DashboardTransaction).where(DashboardTransaction.user_id == user.id)
    ).all()

    today = date.today()
    month_prefix = f"{today.year:04d}-{today.month:02d}"

    tot_inc = ZERO
    tot_exp = ZERO
    mo_inc = ZERO
    mo_exp = ZERO
    pend_cnt = 0
    pend_amt = ZERO
    comp_cnt = 0
    arch_cnt = 0
    del_cnt = 0
    inc_cnt_for_avg = 0
    exp_cnt_for_avg = 0

    for row in all_user_txs:
        if row.bucket == "deleted":
            del_cnt += 1
            continue
        if row.bucket == "archived":
            arch_cnt += 1
        if row.is_transfer:
            continue
        conv = tx_amount_in_currency(row, rep_code, currencies)
        if row.status == "Pending":
            pend_cnt += 1
            pend_amt = q_money(pend_amt + conv, prec)
        elif row.status == "Completed":
            comp_cnt += 1
            is_curr_month = row.date.strftime("%Y-%m") == month_prefix
            if row.type == "income":
                tot_inc = q_money(tot_inc + conv, prec)
                inc_cnt_for_avg += 1
                if is_curr_month:
                    mo_inc = q_money(mo_inc + conv, prec)
            else:
                tot_exp = q_money(tot_exp + conv, prec)
                exp_cnt_for_avg += 1
                if is_curr_month:
                    mo_exp = q_money(mo_exp + conv, prec)

    # Filter query for table & view-specific charts
    conds = [DashboardTransaction.user_id == user.id]
    if bucket == "active":
        conds.append(DashboardTransaction.bucket == "active")
    elif bucket == "archived":
        conds.append(DashboardTransaction.bucket == "archived")
    elif bucket == "deleted":
        conds.append(DashboardTransaction.bucket == "deleted")
    elif bucket == "non_deleted":
        conds.append(DashboardTransaction.bucket != "deleted")

    if tx_type:
        conds.append(DashboardTransaction.type == tx_type)
    if not include_transfers:
        conds.append(DashboardTransaction.is_transfer.is_(False))
    if category_id is not None:
        conds.append(DashboardTransaction.category_id == category_id)
    if account_id is not None:
        conds.append(DashboardTransaction.account_id == account_id)
    if payment_method_id is not None:
        conds.append(DashboardTransaction.payment_method_id == payment_method_id)
    if currency_code:
        conds.append(
            DashboardTransaction.currency_code == currency_code.strip().upper()
        )
    if status:
        conds.append(DashboardTransaction.status == status)
    if start_date is not None:
        conds.append(DashboardTransaction.date >= start_date)
    if end_date is not None:
        conds.append(DashboardTransaction.date <= end_date)
    if min_amount is not None:
        conds.append(DashboardTransaction.amount >= min_amount)
    if max_amount is not None:
        conds.append(DashboardTransaction.amount <= max_amount)
    if has_receipt is True:
        conds.append(DashboardTransaction.attachment_id.is_not(None))
    elif has_receipt is False:
        conds.append(DashboardTransaction.attachment_id.is_(None))
    if search and search.strip():
        term = f"%{search.strip()}%"
        conds.append(
            or_(
                DashboardTransaction.title.ilike(term),
                DashboardTransaction.description.ilike(term),
                DashboardTransaction.reference_number.ilike(term),
                DashboardTransaction.party.ilike(term),
                DashboardTransaction.category.ilike(term),
            )
        )

    sort_col = {
        "id": DashboardTransaction.id,
        "date": DashboardTransaction.date,
        "amount": DashboardTransaction.amount,
        "title": DashboardTransaction.title,
        "category": DashboardTransaction.category,
        "status": DashboardTransaction.status,
        "created_at": DashboardTransaction.created_at,
    }[sort_by]
    order_clause = (
        [sort_col.asc(), DashboardTransaction.id.asc()]
        if sort_dir == "asc"
        else [sort_col.desc(), DashboardTransaction.id.desc()]
    )

    filtered_all = db.scalars(
        select(DashboardTransaction).where(*conds).order_by(*order_clause)
    ).all()

    total_count = len(filtered_all)
    offset = (page - 1) * page_size
    page_rows = filtered_all[offset : offset + page_size]

    # Build monthly_series, category_breakdown, and account_breakdown from filtered non-transfer completed records
    by_month: dict[str, dict[str, Decimal]] = defaultdict(
        lambda: {"income": ZERO, "expense": ZERO}
    )
    by_cat: dict[str, Decimal] = defaultdict(lambda: ZERO)
    by_acc: dict[str, Decimal] = defaultdict(lambda: ZERO)

    for tx in filtered_all:
        if tx.is_transfer or tx.status != "Completed":
            continue
        conv = tx_amount_in_currency(tx, rep_code, currencies)
        mk = tx.date.strftime("%Y-%m")
        by_month[mk][tx.type] = q_money(by_month[mk][tx.type] + conv, prec)
        cat_label = (
            lookups["categories"][tx.category_id].name
            if tx.category_id and tx.category_id in lookups["categories"]
            else tx.category
        )
        acc_label = (
            lookups["accounts"][tx.account_id].name
            if tx.account_id and tx.account_id in lookups["accounts"]
            else "Unassigned"
        )
        by_cat[cat_label] = q_money(by_cat[cat_label] + conv, prec)
        by_acc[acc_label] = q_money(by_acc[acc_label] + conv, prec)

    cat_sorted = sorted(by_cat.items(), key=lambda kv: kv[1], reverse=True)
    top_cat_name, top_cat_amt = cat_sorted[0] if cat_sorted else ("—", ZERO)

    avg_inc = (
        q_money(tot_inc / Decimal(inc_cnt_for_avg), prec) if inc_cnt_for_avg else ZERO
    )
    avg_exp = (
        q_money(tot_exp / Decimal(exp_cnt_for_avg), prec) if exp_cnt_for_avg else ZERO
    )

    return {
        "items": [serialize_transaction(r, lookups) for r in page_rows],
        "total": total_count,
        "page": page,
        "page_size": page_size,
        "summary": {
            "reporting_currency": rep_code,
            "currency_symbol": symbol,
            "total_income": float(tot_inc),
            "total_expenses": float(tot_exp),
            "net_balance": float(q_money(tot_inc - tot_exp, prec)),
            "this_month_income": float(mo_inc),
            "this_month_expenses": float(mo_exp),
            "pending_count": pend_cnt,
            "pending_amount": float(pend_amt),
            "completed_count": comp_cnt,
            "archived_count": arch_cnt,
            "deleted_count": del_cnt,
            "average_income": float(avg_inc),
            "average_expense": float(avg_exp),
            "highest_category": top_cat_name,
            "highest_category_amount": float(top_cat_amt),
        },
        "monthly_series": [
            {
                "month": m,
                "income": float(by_month[m]["income"]),
                "expense": float(by_month[m]["expense"]),
                "amount": float(
                    by_month[m][tx_type]
                    if tx_type in {"income", "expense"}
                    else q_money(by_month[m]["income"] - by_month[m]["expense"], prec)
                ),
            }
            for m in sorted(by_month.keys())
        ],
        "category_breakdown": [
            {"category": k, "amount": float(v)} for k, v in cat_sorted
        ],
        "account_breakdown": [
            {"account": k, "amount": float(v)}
            for k, v in sorted(by_acc.items(), key=lambda kv: kv[1], reverse=True)
        ],
    }


@router.post(
    "/transactions", response_model=FinanceTransactionResponse, status_code=201
)
def create_transaction_endpoint(
    payload: FinanceTransactionCreate,
    user: CurrentUser,
    db: Database,
    request_key: RequestKey = None,
):
    tx = create_finance_transaction(
        db,
        user.id,
        payload.model_dump(),
        request_key=request_key,
        performed_by=user.full_name,
    )
    db.commit()
    db.refresh(tx)
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(tx, lookups)


@router.post("/transactions/bulk")
def bulk_transaction_action(
    payload: BulkTransactionActionRequest, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    processed = 0
    for tx_id in payload.ids:
        tx = db.scalar(
            select(DashboardTransaction).where(
                DashboardTransaction.id == tx_id,
                DashboardTransaction.user_id == user.id,
            )
        )
        if tx is None:
            continue
        if (
            payload.action == "archive"
            and tx.bucket == "active"
            and tx.status == "Completed"
        ):
            archive_transaction(db, user.id, tx, performed_by=user.full_name)
            processed += 1
        elif payload.action == "unarchive" and tx.bucket == "archived":
            unarchive_transaction(db, user.id, tx, performed_by=user.full_name)
            processed += 1
        elif payload.action == "delete" and tx.bucket != "deleted":
            soft_delete_transaction(db, user.id, tx, performed_by=user.full_name)
            processed += 1
        elif payload.action == "restore" and tx.bucket == "deleted":
            restore_transaction(db, user.id, tx, performed_by=user.full_name)
            processed += 1
        elif payload.action == "permanent_delete" and tx.bucket == "deleted":
            permanently_delete_transaction(db, user.id, tx, performed_by=user.full_name)
            processed += 1
    db.commit()
    return {"processedCount": processed, "action": payload.action}


@router.delete("/transactions/deleted/empty")
def empty_deleted_transactions(user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    deleted_rows = db.scalars(
        select(DashboardTransaction).where(
            DashboardTransaction.user_id == user.id,
            DashboardTransaction.bucket == "deleted",
        )
    ).all()
    count = 0
    for row in list(deleted_rows):
        # Check if still exists (in case paired transfer leg was deleted with its sibling)
        still_there = db.get(DashboardTransaction, row.id)
        if still_there is not None:
            permanently_delete_transaction(
                db, user.id, still_there, performed_by=user.full_name
            )
            count += 1
    db.commit()
    return {"deletedCount": count}


@router.get("/transactions/{tx_id}", response_model=FinanceTransactionResponse)
def get_transaction_endpoint(tx_id: PathId, user: CurrentUser, db: Database):
    tx = owned_transaction(db, user.id, tx_id)
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(tx, lookups)


@router.patch("/transactions/{tx_id}", response_model=FinanceTransactionResponse)
def update_transaction_endpoint(
    tx_id: PathId,
    payload: FinanceTransactionUpdate,
    user: CurrentUser,
    db: Database,
):
    tx = owned_transaction(db, user.id, tx_id)
    changes = payload.model_dump(exclude_unset=True)
    update_finance_transaction(db, user.id, tx, changes, performed_by=user.full_name)
    db.commit()
    db.refresh(tx)
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(tx, lookups)


@router.patch("/transactions/{tx_id}/status", response_model=FinanceTransactionResponse)
def patch_transaction_status_endpoint(
    tx_id: PathId,
    payload: FinanceTransactionStatusPatch,
    user: CurrentUser,
    db: Database,
):
    tx = owned_transaction(db, user.id, tx_id)
    update_finance_transaction(
        db, user.id, tx, {"status": payload.status}, performed_by=user.full_name
    )
    db.commit()
    db.refresh(tx)
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(tx, lookups)


@router.post(
    "/transactions/{tx_id}/duplicate",
    response_model=FinanceTransactionResponse,
    status_code=201,
)
def duplicate_transaction_endpoint(tx_id: PathId, user: CurrentUser, db: Database):
    src = owned_transaction(db, user.id, tx_id)
    if src.bucket == "deleted":
        raise HTTPException(409, "Cannot duplicate a deleted transaction.")
    if src.is_transfer:
        raise HTTPException(
            409, "Use Create Account Transfer to record a new transfer."
        )

    dup = create_finance_transaction(
        db,
        user.id,
        {
            "title": f"{src.title} (Copy)"[:120],
            "type": src.type,
            "category_id": src.category_id,
            "category": src.category,
            "account_id": src.account_id,
            "payment_method_id": src.payment_method_id,
            "amount": src.amount,
            "currency_code": src.currency_code,
            "date": date.today(),
            "transaction_time": src.transaction_time,
            "status": src.status,
            "description": src.description,
            "party": src.party,
            "notes": src.notes,
            "task_id": src.task_id,
        },
        performed_by=user.full_name,
    )
    db.commit()
    db.refresh(dup)
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(dup, lookups)


@router.post("/transactions/{tx_id}/archive", response_model=FinanceTransactionResponse)
def archive_transaction_endpoint(tx_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    tx = owned_transaction(db, user.id, tx_id)
    archive_transaction(db, user.id, tx, performed_by=user.full_name)
    db.commit()
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(tx, lookups)


@router.post(
    "/transactions/{tx_id}/unarchive", response_model=FinanceTransactionResponse
)
def unarchive_transaction_endpoint(tx_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    tx = owned_transaction(db, user.id, tx_id)
    unarchive_transaction(db, user.id, tx, performed_by=user.full_name)
    db.commit()
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(tx, lookups)


@router.delete("/transactions/{tx_id}", response_model=FinanceTransactionResponse)
def soft_delete_transaction_endpoint(tx_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    tx = owned_transaction(db, user.id, tx_id)
    soft_delete_transaction(db, user.id, tx, performed_by=user.full_name)
    db.commit()
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(tx, lookups)


@router.post("/transactions/{tx_id}/restore", response_model=FinanceTransactionResponse)
def restore_transaction_endpoint(tx_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    tx = owned_transaction(db, user.id, tx_id)
    restore_transaction(db, user.id, tx, performed_by=user.full_name)
    db.commit()
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(tx, lookups)


@router.delete("/transactions/{tx_id}/permanent", status_code=204)
def permanently_delete_transaction_endpoint(
    tx_id: PathId, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    tx = owned_transaction(db, user.id, tx_id)
    permanently_delete_transaction(db, user.id, tx, performed_by=user.full_name)
    db.commit()


# ---------------------------------------------------------------------------
# 7. Budget Management Endpoints
# ---------------------------------------------------------------------------
@router.get("/budgets", response_model=BudgetSummaryResponse)
def list_budgets(user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    default_curr = ensure_finance_defaults(db, user.id)
    budgets = evaluate_budgets_for_user(db, user.id)
    db.commit()

    prec = default_curr.decimal_precision
    active = [b for b in budgets if b["status"] == "Active"]
    tot_budgeted = q_money(
        sum((Decimal(str(b["converted_amount"])) for b in active), ZERO), prec
    )
    tot_spent = q_money(
        sum((Decimal(str(b["converted_spent"])) for b in active), ZERO), prec
    )
    return {
        "reporting_currency": default_curr.code,
        "currency_symbol": default_curr.symbol,
        "total_budgeted": float(tot_budgeted),
        "total_spent": float(tot_spent),
        "total_remaining": float(q_money(tot_budgeted - tot_spent, prec)),
        "active_count": len(active),
        "near_limit_count": sum(
            1 for b in active if b["health_status"] == "Near Limit"
        ),
        "exceeded_count": sum(1 for b in active if b["health_status"] == "Exceeded"),
        "budgets": budgets,
    }


@router.post("/budgets", response_model=FinanceBudgetResponse, status_code=201)
def create_budget(payload: FinanceBudgetCreate, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    ensure_finance_defaults(db, user.id)
    currencies = get_currency_map(db, user.id)
    curr_code = payload.currency_code.upper()
    if curr_code not in currencies:
        raise HTTPException(
            422, f"Currency '{curr_code}' is not configured in Currency Management."
        )

    cat = get_or_create_tx_category(
        db, user.id, "expense", category_id=payload.category_id
    )
    if payload.account_id is not None:
        resolve_owned_account(db, user.id, payload.account_id, require_active=False)

    if payload.status == "Active":
        ensure_no_overlapping_budget(
            db,
            user_id=user.id,
            category_id=cat.id,
            account_id=payload.account_id,
            start_date=payload.start_date,
            end_date=payload.end_date,
        )

    now = datetime.now(UTC)
    budget = FinanceBudget(
        user_id=user.id,
        name=payload.name.strip(),
        category_id=cat.id,
        account_id=payload.account_id,
        amount=q_money(payload.amount, currencies[curr_code].decimal_precision),
        currency_code=curr_code,
        period_type=payload.period_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        alert_threshold=payload.alert_threshold,
        notifications_enabled=payload.notifications_enabled,
        auto_renew=payload.auto_renew,
        description=payload.description.strip(),
        status=payload.status,
        created_at=now,
        updated_at=now,
    )
    db.add(budget)
    db.flush()
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="budget",
        record_id=budget.id,
        display_id=budget.id,
        record_title=budget.name,
        category_name=cat.name,
        activity_type="Budget Created",
        description=f"Created {budget.period_type.lower()} budget '{budget.name}' ({budget.amount} {curr_code}).",
        new_value=f"{budget.amount} {curr_code}",
        performed_by=user.full_name,
        when=now,
    )
    all_b = evaluate_budgets_for_user(db, user.id)
    db.commit()
    return next(b for b in all_b if b["id"] == budget.id)


@router.get("/budgets/{budget_id}", response_model=FinanceBudgetResponse)
def get_budget(budget_id: PathId, user: CurrentUser, db: Database):
    all_b = evaluate_budgets_for_user(db, user.id)
    db.commit()
    match = next((b for b in all_b if b["id"] == budget_id), None)
    if match is None:
        raise HTTPException(404, "Budget not found.")
    return match


@router.patch("/budgets/{budget_id}", response_model=FinanceBudgetResponse)
def update_budget(
    budget_id: PathId, payload: FinanceBudgetUpdate, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    currencies = get_currency_map(db, user.id)
    budget = db.scalar(
        select(FinanceBudget).where(
            FinanceBudget.id == budget_id, FinanceBudget.user_id == user.id
        )
    )
    if budget is None:
        raise HTTPException(404, "Budget not found.")

    new_cat_id = (
        payload.category_id if payload.category_id is not None else budget.category_id
    )
    cat = get_or_create_tx_category(db, user.id, "expense", category_id=new_cat_id)
    new_acc_id = (
        None
        if payload.clear_account
        else (
            payload.account_id if payload.account_id is not None else budget.account_id
        )
    )
    if new_acc_id is not None:
        resolve_owned_account(db, user.id, new_acc_id, require_active=False)

    new_start = (
        payload.start_date if payload.start_date is not None else budget.start_date
    )
    new_end = payload.end_date if payload.end_date is not None else budget.end_date
    if new_end < new_start:
        raise HTTPException(422, "Budget end date cannot be earlier than start date.")

    new_status = payload.status if payload.status is not None else budget.status
    if new_status == "Active":
        ensure_no_overlapping_budget(
            db,
            user_id=user.id,
            category_id=cat.id,
            account_id=new_acc_id,
            start_date=new_start,
            end_date=new_end,
            exclude_budget_id=budget.id,
        )

    old_amt = budget.amount
    if payload.name is not None:
        budget.name = payload.name.strip()
    budget.category_id = cat.id
    budget.account_id = new_acc_id
    if payload.currency_code is not None:
        cc = payload.currency_code.upper()
        if cc not in currencies:
            raise HTTPException(422, f"Currency '{cc}' is not configured.")
        budget.currency_code = cc
    if payload.amount is not None:
        budget.amount = q_money(
            payload.amount, currencies[budget.currency_code].decimal_precision
        )
    if payload.period_type is not None:
        budget.period_type = payload.period_type
    budget.start_date = new_start
    budget.end_date = new_end
    if payload.alert_threshold is not None:
        budget.alert_threshold = payload.alert_threshold
    if payload.notifications_enabled is not None:
        budget.notifications_enabled = payload.notifications_enabled
    if payload.auto_renew is not None:
        budget.auto_renew = payload.auto_renew
    if payload.description is not None:
        budget.description = payload.description.strip()
    budget.status = new_status
    budget.updated_at = datetime.now(UTC)

    record_finance_activity(
        db,
        user_id=user.id,
        record_type="budget",
        record_id=budget.id,
        display_id=budget.id,
        record_title=budget.name,
        category_name=cat.name,
        activity_type="Budget Updated",
        description=f"Updated budget '{budget.name}'.",
        previous_value=f"{old_amt} {budget.currency_code}",
        new_value=f"{budget.amount} {budget.currency_code}",
        performed_by=user.full_name,
    )
    all_b = evaluate_budgets_for_user(db, user.id)
    db.commit()
    return next(b for b in all_b if b["id"] == budget.id)


@router.post(
    "/budgets/{budget_id}/duplicate",
    response_model=FinanceBudgetResponse,
    status_code=201,
)
def duplicate_budget(budget_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    src = db.scalar(
        select(FinanceBudget).where(
            FinanceBudget.id == budget_id, FinanceBudget.user_id == user.id
        )
    )
    if src is None:
        raise HTTPException(404, "Budget not found.")
    span = max(1, (src.end_date - src.start_date).days + 1)
    n_start = src.end_date + timedelta(days=1)
    n_end = n_start + timedelta(days=span - 1)
    ensure_no_overlapping_budget(
        db,
        user_id=user.id,
        category_id=src.category_id,
        account_id=src.account_id,
        start_date=n_start,
        end_date=n_end,
    )
    now = datetime.now(UTC)
    dup = FinanceBudget(
        user_id=user.id,
        name=f"{src.name} (Next Period)"[:120],
        category_id=src.category_id,
        account_id=src.account_id,
        amount=src.amount,
        currency_code=src.currency_code,
        period_type=src.period_type,
        start_date=n_start,
        end_date=n_end,
        alert_threshold=src.alert_threshold,
        notifications_enabled=src.notifications_enabled,
        auto_renew=src.auto_renew,
        description=src.description,
        status="Active",
        created_at=now,
        updated_at=now,
    )
    db.add(dup)
    db.flush()
    all_b = evaluate_budgets_for_user(db, user.id)
    db.commit()
    return next(b for b in all_b if b["id"] == dup.id)


@router.delete("/budgets/{budget_id}", status_code=204)
def delete_budget(budget_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    budget = db.scalar(
        select(FinanceBudget).where(
            FinanceBudget.id == budget_id, FinanceBudget.user_id == user.id
        )
    )
    if budget is None:
        raise HTTPException(404, "Budget not found.")
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="budget",
        record_id=None,
        display_id=budget.id,
        record_title=budget.name,
        activity_type="Budget Deleted",
        description=f"Deleted budget '{budget.name}' (transactions preserved).",
        previous_value=f"{budget.amount} {budget.currency_code}",
        performed_by=user.full_name,
    )
    db.delete(budget)
    db.commit()


# ---------------------------------------------------------------------------
# 8. Recurring Transactions Endpoints
# ---------------------------------------------------------------------------
@router.get("/recurring", response_model=list[RecurringTransactionResponse])
def list_recurring_transactions(user: CurrentUser, db: Database):
    process_due_recurring_transactions(db, user.id)
    lookups = build_lookup_maps(db, user.id)
    rows = db.scalars(
        select(RecurringTransaction)
        .where(RecurringTransaction.user_id == user.id)
        .order_by(RecurringTransaction.id.desc())
    ).all()
    return [serialize_recurring_transaction(r, lookups) for r in rows]


@router.post("/recurring", response_model=RecurringTransactionResponse, status_code=201)
def create_recurring_transaction(
    payload: RecurringTransactionCreate, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    ensure_finance_defaults(db, user.id)
    currencies = get_currency_map(db, user.id)
    curr_code = payload.currency_code.upper()
    if curr_code not in currencies:
        raise HTTPException(422, f"Currency '{curr_code}' is not configured.")

    cat = get_or_create_tx_category(
        db, user.id, payload.type, category_id=payload.category_id
    )
    acc = resolve_owned_account(db, user.id, payload.account_id, require_active=True)
    pm = resolve_owned_payment_method(db, user.id, payload.payment_method_id)

    first_occ = first_occurrence_on_or_after(
        payload.start_date,
        payload.frequency,
        payload.days_of_week,
        payload.day_of_month,
    )
    now = datetime.now(UTC)
    rule = RecurringTransaction(
        user_id=user.id,
        title=payload.title.strip(),
        type=payload.type,
        category_id=cat.id,
        category=cat.name,
        account_id=acc.id,
        payment_method_id=pm.id if pm else None,
        amount=q_money(payload.amount, currencies[curr_code].decimal_precision),
        currency_code=curr_code,
        party=payload.party.strip(),
        start_date=payload.start_date,
        frequency=payload.frequency,
        repeat_interval=payload.repeat_interval,
        repeat_unit=payload.repeat_unit,
        days_of_week=payload.days_of_week,
        day_of_month=payload.day_of_month,
        end_type=payload.end_type,
        end_date=payload.end_date if payload.end_type == "on_date" else None,
        max_occurrences=(
            payload.max_occurrences if payload.end_type == "after_count" else None
        ),
        occurrences_generated=0,
        next_occurrence_date=first_occ,
        auto_complete=payload.auto_complete,
        reminder_days_before=payload.reminder_days_before,
        description=payload.description.strip(),
        timezone=payload.timezone or "UTC",
        status=payload.status,
        created_at=now,
        updated_at=now,
    )
    db.add(rule)
    db.flush()

    record_finance_activity(
        db,
        user_id=user.id,
        record_type="recurring",
        record_id=rule.id,
        display_id=rule.id,
        record_title=rule.title,
        account_name=acc.name,
        category_name=cat.name,
        activity_type="Recurring Transaction Created",
        description=f"Created {rule.frequency.lower()} recurring {rule.type} '{rule.title}' ({rule.amount} {curr_code}).",
        new_value=f"Next: {first_occ.isoformat()}",
        performed_by=user.full_name,
        when=now,
    )
    db.commit()

    # Catch up immediately if start_date <= today and Active
    process_due_recurring_transactions(db, user.id)
    db.refresh(rule)
    lookups = build_lookup_maps(db, user.id)
    return serialize_recurring_transaction(rule, lookups)


@router.get("/recurring/{recurring_id}")
def get_recurring_transaction(recurring_id: PathId, user: CurrentUser, db: Database):
    process_due_recurring_transactions(db, user.id)
    rule = db.scalar(
        select(RecurringTransaction).where(
            RecurringTransaction.id == recurring_id,
            RecurringTransaction.user_id == user.id,
        )
    )
    if rule is None:
        raise HTTPException(404, "Recurring transaction not found.")
    lookups = build_lookup_maps(db, user.id)
    gen_txs = db.scalars(
        select(DashboardTransaction)
        .where(
            DashboardTransaction.user_id == user.id,
            DashboardTransaction.recurring_tx_id == rule.id,
        )
        .order_by(DashboardTransaction.date.desc(), DashboardTransaction.id.desc())
    ).all()
    data = serialize_recurring_transaction(rule, lookups)
    data["generatedTransactions"] = [serialize_transaction(t, lookups) for t in gen_txs]
    return {
        "id": data["id"],
        "title": data["title"],
        "type": data["type"],
        "categoryId": data["category_id"],
        "category": data["category"],
        "accountId": data["account_id"],
        "accountName": data["account_name"],
        "paymentMethodId": data["payment_method_id"],
        "paymentMethodName": data["payment_method_name"],
        "amount": data["amount"],
        "currencyCode": data["currency_code"],
        "currencySymbol": data["currency_symbol"],
        "convertedAmount": data["converted_amount"],
        "reportingCurrency": data["reporting_currency"],
        "party": data["party"],
        "startDate": data["start_date"],
        "frequency": data["frequency"],
        "scheduleSummary": data["schedule_summary"],
        "repeatInterval": data["repeat_interval"],
        "repeatUnit": data["repeat_unit"],
        "daysOfWeek": data["days_of_week"],
        "dayOfMonth": data["day_of_month"],
        "endType": data["end_type"],
        "endDate": data["end_date"],
        "maxOccurrences": data["max_occurrences"],
        "occurrencesGenerated": data["occurrences_generated"],
        "nextOccurrenceDate": data["next_occurrence_date"],
        "lastGeneratedDate": data["last_generated_date"],
        "autoComplete": data["auto_complete"],
        "reminderDaysBefore": data["reminder_days_before"],
        "description": data["description"],
        "timezone": data["timezone"],
        "status": data["status"],
        "upcomingDates": data["upcoming_dates"],
        "createdAt": data["created_at"],
        "updatedAt": data["updated_at"],
        "generatedTransactions": [
            {
                "id": t["id"],
                "title": t["title"],
                "date": t["date"],
                "amount": t["amount"],
                "currencyCode": t["currency_code"],
                "currencySymbol": t["currency_symbol"],
                "status": t["status"],
                "bucket": t["bucket"],
            }
            for t in data["generatedTransactions"]
        ],
    }


@router.patch("/recurring/{recurring_id}", response_model=RecurringTransactionResponse)
def update_recurring_transaction(
    recurring_id: PathId,
    payload: RecurringTransactionUpdate,
    user: CurrentUser,
    db: Database,
):
    lock_finance_owner(db, user.id)
    currencies = get_currency_map(db, user.id)
    rule = db.scalar(
        select(RecurringTransaction).where(
            RecurringTransaction.id == recurring_id,
            RecurringTransaction.user_id == user.id,
        )
    )
    if rule is None:
        raise HTTPException(404, "Recurring transaction not found.")

    new_type = payload.type or rule.type
    if payload.category_id is not None or new_type != rule.type:
        cat = get_or_create_tx_category(
            db,
            user.id,
            new_type,
            category_id=payload.category_id,
            category_name=None if payload.category_id else rule.category,
        )
        rule.category_id = cat.id
        rule.category = cat.name
    rule.type = new_type

    if payload.account_id is not None:
        acc = resolve_owned_account(
            db, user.id, payload.account_id, require_active=True
        )
        rule.account_id = acc.id
    if payload.clear_payment_method:
        rule.payment_method_id = None
    elif payload.payment_method_id is not None:
        pm = resolve_owned_payment_method(db, user.id, payload.payment_method_id)
        rule.payment_method_id = pm.id if pm else None

    if payload.currency_code is not None:
        cc = payload.currency_code.upper()
        if cc not in currencies:
            raise HTTPException(422, f"Currency '{cc}' is not configured.")
        rule.currency_code = cc
    if payload.amount is not None:
        rule.amount = q_money(
            payload.amount, currencies[rule.currency_code].decimal_precision
        )
    if payload.title is not None:
        rule.title = payload.title.strip()
    if payload.party is not None:
        rule.party = payload.party.strip()
    if payload.description is not None:
        rule.description = payload.description.strip()
    if payload.auto_complete is not None:
        rule.auto_complete = payload.auto_complete
    if payload.reminder_days_before is not None:
        rule.reminder_days_before = payload.reminder_days_before
    if payload.timezone is not None:
        rule.timezone = payload.timezone

    schedule_changed = False
    for field in (
        "start_date",
        "frequency",
        "repeat_interval",
        "repeat_unit",
        "days_of_week",
        "day_of_month",
        "end_type",
        "end_date",
        "max_occurrences",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(rule, field, val)
            schedule_changed = True

    if rule.end_type == "on_date" and rule.end_date and rule.end_date < rule.start_date:
        raise HTTPException(422, "End date cannot be earlier than start date.")

    if schedule_changed and rule.status in {"Active", "Paused"}:
        anchor = max(rule.start_date, date.today())
        cand = first_occurrence_on_or_after(
            anchor, rule.frequency, rule.days_of_week, rule.day_of_month
        )
        rule.next_occurrence_date = (
            cand if within_end_limits(rule, cand, rule.occurrences_generated) else None
        )

    if payload.status is not None:
        rule.status = payload.status

    rule.updated_at = datetime.now(UTC)
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="recurring",
        record_id=rule.id,
        display_id=rule.id,
        record_title=rule.title,
        category_name=rule.category,
        activity_type="Recurring Transaction Updated",
        description=f"Updated recurring schedule '{rule.title}' (past generated transactions preserved).",
        new_value=f"{rule.amount} {rule.currency_code} ({rule.frequency})",
        performed_by=user.full_name,
    )
    db.commit()
    lookups = build_lookup_maps(db, user.id)
    return serialize_recurring_transaction(rule, lookups)


@router.post(
    "/recurring/{recurring_id}/pause", response_model=RecurringTransactionResponse
)
def pause_recurring(recurring_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    rule = db.scalar(
        select(RecurringTransaction).where(
            RecurringTransaction.id == recurring_id,
            RecurringTransaction.user_id == user.id,
        )
    )
    if rule is None:
        raise HTTPException(404, "Recurring transaction not found.")
    rule.status = "Paused"
    rule.updated_at = datetime.now(UTC)
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="recurring",
        record_id=rule.id,
        display_id=rule.id,
        record_title=rule.title,
        category_name=rule.category,
        activity_type="Recurring Transaction Paused",
        description=f"Paused recurring schedule '{rule.title}'.",
        previous_value="Active",
        new_value="Paused",
        performed_by=user.full_name,
    )
    db.commit()
    lookups = build_lookup_maps(db, user.id)
    return serialize_recurring_transaction(rule, lookups)


@router.post(
    "/recurring/{recurring_id}/resume", response_model=RecurringTransactionResponse
)
def resume_recurring(recurring_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    rule = db.scalar(
        select(RecurringTransaction).where(
            RecurringTransaction.id == recurring_id,
            RecurringTransaction.user_id == user.id,
        )
    )
    if rule is None:
        raise HTTPException(404, "Recurring transaction not found.")
    if rule.next_occurrence_date is None or rule.next_occurrence_date < date.today():
        rule.next_occurrence_date = first_occurrence_on_or_after(
            max(rule.start_date, date.today()),
            rule.frequency,
            rule.days_of_week,
            rule.day_of_month,
        )
    rule.status = "Active"
    rule.updated_at = datetime.now(UTC)
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="recurring",
        record_id=rule.id,
        display_id=rule.id,
        record_title=rule.title,
        category_name=rule.category,
        activity_type="Recurring Transaction Resumed",
        description=f"Resumed recurring schedule '{rule.title}'.",
        previous_value="Paused",
        new_value="Active",
        performed_by=user.full_name,
    )
    db.commit()
    process_due_recurring_transactions(db, user.id)
    db.refresh(rule)
    lookups = build_lookup_maps(db, user.id)
    return serialize_recurring_transaction(rule, lookups)


@router.post(
    "/recurring/{recurring_id}/stop", response_model=RecurringTransactionResponse
)
def stop_recurring(recurring_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    rule = db.scalar(
        select(RecurringTransaction).where(
            RecurringTransaction.id == recurring_id,
            RecurringTransaction.user_id == user.id,
        )
    )
    if rule is None:
        raise HTTPException(404, "Recurring transaction not found.")
    rule.status = "Stopped"
    rule.next_occurrence_date = None
    rule.updated_at = datetime.now(UTC)
    db.commit()
    lookups = build_lookup_maps(db, user.id)
    return serialize_recurring_transaction(rule, lookups)


@router.post(
    "/recurring/{recurring_id}/generate-now",
    response_model=FinanceTransactionResponse,
    status_code=201,
)
def generate_recurring_now_endpoint(
    recurring_id: PathId, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    rule = db.scalar(
        select(RecurringTransaction).where(
            RecurringTransaction.id == recurring_id,
            RecurringTransaction.user_id == user.id,
        )
    )
    if rule is None:
        raise HTTPException(404, "Recurring transaction not found.")
    tx = generate_recurring_tx_now(
        db, user.id, rule, performed_by=actor_name(db, user.id)
    )
    lookups = build_lookup_maps(db, user.id)
    return serialize_transaction(tx, lookups)


@router.delete("/recurring/{recurring_id}", status_code=204)
def delete_recurring_transaction(recurring_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    rule = db.scalar(
        select(RecurringTransaction).where(
            RecurringTransaction.id == recurring_id,
            RecurringTransaction.user_id == user.id,
        )
    )
    if rule is None:
        raise HTTPException(404, "Recurring transaction not found.")
    db.delete(rule)
    db.commit()


# ---------------------------------------------------------------------------
# 9. Bills & Upcoming Transactions Endpoints
# ---------------------------------------------------------------------------
@router.get("/bills", response_model=BillsOverviewResponse)
def list_bills(user: CurrentUser, db: Database):
    process_due_recurring_transactions(db, user.id)
    default_curr = ensure_finance_defaults(db, user.id)
    db.commit()

    prec = default_curr.decimal_precision
    lookups = build_lookup_maps(db, user.id)
    bills = db.scalars(
        select(FinanceBill)
        .where(FinanceBill.user_id == user.id, FinanceBill.bucket == "active")
        .order_by(FinanceBill.due_date.asc(), FinanceBill.id.asc())
    ).all()
    payments_map: dict[int, list[BillPayment]] = defaultdict(list)
    for p in db.scalars(
        select(BillPayment)
        .where(BillPayment.user_id == user.id)
        .order_by(BillPayment.payment_date.desc(), BillPayment.id.desc())
    ).all():
        payments_map[p.bill_id].append(p)

    ser_bills = [serialize_bill(b, lookups, payments_map) for b in bills]
    today = date.today()
    week_end = today + timedelta(days=7)
    curr_month = f"{today.year:04d}-{today.month:02d}"

    overdue_cnt = 0
    overdue_amt = ZERO
    today_cnt = 0
    today_amt = ZERO
    week_cnt = 0
    week_amt = ZERO
    month_cnt = 0
    month_amt = ZERO
    paid_mo_cnt = 0
    paid_mo_amt = ZERO
    total_upcoming = ZERO

    for sb in ser_bills:
        rem = Decimal(str(sb["converted_remaining"]))
        ds = sb["display_status"]
        d_obj = date.fromisoformat(sb["due_date"])
        if ds == "Overdue":
            overdue_cnt += 1
            overdue_amt = q_money(overdue_amt + rem, prec)
            total_upcoming = q_money(total_upcoming + rem, prec)
        elif ds == "Due Today":
            today_cnt += 1
            today_amt = q_money(today_amt + rem, prec)
            week_cnt += 1
            week_amt = q_money(week_amt + rem, prec)
            total_upcoming = q_money(total_upcoming + rem, prec)
        elif ds in {"Unpaid", "Partially Paid"}:
            total_upcoming = q_money(total_upcoming + rem, prec)
            if today < d_obj <= week_end:
                week_cnt += 1
                week_amt = q_money(week_amt + rem, prec)
        if ds in {"Overdue", "Due Today", "Unpaid", "Partially Paid"} and sb[
            "due_date"
        ].startswith(curr_month):
            month_cnt += 1
            month_amt = q_money(month_amt + rem, prec)
        if (
            sb["status"] == "Paid"
            and sb["paid_at"]
            and sb["paid_at"].startswith(curr_month)
        ):
            paid_mo_cnt += 1
            fake_tx = DashboardTransaction(
                amount=Decimal(str(sb["paid_amount"])),
                currency_code=sb["currency_code"],
                reporting_currency=sb["currency_code"],
                converted_amount=Decimal(str(sb["paid_amount"])),
            )
            paid_mo_amt = q_money(
                paid_mo_amt
                + tx_amount_in_currency(
                    fake_tx, default_curr.code, lookups["currencies"]
                ),
                prec,
            )

    rec_rules = db.scalars(
        select(RecurringTransaction).where(
            RecurringTransaction.user_id == user.id,
            RecurringTransaction.status == "Active",
            RecurringTransaction.next_occurrence_date.is_not(None),
        )
    ).all()
    upcoming_rec = [
        serialize_recurring_transaction(r, lookups)
        for r in sorted(rec_rules, key=lambda x: x.next_occurrence_date or date.max)[
            :10
        ]
    ]

    return {
        "reporting_currency": default_curr.code,
        "currency_symbol": default_curr.symbol,
        "overdue_count": overdue_cnt,
        "overdue_amount": float(overdue_amt),
        "due_today_count": today_cnt,
        "due_today_amount": float(today_amt),
        "due_this_week_count": week_cnt,
        "due_this_week_amount": float(week_amt),
        "due_this_month_count": month_cnt,
        "due_this_month_amount": float(month_amt),
        "paid_this_month_count": paid_mo_cnt,
        "paid_this_month_amount": float(paid_mo_amt),
        "total_upcoming_obligations": float(total_upcoming),
        "bills": ser_bills,
        "upcoming_recurring": upcoming_rec,
    }


@router.post("/bills", response_model=FinanceBillResponse, status_code=201)
def create_bill(payload: FinanceBillCreate, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    ensure_finance_defaults(db, user.id)
    currencies = get_currency_map(db, user.id)
    curr_code = payload.currency_code.upper()
    if curr_code not in currencies:
        raise HTTPException(422, f"Currency '{curr_code}' is not configured.")

    cat = get_or_create_tx_category(
        db, user.id, "expense", category_id=payload.category_id
    )
    if payload.expected_account_id is not None:
        resolve_owned_account(
            db, user.id, payload.expected_account_id, require_active=False
        )
    if payload.payment_method_id is not None:
        resolve_owned_payment_method(db, user.id, payload.payment_method_id)
    if payload.attachment_id is not None:
        resolve_owned_attachment(db, user.id, payload.attachment_id)

    now = datetime.now(UTC)
    rem_date = payload.due_date - timedelta(days=payload.reminder_days_before)
    bill = FinanceBill(
        user_id=user.id,
        name=payload.name.strip(),
        category_id=cat.id,
        category=cat.name,
        payee=payload.payee.strip(),
        amount=q_money(payload.amount, currencies[curr_code].decimal_precision),
        paid_amount=ZERO,
        currency_code=curr_code,
        expected_account_id=payload.expected_account_id,
        payment_method_id=payload.payment_method_id,
        issue_date=payload.issue_date,
        due_date=payload.due_date,
        priority=payload.priority,
        reference_number=payload.reference_number.strip(),
        is_recurring=payload.is_recurring,
        recurrence_frequency=payload.recurrence_frequency
        if payload.is_recurring
        else None,
        reminder_days_before=payload.reminder_days_before,
        reminder_date=rem_date,
        attachment_id=payload.attachment_id,
        description=payload.description.strip(),
        status="Unpaid",
        bucket="active",
        created_at=now,
        updated_at=now,
    )
    db.add(bill)
    db.flush()
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="bill",
        record_id=bill.id,
        display_id=bill.id,
        record_title=bill.name,
        category_name=cat.name,
        activity_type="Bill Created",
        description=f"Created bill '{bill.name}' due {bill.due_date.isoformat()} ({bill.amount} {curr_code}).",
        new_value=f"{bill.amount} {curr_code} (Due {bill.due_date.isoformat()})",
        performed_by=user.full_name,
        when=now,
    )
    db.commit()
    lookups = build_lookup_maps(db, user.id)
    return serialize_bill(bill, lookups, {})


@router.get("/bills/{bill_id}", response_model=FinanceBillResponse)
def get_bill(bill_id: PathId, user: CurrentUser, db: Database):
    bill = db.scalar(
        select(FinanceBill).where(
            FinanceBill.id == bill_id,
            FinanceBill.user_id == user.id,
            FinanceBill.bucket == "active",
        )
    )
    if bill is None:
        raise HTTPException(404, "Bill not found.")
    payments = db.scalars(
        select(BillPayment)
        .where(BillPayment.user_id == user.id, BillPayment.bill_id == bill.id)
        .order_by(BillPayment.payment_date.desc(), BillPayment.id.desc())
    ).all()
    lookups = build_lookup_maps(db, user.id)
    return serialize_bill(bill, lookups, {bill.id: list(payments)})


@router.patch("/bills/{bill_id}", response_model=FinanceBillResponse)
def update_bill(
    bill_id: PathId, payload: FinanceBillUpdate, user: CurrentUser, db: Database
):
    lock_finance_owner(db, user.id)
    currencies = get_currency_map(db, user.id)
    bill = db.scalar(
        select(FinanceBill).where(
            FinanceBill.id == bill_id,
            FinanceBill.user_id == user.id,
            FinanceBill.bucket == "active",
        )
    )
    if bill is None:
        raise HTTPException(404, "Bill not found.")

    if payload.category_id is not None:
        cat = get_or_create_tx_category(
            db, user.id, "expense", category_id=payload.category_id
        )
        bill.category_id = cat.id
        bill.category = cat.name
    if payload.clear_expected_account:
        bill.expected_account_id = None
    elif payload.expected_account_id is not None:
        resolve_owned_account(
            db, user.id, payload.expected_account_id, require_active=False
        )
        bill.expected_account_id = payload.expected_account_id
    if payload.clear_payment_method:
        bill.payment_method_id = None
    elif payload.payment_method_id is not None:
        resolve_owned_payment_method(db, user.id, payload.payment_method_id)
        bill.payment_method_id = payload.payment_method_id
    if payload.clear_attachment:
        bill.attachment_id = None
    elif payload.attachment_id is not None:
        resolve_owned_attachment(db, user.id, payload.attachment_id)
        bill.attachment_id = payload.attachment_id

    if payload.currency_code is not None:
        cc = payload.currency_code.upper()
        if cc not in currencies:
            raise HTTPException(422, f"Currency '{cc}' is not configured.")
        bill.currency_code = cc
    if payload.amount is not None:
        new_amt = q_money(
            payload.amount, currencies[bill.currency_code].decimal_precision
        )
        if new_amt < bill.paid_amount:
            raise HTTPException(
                422,
                f"Bill amount ({new_amt}) cannot be less than already paid amount ({bill.paid_amount}).",
            )
        bill.amount = new_amt
        if bill.status != "Cancelled":
            bill.status = (
                "Paid"
                if bill.paid_amount >= bill.amount
                else ("Partially Paid" if bill.paid_amount > ZERO else "Unpaid")
            )

    if payload.name is not None:
        bill.name = payload.name.strip()
    if payload.payee is not None:
        bill.payee = payload.payee.strip()
    if payload.issue_date is not None:
        bill.issue_date = payload.issue_date
    if payload.due_date is not None:
        bill.due_date = payload.due_date
    if bill.issue_date and bill.due_date < bill.issue_date:
        raise HTTPException(422, "Due date cannot be earlier than issue date.")
    if payload.priority is not None:
        bill.priority = payload.priority
    if payload.reference_number is not None:
        bill.reference_number = payload.reference_number.strip()
    if payload.is_recurring is not None:
        bill.is_recurring = payload.is_recurring
    if payload.recurrence_frequency is not None:
        bill.recurrence_frequency = payload.recurrence_frequency
    if payload.reminder_days_before is not None:
        bill.reminder_days_before = payload.reminder_days_before
    bill.reminder_date = bill.due_date - timedelta(days=bill.reminder_days_before or 0)
    if payload.description is not None:
        bill.description = payload.description.strip()
    if payload.status is not None:
        bill.status = payload.status
    bill.updated_at = datetime.now(UTC)
    db.commit()

    payments = db.scalars(
        select(BillPayment).where(
            BillPayment.user_id == user.id, BillPayment.bill_id == bill.id
        )
    ).all()
    lookups = build_lookup_maps(db, user.id)
    return serialize_bill(bill, lookups, {bill.id: list(payments)})


@router.post("/bills/{bill_id}/pay", response_model=FinanceBillResponse)
def pay_bill_endpoint(
    bill_id: PathId,
    payload: BillPayRequest,
    user: CurrentUser,
    db: Database,
    request_key: RequestKey = None,
):
    bill = db.scalar(
        select(FinanceBill).where(
            FinanceBill.id == bill_id,
            FinanceBill.user_id == user.id,
            FinanceBill.bucket == "active",
        )
    )
    if bill is None:
        raise HTTPException(404, "Bill not found.")
    pay_finance_bill(
        db,
        user.id,
        bill,
        payload.model_dump(),
        request_key=request_key,
        performed_by=user.full_name,
    )
    db.commit()
    payments = db.scalars(
        select(BillPayment)
        .where(BillPayment.user_id == user.id, BillPayment.bill_id == bill.id)
        .order_by(BillPayment.payment_date.desc(), BillPayment.id.desc())
    ).all()
    lookups = build_lookup_maps(db, user.id)
    return serialize_bill(bill, lookups, {bill.id: list(payments)})


@router.post("/bills/{bill_id}/reschedule", response_model=FinanceBillResponse)
def reschedule_bill_endpoint(
    bill_id: PathId,
    payload: BillRescheduleRequest,
    user: CurrentUser,
    db: Database,
):
    lock_finance_owner(db, user.id)
    bill = db.scalar(
        select(FinanceBill).where(
            FinanceBill.id == bill_id,
            FinanceBill.user_id == user.id,
            FinanceBill.bucket == "active",
        )
    )
    if bill is None:
        raise HTTPException(404, "Bill not found.")
    if bill.issue_date and payload.due_date < bill.issue_date:
        raise HTTPException(422, "Due date cannot be earlier than issue date.")
    old_due = bill.due_date.isoformat()
    bill.due_date = payload.due_date
    bill.reminder_date = payload.due_date - timedelta(
        days=bill.reminder_days_before or 0
    )
    bill.updated_at = datetime.now(UTC)
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="bill",
        record_id=bill.id,
        display_id=bill.id,
        record_title=bill.name,
        category_name=bill.category,
        activity_type="Bill Rescheduled",
        description=f"Rescheduled bill '{bill.name}' from {old_due} to {payload.due_date.isoformat()}.",
        previous_value=old_due,
        new_value=payload.due_date.isoformat(),
        performed_by=user.full_name,
    )
    db.commit()
    payments = db.scalars(
        select(BillPayment).where(
            BillPayment.user_id == user.id, BillPayment.bill_id == bill.id
        )
    ).all()
    lookups = build_lookup_maps(db, user.id)
    return serialize_bill(bill, lookups, {bill.id: list(payments)})


@router.post("/bills/{bill_id}/cancel", response_model=FinanceBillResponse)
def cancel_bill_endpoint(bill_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    bill = db.scalar(
        select(FinanceBill).where(
            FinanceBill.id == bill_id,
            FinanceBill.user_id == user.id,
            FinanceBill.bucket == "active",
        )
    )
    if bill is None:
        raise HTTPException(404, "Bill not found.")
    old_st = bill.status
    bill.status = "Cancelled"
    bill.updated_at = datetime.now(UTC)
    record_finance_activity(
        db,
        user_id=user.id,
        record_type="bill",
        record_id=bill.id,
        display_id=bill.id,
        record_title=bill.name,
        category_name=bill.category,
        activity_type="Bill Cancelled",
        description=f"Cancelled bill '{bill.name}'.",
        previous_value=old_st,
        new_value="Cancelled",
        performed_by=user.full_name,
    )
    db.commit()
    payments = db.scalars(
        select(BillPayment).where(
            BillPayment.user_id == user.id, BillPayment.bill_id == bill.id
        )
    ).all()
    lookups = build_lookup_maps(db, user.id)
    return serialize_bill(bill, lookups, {bill.id: list(payments)})


@router.delete("/bills/{bill_id}", status_code=204)
def delete_bill_endpoint(bill_id: PathId, user: CurrentUser, db: Database):
    lock_finance_owner(db, user.id)
    bill = db.scalar(
        select(FinanceBill).where(
            FinanceBill.id == bill_id,
            FinanceBill.user_id == user.id,
            FinanceBill.bucket == "active",
        )
    )
    if bill is None:
        raise HTTPException(404, "Bill not found.")
    bill.bucket = "deleted"
    bill.deleted_at = datetime.now(UTC)
    db.commit()


# ---------------------------------------------------------------------------
# 12. Transaction History (Immutable Financial Audit Log)
# ---------------------------------------------------------------------------
def _resolve_activity_link(
    entry: TransactionActivity,
    tx_buckets: dict[int, str],
    existing_budgets: set[int],
    existing_recurring: set[int],
    existing_bills: set[int],
    existing_accounts: set[int],
) -> tuple[bool, str | None]:
    if entry.transaction_id and entry.transaction_id in tx_buckets:
        b = tx_buckets[entry.transaction_id]
        if b == "deleted":
            return True, f"/finance/deleted-transactions/{entry.transaction_id}"
        if b == "archived":
            return True, f"/finance/archived-transactions/{entry.transaction_id}"
        return True, f"/finance/all-transactions/{entry.transaction_id}"
    if entry.record_type == "budget" and entry.record_id in existing_budgets:
        return True, f"/finance/budget-management/{entry.record_id}"
    if entry.record_type == "recurring" and entry.record_id in existing_recurring:
        return True, f"/finance/recurring-transactions/{entry.record_id}"
    if entry.record_type == "bill" and entry.record_id in existing_bills:
        return True, f"/finance/bills-upcoming-transactions/{entry.record_id}"
    if entry.record_type == "account" and entry.record_id in existing_accounts:
        return True, f"/finance/accounts-payment-methods/accounts/{entry.record_id}"
    return False, None


@router.get("/history", response_model=TransactionHistoryListResponse)
def list_transaction_history(
    user: CurrentUser,
    db: Database,
    search: Annotated[str | None, Query(max_length=200)] = None,
    activity_type: Annotated[str | None, Query(alias="activityType")] = None,
    record_type: Annotated[str | None, Query(alias="recordType")] = None,
    transaction_id: Annotated[
        int | None, Query(alias="transactionId", ge=1, le=MAX_RECORD_ID)
    ] = None,
    account_name: Annotated[str | None, Query(alias="accountName")] = None,
    category_name: Annotated[str | None, Query(alias="categoryName")] = None,
    start_date: Annotated[date | None, Query(alias="startDate")] = None,
    end_date: Annotated[date | None, Query(alias="endDate")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(alias="pageSize", ge=1, le=200)] = 25,
):
    conds = [TransactionActivity.user_id == user.id]
    if activity_type:
        conds.append(TransactionActivity.activity_type == activity_type)
    if record_type:
        conds.append(TransactionActivity.record_type == record_type)
    if transaction_id is not None:
        conds.append(TransactionActivity.transaction_id == transaction_id)
    if account_name:
        conds.append(TransactionActivity.account_name == account_name)
    if category_name:
        conds.append(TransactionActivity.category_name == category_name)
    if start_date is not None:
        conds.append(
            TransactionActivity.created_at
            >= datetime.combine(start_date, datetime.min.time(), tzinfo=UTC)
        )
    if end_date is not None:
        conds.append(
            TransactionActivity.created_at
            <= datetime.combine(end_date, datetime.max.time(), tzinfo=UTC)
        )
    if search and search.strip():
        term = f"%{search.strip()}%"
        conds.append(
            or_(
                TransactionActivity.record_title.ilike(term),
                TransactionActivity.description.ilike(term),
                TransactionActivity.activity_type.ilike(term),
            )
        )

    total = db.scalar(select(func.count(TransactionActivity.id)).where(*conds)) or 0
    rows = db.scalars(
        select(TransactionActivity)
        .where(*conds)
        .order_by(TransactionActivity.created_at.desc(), TransactionActivity.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    tx_buckets = dict(
        db.execute(
            select(DashboardTransaction.id, DashboardTransaction.bucket).where(
                DashboardTransaction.user_id == user.id
            )
        ).all()
    )
    existing_budgets = set(
        db.scalars(
            select(FinanceBudget.id).where(FinanceBudget.user_id == user.id)
        ).all()
    )
    existing_recurring = set(
        db.scalars(
            select(RecurringTransaction.id).where(
                RecurringTransaction.user_id == user.id
            )
        ).all()
    )
    existing_bills = set(
        db.scalars(
            select(FinanceBill.id).where(
                FinanceBill.user_id == user.id, FinanceBill.bucket == "active"
            )
        ).all()
    )
    existing_accounts = set(
        db.scalars(
            select(FinanceAccount.id).where(FinanceAccount.user_id == user.id)
        ).all()
    )

    items = []
    for r in rows:
        avail, route = _resolve_activity_link(
            r,
            tx_buckets,
            existing_budgets,
            existing_recurring,
            existing_bills,
            existing_accounts,
        )
        items.append(
            {
                "id": r.id,
                "record_type": r.record_type,
                "record_id": r.record_id,
                "transaction_id": r.transaction_id,
                "display_id": r.display_id,
                "record_title": r.record_title,
                "account_name": r.account_name,
                "category_name": r.category_name,
                "activity_type": r.activity_type,
                "description": r.description,
                "previous_value": r.previous_value,
                "new_value": r.new_value,
                "changed_fields": r.changed_fields or {},
                "performed_by": r.performed_by,
                "record_available": avail,
                "record_route": route,
                "created_at": utc_iso(r.created_at) or "",
            }
        )

    return {
        "items": items,
        "total": int(total),
        "page": page,
        "page_size": page_size,
        "activity_types": ALL_FINANCE_ACTIVITY_TYPES,
    }


@router.get("/history/{activity_id}", response_model=TransactionActivityResponse)
def get_transaction_activity(activity_id: PathId, user: CurrentUser, db: Database):
    r = db.scalar(
        select(TransactionActivity).where(
            TransactionActivity.id == activity_id,
            TransactionActivity.user_id == user.id,
        )
    )
    if r is None:
        raise HTTPException(404, "Activity log entry not found.")

    tx_buckets = dict(
        db.execute(
            select(DashboardTransaction.id, DashboardTransaction.bucket).where(
                DashboardTransaction.user_id == user.id
            )
        ).all()
    )
    existing_budgets = set(
        db.scalars(
            select(FinanceBudget.id).where(FinanceBudget.user_id == user.id)
        ).all()
    )
    existing_recurring = set(
        db.scalars(
            select(RecurringTransaction.id).where(
                RecurringTransaction.user_id == user.id
            )
        ).all()
    )
    existing_bills = set(
        db.scalars(
            select(FinanceBill.id).where(
                FinanceBill.user_id == user.id, FinanceBill.bucket == "active"
            )
        ).all()
    )
    existing_accounts = set(
        db.scalars(
            select(FinanceAccount.id).where(FinanceAccount.user_id == user.id)
        ).all()
    )
    avail, route = _resolve_activity_link(
        r,
        tx_buckets,
        existing_budgets,
        existing_recurring,
        existing_bills,
        existing_accounts,
    )
    return {
        "id": r.id,
        "record_type": r.record_type,
        "record_id": r.record_id,
        "transaction_id": r.transaction_id,
        "display_id": r.display_id,
        "record_title": r.record_title,
        "account_name": r.account_name,
        "category_name": r.category_name,
        "activity_type": r.activity_type,
        "description": r.description,
        "previous_value": r.previous_value,
        "new_value": r.new_value,
        "changed_fields": r.changed_fields or {},
        "performed_by": r.performed_by,
        "record_available": avail,
        "record_route": route,
        "created_at": utc_iso(r.created_at) or "",
    }


# ---------------------------------------------------------------------------
# 13 & 14. Financial Analytics & Financial Reports
# ---------------------------------------------------------------------------
@router.get("/analytics", response_model=FinancialAnalyticsResponse)
def get_financial_analytics(
    user: CurrentUser,
    db: Database,
    start_date: Annotated[date | None, Query(alias="startDate")] = None,
    end_date: Annotated[date | None, Query(alias="endDate")] = None,
    account_id: Annotated[
        int | None, Query(alias="accountId", ge=1, le=MAX_RECORD_ID)
    ] = None,
    category_id: Annotated[
        int | None, Query(alias="categoryId", ge=1, le=MAX_RECORD_ID)
    ] = None,
    reporting_currency: Annotated[str | None, Query(alias="reportingCurrency")] = None,
):
    process_due_recurring_transactions(db, user.id)
    ensure_finance_defaults(db, user.id)
    today = date.today()
    resolved_end = end_date or today
    resolved_start = start_date or date(today.year, 1, 1)
    if resolved_end < resolved_start:
        raise HTTPException(422, "End date cannot be earlier than start date.")
    result = build_financial_analytics(
        db,
        user.id,
        start_date=resolved_start,
        end_date=resolved_end,
        account_id=account_id,
        category_id=category_id,
        reporting_currency=reporting_currency,
    )
    db.commit()
    return result


def _serialize_saved_report(rep: SavedFinancialReport, currencies: dict) -> dict:
    cc = rep.reporting_currency.upper()
    sym = currencies[cc].symbol if cc in currencies else "$"
    return {
        "id": rep.id,
        "name": rep.name,
        "report_type": rep.report_type,
        "start_date": rep.start_date.isoformat(),
        "end_date": rep.end_date.isoformat(),
        "account_id": rep.account_id,
        "category_id": rep.category_id,
        "transaction_type": rep.transaction_type,
        "reporting_currency": cc,
        "currency_symbol": sym,
        "include_charts": bool(rep.include_charts),
        "include_details": bool(rep.include_details),
        "include_summary": bool(rep.include_summary),
        "preferred_format": rep.preferred_format,
        "filters_json": rep.filters_json or {},
        "snapshot_json": rep.snapshot_json or {},
        "generated_at": utc_iso(rep.generated_at) or "",
        "created_at": utc_iso(rep.created_at) or "",
    }


@router.get("/reports", response_model=list[SavedFinancialReportResponse])
def list_saved_reports(user: CurrentUser, db: Database):
    currencies = get_currency_map(db, user.id)
    rows = db.scalars(
        select(SavedFinancialReport)
        .where(SavedFinancialReport.user_id == user.id)
        .order_by(SavedFinancialReport.id.desc())
    ).all()
    return [_serialize_saved_report(r, currencies) for r in rows]


@router.post("/reports/generate")
def generate_financial_report_endpoint(
    payload: FinancialReportGenerateRequest, user: CurrentUser, db: Database
):
    default_curr = ensure_finance_defaults(db, user.id)
    currencies = get_currency_map(db, user.id)
    rep_curr = (payload.reporting_currency or default_curr.code).upper()
    if rep_curr not in currencies:
        raise HTTPException(422, f"Currency '{rep_curr}' is not configured.")

    snapshot = generate_report_snapshot(
        db,
        user.id,
        report_type=payload.report_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        account_id=payload.account_id,
        category_id=payload.category_id,
        transaction_type=payload.transaction_type,
        reporting_currency=rep_curr,
        include_charts=payload.include_charts,
        include_details=payload.include_details,
        include_summary=payload.include_summary,
    )

    saved_id: int | None = None
    report_name = (
        payload.name.strip()
        or f"{payload.report_type} ({payload.start_date.isoformat()} to {payload.end_date.isoformat()})"
    )[:140]

    if payload.save_report:
        now = datetime.now(UTC)
        acc_name = ""
        cat_name = ""
        if payload.account_id:
            acc = db.get(FinanceAccount, payload.account_id)
            acc_name = acc.name if acc and acc.user_id == user.id else ""
        if payload.category_id:
            cat = db.get(TransactionCategory, payload.category_id)
            cat_name = cat.name if cat and cat.user_id == user.id else ""

        saved = SavedFinancialReport(
            user_id=user.id,
            name=report_name,
            report_type=payload.report_type,
            start_date=payload.start_date,
            end_date=payload.end_date,
            account_id=payload.account_id,
            category_id=payload.category_id,
            transaction_type=payload.transaction_type,
            reporting_currency=rep_curr,
            include_charts=payload.include_charts,
            include_details=payload.include_details,
            include_summary=payload.include_summary,
            preferred_format=payload.preferred_format,
            filters_json={
                "accountName": acc_name,
                "categoryName": cat_name,
                "transactionType": payload.transaction_type,
            },
            snapshot_json=snapshot,
            generated_at=now,
            created_at=now,
        )
        db.add(saved)
        db.commit()
        saved_id = saved.id
    else:
        db.commit()

    return {
        "savedReportId": saved_id,
        "name": report_name,
        "preferredFormat": payload.preferred_format,
        "snapshot": snapshot,
    }


def _export_response(title: str, snapshot: dict, fmt: str) -> Response:
    slug = re.sub(r"[^A-Za-z0-9_-]+", "_", title).strip("_")[:80] or "financial_report"
    if fmt == "CSV":
        content = export_snapshot_csv(title, snapshot)
        return Response(
            content=content,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{slug}.csv"'},
        )
    if fmt == "Excel":
        content = export_snapshot_xlsx(title, snapshot)
        return Response(
            content=content,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{slug}.xlsx"'},
        )
    content = export_snapshot_pdf(title, snapshot)
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{slug}.pdf"'},
    )


@router.post("/reports/export")
def export_adhoc_report(
    payload: FinancialReportGenerateRequest,
    user: CurrentUser,
    db: Database,
    export_format: Annotated[ReportFormatLiteral | None, Query(alias="format")] = None,
):
    default_curr = ensure_finance_defaults(db, user.id)
    rep_curr = (payload.reporting_currency or default_curr.code).upper()
    snapshot = generate_report_snapshot(
        db,
        user.id,
        report_type=payload.report_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        account_id=payload.account_id,
        category_id=payload.category_id,
        transaction_type=payload.transaction_type,
        reporting_currency=rep_curr,
        include_charts=payload.include_charts,
        include_details=payload.include_details,
        include_summary=payload.include_summary,
    )
    db.commit()
    title = (
        payload.name.strip()
        or f"{payload.report_type} ({payload.start_date.isoformat()} to {payload.end_date.isoformat()})"
    )
    return _export_response(title, snapshot, export_format or payload.preferred_format)


@router.get("/reports/{report_id}", response_model=SavedFinancialReportResponse)
def get_saved_report(report_id: PathId, user: CurrentUser, db: Database):
    currencies = get_currency_map(db, user.id)
    rep = db.scalar(
        select(SavedFinancialReport).where(
            SavedFinancialReport.id == report_id,
            SavedFinancialReport.user_id == user.id,
        )
    )
    if rep is None:
        raise HTTPException(404, "Saved financial report not found.")
    return _serialize_saved_report(rep, currencies)


@router.get("/reports/{report_id}/export")
def export_saved_report(
    report_id: PathId,
    user: CurrentUser,
    db: Database,
    export_format: Annotated[ReportFormatLiteral | None, Query(alias="format")] = None,
):
    rep = db.scalar(
        select(SavedFinancialReport).where(
            SavedFinancialReport.id == report_id,
            SavedFinancialReport.user_id == user.id,
        )
    )
    if rep is None:
        raise HTTPException(404, "Saved financial report not found.")
    fmt = export_format or rep.preferred_format
    return _export_response(rep.name, rep.snapshot_json or {}, fmt)


@router.delete("/reports/{report_id}", status_code=204)
def delete_saved_report(report_id: PathId, user: CurrentUser, db: Database):
    rep = db.scalar(
        select(SavedFinancialReport).where(
            SavedFinancialReport.id == report_id,
            SavedFinancialReport.user_id == user.id,
        )
    )
    if rep is None:
        raise HTTPException(404, "Saved financial report not found.")
    db.delete(rep)
    db.commit()
