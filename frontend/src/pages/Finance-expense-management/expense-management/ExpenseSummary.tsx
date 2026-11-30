import { formatMoney, type TransactionSummaryCards } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  summary?: TransactionSummaryCards;
};

export default function ExpenseSummary({ summary }: Props) {
  if (!summary) return null;
  const s = summary.currencySymbol;
  return (
    <div className="fin-summary-grid">
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Total Expenses</span>
        <span className="fin-kpi-value fin-amount-expense">
          -{formatMoney(summary.totalExpenses, s)}
        </span>
        <span className="fin-kpi-sub">All completed expense entries</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">This Month Spending</span>
        <span className="fin-kpi-value fin-amount-expense">
          -{formatMoney(summary.thisMonthExpenses, s)}
        </span>
        <span className="fin-kpi-sub">Current calendar month</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Average Expense</span>
        <span className="fin-kpi-value">{formatMoney(summary.averageExpense, s)}</span>
        <span className="fin-kpi-sub">Mean per completed expense</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Highest Expense Category</span>
        <span className="fin-kpi-value" style={{ fontSize: "18px" }}>
          {summary.highestCategory}
        </span>
        <span className="fin-kpi-sub">
          {formatMoney(summary.highestCategoryAmount, s)}
        </span>
      </div>
    </div>
  );
}

