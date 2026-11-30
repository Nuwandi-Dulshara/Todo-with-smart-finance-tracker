import { formatMoney, type FinanceBudgetItem } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  budget?: FinanceBudgetItem;
};

export default function BudgetProgress({ budget }: Props) {
  if (!budget) return null;
  const pct = Math.min(100, Math.max(0, budget.usagePercent));
  const tone =
    budget.healthStatus === "Exceeded"
      ? "fin-progress-danger"
      : budget.healthStatus === "Near Limit"
        ? "fin-progress-warning"
        : "fin-progress-healthy";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: "170px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px" }}>
        <span>
          {formatMoney(budget.spentAmount, budget.currencySymbol)} /{" "}
          {formatMoney(budget.amount, budget.currencySymbol)}
        </span>
        <strong>{budget.usagePercent.toFixed(1)}%</strong>
      </div>
      <div className="fin-progress-track">
        <div className={`fin-progress-fill ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

