import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiRequest } from "../../../lib/dashboardApi";
import { Feedback, Field, Header, Metrics, Table } from "../../AI-smart-automation/workspace";
import { apiBase, query, useOperation } from "../../AI-smart-automation/workspaceData";
import { Choose, FinanceChart, TaskPicker } from "../FinanceWorkspace";
import { BudgetStatusFilter } from "../TaskFinanceDetails";
import { optionRecords, useTaskFinanceOptions, confirmRemoval, budgetRoute, linkedRoute, money, percent, request, statuses, taskRoute, useTaskFinance,
  type Money, type TaskRow } from "../taskFinance";

type Settings = { currency_code: string; start_date: string | null; archived: boolean };
type Project = {
  id: number; name: string; description: string; status: string; priority: string; color: string;
  target_date: string | null; finance?: Settings | null;
};
type Snapshot = {
  project: Project; settings: Settings | null; currency: string; task_ids: number[];
  start: string | null; end: string | null; rows: TaskRow[];
  totals: Record<string, Money | null>; trend: Record<string, Money>; categories: Record<string, Money>;
  recommendations: string[];
  comparison?: { start: string; end: string; totals: Record<string, Money | null> };
};
type PrintedReport = {
  title: string; columns: string[]; rows: string[][]; summaryMetrics: { label: string; value: string }[];
};
type Insight = { source: string; recommendations: string[] };
const reportOptions = [
  { value: "summary", label: "Project Financial Summary" }, { value: "budget", label: "Project Budget Report" },
  { value: "expense", label: "Project Expense Report" }, { value: "income", label: "Project Income Report" },
  { value: "cost", label: "Task Cost Breakdown Report" }, { value: "variance", label: "Budget Variance Report" },
  { value: "time", label: "Time-Based Cost Report" }, { value: "performance", label: "Project Financial Performance Report" },
];

function ProjectForm({ data, currencies, close, saved }: {
  data?: Snapshot; currencies: string[]; close: () => void; saved: (id: number) => void;
}) {
  const project = data?.project;
  const [status, setStatus] = useState(project?.status ?? "Active");
  const [currency, setCurrency] = useState(data?.settings?.currency_code ?? currencies[0] ?? "");
  const [tasks, setTasks] = useState(() => new Map(data?.rows.map(row => [row.id, row.title]) ?? []));
  const operation = useOperation();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const inputs = new FormData(event.currentTarget);
    const get = (key: string) => String(inputs.get(key) ?? "");
    void operation.run(async () => {
      const row = await request<{ project_id: number }>(project ? `/projects/${project.id}` : "/projects", project ? "PUT" : "POST", {
        project: { name: get("name"), description: get("description"), target_date: get("end") || null,
          status, priority: project?.priority ?? "Medium", color: project?.color ?? "#ec4899" },
        finance: { task_ids: [...tasks.keys()], start_date: get("start") || null, currency_code: currency, archived: inputs.has("archived") },
      });
      saved(row.project_id);
    });
  }
  return <form className="ai-panel ai-stack" onSubmit={submit}>
    <div className="ai-heading"><h2>{project ? "Edit project" : "Create project"}</h2><button type="button" onClick={close}>Close</button></div>
    <Feedback error={operation.error} loading={operation.pending} />
    <div className="ai-form-grid">
      <Field name="Project name"><input name="name" required maxLength={120} defaultValue={project?.name} /></Field>
      <Field name="Start date"><input name="start" type="date" defaultValue={data?.settings?.start_date ?? ""} /></Field>
      <Field name="End date"><input name="end" type="date" defaultValue={project?.target_date ?? ""} /></Field>
      <Choose label="Currency" value={currency} options={currencies} change={setCurrency} />
      <Choose label="Status" value={status} options={["Active", "On Hold", "Completed", "Cancelled"]} change={setStatus} />
      <Field name="Description"><textarea name="description" maxLength={3000} defaultValue={project?.description} /></Field>
      <Field name="Archive project"><div className="ai-check"><input type="checkbox" name="archived" defaultChecked={data?.settings?.archived} />Archived</div></Field>
    </div>
    <h3>Assigned tasks</h3>
    {tasks.size ? <div className="ai-actions">{Array.from(tasks, ([id, name]) =>
      <button type="button" key={id} onClick={() => setTasks(current => { const next = new Map(current); next.delete(id); return next; })}>Remove {name}</button>,
    )}</div> : <p className="ai-empty">No tasks assigned.</p>}
    <TaskPicker editable={false} select={task => setTasks(current => new Map(current).set(task.id, task.title))} />
    <div><button className="ai-primary" disabled={operation.pending || !currency}>Save project</button></div>
  </form>;
}

