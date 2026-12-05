import { TaskPicker } from "../../Task-expense-integration/FinanceWorkspace";
import { useTaskFinance, type TaskRow } from "../../Task-expense-integration/taskFinance";
import { useState } from "react";
import { Camera, Plus, Upload } from "lucide-react";
import { Feedback, Field, Header, Metrics, Pagination, RecordOption, Table, Tabs } from "../workspace";
import { aiRequest, apiBase, human, query, timestamp, uploadScan, useOperation, useResource, type Action, type Options, type Page } from "../workspaceData";
import RuleForm, { type Rule } from "./RuleForm";

type Review = {
  document_type: string; merchant: string; type: string; date: string; amount: string;
  tax: string; currency_code: string; category_id?: number | null; account_id?: number | null;
  payment_method_id?: number | null; task_id?: number | null; description: string; payment_hint: string; purchased_items: string;
};
type Scan = {
  id: number; name: string; status: string; retryable: boolean; error: string; attachment_id: number;
  transaction_id?: number; created_at: string; updated_at: string; data: Partial<Review>;
};
type ScanDetails = Scan & { text: string; duplicates: { id: number; title: string }[] };
type Run = {
  id: number; rule_id: number; name: string; trigger: string; action: Action;
  event: Record<string, unknown>; created_at: string; updated_at: string; result: string; status: string;
};
type Summary = { total: number; successful: number; pending_review: number; automations: number };

const tabs = ["Receipt and Document Scanner", "Scan History", "Smart Automation", "Automation History"];
const scanStatuses = ["Pending", "Processing", "Pending Review", "Completed", "Failed"];
const receiptTypes = ["Receipt", "Invoice", "Other"];

function ReviewForm({ scan, options, save, convert, busy }: {
  scan: ScanDetails; options: Options; save: (payload: Review & { name: string }, convert: boolean) => void;
  convert: boolean; busy: boolean;
}) {
  const [name, setName] = useState(scan.name);
  const [data, setData] = useState<Review>({
    document_type: "Receipt", merchant: "", type: "expense", date: "", amount: "", tax: "",
    currency_code: "", description: "", payment_hint: "", purchased_items: "", ...scan.data,
  });
  function set<K extends keyof Review>(key: K, value: Review[K]) {
    setData(current => ({ ...current, [key]: value }));
  }
  const linkedTask = useTaskFinance<TaskRow>(data.task_id ? `/tasks/${data.task_id}` : "");
  const readonly = scan.status !== "Pending Review";
  return <form className="ai-stack" onSubmit={event => {
    event.preventDefault();
    const shouldConvert = (event.nativeEvent as SubmitEvent).submitter?.id === "convert-scan";
    save({ name, ...data }, shouldConvert);
  }}>
    <fieldset disabled={readonly || busy} className="ai-form-grid ai-review-fields">
      <Field name="Document Name"><input required maxLength={180} value={name} onChange={event => setName(event.target.value)} /></Field>
      <Field name="Document Type"><select value={data.document_type} onChange={event => set("document_type", event.target.value)}>{receiptTypes.map(type => <option key={type}>{type}</option>)}</select></Field>
      <Field name="Merchant"><input value={data.merchant} maxLength={160} onChange={event => set("merchant", event.target.value)} /></Field>
      <Field name="Transaction Type"><select value={data.type} onChange={event => setData(current => ({ ...current, type: event.target.value, category_id: null }))}><option value="expense">Expense</option><option value="income">Income</option></select></Field>
      <Field name="Transaction Date"><input type="date" value={data.date} onChange={event => set("date", event.target.value)} /></Field>
      <Field name="Category"><RecordOption options={options.categories.filter(option => option.type === data.type)} value={data.category_id} change={value => set("category_id", value)} empty="Use default category" /></Field>
      <Field name="Amount"><input type="number" min="0.01" step="0.01" value={data.amount} onChange={event => set("amount", event.target.value)} /></Field>
      <Field name="Tax Amount"><input type="number" min="0" step="0.01" value={data.tax} onChange={event => set("tax", event.target.value)} /></Field>
      <Field name="Currency"><select value={data.currency_code} onChange={event => set("currency_code", event.target.value)}><option value="">Select currency</option>
        {[...new Set([...options.currencies, ...(data.currency_code ? [data.currency_code] : [])])].map(code => <option key={code}>{code}</option>)}</select></Field>
      <Field name={data.payment_hint ? `Payment Method · detected ${data.payment_hint}` : "Payment Method"}><RecordOption options={options.payment_methods} value={data.payment_method_id} change={value => set("payment_method_id", value)} empty="None" /></Field>
      <Field name="Account"><RecordOption options={options.accounts} value={data.account_id} change={value => set("account_id", value)} empty="Use default account" /></Field>
      <Field name="Attachment"><a href={`${apiBase}/finance/attachments/${scan.attachment_id}/download`} target="_blank" rel="noreferrer">{scan.name}</a></Field>
      <Field name="Description"><textarea value={data.description} maxLength={5000} onChange={event => set("description", event.target.value)} /></Field>
      <Field name="Purchased Items"><textarea value={data.purchased_items} maxLength={5000} onChange={event => set("purchased_items", event.target.value)} /></Field>
    </fieldset>
    <details className="ai-detail">
      <summary>Linked task{linkedTask.data ? ` ? ${linkedTask.data.title}` : ""}</summary>
      {!readonly && <div className="ai-stack">
        <TaskPicker selected={data.task_id ?? undefined} select={task => set("task_id", task.id)} />
        {data.task_id && <button type="button" onClick={() => set("task_id", null)}>Clear linked task</button>}
      </div>}
    </details>

    {scan.duplicates.length > 0 && <p className="ai-feedback" role="status">Possible duplicate: {scan.duplicates.map(item => `#${item.id} ${item.title}`).join(", ")}</p>}
    {scan.text && <details className="ai-detail"><summary>OCR text</summary><pre>{scan.text}</pre></details>}
    {!readonly && <div className="ai-actions">
      <button disabled={busy}>Save review</button>
      {convert && <button id="convert-scan" className="ai-primary" disabled={busy || !data.date || !data.amount || !data.currency_code}>Convert to transaction</button>}
    </div>}
  </form>;
}

