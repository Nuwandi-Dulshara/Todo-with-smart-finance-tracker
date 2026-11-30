import { formatMoney, type BudgetSummaryResponse } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  data?: BudgetSummaryResponse | null;
};

export default function BudgetSummary({ data }: Props) {
  if (!data) return null;
  const s = data.currencySymbol;
  return (
    <div className="fin-summary-grid">
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Active Budgeted Total</span>
        <span className="fin-kpi-value">{formatMoney(data.totalBudgeted, s)}</span>
        <span className="fin-kpi-sub">{data.activeCount} active budget(s)</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Actual Spent</span>
        <span className="fin-kpi-value fin-amount-expense">
          {formatMoney(data.totalSpent, s)}
        </span>
        <span className="fin-kpi-sub">Across active budget windows</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Remaining Headroom</span>
        <span
          className={`fin-kpi-value ${
            data.totalRemaining >= 0 ? "fin-amount-income" : "fin-amount-expense"
          }`}
        >
          {formatMoney(data.totalRemaining, s)}
        </span>
        <span className="fin-kpi-sub">{data.reportingCurrency} reporting</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Alerts & Overruns</span>
        <span className="fin-kpi-value">{data.exceededCount} Exceeded</span>
        <span className="fin-kpi-sub">{data.nearLimitCount} near threshold</span>
      </div>
    </div>
  );
}