function ProjectCharts({ data }: { data: Snapshot }) {
  const names = data.rows;
  const metric = (field: keyof TaskRow) => names.map(row => ({ name: row.title, value: Number(row[field] ?? 0) }));
  const series = (items: Record<string, Money>) => Object.entries(items).map(([name, value]) => ({ name, value: Number(value) }));
  const compare = (name: string, value: string, second: string) => names.length
    ? [{ name, value: Number(data.totals[value]), second: Number(data.totals[second]) }] : [];
  const completionRate = names.length ? Number(data.totals.completed) * 100 / names.length : 0;
  const progress = data.totals.utilisation == null || !names.length ? []
    : [{ name: "Project", value: completionRate, second: Number(data.totals.utilisation) }];
  return <div className="ai-chart-grid">
    <FinanceChart title="Project income vs expenses" data={compare("Project", "income", "expense")} unit="Income" comparison="Expenses" />
    <FinanceChart title="Project budget vs actual cost" data={compare("Project", "amount", "actual")} unit="Budget" comparison="Actual" />
    <FinanceChart title="Project cost trend" data={series(data.trend)} unit={data.currency} />
    <FinanceChart title="Expenses by category" data={series(data.categories)} unit={data.currency} />
    <FinanceChart title="Cost by task" data={metric("actual")} unit={data.currency} />
    <FinanceChart title="Budget utilisation by task" data={metric("utilisation")} unit="Percent" />
    <FinanceChart title="Estimated vs actual cost" data={compare("Project", "estimated", "actual")} unit="Estimated" comparison="Actual" />
    <FinanceChart title="Time-based cost by task" data={metric("labour")} unit={data.currency} />
    <FinanceChart title="Project financial progress" data={compare("Project", "actual", "remaining")} unit="Actual" comparison="Remaining" />
    {data.comparison && <FinanceChart title="Cost by reporting period" data={[
      { name: `${data.comparison.start} to ${data.comparison.end}`, value: Number(data.comparison.totals.actual) },
      { name: `${data.start} to ${data.end}`, value: Number(data.totals.actual) },
    ]} unit={data.currency} />}
    <FinanceChart title="Completion vs budget utilisation" data={progress} unit="Tasks completed (%)" comparison="Budget utilised (%)" />
  </div>;
}

