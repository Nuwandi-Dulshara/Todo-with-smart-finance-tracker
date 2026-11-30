import { formatMoney, type TransactionListResponse } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  data?: TransactionListResponse | null;
};

export default function AchievedTransactionSummary({ data }: Props) {
  if (!data) return null;
  const s = data.summary.currencySymbol;
  const archInc = data.items
    .filter(i => i.type === "income" && !i.isTransfer)
    .reduce((acc, x) => acc + x.convertedAmount, 0);
  const archExp = data.items
    .filter(i => i.type === "expense" && !i.isTransfer)
    .reduce((acc, x) => acc + x.convertedAmount, 0);

  return (
    <div className="fin-summary-grid">
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Achieved / Archived Records</span>
        <span className="fin-kpi-value">{data.total}</span>
        <span className="fin-kpi-sub">Included in historical totals & reports</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Archived Income (Page)</span>
        <span className="fin-kpi-value fin-amount-income">
          +{formatMoney(archInc, s)}
        </span>
        <span className="fin-kpi-sub">{data.summary.reportingCurrency}</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Archived Expenses (Page)</span>
        <span className="fin-kpi-value fin-amount-expense">
          -{formatMoney(archExp, s)}
        </span>
        <span className="fin-kpi-sub">{data.summary.reportingCurrency}</span>
      </div>
    </div>
  );
}

