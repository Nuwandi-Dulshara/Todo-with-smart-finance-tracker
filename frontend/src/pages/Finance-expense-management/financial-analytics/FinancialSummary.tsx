import { formatMoney, type FinancialAnalyticsResponse } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  data?: FinancialAnalyticsResponse | null;
};

export default function FinancialSummary({ data }: Props) {
  if (!data) return null;
  const s = data.currencySymbol;
  const sum = data.summary;

  return (
    <div className="fin-summary-grid">
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Total Income</span>
        <span className="fin-kpi-value fin-amount-income">
          +{formatMoney(sum.totalIncome, s)}
        </span>
        <span className="fin-kpi-sub">{sum.transactionCount} completed tx</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Total Expenses</span>
        <span className="fin-kpi-value fin-amount-expense">
          -{formatMoney(sum.totalExpenses, s)}
        </span>
        <span className="fin-kpi-sub">{data.reportingCurrency} reporting</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Net Cash Flow</span>
        <span
          className={`fin-kpi-value ${
            sum.netCashFlow >= 0 ? "fin-amount-income" : "fin-amount-expense"
          }`}
        >
          {formatMoney(sum.netCashFlow, s)}
        </span>
        <span className="fin-kpi-sub">
          Growth: {sum.monthlyGrowthChangePercent >= 0 ? "+" : ""}
          {sum.monthlyGrowthChangePercent.toFixed(1)}%
        </span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Savings Rate</span>
        <span className="fin-kpi-value">{sum.savingsRatePercent.toFixed(1)}%</span>
        <span className="fin-kpi-sub">(Income − Expenses) / Income</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Liquid Account Balances</span>
        <span className="fin-kpi-value">
          {formatMoney(sum.totalAccountBalances, s)}
        </span>
        <span className="fin-kpi-sub">Combined active accounts</span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Active Budgets Status</span>
        <span className="fin-kpi-value" style={{ fontSize: "17px" }}>
          {sum.activeBudgetsStatus}
        </span>
        <span className="fin-kpi-sub">
          {sum.nearLimitBudgetsCount} near threshold
        </span>
      </div>
      <div className="dash-panel fin-kpi-card">
        <span className="fin-kpi-label">Upcoming Bills Total</span>
        <span className="fin-kpi-value fin-amount-expense">
          {formatMoney(sum.upcomingBillsTotal, s)}
        </span>
        <span className="fin-kpi-sub">{sum.openBillsCount} open bill(s)</span>
      </div>
    </div>
  );
}

