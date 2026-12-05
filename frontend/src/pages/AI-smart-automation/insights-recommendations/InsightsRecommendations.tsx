import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinancialAnalyticsResponse } from "../../../lib/financeApi";
import IncomeExpenseChart from "../../Finance-expense-management/financial-analytics/IncomeExpenseChart";
import ExpenseCategoryChart from "../../Finance-expense-management/financial-analytics/ExpenseCategoryChart";
import BudgetComparisonChart from "../../Finance-expense-management/financial-analytics/BudgetComparisonChart";
import { Feedback, Field, Header, Metrics, Pagination, RecordOption, Table, Tabs } from "../workspace";
import { aiRequest, human, query, timestamp, useOperation, useResource, type Action, type Options, type Page } from "../workspaceData";

type Finance = {
  reporting_currency: string; summary: FinancialAnalyticsResponse["summary"];
  income_vs_expense: FinancialAnalyticsResponse["incomeVsExpense"];
  expense_by_category: FinancialAnalyticsResponse["expenseByCategory"];
  income_by_category: FinancialAnalyticsResponse["incomeByCategory"];
  cash_flow_trend: FinancialAnalyticsResponse["cashFlowTrend"];
  budget_vs_actual: FinancialAnalyticsResponse["budgetVsActual"];
  account_balances: FinancialAnalyticsResponse["accountBalances"];
  recurring_vs_onetime: FinancialAnalyticsResponse["recurringVsOnetime"];
  insights: FinancialAnalyticsResponse["insights"];
};
type Task = { id: number; title: string; due_date: string; priority?: string };
type Snapshot = {
  productivity: {
    total: number; completed: number; pending: number; score: number | null;
    overdue: Task[]; completion_trend: Record<string, number>;
    tracked_days_seconds: Record<string, number>; time_by_category_seconds: Record<string, number>;
    tracked_by_hour_seconds: Record<string, number>; tracked_by_weekday_seconds: Record<string, number>;
    priorities: Record<string, number>; workload: Record<string, number>;
    estimated_vs_actual: { title: string; estimated: number; actual: number }[];
    late_completions: Task[]; recurring_completed: number; recurring_total: number;
  };
  finance: Finance;
  calendar: { date: string; free_09_to_17: [string, string][]; conflicts: [string, string][] }[];
  budget_utilisation: number | null; active_recommendations: number;
  savings_goals: { id: number; name: string; saved: number; target: number; currency_code: string }[];
  unusual_expenses: { id: number; title: string; amount: number; baseline: number; currency_code: string }[];
  potential_savings_estimate: number | null;
};
type Recommendation = {
  id: number; title: string; category: string; priority: string; status: string; created_at: string;
  helpful: boolean | null; data: {
    description: string; reason: string; benefit: string; supporting_data: unknown; action?: Action;
  };
};
type Datum = { name: string; value: number; second?: number };
const tabs = ["Overview", "Productivity Insights", "Financial Insights", "Smart Recommendations", "Recommendation History"];
const outcomes = ["New", "Pending", "Applied", "Dismissed", "Expired"];
const localDate = (day: Date) =>
  new Date(day.valueOf() - day.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const money = (amount: number, currency: string) =>
  `${currency} ${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

function Chart({ title, data, unit, second }: { title: string; data: Datum[]; unit: string; second?: string }) {
  return <article className="ai-panel ai-stack"><h3>{title}</h3>
    {data.length === 0 ? <p className="ai-empty">No records in this period.</p> : <div className="ai-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}><CartesianGrid strokeDasharray="3 3" opacity={0.2} />
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--text-secondary)" }} />
          <YAxis tick={{ fontSize: 11, fill: "var(--text-secondary)" }} />
          <Tooltip contentStyle={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }} />
          {second && <Legend />}
          <Bar dataKey="value" name={unit} fill="#8b5cf6" radius={[4, 4, 0, 0]} />
          {second && <Bar dataKey="second" name={second} fill="#22a699" radius={[4, 4, 0, 0]} />}
        </BarChart>
      </ResponsiveContainer>
    </div>}
  </article>;
}
const series = (values: Record<string, number>, div = 1) =>
  Object.entries(values).map(([name, value]) => ({ name, value: Math.round(value / div * 100) / 100 }));

function aggregate(values: Record<string, number>, interval: string) {
  const output: Record<string, number> = {};
  Object.entries(values).forEach(([key, value]) => {
    const day = new Date(`${key}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
    const bucket = interval === "Monthly" ? key.slice(0, 7) : interval === "Weekly" ? day.toISOString().slice(0, 10) : key;
    output[bucket] = (output[bucket] ?? 0) + value;
  });
  return output;
}

