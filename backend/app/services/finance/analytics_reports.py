import csv
import io
import zipfile
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from xml.sax.saxutils import escape as xml_escape

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    BillPayment,
    DashboardTransaction,
    FinanceAccount,
    FinanceBill,
    RecurringTransaction,
)
from app.services.finance.ledger import (
    CENT,
    ZERO,
    build_lookup_maps,
    compute_account_metrics,
    ensure_default_currency,
    evaluate_budgets_for_user,
    get_currency_map,
    q_money,
    serialize_account,
    serialize_bill,
    serialize_transaction,
    tx_amount_in_currency,
    utc_iso,
)
from app.services.finance.recurrence import serialize_recurring_transaction


def _month_key(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def _pct_change(curr: Decimal, prev: Decimal) -> float:
    if prev == ZERO:
        return 100.0 if curr > ZERO else 0.0
    return float(
        ((curr - prev) / prev * Decimal(100)).quantize(CENT, rounding=ROUND_HALF_UP)
    )


def build_financial_analytics(
    db: Session,
    user_id: int,
    *,
    start_date: date,
    end_date: date,
    account_id: int | None = None,
    category_id: int | None = None,
    reporting_currency: str | None = None,
) -> dict:
    default_curr = ensure_default_currency(db, user_id)
    currencies = get_currency_map(db, user_id)
    rep_code = (reporting_currency or default_curr.code).strip().upper()
    rep_obj = currencies.get(rep_code, default_curr)
    rep_code = rep_obj.code.upper()
    prec = rep_obj.decimal_precision
    symbol = rep_obj.symbol

    lookups = build_lookup_maps(db, user_id)

    # Active + Archived completed non-transfer transactions for realized financial performance
    tx_conditions = [
        DashboardTransaction.user_id == user_id,
        DashboardTransaction.bucket != "deleted",
        DashboardTransaction.status == "Completed",
        DashboardTransaction.is_transfer.is_(False),
        DashboardTransaction.date >= start_date,
        DashboardTransaction.date <= end_date,
    ]
    if account_id is not None:
        tx_conditions.append(DashboardTransaction.account_id == account_id)
    if category_id is not None:
        tx_conditions.append(DashboardTransaction.category_id == category_id)

    txs = db.scalars(
        select(DashboardTransaction)
        .where(*tx_conditions)
        .order_by(DashboardTransaction.date.asc(), DashboardTransaction.id.asc())
    ).all()

    # Previous period of identical length for growth / MoM comparison
    span_days = max(1, (end_date - start_date).days + 1)
    prev_end = start_date - timedelta(days=1)
    prev_start = prev_end - timedelta(days=span_days - 1)
    prev_conditions = [
        DashboardTransaction.user_id == user_id,
        DashboardTransaction.bucket != "deleted",
        DashboardTransaction.status == "Completed",
        DashboardTransaction.is_transfer.is_(False),
        DashboardTransaction.date >= prev_start,
        DashboardTransaction.date <= prev_end,
    ]
    if account_id is not None:
        prev_conditions.append(DashboardTransaction.account_id == account_id)
    if category_id is not None:
        prev_conditions.append(DashboardTransaction.category_id == category_id)
    prev_txs = db.scalars(select(DashboardTransaction).where(*prev_conditions)).all()

    total_income = ZERO
    total_expenses = ZERO
    recurring_expense = ZERO
    onetime_expense = ZERO
    recurring_income = ZERO
    onetime_income = ZERO

    by_month: dict[str, dict[str, Decimal]] = defaultdict(
        lambda: {"income": ZERO, "expense": ZERO}
    )
    by_day: dict[str, dict[str, Decimal]] = defaultdict(
        lambda: {"income": ZERO, "expense": ZERO}
    )
    exp_by_cat: dict[str, Decimal] = defaultdict(lambda: ZERO)
    inc_by_cat: dict[str, Decimal] = defaultdict(lambda: ZERO)
    inc_by_party: dict[str, Decimal] = defaultdict(lambda: ZERO)
    pm_usage: dict[str, dict[str, Decimal | int]] = defaultdict(
        lambda: {"amount": ZERO, "count": 0}
    )

    largest_expense: tuple[Decimal, DashboardTransaction | None] = (ZERO, None)
    largest_income: tuple[Decimal, DashboardTransaction | None] = (ZERO, None)

    for tx in txs:
        amt = tx_amount_in_currency(tx, rep_code, currencies)
        mk = _month_key(tx.date)
        dk = tx.date.isoformat()
        cat_label = (
            lookups["categories"][tx.category_id].name
            if tx.category_id and tx.category_id in lookups["categories"]
            else tx.category
        )
        pm_label = (
            lookups["payment_methods"][tx.payment_method_id].name
            if tx.payment_method_id
            and tx.payment_method_id in lookups["payment_methods"]
            else "Direct / Unspecified"
        )
        pm_usage[pm_label]["amount"] = q_money(
            Decimal(pm_usage[pm_label]["amount"]) + amt, prec
        )
        pm_usage[pm_label]["count"] = int(pm_usage[pm_label]["count"]) + 1

        if tx.type == "income":
            total_income = q_money(total_income + amt, prec)
            by_month[mk]["income"] = q_money(by_month[mk]["income"] + amt, prec)
            by_day[dk]["income"] = q_money(by_day[dk]["income"] + amt, prec)
            inc_by_cat[cat_label] = q_money(inc_by_cat[cat_label] + amt, prec)
            src_label = tx.party.strip() or cat_label
            inc_by_party[src_label] = q_money(inc_by_party[src_label] + amt, prec)
            if tx.recurring_tx_id:
                recurring_income = q_money(recurring_income + amt, prec)
            else:
                onetime_income = q_money(onetime_income + amt, prec)
            if amt > largest_income[0]:
                largest_income = (amt, tx)
        else:
            total_expenses = q_money(total_expenses + amt, prec)
            by_month[mk]["expense"] = q_money(by_month[mk]["expense"] + amt, prec)
            by_day[dk]["expense"] = q_money(by_day[dk]["expense"] + amt, prec)
            exp_by_cat[cat_label] = q_money(exp_by_cat[cat_label] + amt, prec)
            if tx.recurring_tx_id:
                recurring_expense = q_money(recurring_expense + amt, prec)
            else:
                onetime_expense = q_money(onetime_expense + amt, prec)
            if amt > largest_expense[0]:
                largest_expense = (amt, tx)

    prev_income = ZERO
    prev_expense = ZERO
    for tx in prev_txs:
        amt = tx_amount_in_currency(tx, rep_code, currencies)
        if tx.type == "income":
            prev_income = q_money(prev_income + amt, prec)
        else:
            prev_expense = q_money(prev_expense + amt, prec)

    net_cash_flow = q_money(total_income - total_expenses, prec)
    prev_net = q_money(prev_income - prev_expense, prec)
    savings_rate = (
        float(
            (net_cash_flow / total_income * Decimal(100)).quantize(
                CENT, rounding=ROUND_HALF_UP
            )
        )
        if total_income > ZERO
        else 0.0
    )

    # Account balances
    acc_metrics = compute_account_metrics(db, user_id)
    accounts = db.scalars(
        select(FinanceAccount)
        .where(FinanceAccount.user_id == user_id)
        .order_by(FinanceAccount.id.asc())
    ).all()
    serialized_accounts = [
        serialize_account(a, acc_metrics, currencies, rep_code)
        for a in accounts
        if account_id is None or a.id == account_id
    ]
    total_account_balances = q_money(
        sum(
            (
                Decimal(str(a["converted_balance"]))
                for a in serialized_accounts
                if a["status"] == "Active"
            ),
            ZERO,
        ),
        prec,
    )

    # Budgets
    evaluated_budgets = evaluate_budgets_for_user(db, user_id)
    active_budgets = [b for b in evaluated_budgets if b["status"] == "Active"]
    exceeded_budgets = [b for b in active_budgets if b["health_status"] == "Exceeded"]
    near_budgets = [b for b in active_budgets if b["health_status"] == "Near Limit"]

    # Upcoming bills
    open_bills = db.scalars(
        select(FinanceBill).where(
            FinanceBill.user_id == user_id,
            FinanceBill.bucket == "active",
            FinanceBill.status.in_(["Unpaid", "Partially Paid"]),
        )
    ).all()
    upcoming_bills_total = ZERO
    for bill in open_bills:
        rem = max(ZERO, Decimal(bill.amount) - Decimal(bill.paid_amount))
        fake_tx = DashboardTransaction(
            amount=rem,
            currency_code=bill.currency_code,
            reporting_currency=bill.currency_code,
            converted_amount=rem,
        )
        upcoming_bills_total = q_money(
            upcoming_bills_total + tx_amount_in_currency(fake_tx, rep_code, currencies),
            prec,
        )

    mom_expense_pct = _pct_change(total_expenses, prev_expense)
    mom_income_pct = _pct_change(total_income, prev_income)
    growth_pct = _pct_change(net_cash_flow, prev_net)

    # Chart 1 & 7: Income vs Expense & Monthly Spending Comparison
    sorted_months = sorted(by_month.keys())
    income_vs_expense = [
        {
            "period": m,
            "income": float(by_month[m]["income"]),
            "expense": float(by_month[m]["expense"]),
            "net": float(q_money(by_month[m]["income"] - by_month[m]["expense"], prec)),
        }
        for m in sorted_months
    ]

    # Chart 2: Cash Flow Trend (cumulative daily/period cash flow)
    running_net = ZERO
    cash_flow_trend = []
    for dk in sorted(by_day.keys()):
        day_net = q_money(by_day[dk]["income"] - by_day[dk]["expense"], prec)
        running_net = q_money(running_net + day_net, prec)
        cash_flow_trend.append(
            {
                "date": dk,
                "income": float(by_day[dk]["income"]),
                "expense": float(by_day[dk]["expense"]),
                "netCashFlow": float(day_net),
                "cumulativeCashFlow": float(running_net),
            }
        )

    # Chart 3 & 10: Expense Breakdown by Category & Top Expense Categories
    exp_cat_sorted = sorted(exp_by_cat.items(), key=lambda kv: kv[1], reverse=True)
    expense_by_category = [
        {
            "category": name,
            "amount": float(val),
            "sharePercent": float(
                (val / total_expenses * Decimal(100)).quantize(
                    CENT, rounding=ROUND_HALF_UP
                )
            )
            if total_expenses > ZERO
            else 0.0,
        }
        for name, val in exp_cat_sorted
    ]
    top_expense_categories = expense_by_category[:5]

    # Chart 4: Income Breakdown by Category
    inc_cat_sorted = sorted(inc_by_cat.items(), key=lambda kv: kv[1], reverse=True)
    income_by_category = [
        {
            "category": name,
            "amount": float(val),
            "sharePercent": float(
                (val / total_income * Decimal(100)).quantize(
                    CENT, rounding=ROUND_HALF_UP
                )
            )
            if total_income > ZERO
            else 0.0,
        }
        for name, val in inc_cat_sorted
    ]

    # Chart 5: Account Balance Comparison
    account_balances = [
        {
            "account": a["name"],
            "accountType": a["account_type"],
            "balance": a["converted_balance"],
            "nativeBalance": a["current_balance"],
            "currency": a["currency_code"],
        }
        for a in serialized_accounts
    ]

    # Chart 6: Budget vs Actual Spending
    budget_vs_actual = [
        {
            "budget": b["name"],
            "category": b["category_name"],
            "budgeted": b["converted_amount"],
            "actual": b["converted_spent"],
            "usagePercent": b["usage_percent"],
            "status": b["health_status"],
        }
        for b in active_budgets
    ]

    # Chart 8: Payment Method Usage
    payment_method_usage = [
        {
            "method": pm_name,
            "amount": float(vals["amount"]),
            "count": int(vals["count"]),
        }
        for pm_name, vals in sorted(
            pm_usage.items(), key=lambda kv: Decimal(kv[1]["amount"]), reverse=True
        )
    ]

    # Chart 9: Recurring vs One-Time Expenses & Income
    recurring_vs_onetime = [
        {
            "label": "Recurring Expenses",
            "type": "expense",
            "amount": float(recurring_expense),
        },
        {
            "label": "One-Time Expenses",
            "type": "expense",
            "amount": float(onetime_expense),
        },
        {
            "label": "Recurring Income",
            "type": "income",
            "amount": float(recurring_income),
        },
        {
            "label": "One-Time Income",
            "type": "income",
            "amount": float(onetime_income),
        },
    ]

    # Section 13.5: 9 Financial Insights
    avg_daily_spend = q_money(total_expenses / Decimal(span_days), prec)
    top_exp_cat = exp_cat_sorted[0] if exp_cat_sorted else ("None", ZERO)
    top_inc_src = (
        max(inc_by_party.items(), key=lambda kv: kv[1])
        if inc_by_party
        else ("None", ZERO)
    )

    insights = [
        {
            "key": "highest_spending_category",
            "title": "Highest Spending Category",
            "value": f"{top_exp_cat[0]} ({symbol}{top_exp_cat[1]})"
            if top_exp_cat[1] > ZERO
            else "No expenses recorded",
            "severity": "warning" if top_exp_cat[1] > ZERO else "neutral",
        },
        {
            "key": "highest_income_source",
            "title": "Highest Income Source",
            "value": f"{top_inc_src[0]} ({symbol}{top_inc_src[1]})"
            if top_inc_src[1] > ZERO
            else "No income recorded",
            "severity": "positive" if top_inc_src[1] > ZERO else "neutral",
        },
        {
            "key": "mom_expense_change",
            "title": "Period-over-Period Expense Change",
            "value": f"{mom_expense_pct:+.2f}% vs prior {span_days} days ({symbol}{prev_expense})",
            "severity": "warning" if mom_expense_pct > 10 else "positive",
        },
        {
            "key": "mom_income_change",
            "title": "Period-over-Period Income Change",
            "value": f"{mom_income_pct:+.2f}% vs prior {span_days} days ({symbol}{prev_income})",
            "severity": "positive" if mom_income_pct >= 0 else "warning",
        },
        {
            "key": "budget_overrun_warnings",
            "title": "Budget Overrun Warnings",
            "value": (
                f"{len(exceeded_budgets)} exceeded, {len(near_budgets)} near threshold"
                if (exceeded_budgets or near_budgets)
                else f"All {len(active_budgets)} active budget(s) within healthy limits"
            ),
            "severity": "danger"
            if exceeded_budgets
            else ("warning" if near_budgets else "positive"),
        },
        {
            "key": "upcoming_bill_pressure",
            "title": "Upcoming Bill Pressure",
            "value": (
                f"{symbol}{upcoming_bills_total} due across {len(open_bills)} unpaid bill(s) vs {symbol}{total_account_balances} available"
            ),
            "severity": "danger"
            if upcoming_bills_total > total_account_balances
            else "positive",
        },
        {
            "key": "average_daily_spending",
            "title": "Average Daily Spending",
            "value": f"{symbol}{avg_daily_spend} / day over {span_days} day(s)",
            "severity": "neutral",
        },
        {
            "key": "largest_single_expense",
            "title": "Largest Single Expense",
            "value": (
                f"{largest_expense[1].title} ({symbol}{largest_expense[0]} on {largest_expense[1].date.isoformat()})"
                if largest_expense[1] is not None
                else "None in period"
            ),
            "severity": "neutral",
        },
        {
            "key": "largest_single_income",
            "title": "Largest Single Income",
            "value": (
                f"{largest_income[1].title} ({symbol}{largest_income[0]} on {largest_income[1].date.isoformat()})"
                if largest_income[1] is not None
                else "None in period"
            ),
            "severity": "positive" if largest_income[1] is not None else "neutral",
        },
    ]

    summary = {
        "totalIncome": float(total_income),
        "totalExpenses": float(total_expenses),
        "netCashFlow": float(net_cash_flow),
        "savingsRatePercent": savings_rate,
        "totalAccountBalances": float(total_account_balances),
        "activeBudgetsCount": len(active_budgets),
        "exceededBudgetsCount": len(exceeded_budgets),
        "nearLimitBudgetsCount": len(near_budgets),
        "activeBudgetsStatus": (
            f"{len(exceeded_budgets)} Exceeded / {len(active_budgets)} Active"
            if exceeded_budgets
            else f"{len(active_budgets)} Active (On Track)"
        ),
        "upcomingBillsTotal": float(upcoming_bills_total),
        "openBillsCount": len(open_bills),
        "monthlyGrowthChangePercent": growth_pct,
        "transactionCount": len(txs),
    }

    return {
        "reporting_currency": rep_code,
        "currency_symbol": symbol,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "summary": summary,
        "income_vs_expense": income_vs_expense,
        "cash_flow_trend": cash_flow_trend,
        "expense_by_category": expense_by_category,
        "income_by_category": income_by_category,
        "account_balances": account_balances,
        "budget_vs_actual": budget_vs_actual,
        "monthly_spending_comparison": income_vs_expense,
        "payment_method_usage": payment_method_usage,
        "recurring_vs_onetime": recurring_vs_onetime,
        "top_expense_categories": top_expense_categories,
        "insights": insights,
    }


# ---------------------------------------------------------------------------
# Section 14: Financial Reports Snapshot Builder (All 15 Report Types)
# ---------------------------------------------------------------------------
def generate_report_snapshot(
    db: Session,
    user_id: int,
    *,
    report_type: str,
    start_date: date,
    end_date: date,
    account_id: int | None = None,
    category_id: int | None = None,
    transaction_type: str = "all",
    reporting_currency: str | None = None,
    include_charts: bool = True,
    include_details: bool = True,
    include_summary: bool = True,
) -> dict:
    default_curr = ensure_default_currency(db, user_id)
    currencies = get_currency_map(db, user_id)
    rep_code = (reporting_currency or default_curr.code).strip().upper()
    rep_obj = currencies.get(rep_code, default_curr)
    rep_code = rep_obj.code.upper()
    prec = rep_obj.decimal_precision
    symbol = rep_obj.symbol
    lookups = build_lookup_maps(db, user_id)

    analytics = build_financial_analytics(
        db,
        user_id,
        start_date=start_date,
        end_date=end_date,
        account_id=account_id,
        category_id=category_id,
        reporting_currency=rep_code,
    )

    columns: list[str] = []
    rows: list[list[str | float | int]] = []
    summary_metrics: list[dict[str, str]] = []

    if report_type in {
        "Income Report",
        "Expense Report",
        "Income vs Expense Summary",
        "Cash Flow Report",
        "Account Statement Report",
        "Achieved Transactions Report",
        "Deleted Transactions Report",
        "Custom Financial Report",
    }:
        tx_conds = [
            DashboardTransaction.user_id == user_id,
            DashboardTransaction.date >= start_date,
            DashboardTransaction.date <= end_date,
        ]
        if report_type == "Achieved Transactions Report":
            tx_conds.append(DashboardTransaction.bucket == "archived")
        elif report_type == "Deleted Transactions Report":
            tx_conds.append(DashboardTransaction.bucket == "deleted")
        else:
            tx_conds.append(DashboardTransaction.bucket != "deleted")
            if report_type != "Account Statement Report":
                tx_conds.append(DashboardTransaction.is_transfer.is_(False))

        if report_type == "Income Report" or transaction_type == "income":
            tx_conds.append(DashboardTransaction.type == "income")
        elif report_type == "Expense Report" or transaction_type == "expense":
            tx_conds.append(DashboardTransaction.type == "expense")

        if account_id is not None:
            tx_conds.append(DashboardTransaction.account_id == account_id)
        if category_id is not None:
            tx_conds.append(DashboardTransaction.category_id == category_id)

        tx_rows = db.scalars(
            select(DashboardTransaction)
            .where(*tx_conds)
            .order_by(DashboardTransaction.date.desc(), DashboardTransaction.id.desc())
        ).all()

        columns = [
            "ID",
            "Date",
            "Title",
            "Type",
            "Category",
            "Account",
            "Status",
            "Original Amount",
            f"Converted ({rep_code})",
        ]
        inc_sum = ZERO
        exp_sum = ZERO
        for tx in tx_rows:
            ser = serialize_transaction(tx, lookups)
            conv = tx_amount_in_currency(tx, rep_code, currencies)
            if tx.status == "Completed" and not tx.is_transfer:
                if tx.type == "income":
                    inc_sum = q_money(inc_sum + conv, prec)
                else:
                    exp_sum = q_money(exp_sum + conv, prec)
            rows.append(
                [
                    tx.id,
                    ser["date"],
                    ser["title"],
                    "Transfer" if tx.is_transfer else tx.type.capitalize(),
                    ser["category"],
                    ser["account_name"],
                    ser["status"],
                    f"{ser['amount']:.2f} {ser['currency_code']}",
                    float(conv),
                ]
            )
        summary_metrics = [
            {"label": "Total Records", "value": str(len(tx_rows))},
            {"label": f"Completed Income ({rep_code})", "value": f"{symbol}{inc_sum}"},
            {
                "label": f"Completed Expenses ({rep_code})",
                "value": f"{symbol}{exp_sum}",
            },
            {
                "label": f"Net ({rep_code})",
                "value": f"{symbol}{q_money(inc_sum - exp_sum, prec)}",
            },
        ]

    elif report_type == "Account Balance Report":
        acc_metrics = compute_account_metrics(db, user_id)
        accs = db.scalars(
            select(FinanceAccount)
            .where(FinanceAccount.user_id == user_id)
            .order_by(FinanceAccount.id.asc())
        ).all()
        columns = [
            "ID",
            "Account Name",
            "Type",
            "Currency",
            "Opening Balance",
            "Total Inflows",
            "Total Outflows",
            "Current Balance",
            f"Converted ({rep_code})",
            "Status",
        ]
        tot_conv = ZERO
        for a in accs:
            if account_id is not None and a.id != account_id:
                continue
            sa_obj = serialize_account(a, acc_metrics, currencies, rep_code)
            tot_conv = q_money(
                tot_conv + Decimal(str(sa_obj["converted_balance"])), prec
            )
            rows.append(
                [
                    sa_obj["id"],
                    sa_obj["name"],
                    sa_obj["account_type"],
                    sa_obj["currency_code"],
                    sa_obj["opening_balance"],
                    sa_obj["inflow_total"],
                    sa_obj["outflow_total"],
                    sa_obj["current_balance"],
                    sa_obj["converted_balance"],
                    sa_obj["status"],
                ]
            )
        summary_metrics = [
            {"label": "Accounts Included", "value": str(len(rows))},
            {"label": f"Combined Balance ({rep_code})", "value": f"{symbol}{tot_conv}"},
        ]

    elif report_type == "Budget Performance Report":
        budgets = evaluate_budgets_for_user(db, user_id)
        columns = [
            "ID",
            "Budget Name",
            "Category",
            "Period",
            "Range",
            "Budgeted",
            "Spent",
            "Remaining",
            "Usage %",
            "Health",
        ]
        for b in budgets:
            rows.append(
                [
                    b["id"],
                    b["name"],
                    b["category_name"],
                    b["period_type"],
                    f"{b['start_date']} to {b['end_date']}",
                    f"{b['currency_symbol']}{b['amount']:.2f}",
                    f"{b['currency_symbol']}{b['spent_amount']:.2f}",
                    f"{b['currency_symbol']}{b['remaining_amount']:.2f}",
                    f"{b['usage_percent']:.1f}%",
                    b["health_status"],
                ]
            )
        summary_metrics = [
            {"label": "Budgets Evaluated", "value": str(len(budgets))},
            {
                "label": "Exceeded Budgets",
                "value": str(
                    sum(1 for b in budgets if b["health_status"] == "Exceeded")
                ),
            },
        ]

    elif report_type in {"Category Spending Report", "Category Income Report"}:
        src_list = (
            analytics["expense_by_category"]
            if report_type == "Category Spending Report"
            else analytics["income_by_category"]
        )
        columns = ["Rank", "Category", f"Amount ({rep_code})", "Share %"]
        for idx, item in enumerate(src_list, start=1):
            rows.append(
                [idx, item["category"], item["amount"], f"{item['sharePercent']:.2f}%"]
            )
        total_val = sum((Decimal(str(x["amount"])) for x in src_list), ZERO)
        summary_metrics = [
            {"label": "Categories Active", "value": str(len(src_list))},
            {
                "label": f"Total ({rep_code})",
                "value": f"{symbol}{q_money(total_val, prec)}",
            },
        ]

    elif report_type == "Recurring Transactions Report":
        rules = db.scalars(
            select(RecurringTransaction)
            .where(RecurringTransaction.user_id == user_id)
            .order_by(RecurringTransaction.id.asc())
        ).all()
        columns = [
            "ID",
            "Title",
            "Type",
            "Category",
            "Account",
            "Amount",
            "Frequency",
            "Next Date",
            "Generated",
            "Status",
        ]
        for r in rules:
            sr = serialize_recurring_transaction(r, lookups)
            rows.append(
                [
                    sr["id"],
                    sr["title"],
                    sr["type"].capitalize(),
                    sr["category"],
                    sr["account_name"],
                    f"{sr['amount']:.2f} {sr['currency_code']}",
                    sr["schedule_summary"],
                    sr["next_occurrence_date"] or "—",
                    sr["occurrences_generated"],
                    sr["status"],
                ]
            )
        summary_metrics = [
            {"label": "Total Schedules", "value": str(len(rules))},
            {
                "label": "Active Schedules",
                "value": str(sum(1 for r in rules if r.status == "Active")),
            },
        ]

    elif report_type == "Bills and Upcoming Payments Report":
        bills = db.scalars(
            select(FinanceBill)
            .where(
                FinanceBill.user_id == user_id,
                FinanceBill.bucket == "active",
            )
            .order_by(FinanceBill.due_date.asc(), FinanceBill.id.asc())
        ).all()
        payments_map: dict[int, list[BillPayment]] = defaultdict(list)
        for p in db.scalars(
            select(BillPayment).where(BillPayment.user_id == user_id)
        ).all():
            payments_map[p.bill_id].append(p)
        columns = [
            "ID",
            "Bill Name",
            "Payee",
            "Category",
            "Due Date",
            "Priority",
            "Total Amount",
            "Paid",
            "Remaining",
            "Status",
        ]
        for b in bills:
            sb = serialize_bill(b, lookups, payments_map)
            rows.append(
                [
                    sb["id"],
                    sb["name"],
                    sb["payee"] or "—",
                    sb["category"],
                    sb["due_date"],
                    sb["priority"],
                    f"{sb['amount']:.2f} {sb['currency_code']}",
                    f"{sb['paid_amount']:.2f} {sb['currency_code']}",
                    f"{sb['remaining_balance']:.2f} {sb['currency_code']}",
                    sb["display_status"],
                ]
            )
        summary_metrics = [
            {"label": "Total Bills", "value": str(len(bills))},
            {
                "label": f"Outstanding ({rep_code})",
                "value": f"{symbol}{analytics['summary']['upcomingBillsTotal']:.2f}",
            },
        ]

    elif report_type == "Multi-Currency Summary Report":
        tx_rows = db.scalars(
            select(DashboardTransaction).where(
                DashboardTransaction.user_id == user_id,
                DashboardTransaction.bucket != "deleted",
                DashboardTransaction.status == "Completed",
                DashboardTransaction.is_transfer.is_(False),
                DashboardTransaction.date >= start_date,
                DashboardTransaction.date <= end_date,
            )
        ).all()
        by_curr: dict[str, dict[str, Decimal | int]] = defaultdict(
            lambda: {"income": ZERO, "expense": ZERO, "conv_net": ZERO, "count": 0}
        )
        for tx in tx_rows:
            cc = (tx.currency_code or "USD").upper()
            conv = tx_amount_in_currency(tx, rep_code, currencies)
            by_curr[cc]["count"] = int(by_curr[cc]["count"]) + 1
            if tx.type == "income":
                by_curr[cc]["income"] = q_money(
                    Decimal(by_curr[cc]["income"]) + tx.amount
                )
                by_curr[cc]["conv_net"] = q_money(
                    Decimal(by_curr[cc]["conv_net"]) + conv, prec
                )
            else:
                by_curr[cc]["expense"] = q_money(
                    Decimal(by_curr[cc]["expense"]) + tx.amount
                )
                by_curr[cc]["conv_net"] = q_money(
                    Decimal(by_curr[cc]["conv_net"]) - conv, prec
                )

        columns = [
            "Currency",
            "Transactions",
            "Native Income",
            "Native Expenses",
            "Current Rate to Default",
            f"Net in {rep_code}",
        ]
        for cc, stats in sorted(by_curr.items()):
            c_obj = currencies.get(cc)
            rate_str = f"{c_obj.exchange_rate:.6f}" if c_obj else "1.000000"
            rows.append(
                [
                    cc,
                    int(stats["count"]),
                    float(stats["income"]),
                    float(stats["expense"]),
                    rate_str,
                    float(stats["conv_net"]),
                ]
            )
        summary_metrics = [
            {"label": "Currencies Used", "value": str(len(by_curr))},
            {"label": "Reporting Currency", "value": rep_code},
        ]

    return {
        "reportType": report_type,
        "startDate": start_date.isoformat(),
        "endDate": end_date.isoformat(),
        "reportingCurrency": rep_code,
        "currencySymbol": symbol,
        "generatedAt": utc_iso(datetime.now(UTC)) or "",
        "includeSummary": include_summary,
        "includeCharts": include_charts,
        "includeDetails": include_details,
        "summaryMetrics": summary_metrics if include_summary else [],
        "columns": columns,
        "rows": rows if include_details else [],
        "totalRowCount": len(rows),
        "charts": {
            "incomeVsExpense": analytics["income_vs_expense"],
            "expenseByCategory": analytics["expense_by_category"],
            "incomeByCategory": analytics["income_by_category"],
            "cashFlowTrend": analytics["cash_flow_trend"],
        }
        if include_charts
        else {},
    }


# ---------------------------------------------------------------------------
# Pure-Python Spec-Compliant Binary Exporters: CSV, Excel (.xlsx), PDF (.pdf)
# ---------------------------------------------------------------------------
def export_snapshot_csv(title: str, snapshot: dict) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([title])
    writer.writerow(
        [
            "Report Type",
            snapshot.get("reportType", ""),
            "Date Range",
            f"{snapshot.get('startDate', '')} to {snapshot.get('endDate', '')}",
            "Currency",
            snapshot.get("reportingCurrency", "USD"),
        ]
    )
    writer.writerow([])
    metrics = snapshot.get("summaryMetrics") or []
    if metrics:
        writer.writerow(["Summary Metric", "Value"])
        for m in metrics:
            writer.writerow([m.get("label", ""), m.get("value", "")])
        writer.writerow([])
    cols = snapshot.get("columns") or []
    if cols:
        writer.writerow(cols)
        for row in snapshot.get("rows") or []:
            writer.writerow(row)
    return buf.getvalue().encode("utf-8-sig")


def _col_letter(idx: int) -> str:
    """1-based column index -> Excel column letters (A, B, ..., Z, AA...)."""
    out = ""
    n = idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def _build_sheet_xml(rows_data: list[list[str | float | int]]) -> str:
    row_xml_parts: list[str] = []
    for r_idx, row in enumerate(rows_data, start=1):
        cells: list[str] = []
        for c_idx, val in enumerate(row, start=1):
            ref = f"{_col_letter(c_idx)}{r_idx}"
            style_attr = ' s="1"' if r_idx == 1 else ""
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                cells.append(f'<c r="{ref}"{style_attr}><v>{val}</v></c>')
            else:
                safe_txt = xml_escape(str(val if val is not None else ""))
                cells.append(
                    f'<c r="{ref}" t="inlineStr"{style_attr}><is><t>{safe_txt}</t></is></c>'
                )
        row_xml_parts.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"<sheetData>{''.join(row_xml_parts)}</sheetData>"
        "</worksheet>"
    )


