import { useState, type FormEvent } from "react";
import { Feedback, Field, Metrics, Pagination, Table } from "../AI-smart-automation/workspace";
import { query, timestamp, useOperation, type Page } from "../AI-smart-automation/workspaceData";
import { uploadFinanceAttachment } from "../../lib/financeApi";
import { Choose, FinanceChart, TaskPicker } from "./FinanceWorkspace";
import { budgetStatuses, confirmRemoval, money, percent, request, taskRoute, transactionRoute, useTaskFinance, useTaskFinanceOptions,
  type Allocation, type Cost, type Money, type TaskRow, type Transaction } from "./taskFinance";

type History = {
  id: number; entity: string; operation: string; created_at: string; reason: string;
  previous: Record<string, unknown> | null; current: Record<string, unknown> | null;
};

export function AllocationForm({ task, existing, close, saved }: {
  task?: TaskRow; existing?: Allocation; close: () => void; saved: (id: number) => void;
}) {
  const [pickedTask, setTask] = useState(task);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState("");
  const [tx, setTx] = useState<Transaction>();
  const [amount, setAmount] = useState(String(existing?.allocated ?? ""));
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const operation = useOperation();
  const transactions = useTaskFinance<Page<Transaction>>(existing ? "" : `/transactions${query({ search, page, type: kind, size: 8 })}`);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!pickedTask || (!existing && !tx)) return;
    void operation.run(async () => {
      if (existing) await request(existing.id == null ? `/legacy-links/${existing.transaction_id}` : `/allocations/${existing.id}`, "PUT", { amount, notes });
      else await request("/allocations", "POST", { task_id: pickedTask.id, transaction_id: tx?.id, amount, notes });
      saved(pickedTask.id);
    });
  }
  return <form className="ai-panel ai-stack" onSubmit={submit}>
    <div className="ai-heading"><h2>{existing ? "Edit allocation" : "Link existing transaction"}</h2><button type="button" onClick={close}>Close</button></div>
    <Feedback error={operation.error || transactions.error} loading={operation.pending || transactions.loading} />
    {task ? <p>Task · {task.title}</p> : <TaskPicker selected={pickedTask?.id} select={setTask} />}
    {!existing && <>
      <div className="ai-form-grid">
        <Choose label="Transaction type" value={kind} options={[{ value: "income", label: "Income" }, { value: "expense", label: "Expense" }]}
          empty="All types" change={value => { setKind(value); setPage(1); setTx(undefined); }} />
        <Field name="Find transaction"><input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></Field>
      </div>
      {transactions.data && <>
        <Table columns={["Transaction", "Category", "Date", "Original amount", "Available", "Selection"]} empty="No matching transactions."
          rows={transactions.data.items.map(item => ({ id: item.id, cells: [item.title, item.category, item.date,
            money(item.amount, item.currency_code), money(item.remaining, item.currency_code),
            <button type="button" aria-pressed={tx?.id === item.id} disabled={Number(item.remaining) <= 0}
              onClick={() => { setTx(item); setAmount(String(item.remaining)); }}>Select</button>] }))} />
        <Pagination {...transactions.data} select={setPage} />
      </>}
    </>}
    {(tx || existing) && <p className="ai-muted">{(tx ?? existing)?.title} · {(tx ?? existing)?.currency_code}</p>}
    <div className="ai-form-grid">
      <Field name="Allocated amount"><input required type="number" min=".01" step=".01" max={Number(existing?.amount ?? tx?.remaining) || undefined} value={amount} onChange={event => setAmount(event.target.value)} /></Field>
      <Field name="Notes"><textarea maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} /></Field>
    </div>
    <div><button className="ai-primary" disabled={operation.pending || !pickedTask || (!tx && !existing)}>Save allocation</button></div>
  </form>;
}