function Productivity({ data }: { data: Snapshot["productivity"] }) {
  const [interval, setInterval] = useState("Weekly");
  return <section className="ai-stack">
    <div className="ai-heading"><h2>Productivity Insights</h2><Field name="Trend interval"><select value={interval} onChange={event => setInterval(event.target.value)}><option>Daily</option><option>Weekly</option><option>Monthly</option></select></Field></div>
    <Metrics items={[["Tasks in period", data.total], ["Completed", data.completed], ["Pending", data.pending],
      ["Recurring tasks completed", data.recurring_total ? `${data.recurring_completed} / ${data.recurring_total}` : "—"]]} />
    <div className="ai-chart-grid">
      <Chart title="Task Completion Trend" unit="Completed tasks" data={series(aggregate(data.completion_trend, interval))} />
      <Chart title="Productivity Trend" unit="Hours tracked" data={series(aggregate(data.tracked_days_seconds, interval), 3600)} />
      <Chart title="Time Distribution by Category" unit="Hours" data={series(data.time_by_category_seconds, 3600)} />
      <Chart title="Completed vs Pending Tasks" unit="Tasks" data={data.total ? [{ name: "Completed", value: data.completed }, { name: "Pending", value: data.pending }] : []} />
      <Chart title="Estimated vs Actual Time" unit="Estimated minutes" second="Actual minutes" data={data.estimated_vs_actual.map(item => ({ name: item.title, value: item.estimated, second: item.actual }))} />
      <Chart title="Workload Distribution" unit="Open tasks" data={series(data.workload)} />
      <Chart title="Priority Distribution" unit="Tasks" data={series(data.priorities)} />
      <Chart title="Tracked Time by Weekday" unit="Hours" data={series(data.tracked_by_weekday_seconds, 3600)} />
      <Chart title="Tracked Time by Start Hour" unit="Hours" data={series(data.tracked_by_hour_seconds, 3600)} />
    </div>
    <article className="ai-panel ai-stack"><h3>Overdue Tasks</h3><Table columns={["Task", "Due date", "Priority"]} empty="No overdue tasks." rows={data.overdue.map(item => ({
      id: item.id, cells: [<a href={`/task-management/all-tasks/${item.id}`}>{item.title}</a>, item.due_date, item.priority],
    }))} /></article>
    <article className="ai-panel ai-stack"><h3>Late Completions</h3><Table columns={["Task", "Original due date"]} empty="No late completions in this period." rows={data.late_completions.map(item => ({
      id: item.id, cells: [item.title, item.due_date],
    }))} /></article>
  </section>;
}

function Financial({ snapshot }: { snapshot: Snapshot }) {
  const data = snapshot.finance;
  const currency = data.reporting_currency;
  const [interval, setInterval] = useState("Monthly");
  const spend = Object.fromEntries(data.cash_flow_trend.map(item => [item.date, item.expense]));
  return <section className="ai-stack">
    <div className="ai-heading"><h2>Financial Insights</h2><Field name="Spending interval"><select value={interval} onChange={event => setInterval(event.target.value)}><option>Daily</option><option>Weekly</option><option>Monthly</option></select></Field></div>
    <Metrics items={[["Income", money(data.summary.totalIncome, currency)], ["Expenses", money(data.summary.totalExpenses, currency)],
      ["Net cash flow", money(data.summary.netCashFlow, currency)], ["Upcoming bills", money(data.summary.upcomingBillsTotal, currency)]]} />
    <div className="ai-chart-grid">
      <IncomeExpenseChart currency={currency} data={data.income_vs_expense} />
      <Chart title="Spending Trend" unit={currency} data={series(aggregate(spend, interval))} />
      <ExpenseCategoryChart data={data.expense_by_category} />
      <ExpenseCategoryChart title="Income by Category" data={data.income_by_category} />
      <BudgetComparisonChart currency={currency} data={data.budget_vs_actual} />
      <Chart title="Recurring vs One-time Expenses" unit={currency} data={data.recurring_vs_onetime.filter(item => item.type === "expense" && item.amount > 0).map(item => ({ name: item.label, value: item.amount }))} />
      <Chart title="Savings Progress" unit="% of goal" data={snapshot.savings_goals.map(goal => ({ name: goal.name, value: Math.round(goal.saved * 100 / goal.target) }))} />
      <Chart title="Account Balances" unit={currency} data={data.account_balances.map(account => ({ name: account.account, value: account.balance }))} />
    </div>
    <article className="ai-panel ai-stack"><h3>Unusual Expenses</h3>
      <Table columns={["Transaction", "Amount", "Typical amount"]} empty="No unusual expenses identified from the available records."
        rows={snapshot.unusual_expenses.map(item => ({
          id: item.id, cells: [<a href={`/finance/all-transactions/${item.id}`}>{item.title}</a>,
            money(item.amount, item.currency_code), money(item.baseline, item.currency_code)],
        }))} />
    </article>
    <article className="ai-panel ai-stack"><h3>Financial Observations</h3>
      {data.insights.map(item => <p key={item.key}><strong>{item.title}</strong> · {item.value}</p>)}
    </article>
  </section>;
}