def export_snapshot_xlsx(title: str, snapshot: dict) -> bytes:
    summary_rows: list[list[str | float | int]] = [
        [title],
        ["Report Type", snapshot.get("reportType", "")],
        [
            "Date Range",
            f"{snapshot.get('startDate', '')} to {snapshot.get('endDate', '')}",
        ],
        ["Reporting Currency", snapshot.get("reportingCurrency", "USD")],
        ["Generated At", snapshot.get("generatedAt", "")],
        [],
        ["Metric", "Value"],
    ]
    for m in snapshot.get("summaryMetrics") or []:
        summary_rows.append([str(m.get("label", "")), str(m.get("value", ""))])

    detail_rows: list[list[str | float | int]] = []
    cols = snapshot.get("columns") or []
    if cols:
        detail_rows.append(list(cols))
    for r in snapshot.get("rows") or []:
        detail_rows.append(list(r))
    if not detail_rows:
        detail_rows.append(["No detail rows selected or available for this range."])

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        "</Types>"
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>"
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        "<sheets>"
        '<sheet name="Records" sheetId="1" r:id="rId1"/>'
        '<sheet name="Summary" sheetId="2" r:id="rId2"/>'
        "</sheets>"
        "</workbook>"
    )
    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        "</Relationships>"
    )
    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2">'
        '<font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><name val="Calibri"/></font>'
        "</fonts>"
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="2">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        "</cellXfs>"
        "</styleSheet>"
    )

    out = io.BytesIO()
    with zipfile.ZipFile(out, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", _build_sheet_xml(detail_rows))
        zf.writestr("xl/worksheets/sheet2.xml", _build_sheet_xml(summary_rows))
    return out.getvalue()


def _pdf_escape(text: str) -> str:
    ascii_safe = (
        text.replace("→", "->")
        .replace("—", "-")
        .replace("•", "*")
        .encode("latin-1", errors="replace")
        .decode("latin-1")
    )
    return ascii_safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def export_snapshot_pdf(title: str, snapshot: dict) -> bytes:
    """Generate a clean, multi-page PDF 1.4 document with Helvetica & Courier tables."""
    lines: list[tuple[str, int, str]] = []  # (font, size, text)
    lines.append(("F2", 15, title))
    lines.append(
        (
            "F1",
            10,
            f"Report Type: {snapshot.get('reportType', '')}   |   Period: {snapshot.get('startDate', '')} to {snapshot.get('endDate', '')}   |   Currency: {snapshot.get('reportingCurrency', 'USD')}",
        )
    )
    lines.append(("F1", 9, f"Generated At: {snapshot.get('generatedAt', '')}"))
    lines.append(("F1", 9, ""))

    metrics = snapshot.get("summaryMetrics") or []
    if metrics:
        lines.append(("F2", 11, "Executive Summary"))
        for m in metrics:
            lines.append(("F1", 10, f"  * {m.get('label', '')}: {m.get('value', '')}"))
        lines.append(("F1", 9, ""))

    cols = snapshot.get("columns") or []
    rows = snapshot.get("rows") or []
    if cols and rows:
        lines.append(("F2", 11, f"Detailed Records ({len(rows)})"))
        widths = [max(8, min(22, len(str(c)) + 2)) for c in cols]
        for r in rows[:200]:
            for idx, cell in enumerate(r[: len(widths)]):
                widths[idx] = max(widths[idx], min(24, len(str(cell)) + 1))
        # Fit landscape-style width (~105 monospace chars)
        header_line = " | ".join(
            str(c)[: widths[i]].ljust(widths[i]) for i, c in enumerate(cols)
        )
        sep_line = "-+-".join("-" * widths[i] for i in range(len(cols)))
        lines.append(("F3", 7, header_line[:135]))
        lines.append(("F3", 7, sep_line[:135]))
        for r in rows:
            row_str = " | ".join(
                str(r[i] if i < len(r) else "")[: widths[i]].ljust(widths[i])
                for i in range(len(cols))
            )
            lines.append(("F3", 7, row_str[:135]))
    elif not rows:
        lines.append(("F1", 10, "No records matched the selected report criteria."))

    # Paginate lines onto A4 landscape pages (842 x 595 pt)
    pages_streams: list[bytes] = []
    y = 550
    current_ops: list[str] = []
    page_num = 1

    def flush_page(ops: list[str], pnum: int) -> bytes:
        footer = (
            f"BT /F1 8 Tf 40 24 Td (Organix AI Financial Report - Page {pnum}) Tj ET"
        )
        full_stream = "\n".join([*ops, footer])
        return full_stream.encode("latin-1", errors="replace")

    for font, size, text in lines:
        step = size + 5
        if y - step < 42:
            pages_streams.append(flush_page(current_ops, page_num))
            page_num += 1
            current_ops = []
            y = 550
        if text:
            current_ops.append(
                f"BT /{font} {size} Tf 40 {y} Td ({_pdf_escape(text)}) Tj ET"
            )
        y -= step

    if current_ops or not pages_streams:
        pages_streams.append(flush_page(current_ops, page_num))

    # Assemble PDF objects
    # 1: Catalog, 2: Pages, 3: Font F1 (Helvetica), 4: Font F2 (Helvetica-Bold), 5: Font F3 (Courier)
    objects: dict[int, bytes] = {}
    objects[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    objects[4] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"
    objects[5] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>"

    next_id = 6
    kids_refs: list[str] = []
    for stream_bytes in pages_streams:
        content_id = next_id
        page_id = next_id + 1
        next_id += 2
        objects[content_id] = (
            f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream"
        )
        objects[page_id] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> "
            f"/Contents {content_id} 0 R >>"
        ).encode("ascii")
        kids_refs.append(f"{page_id} 0 R")

    objects[2] = (
        f"<< /Type /Pages /Kids [{' '.join(kids_refs)}] /Count {len(kids_refs)} >>"
    ).encode("ascii")
    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"

    total_objs = next_id - 1
    pdf_buf = io.BytesIO()
    pdf_buf.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: dict[int, int] = {}
    for oid in range(1, total_objs + 1):
        offsets[oid] = pdf_buf.tell()
        pdf_buf.write(f"{oid} 0 obj\n".encode("ascii"))
        pdf_buf.write(objects[oid])
        pdf_buf.write(b"\nendobj\n")

    xref_pos = pdf_buf.tell()
    pdf_buf.write(f"xref\n0 {total_objs + 1}\n".encode("ascii"))
    pdf_buf.write(b"0000000000 65535 f \n")
    for oid in range(1, total_objs + 1):
        pdf_buf.write(f"{offsets[oid]:010d} 00000 n \n".encode("ascii"))
    pdf_buf.write(
        f"trailer\n<< /Size {total_objs + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return pdf_buf.getvalue()