function BudgetForm({ task, currencies, saved, close }: { task: TaskRow; currencies: string[]; saved: () => void; close: () => void }) {
  const old = task.budget;
  const operation = useOperation();
  const [track, setTrack] = useState(old?.track_time ?? false);
  const [currency, setCurrency] = useState(old?.currency_code ?? task.currency);
  const [hourCurrency, setHourCurrency] = useState(old?.hourly_currency_code ?? task.currency);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const inputs = new FormData(event.currentTarget);
    const value = (key: string) => String(inputs.get(key) ?? "");
    void operation.run(async () => {
      await request(old ? `/budgets/${old.id}` : "/budgets", old ? "PUT" : "POST", {
        task_id: task.id, name: value("name"), amount: value("amount"), currency_code: currency,
        start_date: value("start") || null, end_date: value("end") || null, threshold: Number(value("threshold")),
        notify: inputs.has("notify"), description: value("description"), notes: value("notes"),
        track_time: track, hourly_rate: value("hourly") || "0", hourly_currency_code: hourCurrency,
        labour_adjustment: value("adjustment") || "0", adjustment_reason: value("adjustmentReason"), reason: value("reason"),
      });
      saved();
    });
  }
  return <form className="ai-panel ai-stack" onSubmit={submit}>
    <div className="ai-heading"><h3>{old ? "Edit task budget" : "Create task budget"}</h3><button type="button" onClick={close}>Close</button></div>
    <Feedback error={operation.error} loading={operation.pending} />
    <div className="ai-form-grid">
      <Field name="Budget name"><input name="name" required maxLength={120} defaultValue={old?.name ?? task.title} /></Field>
      <Field name="Estimated budget"><input name="amount" required type="number" min="0" step=".01" defaultValue={old?.amount ?? task.amount} /></Field>
      <Choose label="Currency" value={currency} options={currencies} change={setCurrency} />
      <Field name="Start date"><input name="start" type="date" defaultValue={old?.start_date ?? ""} /></Field>
      <Field name="End date"><input name="end" type="date" defaultValue={old?.end_date ?? ""} /></Field>
      <Field name="Warning threshold (%)"><input name="threshold" type="number" min="1" max="100" required defaultValue={old?.threshold ?? 80} /></Field>
      <Field name="Description"><textarea name="description" maxLength={3000} defaultValue={old?.description} /></Field>
      <Field name="Notes"><textarea name="notes" maxLength={3000} defaultValue={old?.notes} /></Field>
      {old && <Field name="Adjustment reason"><input name="reason" maxLength={1000} /></Field>}
      <Field name="Budget notifications"><div className="ai-check"><input name="notify" type="checkbox" defaultChecked={old?.notify ?? true} />Enabled</div></Field>
      <Field name="Time-based cost"><div className="ai-check"><input checked={track} type="checkbox" onChange={event => setTrack(event.target.checked)} />Enabled</div></Field>
      {track && <>
        <Field name="Hourly rate"><input name="hourly" type="number" min="0" step=".01" required defaultValue={old?.hourly_rate ?? "0"} /></Field>
        <Choose label="Hourly rate currency" value={hourCurrency} options={currencies} change={setHourCurrency} />
        <Field name="Manual labour adjustment"><input name="adjustment" type="number" step=".01" defaultValue={old?.labour_adjustment ?? "0"} /></Field>
        <Field name="Labour adjustment explanation"><input name="adjustmentReason" maxLength={1000} defaultValue={old?.adjustment_reason} /></Field>
      </>}
    </div>
    <div><button className="ai-primary" disabled={operation.pending}>Save budget</button></div>
  </form>;
}

const costTypes = ["Material", "Transportation", "Service", "Equipment", "Labour", "Time-Based", "Subscription", "Other"];

