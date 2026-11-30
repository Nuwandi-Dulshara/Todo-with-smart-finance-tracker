import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Eye, Pencil } from "lucide-react";
import {
  financeRequest,
  formatMoney,
  parsePositiveRecordId,
  type FinanceBudgetItem,
  type TransactionListResponse,
} from "../../../lib/financeApi";
import BudgetProgress from "./BudgetProgress";
import "../Finance.css";

export default function ViewBudget() {
  const { budgetId } = useParams();
  const id = parsePositiveRecordId(budgetId);
  const navigate = useNavigate();

  const [budget, setBudget] = useState<FinanceBudgetItem | null>(null);
  const [txs, setTxs] = useState<TransactionListResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    financeRequest<FinanceBudgetItem>(`/budgets/${id}`, { signal: ctrl.signal })
      .then(async b => {
        setBudget(b);
        const qs = new URLSearchParams({
          bucket: "non_deleted",
          type: "expense",
          status: "Completed",
          categoryId: String(b.categoryId),
          startDate: b.startDate,
          endDate: b.endDate,
          includeTransfers: "false",
          pageSize: "50",
        });
        if (b.accountId) qs.set("accountId", String(b.accountId));
        const list = await financeRequest<TransactionListResponse>(
          `/transactions?${qs.toString()}`,
          { signal: ctrl.signal },
        );
        setTxs(list);
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load budget.");
        }
      });
    return () => ctrl.abort();
  }, [id]);

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>{budget ? `${budget.name} (#${budget.id})` : "Budget Details"}</h1>
          <p>Real-time budget utilization and matching completed expense records.</p>
        </div>
        <div className="fin-header-actions">
          {budget && (
            <Link
              to={`/finance/budget-management/${budget.id}/edit`}
              className="dash-button dash-button-primary"
            >
              <Pencil size={16} /> Edit Budget
            </Link>
          )}
          <Link to="/finance/budget-management" className="dash-button dash-button-outline">
            <ArrowLeft size={16} /> Back to Budgets
          </Link>
        </div>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {budget && (
        <>
          <div className="fin-summary-grid">
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Budget Limit</span>
              <span className="fin-kpi-value">
                {formatMoney(budget.amount, budget.currencySymbol)} {budget.currencyCode}
              </span>
              <span className="fin-kpi-sub">{budget.periodType}</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Actual Spent</span>
              <span className="fin-kpi-value fin-amount-expense">
                {formatMoney(budget.spentAmount, budget.currencySymbol)}
              </span>
              <span className="fin-kpi-sub">{budget.matchingTransactionCount} expenses</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Remaining</span>
              <span
                className={`fin-kpi-value ${
                  budget.remainingAmount >= 0 ? "fin-amount-income" : "fin-amount-expense"
                }`}
              >
                {formatMoney(budget.remainingAmount, budget.currencySymbol)}
              </span>
              <span className="fin-kpi-sub">Alert threshold: {budget.alertThreshold}%</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Health Status</span>
              <BudgetProgress budget={budget} />
              <span className="fin-kpi-sub">{budget.healthStatus}</span>
            </div>
          </div>

          <div className="dash-panel fin-detail-grid" style={{ marginBottom: "22px" }}>
            <div className="fin-detail-item">
              <span>Category</span>
              <strong>{budget.categoryName}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Account Scope</span>
              <strong>{budget.accountName}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Date Range</span>
              <strong>{budget.startDate} → {budget.endDate}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Auto-Renew</span>
              <strong>{budget.autoRenew ? "Enabled" : "Disabled"}</strong>
            </div>
          </div>

          <div className="dash-panel" style={{ padding: "20px", overflowX: "auto" }}>
            <h3 style={{ margin: "0 0 14px" }}>Matching Completed Expenses ({txs?.total ?? 0})</h3>
            {!txs || txs.items.length === 0 ? (
              <p style={{ color: "var(--text-secondary)", margin: 0 }}>
                No completed expenses recorded inside this budget window yet.
              </p>
            ) : (
              <table className="at-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Date</th>
                    <th>Title</th>
                    <th>Account</th>
                    <th>Amount</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {txs.items.map(tx => (
                    <tr key={tx.id}>
                      <td className="at-id-cell">{tx.id}</td>
                      <td className="at-date-cell">{tx.date}</td>
                      <td><strong>{tx.title}</strong></td>
                      <td>{tx.accountName}</td>
                      <td className="fin-amount-expense">
                        {formatMoney(tx.amount, tx.currencySymbol)} {tx.currencyCode}
                      </td>
                      <td>
                        <div className="at-row-actions">
                          <button
                            type="button"
                            className="dash-button dash-button-outline at-icon-action"
                            title="View Expense"
                            aria-label={`View expense ${tx.id}`}
                            onClick={() => navigate(`/finance/expense-management/${tx.id}`)}
                          >
                            <Eye size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  );
}

