import { useState } from "react";
import { Link, useSearchParams, useLocation } from "react-router-dom";
import FinanceTransactionForm from "../../components/FinanceTransactionForm";
import { Feedback, Field, Header, Metrics, Pagination, Table } from "../AI-smart-automation/workspace";
import { query, timestamp } from "../AI-smart-automation/workspaceData";
import { Choose, TaskPicker } from "./FinanceWorkspace";
import { AllocationForm, BudgetStatusFilter, TaskDetails } from "./TaskFinanceDetails";
import { optionRecords, useTaskFinanceOptions, aggregateMoney, budgetRoute, linkedRoute, money, percent, priorities, statuses, taskRoute, useTaskFinance,
  type Allocation, type TaskList, type TaskRow } from "./taskFinance";

type Choice = "expense" | "income" | "budget";

export default function TaskFinanceIndex({ budgetMode = false }: { budgetMode?: boolean }) {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const selected = Number(params.get("task")) || undefined;
  const create = params.get("create");
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [selection, setSelection] = useState<Choice>();
  const [allocation, setAllocation] = useState<{ task?: TaskRow; item?: Allocation }>();
  const [notice, setNotice] = useState("");
  const opts = useTaskFinanceOptions();
  const result = useTaskFinance<TaskList>(`/tasks${query({ ...filters, page, budget_only: budgetMode ? "true" : "" })}`, revision);
  const detail = useTaskFinance<TaskRow>(selected ? `/tasks/${selected}` : "", revision);
  const route = budgetMode ? budgetRoute : linkedRoute;
  const refresh = () => setRevision(value => value + 1);
  const filter = (key: string) => (value: string) => {
    setFilters(current => ({ ...current, [key]: value }));
    setPage(1);
  };
  function open(id: number, mode = "") {
    setSelection(undefined);
    setAllocation(undefined);
    setParams(mode ? { task: String(id), create: mode } : { task: String(id) });
  }
  const summary = result.data;
  const selectedTask = detail.data;
  const title = budgetMode ? "Task Budget and Cost Tracking" : "Linked Tasks and Expenses";
  if ((create === "expense" || create === "income") && selected) {
    return <FinanceTransactionForm key={`${selected}:${create}`} mode="create" fixedType={create} linkedTaskId={selected}
      pageTitle={`Add Linked ${create === "expense" ? "Expense" : "Income"}`} pageSubtitle="The transaction will be allocated to the selected task."
      backRoute={`${route}?task=${selected}`} />;
  }
  return <section className="ai-workspace">
    <Header title={title}>
      {budgetMode ? <button className="ai-primary" onClick={() => setSelection("budget")}>Create Task Budget</button> : <>
        <button className="ai-primary" onClick={() => setAllocation({})}>Link Transaction</button>
        <button onClick={() => setSelection("expense")}>Add Linked Expense</button>
        <button onClick={() => setSelection("income")}>Add Linked Income</button>
      </>}
    </Header>
    <Feedback error={result.error || detail.error || opts.error} loading={result.loading || detail.loading} notice={notice || (location.state as { notice?: string } | null)?.notice} />
    <Metrics items={budgetMode
      ? [["Allocated budget", aggregateMoney(summary, "amount")], ["Actual cost", aggregateMoney(summary, "actual")],
          ["Remaining budget", aggregateMoney(summary, "remaining")], ["Within budget", summary?.counts.within],
          ["Near or at limit", summary?.counts.near], ["Over budget", summary?.counts.over]]
      : [["Linked tasks", summary?.counts.linked], ["Linked transactions", summary?.counts.transactions],
          ["Linked expenses", aggregateMoney(summary, "expense")], ["Linked income", aggregateMoney(summary, "income")],
          ["Net financial balance", aggregateMoney(summary, "net")], ["Unlinked tasks", summary?.counts.unlinked]]} />
    {selection && <section className="ai-panel ai-stack"><div className="ai-heading"><h2>Select a task</h2><button onClick={() => setSelection(undefined)}>Close</button></div>
      <TaskPicker select={task => open(task.id, selection)} />
    </section>}
    {allocation && <AllocationForm key={allocation.item?.transaction_id ?? allocation.task?.id ?? "new"}
      task={allocation.task} existing={allocation.item} close={() => setAllocation(undefined)} saved={id => {
        open(id); refresh(); setNotice("Transaction allocation saved.");
      }} />}
    {selectedTask && <TaskDetails key={`${selectedTask.id}:${create ?? ""}`} task={selectedTask} budgetMode={budgetMode}
      editLink={item => setAllocation({ task: selectedTask, item })} refresh={refresh}
      newTransaction={type => open(selectedTask.id, type)} startBudget={create === "budget"} startCost={create === "cost"} />}
    <section className="ai-panel ai-stack">
      <h2>{budgetMode ? "Task budgets" : "Task allocations"}</h2>
      <div className="ai-form-grid">
        <Field name="Search"><input type="search" value={filters.search ?? ""} onChange={event => filter("search")(event.target.value)} /></Field>
        <Choose label="Task category" value={filters.category_id ?? ""} options={optionRecords(opts.data?.task_categories ?? [])}
          change={filter("category_id")} empty="All categories" />
        <Choose label="Task status" value={filters.status ?? ""} options={statuses} change={filter("status")} empty="All statuses" />
        <Choose label="Reporting currency" value={filters.currency ?? ""} options={opts.data?.currencies ?? []} change={filter("currency")} empty="Task currencies" />
        <Field name="Start date"><input type="date" value={filters.start ?? ""} onChange={event => filter("start")(event.target.value)} /></Field>
        <Field name="End date"><input type="date" value={filters.end ?? ""} onChange={event => filter("end")(event.target.value)} /></Field>
      </div>
      <details className="ai-detail"><summary>Advanced filters</summary><div className="ai-form-grid">
        {budgetMode ? <>
          <Choose label="Priority" value={filters.priority ?? ""} options={priorities} change={filter("priority")} empty="All priorities" />
          <BudgetStatusFilter value={filters.budget_status ?? ""} change={filter("budget_status")} />
        </> : <>
          <Choose label="Transaction type" value={filters.type ?? ""} options={[{ value: "income", label: "Income" }, { value: "expense", label: "Expense" }]} change={filter("type")} empty="All types" />
          <Choose label="Transaction category" value={filters.transaction_category ?? ""} options={optionRecords(opts.data?.categories ?? [])} change={filter("transaction_category")} empty="All categories" />
          <Choose label="Account" value={filters.account_id ?? ""} options={optionRecords(opts.data?.accounts ?? [])} change={filter("account_id")} empty="All accounts" />
          <Choose label="Transaction currency" value={filters.source_currency ?? ""} options={opts.data?.currencies ?? []} change={filter("source_currency")} empty="All currencies" />
        </>}
        <Choose label="Sort by" value={filters.sort ?? "title"} options={[
          { value: "title", label: "Task name" }, { value: "updated_at", label: "Last updated" },
          ...(budgetMode ? [{ value: "amount", label: "Budget" }, { value: "actual", label: "Actual cost" },
            { value: "remaining", label: "Remaining budget" }, { value: "utilisation", label: "Utilisation" }]
            : [{ value: "expense", label: "Expense amount" }, { value: "income", label: "Income amount" }]),
        ]} change={filter("sort")} />
        <Choose label="Order" value={filters.reverse ?? "false"} options={[{ value: "false", label: "Ascending" }, { value: "true", label: "Descending" }]} change={filter("reverse")} />
      </div></details>
      {summary && <>
        <Table columns={budgetMode
          ? ["ID", "Task", "Category", "Budget", "Actual cost", "Remaining", "Utilisation", "Budget status", "Actions"]
          : ["ID", "Task", "Category", "Status", "Transactions", "Income", "Expenses", "Net", "Updated", "Actions"]}
          empty={budgetMode ? "No matching task budgets." : "No matching tasks."}
          rows={summary.items.map(task => ({
            id: task.id,
            cells: [...(budgetMode ? [task.id, task.title, task.category, money(task.amount, task.currency),
              money(task.actual, task.currency), money(task.remaining, task.currency), percent(task.utilisation), task.budget_status]
              : [task.id, task.title, task.category, task.status, task.transaction_count, money(task.income, task.currency),
                money(task.expense, task.currency), money(task.net, task.currency), timestamp(task.updated_at)]),
            <div className="ai-actions">
              <button onClick={() => open(task.id)}>Details</button>
              <Link to={`${taskRoute}/${task.id}`}>Task</Link>
              {task.bucket === "active" && <>
                {budgetMode ? <button onClick={() => open(task.id, "budget")}>Edit budget</button>
                  : <button onClick={() => setAllocation({ task })}>Link</button>}
                <button onClick={() => open(task.id, "expense")}>Expense</button>
                <button onClick={() => open(task.id, budgetMode ? "cost" : "income")}>{budgetMode ? "Cost" : "Income"}</button>
              </>}
            </div>],
          }))} />
        <Pagination {...summary} select={setPage} />
      </>}
    </section>
  </section>;
}