function CostForm({ task, cost, currencies, saved, close }: {
  task: TaskRow; cost?: Cost; currencies: string[]; saved: () => void; close: () => void;
}) {
  const operation = useOperation();
  const [type, setType] = useState(cost?.cost_type ?? "Material");
  const [currency, setCurrency] = useState(cost?.currency_code ?? task.currency);
  const [allocation, setAllocation] = useState(String(cost?.allocation_id ?? ""));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const inputs = new FormData(event.currentTarget);
    const value = (name: string) => String(inputs.get(name) ?? "");
    const file = inputs.get("file");
    void operation.run(async () => {
      const attachment = file instanceof File && file.size ? await uploadFinanceAttachment(file) : null;
      await request(cost ? `/costs/${cost.id}` : "/costs", cost ? "PUT" : "POST", {
        task_id: task.id, name: value("name"), category: value("category"), cost_type: type,
        currency_code: currency, estimated: value("estimated"), actual: allocation ? "0" : value("actual"),
        cost_date: value("date"), unpaid: !allocation && inputs.has("unpaid"),
        allocation_id: Number(allocation) || null, attachment_id: attachment?.id ?? cost?.attachment_id ?? null,
        description: value("description"),
      });
      saved();
    });
  }
  return <form className="ai-panel ai-stack" onSubmit={submit}>
    <div className="ai-heading"><h3>{cost ? "Edit cost" : "Add cost"}</h3><button type="button" onClick={close}>Close</button></div>
    <Feedback error={operation.error} loading={operation.pending} />
    <div className="ai-form-grid">
      <Field name="Cost name"><input name="name" required maxLength={120} defaultValue={cost?.name} /></Field>
      <Field name="Category"><input name="category" required maxLength={80} defaultValue={cost?.category} /></Field>
      <Choose label="Cost type" value={type} options={costTypes} change={setType} />
      <Choose label="Currency" value={currency} options={currencies} change={setCurrency} />
      <Field name="Estimated cost"><input name="estimated" required type="number" min="0" step=".01" defaultValue={cost?.estimated ?? "0"} /></Field>
      <Field name="Actual cost"><input name="actual" disabled={Boolean(allocation)} required type="number" min="0" step=".01" defaultValue={cost?.actual ?? "0"} /></Field>
      <Field name="Cost date"><input name="date" required type="date" defaultValue={cost?.cost_date} /></Field>
      <Choose label="Linked expense" value={allocation} options={task.transactions.filter(item => item.id !== null && item.type === "expense")
        .map(item => ({ value: String(item.id), label: item.title }))} change={setAllocation} empty="No linked expense" />
      <Field name="Payment"><div className="ai-check"><input type="checkbox" name="unpaid" disabled={Boolean(allocation)} defaultChecked={cost?.unpaid} />Unpaid</div></Field>
      <Field name="Description"><textarea name="description" maxLength={3000} defaultValue={cost?.description} /></Field>
      <Field name="Attachment"><input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" /></Field>
    </div>
    <div><button className="ai-primary" disabled={operation.pending}>Save cost</button></div>
  </form>;
}