export default function ProjectFinancialInsights() {
  const [params] = useSearchParams();
  const [selected, setSelected] = useState<number | undefined>(() => Number(params.get("project")) || undefined);
  const [editing, setEditing] = useState<"new" | "edit">();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);
  const [report, setReport] = useState("summary");
  const [format, setFormat] = useState("csv");
  const [insight, setInsight] = useState<Insight>();
  const [print, setPrint] = useState<PrintedReport>();
  const operation = useOperation();
  const opts = useTaskFinanceOptions();
  const projects = useTaskFinance<Project[]>("/projects", revision);
  const id = selected ?? projects.data?.find(project => !project.finance?.archived)?.id;
  const basePath = id ? `/projects/${id}` : "";
  const data = useTaskFinance<Snapshot>(basePath ? `${basePath}${query(filters)}` : "", revision);
  const unfiltered = useTaskFinance<Snapshot>(editing === "edit" ? basePath : "", revision);
  const snapshot = data.data;
  const formatted = (key: string) => snapshot ? money(snapshot.totals[key], snapshot.currency) : "—";
  const refresh = () => setRevision(value => value + 1);
  const filter = (key: string) => (value: string) => { setFilters(current => ({ ...current, [key]: value })); setInsight(undefined); setPrint(undefined); };

  function exportReport() {
    const path = `${basePath}/report${query({ ...filters, report, format })}`;
    void operation.run(async () => {
      if (format === "print") {
        setPrint(await request<PrintedReport>(path));
        return;
      }
      const response = await fetch(`${apiBase}/task-finance${path}`, { credentials: "include" });
      if (!response.ok) throw new Error("The project report could not be exported.");
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `project-${id}-${report}.${format}`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  return <section className="ai-workspace task-finance-projects">
    <Header title="Project Financial Insights">
      <button className="ai-primary" onClick={() => setEditing("new")}>Create Project</button>
      <button onClick={refresh}>Refresh Insights</button>
      <button disabled={!snapshot || operation.pending} onClick={exportReport}>Export Report</button>
    </Header>
    <Feedback error={projects.error || data.error || operation.error || opts.error || unfiltered.error}
      loading={projects.loading || data.loading || operation.pending || unfiltered.loading} notice={operation.notice} />
    {editing && opts.data && (editing === "new" || unfiltered.data) &&
      <ProjectForm key={editing === "new" ? "new" : id} data={editing === "edit" ? unfiltered.data : undefined}
        currencies={opts.data.currencies} close={() => setEditing(undefined)} saved={projectId => {
          setSelected(projectId); setEditing(undefined); setFilters({}); setInsight(undefined); refresh();
        }} />}
    <section className="ai-panel ai-stack">
      <div className="ai-form-grid">
        <Choose label="Project" value={String(id ?? "")} options={(projects.data ?? []).map(project => ({
          label: project.name + (project.finance?.archived ? " (archived)" : ""), value: String(project.id),
        }))} empty="Select project" change={value => { setSelected(Number(value) || undefined); setFilters({}); setEditing(undefined); setInsight(undefined); setPrint(undefined); }} />
        <Field name="Start date"><input type="date" value={filters.start ?? ""} onChange={event => filter("start")(event.target.value)} /></Field>
        <Field name="End date"><input type="date" value={filters.end ?? ""} onChange={event => filter("end")(event.target.value)} /></Field>
        <Choose label="Reporting currency" value={filters.currency ?? ""} change={filter("currency")} options={opts.data?.currencies ?? []} empty="Project currency" />
      </div>
      <details className="ai-detail"><summary>Report filters and format</summary><div className="ai-form-grid">
        <Choose label="Task" value={filters.task_id ?? ""} options={(snapshot?.rows ?? []).map(task => ({ value: String(task.id), label: task.title }))} change={filter("task_id")} empty="All tasks" />
        <Choose label="Transaction category" value={filters.category_id ?? ""} options={optionRecords(opts.data?.categories ?? [])} change={filter("category_id")} empty="All categories" />
        <Field name="Cost category"><input value={filters.cost_category ?? ""} onChange={event => filter("cost_category")(event.target.value)} /></Field>
        <Choose label="Task status" value={filters.task_status ?? ""} options={statuses} change={filter("task_status")} empty="All statuses" />
        <BudgetStatusFilter value={filters.budget_status ?? ""} change={filter("budget_status")} />
        <Choose label="Report" value={report} options={reportOptions} change={setReport} />
        <Choose label="Format" value={format} options={[{ value: "csv", label: "CSV" }, { value: "xlsx", label: "Excel" },
          { value: "pdf", label: "PDF" }, { value: "print", label: "Print" }]} change={setFormat} />
      </div></details>
    </section>
    {!id && !projects.loading && <p className="ai-empty">Create or select a project to see financial insights.</p>}
    {snapshot && <>
      <section className="ai-panel ai-stack">
        <div className="ai-heading"><h2>{snapshot.project.name}</h2><div className="ai-actions">
          <button onClick={() => setEditing("edit")}>Edit project and tasks</button>
          <button className="ai-danger" disabled={operation.pending} onClick={() => void operation.run(async () => {
            if (!await confirmRemoval("Remove this project? Its original tasks will be kept.")) return;
            await apiRequest(`/task-finance/projects/${id}`, { method: "DELETE" });
            setSelected(undefined); setEditing(undefined); setInsight(undefined); refresh();
          })}>Delete project</button>
          <Link to={`/calendar/reminders-schedules/create?project=${id}`}>Schedule a review</Link>
        </div></div>
        <p>{snapshot.project.description}</p>
        <p className="ai-muted">{snapshot.project.status} · {snapshot.start ?? "Open start"} to {snapshot.end ?? "Open end"} · {snapshot.rows.length} tasks</p>
      </section>
      <Metrics items={[["Project budget", formatted("amount")], ["Project income", formatted("income")], ["Project expenses", formatted("expense")],
        ["Actual project costs", formatted("actual")], ["Remaining budget", formatted("remaining")], ["Net balance", formatted("net")],
        ["Budget utilisation", percent(snapshot.totals.utilisation)], ["Cost variance", formatted("variance")]]} />
      <Metrics items={[["Completed tasks", snapshot.totals.completed], ["Pending tasks", snapshot.totals.pending], ["Overdue tasks", snapshot.totals.overdue],
        ["Estimated cost", formatted("estimated")], ["Estimated remaining costs", formatted("estimated_remaining")], ["Average cost per task", formatted("average_cost")],
        ["Average per completed task", formatted("completed_average")], ["Tracked hours", (Number(snapshot.totals.tracked_seconds) / 3600).toFixed(2)],
        ["Time-based cost", formatted("labour")]]} />
      <ProjectCharts data={snapshot} />
      <section className="ai-panel ai-stack"><h2>Task financial performance</h2>
        <Table columns={["ID", "Task", "Status", "Budget", "Estimated", "Actual", "Income", "Expenses", "Remaining", "Utilisation", "Actions"]}
          empty="No tasks match this project and its filters." rows={snapshot.rows.map(row => ({
            id: row.id, cells: [row.id, row.title, row.status, money(row.amount, snapshot.currency), money(row.estimated, snapshot.currency),
              money(row.actual, snapshot.currency), money(row.income, snapshot.currency), money(row.expense, snapshot.currency),
              money(row.remaining, snapshot.currency), percent(row.utilisation),
              <div className="ai-actions"><Link to={`${taskRoute}/${row.id}`}>Task</Link>
                <Link to={`${linkedRoute}?task=${row.id}`}>Transactions</Link><Link to={`${budgetRoute}?task=${row.id}`}>Budget</Link>
                {row.bucket === "active" && <Link to={`${linkedRoute}?task=${row.id}&create=expense`}>Add expense</Link>}</div>],
          }))} />
      </section>
      <section className="ai-panel ai-stack">
        <div className="ai-heading"><h2>Project recommendations</h2><button disabled={operation.pending} onClick={() => void operation.run(async () => {
          setInsight(await request<Insight>(`${basePath}/recommendations${query(filters)}`, "POST"));
        })}>Ask local AI</button></div>
        {insight && <p className="ai-muted">{insight.source === "ollama" ? "Local AI recommendation" : "Rule-based recommendations"}</p>}
        {(insight?.recommendations ?? snapshot.recommendations).map((item, index) => <p key={index}>{item}</p>)}
        {!(insight?.recommendations ?? snapshot.recommendations).length && <p className="ai-empty">No cost patterns to recommend changes from.</p>}
      </section>
    </>}
    {print && <section id="project-print-report" className="ai-panel ai-stack"><div className="ai-heading"><h2>{print.title}</h2>
      <button onClick={() => window.print()}>Print report</button></div>
      <Metrics items={print.summaryMetrics.map(item => [item.label, item.value])} />
      <Table columns={print.columns} rows={print.rows.map((row, index) => ({ id: index, cells: row }))} empty="No report rows." />
    </section>}
  </section>;
}