export default function SmartScannerAutomation() {
  const [tab, setTab] = useState(tabs[0]);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [scan, setScan] = useState<ScanDetails>();
  const [rule, setRule] = useState<Rule | "new">();
  const [run, setRun] = useState<Run>();
  const [runRuleId, setRunRuleId] = useState<number>();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const operation = useOperation();
  const config = useResource<Options>("/options");
  const summary = useResource<Summary>("/scanner-summary", revision);
  const scans = useResource<Page<Scan>>(tab === tabs[1] ? `/scans${query({ ...filters, page })}` : "", revision);
  const rules = useResource<Page<Rule>>(tab === tabs[2] ? `/automations${query({ ...filters, page })}` : "", revision);
  const runs = useResource<Page<Run>>(tab === tabs[3] ? `/automation-history${query({ ...filters, page, rule_id: runRuleId ?? "" })}` : "", revision);
  const refresh = () => setRevision(value => value + 1);
  const setFilter = (key: string, value: string) => {
    setFilters(current => ({ ...current, [key]: value }));
    setPage(1);
  };

  function select(item: string) {
    setTab(item);
    setPage(1);
    setFilters({});
    setRunRuleId(undefined);
    setRun(undefined);
    setScan(undefined);
    setRule(undefined);
  }

  function chooseFile(file?: File) {
    if (!file) return;
    select(tabs[0]);
    void operation.run(async () => {
      setScan(await uploadScan<ScanDetails>(file));
      refresh();
    });
  }

  function loadScan(id: number) {
    void operation.run(async () => setScan(await aiRequest<ScanDetails>(`/scans/${id}`)));
  }

  function submitReview(payload: Review & { name: string }, convert: boolean) {
    if (!scan) return;
    void operation.run(async () => {
      const saved = await aiRequest<ScanDetails>(`/scans/${scan.id}`, "PATCH", payload);
      setScan(saved);
      if (convert && window.confirm(saved.duplicates.length
        ? "The review matches an existing transaction. Create another transaction anyway?"
        : "Create a transaction from these reviewed details?")) {
        setScan(await aiRequest<ScanDetails>(`/scans/${scan.id}/convert`, "POST", { confirm: true }));
      }
      refresh();
    }, convert ? "" : "Review saved.");
  }

  function scanActions(record: Scan) {
    return <div className="ai-actions">
      <button disabled={operation.pending} onClick={() => loadScan(record.id)}>{record.status === "Pending Review" ? "View / Edit" : "View"}</button>
      {record.retryable && <button disabled={operation.pending} onClick={() => void operation.run(async () => {
        setScan(await aiRequest<ScanDetails>(`/scans/${record.id}/retry`, "POST"));
        refresh();
      })}>Retry</button>}
      <a href={`${apiBase}/finance/attachments/${record.attachment_id}/download`} target="_blank" rel="noreferrer">Download</a>
      {<button className="ai-danger" disabled={operation.pending} onClick={() => {
        if (window.confirm("Remove this scan from Scan History?")) void operation.run(async () => {
          await aiRequest(`/scans/${record.id}`, "DELETE");
          if (scan?.id === record.id) setScan(undefined);
          refresh();
        }, "Scan deleted.");
      }}>Delete</button>}
    </div>;
  }

  return <section className="ai-workspace">
    <Header title="Smart Scanner and Automation">
      <label className="ai-button"><Camera size={16} />Scan Receipt<input className="ai-visually-hidden" type="file" accept="image/jpeg,image/png" capture="environment" disabled={operation.pending} onChange={event => { chooseFile(event.target.files?.[0]); event.target.value = ""; }} /></label>
      <label className="ai-button"><Upload size={16} />Upload Document<input className="ai-visually-hidden" type="file" accept=".jpg,.jpeg,.png,.pdf" disabled={operation.pending} onChange={event => { chooseFile(event.target.files?.[0]); event.target.value = ""; }} /></label>
      <button className="ai-primary" disabled={operation.pending} onClick={() => { select(tabs[2]); setRule("new"); }}><Plus size={16} />Create Automation</button>
    </Header>
    <Metrics items={[["Total scans", summary.data?.total], ["Successful scans", summary.data?.successful],
      ["Pending reviews", summary.data?.pending_review], ["Active automations", summary.data?.automations]]} />
    <Tabs items={tabs} current={tab} select={select} />
    <Feedback error={operation.error || config.error || summary.error || scans.error || rules.error || runs.error}
      loading={operation.pending || config.loading || summary.loading || scans.loading || rules.loading || runs.loading} notice={operation.notice} />
    {tab === tabs[0] && !scan && <section className="ai-panel ai-stack">
      <h2>Receipt and Document Scanner</h2><p className="ai-muted">Upload a JPG, JPEG, PNG, or PDF up to 5 MB. Review the extracted fields before creating a transaction.</p>
    </section>}
    {tab === tabs[1] && <section className="ai-panel ai-stack">
      <h2>Scan History</h2>
      <div className="ai-form-grid">
        <Field name="Order"><select value={filters.order ?? "newest"} onChange={event => setFilter("order", event.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></Field>
        <Field name="Search"><input type="search" value={filters.search ?? ""} onChange={event => setFilter("search", event.target.value)} /></Field>
        <Field name="Document Type"><select value={filters.document_type ?? ""} onChange={event => setFilter("document_type", event.target.value)}><option value="">All types</option>{receiptTypes.map(type => <option key={type}>{type}</option>)}</select></Field>
        <Field name="Scan Date"><input type="date" value={filters.scan_date ?? ""} onChange={event => setFilter("scan_date", event.target.value)} /></Field>
        <Field name="Status"><select value={filters.status ?? ""} onChange={event => setFilter("status", event.target.value)}><option value="">All statuses</option>{scanStatuses.map(status => <option key={status}>{status}</option>)}</select></Field>
        <Field name="Category"><RecordOption options={config.data?.categories ?? []} value={Number(filters.category_id) || null} change={value => setFilter("category_id", value ? String(value) : "")} empty="All categories" /></Field>
      </div>
      {scans.data && <>
        <Table columns={["ID", "Document", "Type", "Merchant", "Amount", "Scan Date", "Status", "Actions"]} empty="No matching scans." rows={scans.data.items.map(record => ({
          id: record.id, cells: [record.id, record.name, record.data.document_type ?? "—", record.data.merchant || "—",
            record.data.amount ? `${record.data.amount} ${record.data.currency_code ?? ""}` : "—", timestamp(record.created_at), record.status, scanActions(record)],
        }))} />
        <Pagination {...scans.data} select={setPage} />
      </>}
    </section>}
    {scan && (tab === tabs[0] || tab === tabs[1]) && <section className="ai-panel ai-stack">
      <div className="ai-heading"><h2>Scan #{scan.id} · {scan.status}</h2><button onClick={() => setScan(undefined)}>Close</button></div>
      <Feedback error={scan.error} notice={scan.transaction_id ? `Transaction #${scan.transaction_id} created.` : undefined} />
      {config.data && ["Pending Review", "Completed"].includes(scan.status) &&
        <ReviewForm key={`${scan.id}:${scan.updated_at}`} scan={scan} options={config.data} save={submitReview} convert busy={operation.pending} />}
      {["Failed", "Pending"].includes(scan.status) && scanActions(scan)}
    </section>}
    {tab === tabs[2] && <>
      {rule && config.data && <RuleForm key={rule === "new" ? "new" : rule.id} rule={rule === "new" ? undefined : rule} options={config.data}
        busy={operation.pending} close={() => setRule(undefined)} save={payload => void operation.run(async () => {
          await aiRequest(rule === "new" ? "/automations" : `/automations/${rule.id}`, rule === "new" ? "POST" : "PUT", payload);
          setRule(undefined);
          refresh();
        }, "Automation saved.")} />}
      <section className="ai-panel ai-stack">
        <h2>Smart Automation</h2>
        <div className="ai-form-grid">
          <Field name="Order"><select value={filters.order ?? "newest"} onChange={event => setFilter("order", event.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></Field>
        <Field name="Search"><input type="search" value={filters.search ?? ""} onChange={event => setFilter("search", event.target.value)} /></Field>
          <Field name="Trigger"><select value={filters.trigger ?? ""} onChange={event => setFilter("trigger", event.target.value)}><option value="">All triggers</option>{config.data?.triggers.map(value => <option value={value} key={value}>{human(value)}</option>)}</select></Field>
          <Field name="Action"><select value={filters.action ?? ""} onChange={event => setFilter("action", event.target.value)}><option value="">All actions</option>{config.data?.actions.map(value => <option value={value} key={value}>{human(value)}</option>)}</select></Field>
          <Field name="Status"><select value={filters.enabled ?? ""} onChange={event => setFilter("enabled", event.target.value)}><option value="">All statuses</option><option value="true">Enabled</option><option value="false">Disabled</option></select></Field>
        </div>
        {rules.data && <>
          <Table columns={["ID", "Automation", "Trigger", "Condition", "Action", "Last Executed", "Status", "Actions"]} empty="No matching automations." rows={rules.data.items.map(item => ({
            id: item.id, cells: [item.id, item.name, human(item.trigger), Object.values(item.condition).join(" · ") || "—",
              human(item.action.kind), timestamp(item.last_executed), item.enabled ? "Enabled" : "Disabled",
              <div className="ai-actions">
                <button onClick={() => setRule(item)}>View / Edit</button>
                <button disabled={operation.pending} onClick={() => void operation.run(async () => {
                  await aiRequest(`/automations/${item.id}`, "PATCH", { enabled: !item.enabled });
                  refresh();
                }, item.enabled ? "Automation disabled." : "Automation enabled.")}>{item.enabled ? "Disable" : "Enable"}</button>
                <button onClick={() => { select(tabs[3]); setRunRuleId(item.id); }}>History</button>
                <button className="ai-danger" disabled={operation.pending} onClick={() => {
                  if (window.confirm(`Delete automation “${item.name}”?`)) void operation.run(async () => {
                    await aiRequest(`/automations/${item.id}`, "DELETE");
                    setRule(undefined);
                    refresh();
                  }, "Automation deleted.");
                }}>Delete</button>
              </div>],
          }))} />
          <Pagination {...rules.data} select={setPage} />
        </>}
      </section>
    </>}
    {tab === tabs[3] && <section className="ai-panel ai-stack">
      <div className="ai-heading"><h2>Automation History</h2><button onClick={refresh}>Refresh history</button>{runRuleId && <button onClick={() => { setRunRuleId(undefined); setPage(1); }}>Show all automations</button>}</div>
      <div className="ai-form-grid">
        <Field name="Order"><select value={filters.order ?? "newest"} onChange={event => setFilter("order", event.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></Field>
      <Field name="Status"><select value={filters.status ?? ""} onChange={event => setFilter("status", event.target.value)}><option value="">All statuses</option><option>Completed</option><option>Failed</option></select></Field>
      </div>
      {runs.data && <>
        <Table columns={["ID", "Automation", "Trigger", "Action", "Executed", "Result", "Status", "Actions"]} empty="No recorded executions." rows={runs.data.items.map(item => ({
          id: item.id, cells: [item.id, item.name, human(item.trigger), human(item.action.kind), timestamp(item.updated_at),
            item.result.slice(0, 100), item.status, <div className="ai-actions">
              <button onClick={() => setRun(item)}>View Details</button>
              {item.status === "Failed" && <button disabled={operation.pending} onClick={() => void operation.run(async () => {
                const result = await aiRequest<Run>(`/automation-history/${item.id}/retry`, "POST");
                setRun({ ...item, ...result });
                refresh();
              })}>Retry</button>}
            </div>],
        }))} />
        <Pagination {...runs.data} select={setPage} />
      </>}
      {run && <details className="ai-detail" open><summary>Execution #{run.id} · {run.status}</summary>
        <p>{run.result}</p><pre>{JSON.stringify(run.event, null, 2)}</pre>
      </details>}
    </section>}
  </section>;
}
