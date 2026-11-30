import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  financeRequest,
  todayIso,
  type FinanceBootstrap,
  type FinancialAnalyticsResponse,
} from "../../../lib/financeApi";
import BudgetComparisonChart from "./BudgetComparisonChart";
import CashFlowChart from "./CashFlowChart";
import ExpenseCategoryChart from "./ExpenseCategoryChart";
import FinancialInsights from "./FinancialInsights";
import FinancialSummary from "./FinancialSummary";
import IncomeExpenseChart from "./IncomeExpenseChart";
import "../Finance.css";

export default function FinancialAnalytics() {
  const yearStart = `${new Date().getFullYear()}-01-01`;
  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [data, setData] = useState<FinancialAnalyticsResponse | null>(null);
  const [startDate, setStartDate] = useState(yearStart);
  const [endDate, setEndDate] = useState(todayIso());
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [reportingCurrency, setReportingCurrency] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal })
      .then(b => {
        setBoot(b);
        setReportingCurrency(prev => prev || b.defaultCurrency.code);
      })
      .catch(() => { });
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ startDate, endDate });
    if (accountId) qs.set("accountId", accountId);
    if (categoryId) qs.set("categoryId", categoryId);
    if (reportingCurrency) qs.set("reportingCurrency", reportingCurrency);

    financeRequest<FinancialAnalyticsResponse>(`/analytics?${qs.toString()}`, {
      signal: ctrl.signal,
    })
      .then(res => {
        setData(res);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load analytics.");
        }
      });
    return () => ctrl.abort();
  }, [startDate, endDate, accountId, categoryId, reportingCurrency]);

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Financial Analytics</h1>
          <p>Real-time cash flow intelligence, category breakdowns, budget variance, and financial health insights.</p>
        </div>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <div className="dash-panel at-filters">
        <div className="at-field">
          <label htmlFor="an-start">Start Date</label>
          <input
            id="an-start"
            type="date"
            value={startDate}
            onChange={e => setStartDate(e.target.value)}
          />
        </div>
        <div className="at-field">
          <label htmlFor="an-end">End Date</label>
          <input
            id="an-end"
            type="date"
            value={endDate}
            onChange={e => setEndDate(e.target.value)}
          />
        </div>
        <div className="at-field">
          <label htmlFor="an-acc">Account</label>
          <select
            id="an-acc"
            value={accountId}
            onChange={e => setAccountId(e.target.value)}
          >
            <option value="">All Accounts</option>
            {(boot?.accounts ?? []).map(a => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        <div className="at-field">
          <label htmlFor="an-cat">Category</label>
          <select
            id="an-cat"
            value={categoryId}
            onChange={e => setCategoryId(e.target.value)}
          >
            <option value="">All Categories</option>
            {(boot?.categories ?? []).map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="at-field">
          <label htmlFor="an-curr">Reporting Currency</label>
          <select
            id="an-curr"
            value={reportingCurrency}
            onChange={e => setReportingCurrency(e.target.value)}
          >
            {(boot?.currencies ?? []).map(c => (
              <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
            ))}
          </select>
        </div>
      </div>

      {!data ? (
        <div className="dash-panel at-load-state"><p>Computing financial analytics...</p></div>
      ) : (
        <>
          <FinancialSummary data={data} />

          <div className="fin-grid-2">
            <IncomeExpenseChart
              data={data.incomeVsExpense}
              currency={data.reportingCurrency}
            />
            <CashFlowChart
              data={data.cashFlowTrend}
              currency={data.reportingCurrency}
            />
          </div>

          <div className="fin-grid-2">
            <ExpenseCategoryChart
              title="Expense Breakdown by Category"
              data={data.expenseByCategory}
            />
            <ExpenseCategoryChart
              title="Income Breakdown by Category"
              data={data.incomeByCategory}
            />
          </div>

          <div className="fin-grid-2">
            <BudgetComparisonChart
              data={data.budgetVsActual}
              currency={data.reportingCurrency}
            />

            <div className="dash-panel fin-chart-card">
              <h3>Account Balance Comparison ({data.reportingCurrency})</h3>
              {data.accountBalances.length === 0 ? (
                <p style={{ color: "var(--text-secondary)" }}>No accounts found.</p>
              ) : (
                <div className="fin-chart-box">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.accountBalances}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis dataKey="account" />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="balance" name="Balance" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          <div className="fin-grid-2">
            <div className="dash-panel fin-chart-card">
              <h3>Payment Method Usage ({data.reportingCurrency})</h3>
              {data.paymentMethodUsage.length === 0 ? (
                <p style={{ color: "var(--text-secondary)" }}>No payment method data.</p>
              ) : (
                <div className="fin-chart-box">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.paymentMethodUsage}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis dataKey="method" />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="amount" name="Volume" fill="#06b6d4" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="dash-panel fin-chart-card">
              <h3>Recurring vs One-Time Volume ({data.reportingCurrency})</h3>
              <div className="fin-chart-box">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.recurringVsOnetime}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="label" />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey="amount" name="Amount" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <FinancialInsights items={data.insights} />
        </>
      )}
    </section>
  );
}
