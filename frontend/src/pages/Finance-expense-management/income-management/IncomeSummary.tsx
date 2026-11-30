import { formatMoney, type TransactionSummaryCards } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  summary?: TransactionSummaryCards;
};

export default function IncomeSummary({ summary }: Props) {
  if (!summary) return null;
  const s = summary.currencySymbol;
  return (
    <div className="fin-summary-grid">
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Total Income</span>
        <span className="fin-kpi-value fin-amount-income">
          +{formatMoney(summary.totalIncome, s)}
        </span>
        <span className="fin-kpi-sub">All completed income entries</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">This Month Income</span>
        <span className="fin-kpi-value fin-amount-income">
          +{formatMoney(summary.thisMonthIncome, s)}
        </span>
        <span className="fin-kpi-sub">Current calendar month</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Average Income Entry</span>
        <span className="fin-kpi-value">{formatMoney(summary.averageIncome, s)}</span>
        <span className="fin-kpi-sub">Mean per completed deposit</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Top Income Category</span>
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