export function TaskDetails({ task, budgetMode, editLink, refresh, newTransaction, startBudget = false, startCost = false }: {
  task: TaskRow; budgetMode: boolean; editLink: (item?: Allocation) => void; refresh: () => void;
  newTransaction: (type: "income" | "expense") => void; startBudget?: boolean; startCost?: boolean;
}) {
  const [editor, setEditor] = useState<"budget" | "cost" | undefined>(startBudget ? "budget" : startCost ? "cost" : undefined);
  const [cost, setCost] = useState<Cost>();
  const [showHistory, setHistory] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const history = useTaskFinance<Page<History>>(showHistory ? `/tasks/${task.id}/history?page=${historyPage}` : "", Number(new Date(task.updated_at)));
  const options = useTaskFinanceOptions();
  const operation = useOperation();
  const editable = task.bucket === "active";
  const formatted = (amount: Money | null) => money(amount, task.currency);
  const chart = (values: Record<string, Money>) => Object.entries(values).map(([name, value]) => ({ name, value: Number(value) }));
  function remove(path: string, title: string) {
    void operation.run(async () => {
      if (!await confirmRemoval(title)) return;
      await request(path, "DELETE");
      refresh();
    });
  }
  const saved = () => { setEditor(undefined); setCost(undefined); refresh(); };
  return <section className="ai-panel ai-stack">
    <div className="ai-heading"><h2>{task.title}</h2><a href={`${taskRoute}/${task.id}`}>View task</a></div>
    <p className="ai-muted">{task.category} · {task.priority} · {task.status} · Start {task.start_date ?? "—"} · Due {task.due_date ?? "—"} · Completed {timestamp(task.completion_date)}</p>
    {task.description && <p>{task.description}</p>}
    <Metrics items={[["Linked income", formatted(task.income)], ["Linked expenses", formatted(task.expense)], ["Net balance", formatted(task.net)],
      ["Allocated budget", formatted(task.amount)], ["Remaining budget", formatted(task.remaining)], ["Utilisation", percent(task.utilisation)]]} />
    <Feedback error={operation.error || options.error} loading={operation.pending} />
    {editable && <div className="ai-actions">
      <button onClick={() => editLink()}>Link transaction</button>
      <button onClick={() => newTransaction("expense")}>Add expense</button>
      <button onClick={() => newTransaction("income")}>Add income</button>
      {budgetMode && <>
        <a href={`/calendar/reminders-schedules/create?task=${task.id}`}>Schedule budget review</a>
        <button onClick={() => setEditor("budget")}>{task.budget ? "Edit budget" : "Create budget"}</button>
        <button onClick={() => { setCost(undefined); setEditor("cost"); }}>Add cost</button>
        {task.budget && <button className="ai-danger" onClick={() => remove(`/budgets/${task.budget?.id}`, "Remove this task budget?")}>Delete budget</button>}
      </>}
      <button onClick={() => setHistory(value => !value)}>{showHistory ? "Hide history" : "View history"}</button>
    </div>}
    {options.data && editor === "budget" && <BudgetForm task={task} currencies={options.data.currencies} saved={saved} close={() => setEditor(undefined)} />}
    {options.data && editor === "cost" && <CostForm key={cost?.id ?? "new"} task={task} cost={cost} currencies={options.data.currencies} saved={saved} close={() => setEditor(undefined)} />}
    <h3>Linked transactions</h3>
    <Table columns={["ID", "Transaction", "Type", "Category", "Original amount", "Allocated amount", "Date", "Actions"]}
      empty="No transactions have been linked to this task."
      rows={task.transactions.map(item => ({ id: item.transaction_id, cells: [item.transaction_id,
        <a href={`${item.bucket === "archived" ? "/finance/archived-transactions" : transactionRoute}/${item.transaction_id}`}>{item.title}</a>,
        item.type, item.category, money(item.amount, item.currency_code),
        <span title={item.currency_code !== task.currency ? `Rate ${Number(item.rate).toFixed(6)} · ${item.conversion_date}` : undefined}>{money(item.allocated, item.currency_code)}</span>,
        item.date, editable ? <div className="ai-actions">
          {item.bucket === "active" && <button onClick={() => editLink(item)}>Edit allocation</button>}
          <button onClick={() => remove(item.id == null ? `/legacy-links/${item.transaction_id}` : `/allocations/${item.id}`, "Unlink this transaction from the task?")}>Unlink</button>
        </div> : "—"] }))} />
    {budgetMode && <>
      <Metrics items={[["Budget status", task.budget_status], ["Estimated cost", formatted(task.estimated)], ["Actual budget cost", formatted(task.actual)],
        ["Unpaid costs", formatted(task.unpaid)], ["Estimated labour", formatted(task.estimated_labour)], ["Tracked labour", formatted(task.labour)]]} />
      <p className="ai-muted">Actual budget cost includes paid allocations, paid manual costs, and calculated labour beyond recorded labour costs. Unpaid and estimated costs are shown separately.</p>
      <p className="ai-muted">Estimated time {task.estimated_minutes} min · Tracked time {(task.tracked_seconds / 3600).toFixed(2)} h · Additional labour {formatted(task.extra_labour)}</p>
      <div className="ai-chart-grid">
        <FinanceChart title="Budget vs actual cost" data={[{ name: "Task", value: Number(task.amount), second: Number(task.actual) }]} unit="Budget" comparison="Actual" />
        <FinanceChart title="Cost breakdown" data={chart(task.categories)} unit={task.currency} />
        <FinanceChart title="Budget utilisation" data={task.utilisation == null ? [] : [{ name: "Utilisation", value: Number(task.utilisation) }]} unit="Percent" />
        <FinanceChart title="Estimated vs actual cost" data={[{ name: "Task", value: Number(task.estimated), second: Number(task.actual) }]} unit="Estimated" comparison="Actual" />
        <FinanceChart title="Cost trend" data={chart(task.trend)} unit={task.currency} />
      </div>
      <h3>Cost records</h3>
      <Table columns={["ID", "Cost", "Category", "Estimated", "Actual", "Variance", "Date", "Actions"]} empty="No cost records."
        rows={task.costs.map(item => ({ id: item.id, cells: [item.id, item.name, item.category, formatted(item.converted_estimate),
          formatted(item.converted_actual), formatted(item.variance), item.cost_date, editable ? <div className="ai-actions">
            <button onClick={() => { setCost(item); setEditor("cost"); }}>Edit</button>
            <button onClick={() => remove(`/costs/${item.id}`, "Remove this task cost?")}>Delete</button>
          </div> : "—"] }))} />
    </>}
    {showHistory && <section className="ai-stack"><h3>Financial history</h3><Feedback error={history.error} loading={history.loading} />
      {history.data && <>
        <Table columns={["Record", "Action", "Previous", "Current", "Reason", "Date"]} empty="No adjustments yet." rows={history.data.items.map(item => ({
          id: item.id, cells: [item.entity, item.operation, String(item.previous?.amount ?? item.previous?.actual ?? "—"),
            String(item.current?.amount ?? item.current?.actual ?? "—"), item.reason || "—", timestamp(item.created_at)],
        }))} />
        <Pagination {...history.data} select={setHistoryPage} />
      </>}
    </section>}
  </section>;
}

export function BudgetStatusFilter({ value, change }: { value: string; change: (value: string) => void }) {
  return <Choose label="Budget status" value={value} options={budgetStatuses} change={change} empty="All statuses" />;
}