export default function InsightsRecommendations() {
  const today = new Date();
  const [tab, setTab] = useState(tabs[0]);
  const [range, setRange] = useState({
    start: localDate(new Date(today.getFullYear(), today.getMonth(), 1)), end: localDate(today),
    task_category: "", finance_category: "",
  });
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<number>();
  const options = useResource<Options>("/options");
  const stats = useResource<Snapshot>(`/insights${query(range)}`, revision);
  const recommendations = useResource<Page<Recommendation>>(tab === tabs[3] || tab === tabs[4]
    ? `/recommendations${query({ ...filters, page, active: tab === tabs[3] ? "true" : "" })}` : "", revision);
  const operation = useOperation();
  const snapshot = stats.data;
  const changeFilter = (name: string, value: string) => {
    setFilters(current => ({ ...current, [name]: value }));
    setPage(1);
  };

  function recommendationAction(item: Recommendation, name: string) {
    if (name === "apply" && !window.confirm(`Apply “${item.title}” to your workspace?`)) return;
    void operation.run(async () => {
      await aiRequest(`/recommendations/${item.id}`, "PATCH", { operation: name, confirm: name === "apply" });
      setRevision(value => value + 1);
    }, name === "apply" ? "Recommendation applied." : "Recommendation updated.");
  }

  function actions(item: Recommendation) {
    const active = ["New", "Pending"].includes(item.status);
    return <div className="ai-actions">
      {active && <button className="ai-primary" disabled={operation.pending} onClick={() => recommendationAction(item, "apply")}>{item.data.action ? "Apply Recommendation" : "Mark Applied"}</button>}
      {active && <button disabled={operation.pending} onClick={() => recommendationAction(item, "dismiss")}>Dismiss</button>}
      <button aria-pressed={item.helpful === true} disabled={operation.pending} onClick={() => recommendationAction(item, "helpful")}>Helpful</button>
      <button aria-pressed={item.helpful === false} disabled={operation.pending} onClick={() => recommendationAction(item, "not_helpful")}>Not Helpful</button>
    </div>;
  }

  return <section className="ai-workspace">
    <Header title="Insights and Recommendations">
      <button className="ai-primary" disabled={operation.pending || !range.start || !range.end} onClick={() => void operation.run(async () => {
        await aiRequest(`/insights/refresh${query(range)}`, "POST");
        setRevision(value => value + 1);
      }, "Insights refreshed.")}><RefreshCw size={16} />Refresh Insights</button>
    </Header>
    <div className="ai-panel ai-form-grid">
      <Field name="Start Date"><input type="date" value={range.start} max={range.end} onChange={event => setRange({ ...range, start: event.target.value })} /></Field>
      <Field name="End Date"><input type="date" value={range.end} min={range.start} onChange={event => setRange({ ...range, end: event.target.value })} /></Field>
      <Field name="Task Category"><RecordOption options={options.data?.task_categories ?? []} value={Number(range.task_category) || null}
        change={value => setRange({ ...range, task_category: value ? String(value) : "" })} empty="All task categories" /></Field>
      <Field name="Transaction Category"><RecordOption options={options.data?.categories ?? []} value={Number(range.finance_category) || null}
        change={value => setRange({ ...range, finance_category: value ? String(value) : "" })} empty="All transaction categories" /></Field>
    </div>
    <Metrics items={[
      ["Productivity score", snapshot?.productivity.score == null ? "—" : `${snapshot.productivity.score}%`],
      ["Budget utilisation", snapshot?.budget_utilisation == null ? "—" : `${snapshot.budget_utilisation}%`],
      ["Active recommendations", snapshot?.active_recommendations],
      ["Potential monthly savings estimate", snapshot?.potential_savings_estimate == null ? "Insufficient data" : money(snapshot.potential_savings_estimate, snapshot.finance.reporting_currency)],
    ]} />
    {snapshot?.potential_savings_estimate != null && <p className="ai-muted">Estimate uses the amount above typical spending for flagged outliers in the reporting currency, scaled to 30 days. Review the flagged expenses before treating any amount as avoidable.</p>}
    <Tabs items={tabs} current={tab} select={item => { setTab(item); setPage(1); setFilters({}); setExpanded(undefined); }} />
    <Feedback error={operation.error || options.error || stats.error || recommendations.error}
      loading={operation.pending || stats.loading || recommendations.loading} notice={operation.notice} />
    {snapshot && tab === tabs[0] && <div className="ai-stack">
      <div className="ai-chart-grid">
        <Chart title="Task Completion Trend" unit="Completed tasks" data={series(snapshot.productivity.completion_trend)} />
        <IncomeExpenseChart currency={snapshot.finance.reporting_currency} data={snapshot.finance.income_vs_expense} />
      </div>
      <section className="ai-panel ai-stack">
        <h2>Calendar Availability</h2><p className="ai-muted">Open periods between 09:00 and 17:00 from your scheduled calendar events.</p>
        <Table columns={["Date", "Available times", "Conflicts"]} empty="No calendar data." rows={snapshot.calendar.map((day, index) => ({
          id: index + 1, cells: [day.date, day.free_09_to_17.map(slot => slot.join("–")).join(", ") || "None",
            day.conflicts.map(pair => pair.join(" / ")).join(", ") || "None"],
        }))} />
      </section>
    </div>}
    {snapshot && tab === tabs[1] && <Productivity data={snapshot.productivity} />}
    {snapshot && tab === tabs[2] && <Financial snapshot={snapshot} />}
    {(tab === tabs[3] || tab === tabs[4]) && <section className="ai-panel ai-stack">
      <h2>{tab}</h2>
      <div className="ai-form-grid">
        <Field name="Order"><select value={filters.order ?? "newest"} onChange={event => changeFilter("order", event.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></Field>
        <Field name="Search"><input type="search" value={filters.search ?? ""} onChange={event => changeFilter("search", event.target.value)} /></Field>
        <Field name="Category"><select value={filters.category ?? ""} onChange={event => changeFilter("category", event.target.value)}><option value="">All categories</option><option>Productivity</option><option>Finance</option><option>Calendar</option></select></Field>
        <Field name="Priority"><select value={filters.priority ?? ""} onChange={event => changeFilter("priority", event.target.value)}><option value="">All priorities</option>{["Urgent", "High", "Medium", "Low"].map(item => <option key={item}>{item}</option>)}</select></Field>
        <Field name="Generated Date"><input type="date" value={filters.generated_date ?? ""} onChange={event => changeFilter("generated_date", event.target.value)} /></Field>
        <Field name="Status"><select value={filters.status ?? ""} onChange={event => changeFilter("status", event.target.value)}><option value="">All statuses</option>{(tab === tabs[3] ? outcomes.slice(0, 2) : outcomes).map(item => <option key={item}>{item}</option>)}</select></Field>
      </div>
      {recommendations.data?.items.length === 0 && <p className="ai-empty">No matching recommendations. Refresh insights to generate recommendations from available records.</p>}
      {tab === tabs[3] && recommendations.data?.items.map(item => <article className="ai-panel ai-stack" key={item.id}>
        <h3>{item.title}</h3><p className="ai-muted">{item.category} · {item.priority} · {item.status} · {timestamp(item.created_at)}</p>
        <p>{item.data.reason}</p><p>{item.data.benefit}</p>
        <details className="ai-detail"><summary>View Details</summary><pre>{JSON.stringify(item.data.supporting_data, null, 2)}</pre>
          {item.data.action && <p>Proposed change: {human(item.data.action.kind)} · {JSON.stringify(item.data.action.fields)}</p>}
        </details>
        {actions(item)}
      </article>)}
      {tab === tabs[4] && recommendations.data && <Table columns={["ID", "Recommendation", "Category", "Priority", "Generated Date", "Status", "Actions"]}
        empty="No recommendation history." rows={recommendations.data.items.map(item => ({
          id: item.id, cells: [item.id, item.title, item.category, item.priority, timestamp(item.created_at), item.status,
            <button onClick={() => setExpanded(expanded === item.id ? undefined : item.id)}>View Details</button>],
        }))} />}
      {tab === tabs[4] && recommendations.data?.items.filter(item => item.id === expanded).map(item => <article key={item.id} className="ai-panel ai-stack">
        <h3>{item.title}</h3><p>{item.data.reason}</p><p>{item.data.benefit}</p>
        <pre>{JSON.stringify(item.data.supporting_data, null, 2)}</pre>{actions(item)}
      </article>)}
      {recommendations.data && <Pagination {...recommendations.data} select={setPage} />}
    </section>}
  </section>;
}
