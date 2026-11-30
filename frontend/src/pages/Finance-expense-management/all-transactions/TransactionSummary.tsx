import { formatMoney, type TransactionSummaryCards } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  summary?: TransactionSummaryCards;
};

export default function TransactionSummary({ summary }: Props) {
  if (!summary) return null;
  const s = summary.currencySymbol;
  return (
    <div className="fin-summary-grid">
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Total Realized Income</span>
        <span className="fin-kpi-value fin-amount-income">
          +{formatMoney(summary.totalIncome, s)}
        </span>
        <span className="fin-kpi-sub">
          This month: {formatMoney(summary.thisMonthIncome, s)}
        </span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Total Realized Expenses</span>
        <span className="fin-kpi-value fin-amount-expense">
          -{formatMoney(summary.totalExpenses, s)}
        </span>
        <span className="fin-kpi-sub">
          This month: {formatMoney(summary.thisMonthExpenses, s)}
        </span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Net Cash Flow</span>
        <span
          className={`fin-kpi-value ${
            summary.netBalance >= 0 ? "fin-amount-income" : "fin-amount-expense"
          }`}
        >
          {formatMoney(summary.netBalance, s)}
        </span>
        <span className="fin-kpi-sub">{summary.completedCount} completed records</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Pending Transactions</span>
        <span className="fin-kpi-value">{summary.pendingCount}</span>
        <span className="fin-kpi-sub">
          Pending volume: {formatMoney(summary.pendingAmount, s)}
        </span>
      </div>
    </div>
  );
}

