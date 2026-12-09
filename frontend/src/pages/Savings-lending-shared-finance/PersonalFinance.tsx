import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiRequest } from "../../lib/dashboardApi";
import { formatMinorMoney, minorAmountText } from "../../lib/personalFinanceMoney";
import { apiBase, uploadScan } from "../AI-smart-automation/workspaceData";
import { uploadFinanceAttachment } from "../../lib/financeApi";
import "./PersonalFinance.css";

type Kind = "savings" | "loans" | "groups";
type Movement = {
  id: number; kind: string; amount?: number; sender?: string; recipient?: string; entry_id?: number;
  attachment_id?: number; reference?: string; principal?: number; interest?: number;
  request: { date?: string; title?: string; notes?: string };
};
type FinanceRecord = {
  id: number; name: string; currency: string; precision: number; status: string;
  role?: string; attachment_id?: number; owner_member_name?: string; category?: string; priority?: string; notes: string; target?: number; current?: number; remaining?: number;
  principal?: number; interest?: number; repaid?: number; outstanding?: number; direction?: string;
  deadline?: string; target_date?: string; due_date?: string; members?: string[];
  balances?: Record<string, number>; debts?: { sender: string; recipient: string; amount: number }[];
  schedule?: { next_date: string; frequency: string };
  installment_schedule?: { number: number; date: string; total: number; paid: number; remaining: number; status: string }[];
  history: Movement[];
};

const base = "/personal-finance";
const info = {
  savings: { title: "Savings Goals", subtitle: "Plan your future, one goal at a time.", button: "New Goal" },
  loans: { title: "Lending and Borrowing", subtitle: "Manage personal loans and repayments.", button: "New Lending" },
  groups: { title: "Split and Shared Expenses", subtitle: "Share expenses. Keep balances clear.", button: "Create Group" },
};
const savingsCategories = ["Emergency Fund", "Education", "Travel", "Vehicle", "House and Property",
  "Technology", "Wedding", "Retirement", "Healthcare", "Business", "Investment", "Personal", "Other"];

function money(row: Pick<FinanceRecord, "currency" | "precision">, amount = 0) {
  return formatMinorMoney(row.currency, amount, row.precision);
}

function today() {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")].join("-");
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="pf-field"><span>{label}</span>{children}</label>;
}

function Text({ name, label, type = "text", required = true, value }: {
  name: string; label: string; type?: string; required?: boolean; value?: string;
}) {
  return <Field label={label}><input name={name} type={type} required={required} defaultValue={value}
    maxLength={120} step={type === "number" ? "any" : undefined} min={type === "number" ? 0 : undefined} /></Field>;
}

const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Unable to complete the request.";

type TrendPoint = { currency: string; precision: number; month: string; amount: number };

type Contact = { id: number; name: string; email: string; phone: string; relationship: string; notes: string };

type Account = { id: number; name: string; currency: string };
type Summary = Pick<FinanceRecord, "currency" | "precision"> & {
  records: number; active: number; completed: number; total: number; target: number;
  remaining: number; month_activity: number; lent: number; borrowed: number;
  receivables: number; liabilities: number;
};

type Editor = { mode: string; row?: FinanceRecord };

export default function PersonalFinance({ kind }: { kind: Kind }) {
  const [rows, setRows] = useState<FinanceRecord[]>([]);
  const [currencies, setCurrencies] = useState<string[]>([]);
  const [currency, setCurrency] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [selectedContact, setSelectedContact] = useState<Contact>();
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [error, setError] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [split, setSplit] = useState("equal");
  const [interest, setInterest] = useState("none");
  const [requestKey, setRequestKey] = useState("");
  const [loanAttachment, setLoanAttachment] = useState<number>();
  const [receipt, setReceipt] = useState<{ id?: number; amount?: string; merchant?: string; date?: string; currency_code?: string }>();
  const [preview, setPreview] = useState<{ shares: Record<string, number>; debts: NonNullable<FinanceRecord["debts"]> } | null>(null);
  const meta = info[kind];

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      apiRequest<FinanceRecord[]>(base + "/" + kind, { signal: controller.signal }),
      apiRequest<string[]>(base + "/currencies", { signal: controller.signal }).then(async available => [
        available, await apiRequest<Account[]>(base + "/accounts", { signal: controller.signal }),
      ] as const),
      apiRequest<Summary[]>(base + "/" + kind + "/summary", { signal: controller.signal }),
      apiRequest<TrendPoint[]>(base + "/" + kind + "/trends", { signal: controller.signal }),
      kind !== "savings" ? apiRequest<Contact[]>(base + "/contacts", { signal: controller.signal }) : Promise.resolve([]),
    ]).then(([records, [available, financeAccounts], totals, activity, directory]) => {
      if (!controller.signal.aborted) {
        setRows(records);
        setCurrencies(available);
        setAccounts(financeAccounts);
        setSummaries(totals);
        setTrend(activity);
        setContacts(directory);
      }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(reason));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [kind, reload]);

  function open(mode: string, row?: FinanceRecord) {
    setInviteToken("");
    setReceipt(undefined);
    setLoanAttachment(undefined);
    setSelectedContact(undefined);
    setCurrency(currencies[0] ?? "");
    setRequestKey(crypto.randomUUID());
    setInterest("none");
    setSplit("equal");
    setError("");
    setNotice("");
    setPreview(null);
    setEditor({ mode, row });
  }

  async function attachLoanDocument(file: File) {
    setPending(true);
    setError("");
    setLoanAttachment(undefined);
    try {
      setLoanAttachment((await uploadFinanceAttachment(file)).id);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  async function scanReceipt(file: File) {
    setPending(true);
    setError("");
    try {
      const result = await uploadScan<{ id: number; status: string; error?: string; data: NonNullable<typeof receipt> }>(file);
      if (result.status === "Failed") throw new Error(result.error || "The receipt could not be scanned.");
      setReceipt({ ...result.data, id: result.id });
      setNotice("Review the extracted receipt fields before saving the expense.");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  async function mutate(path: string, body: unknown, method = "POST", isPreview = false) {
    setPending(true);
    setError("");
    try {
      if (isPreview) {
        setPreview(await apiRequest(base + path, { body, method }));
        return;
      }
      if (path === "/calendar-reminder") {
        await apiRequest("/calendar/reminders", { body, method });
        setEditor(null);
        setNotice("Reminder saved to Calendar & Scheduling.");
        return;
      }
      if (path.endsWith("/invitations/respond")) {
        await apiRequest(base + path, { body, method });
        setEditor(null);
        setNotice("Invitation response saved.");
        setReload(value => value + 1);
        return;
      }
      if (path.endsWith("/invitations")) {
        const invitation = await apiRequest<{ token: string }>(base + path, { body, method });
        setInviteToken(invitation.token);
        setEditor(null);
        setNotice("Invitation created. Share the token with the invited person. It expires in seven days.");
        return;
      }
      const changed = await apiRequest<FinanceRecord>(base + path, { body, method });
      setRows(current => current.some(row => row.id === changed.id)
        ? current.map(row => row.id === changed.id ? { ...changed, role: changed.role ?? row.role } : row) : [changed, ...current]);
      setEditor(null);
      setNotice("Changes saved.");
      setReload(value => value + 1);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || pending) return;
    const data = new FormData(event.currentTarget);
    const get = (name: string) => String(data.get(name) ?? "").trim();
    const { mode, row } = editor;
    let path = "/" + kind;
    let method = "POST";
    let body: unknown;
    if (mode === "respond") {
      void mutate("/groups/invitations/respond", {
        token: get("token"),
        accept: (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") !== "decline",
      });
      return;
    }
    if (mode === "reminder" && row) {
      void mutate("/calendar-reminder", {
        name: row.name, description: get("notes"), scheduled_date: get("date"),
        scheduled_time: get("time"), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      return;
    }
    if (mode === "members" && row) {
      void mutate("/groups/" + row.id, {
        add_members: get("members").split("\n").map(value => value.trim()).filter(Boolean),
      }, "PATCH");
      return;
    }
    if (mode === "invite" && row) {
      void mutate("/groups/" + row.id + "/invitations",
        { email: get("email"), member_name: get("member_name"), role: get("role") });
      return;
    }
    if (!row) {
      const common = { request_key: requestKey, name: get("name"), currency: get("currency"), notes: get("notes") };
      if (kind === "savings") {
        body = { ...common, category: get("category"), target: get("target"),
          target_date: get("target_date"), priority: get("priority"), initial_savings: get("initial") || "0",
          account_id: get("account_id") || null, destination_account_id: get("destination_account_id") || null };
      } else if (kind === "loans") {
        body = { ...common, direction: mode === "borrow" ? "Borrowing" : "Lending",
          attachment_id: loanAttachment, contact_id: selectedContact?.id, principal: get("principal"), account_id: get("account_id") || null, start_date: get("start_date"), due_date: get("due_date"),
          installments: get("installments"), installment_days: get("installment_days"),
          interest_type: interest, interest_value: get("interest_value") || "0", email: get("email"), phone: get("phone") };
      } else {
        const chosen = contacts.filter(contact => data.has("contact-" + contact.id));
        const manual = get("members").split("\n").map(value => value.trim()).filter(Boolean);
        body = { ...common, category: get("category"), owner_member_name: get("owner_member_name") || null,
          members: [...new Set([...manual, ...chosen.map(contact => contact.name)])],
          contact_ids: chosen.map(contact => contact.id) };
      }
    } else {
      path += "/" + row.id;
      const movement = { request_key: requestKey, amount: get("amount"), date: get("date"), notes: get("notes") };
      if (mode === "edit") {
        method = "PATCH";
        body = {
          name: get("name"), notes: get("notes"),
          ...(kind === "savings" ? { category: get("category"), target: get("target"),
            target_date: get("target_date"), priority: get("priority") } : {}),
        };
      } else if (mode === "schedule") {
        method = "PUT";
        path += "/schedule";
        body = {
          frequency: get("frequency"), next_date: get("next_date"), end_date: get("end_date") || null,
          interval: get("interval"), amount: get("amount") || null, expense_id: get("expense_id") || null,
        };
      } else if (mode === "expenses") {
        const members = row.members ?? [];
        const payers = Object.fromEntries(members.flatMap((name, i) => get("pay" + i) ? [[name, get("pay" + i)]] : []));
        const participants = Object.fromEntries(members.flatMap((name, i) =>
          data.has("include" + i) ? [[name, split === "equal" ? "1" : get("share" + i)]] : []));
        const isPreview = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "preview";
        void mutate(path + (isPreview ? "/preview" : "/expenses"),
          { ...movement, title: get("title"), category: get("category"), method: split, payers, participants, account_id: get("account_id") || null, scan_id: receipt?.id }, "POST", isPreview);
        return;
      } else {
        path += "/" + mode;
        body = mode === "settlements"
          ? { ...movement, sender: get("sender"), recipient: get("recipient"), account_id: get("account_id") || null }
          : mode === "repayments"
            ? { ...movement, attachment_id: loanAttachment, reference: get("reference"),
              principal_portion: get("principal_portion") || null, interest_portion: get("interest_portion") || null }
            : movement;
      }
    }
    void mutate(path, body, method);
  }

  const tabs = kind === "savings" ? ["All", "Active", "Completed", "Paused", "Archived", "Deleted"]
    : kind === "loans" ? ["All", "Lending", "Borrowing", "Upcoming", "Overdue", "Settled", "Archived"]
    : ["All", "Active", "Archived"];
  const visible = rows.filter(row => (filter === "All" ? row.status !== "Deleted" :
    [row.status, row.direction, row.deadline].includes(filter))
    && [row.name, row.category, row.notes].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));

  function changeStatus(row: FinanceRecord, status: string) {
    if (status === "Deleted" && !window.confirm("Move this goal to Deleted? Its savings history will be kept.")) return;
    void mutate("/" + kind + "/" + row.id, { status }, "PATCH");
  }

  return <section className="pf">
    <header className="pf-header">
      <div><h1>{meta.title}</h1><p>{meta.subtitle}</p></div>
      <div className="pf-actions">
        <button className="dash-button dash-button-primary" onClick={() => open("create")}>{meta.button}</button>
        {kind === "loans" && <button className="dash-button" onClick={() => open("borrow")}>New Borrowing</button>}
        {kind === "groups" && <button className="dash-button" onClick={() => open("respond")}>Respond to Invitation</button>}
        <a className="dash-button" href={(import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/$/, "") + base + "/" + kind + "/report.csv"}>Export Summary</a>
      </div>
    </header>
    {summaries.length > 0 && <div className="pf-cards" aria-label="Financial summary">
      {summaries.map(row => <article className="dash-panel pf-panel" key={row.currency + row.precision}>
        <h2>{row.currency}</h2>
        {kind === "savings" && <>
          <p>{money(row, row.total)} saved · {money(row, row.target)} targeted</p>
          <p>{money(row, row.remaining)} remaining · {money(row, row.month_activity)} saved this month</p>
          <p>{row.active} active · {row.completed} completed</p>
        </>}
        {kind === "loans" && <>
          <p>{money(row, row.lent)} lent · {money(row, row.borrowed)} borrowed</p>
          <p>{money(row, row.receivables)} receivable · {money(row, row.liabilities)} payable</p>
          <p>{money(row, row.month_activity)} repaid this month</p>
        </>}
        {kind === "groups" && <p>{money(row, row.total)} in owned group expenses · {row.active} active groups</p>}
      </article>)}
    </div>}
    {kind !== "savings" && <ContactDirectory contacts={contacts} onSaved={() => setReload(value => value + 1)} />}
    {trend.length > 0 && <MonthlyActivity kind={kind} trend={trend} />}
    {!loading && currencies.length === 0 && <p><Link to="/finance/currency-management">Configure your currencies</Link></p>}
    {notice && <p role="status">{notice}</p>}
    {inviteToken && <Field label="Invitation token"><input readOnly value={inviteToken} onFocus={event => event.target.select()} /></Field>}
    {error && <p role="alert" className="pf-error">{error}</p>}
    {editor && <div className="dash-panel pf-panel">
      <h2>{editor.mode === "respond" ? "Respond to Invitation" : editor.row ? editor.mode.replace(/^./, value => value.toUpperCase()) :
        editor.mode === "borrow" ? "New Borrowing" : meta.button}</h2>
      <form key={requestKey} onSubmit={submit} onChange={() => setPreview(null)}>
        <fieldset disabled={pending}>
          <div className="pf-fields">
          {editor.mode === "respond" && <Text name="token" label="Invitation token" />}
          {editor.mode === "invite" && <>
            <Text name="email" label="Registered email" type="email" />
            <Field label="Group member"><select name="member_name" required>
              {editor.row?.members?.map(member => <option key={member}>{member}</option>)}
            </select></Field>
            <Field label="Group role"><select name="role" defaultValue="Member">
              <option>Administrator</option><option>Member</option><option>Viewer</option>
            </select></Field>
          </>}
          {!editor.row && kind === "loans" && contacts.length > 0 && <Field label="Saved contact">
            <select onChange={event => setSelectedContact(contacts.find(contact => contact.id === Number(event.target.value)))}>
              <option value="">Enter contact manually</option>
              {contacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
            </select></Field>}
          {((!editor.row && editor.mode !== "respond") || editor.mode === "edit") && <Text key={"name" + selectedContact?.id} name="name" label={kind === "loans" ? "Person name" : "Name"} value={editor.row?.name ?? selectedContact?.name} />}
          {!editor.row && editor.mode !== "respond" && <>
            <Field label="Currency"><select name="currency" required value={currency} onChange={event => setCurrency(event.target.value)}>
              {currencies.map(code => <option key={code}>{code}</option>)}
            </select></Field>
            {kind !== "loans" && <Field label="Category"><input name="category" required maxLength={120}
              list={kind === "savings" ? "pf-savings-categories" : undefined} /></Field>}
            <datalist id="pf-savings-categories">{savingsCategories.map(category => <option key={category} value={category} />)}</datalist>
            {kind === "savings" && <>
              <Field label="Source account"><select key={"source" + currency} name="account_id">
                <option value="">Track savings without an account</option>
                {accounts.filter(account => account.currency === currency).map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
              </select></Field>
              <Field label="Transfer destination"><select key={"destination" + currency} name="destination_account_id">
                <option value="">No transfer · reserve funds in the source account</option>
                {accounts.filter(account => account.currency === currency).map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
              </select></Field>
              <Text name="initial" label="Initial savings" type="number" value="0" />
              <Text name="target" label="Target amount" type="number" />
              <Text name="target_date" label="Target date" type="date" />
              <Field label="Priority"><select name="priority" defaultValue="Medium"><option>Low</option><option>Medium</option><option>High</option></select></Field>
            </>}
            {kind === "loans" && <>
              <Field label="Linked account"><select key={"loan" + currency} name="account_id">
                <option value="">Track repayments without an account</option>
                {accounts.filter(account => account.currency === currency).map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
              </select></Field>
              <Text name="principal" label="Principal amount" type="number" />
              <Text name="start_date" label="Transaction date" type="date" value={today()} />
              <Text name="due_date" label="Repayment due date" type="date" />
              <Text name="installments" label="Number of installments" type="number" value="1" />
              <Text name="installment_days" label="Days between installments" type="number" value="30" />
              <Text key={"email" + selectedContact?.id} name="email" label="Email" type="email" required={false} value={selectedContact?.email} />
              <Text key={"phone" + selectedContact?.id} name="phone" label="Phone" type="tel" required={false} value={selectedContact?.phone} />
              <Field label="Interest type"><select value={interest} onChange={event => setInterest(event.target.value)}>
                <option value="none">No interest</option><option value="fixed">Fixed interest</option><option value="simple">Simple annual interest</option>
              </select></Field>
              {interest !== "none" && <Text name="interest_value" type="number" label={interest === "fixed" ? "Interest amount" : "Annual interest rate (%)"} />}
            </>}
            {kind === "groups" && <>
              <Field label="Members, one name per line"><textarea name="members" rows={4} maxLength={7260} /></Field>
              {contacts.length > 0 && <div className="pf-member">
                <strong>Add saved contacts</strong>
                {contacts.map(contact => <label key={contact.id}><input type="checkbox" name={"contact-" + contact.id} /> {contact.name}</label>)}
              </div>}
              <Text name="owner_member_name" label="Your name as listed among the members" required={false} />
            </>}
          </>}
          {editor.mode === "edit" && kind === "savings" && editor.row && <>
            <Text name="category" label="Category" value={editor.row.category} />
            <Text name="target" label="Target amount" type="number" value={minorAmountText(editor.row.target ?? 0, editor.row.precision)} />
            <Text name="target_date" label="Target date" type="date" value={editor.row.target_date} />
            <Field label="Priority"><select name="priority" defaultValue={editor.row.priority}>
              <option>Low</option><option>Medium</option><option>High</option>
            </select></Field>
          </>}
          {editor.mode === "members" && <Field label="New members, one name per line"><textarea name="members" required rows={4} maxLength={7260} /></Field>}
          {editor.mode === "reminder" && <>
            <Text name="date" label="Reminder date" type="date" value={editor.row?.due_date ?? editor.row?.target_date ?? today()} />
            <Text name="time" label="Reminder time" type="time" value="09:00" />
          </>}
          {editor.row && !["edit", "invite", "schedule", "reminder", "members"].includes(editor.mode) && <>
            <Text key={"amount" + receipt?.amount} name="amount" label="Amount" type="number"
              value={receipt?.currency_code && receipt.currency_code !== editor.row.currency ? undefined : receipt?.amount} />
            <Text key={"date" + receipt?.date} name="date" label="Date" type="date" value={receipt?.date || today()} />
          </>}
          {kind === "loans" && ((!editor.row && editor.mode === "create") || editor.mode === "borrow" || editor.mode === "repayments") &&
            <Field label={editor.mode === "repayments" ? "Receipt attachment" : "Loan agreement attachment"}>
              <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={event => {
                const file = event.target.files?.[0];
                if (file) void attachLoanDocument(file);
              }} />
              {loanAttachment && <span>Attachment uploaded</span>}
            </Field>}
          {editor.mode === "repayments" && <>
            <Text name="principal_portion" label="Principal portion (optional)" type="number" required={false} />
            <Text name="interest_portion" label="Interest portion (optional)" type="number" required={false} />
            <Text name="reference" label="Payment reference" required={false} />
          </>}
          {editor.mode === "schedule" && <>
            <Field label="Frequency"><select name="frequency" defaultValue={editor.row?.schedule?.frequency ?? "Monthly"}>
              <option>Daily</option><option>Weekly</option><option>Monthly</option><option value="Custom">Custom days</option>
            </select></Field>
            <Text name="next_date" label="First scheduled date" type="date" value={editor.row?.schedule?.next_date ?? today()} />
            <Text name="end_date" label="End date" type="date" required={false} />
            <Text name="interval" label="Repeat every (interval)" type="number" value="1" />
            {kind === "savings" ? <Text name="amount" label="Contribution amount" type="number" /> :
              <Field label="Expense template"><select name="expense_id" required>
                {editor.row?.history.filter(entry => entry.kind === "expense").map(entry =>
                  <option key={entry.id} value={entry.id}>{entry.request.title} · {entry.request.date}</option>)}
              </select></Field>}
          </>}
          {editor.row?.role === "Owner" && editor.row.owner_member_name && ["expenses", "settlements"].includes(editor.mode) &&
            <Field label="Record my share in an account"><select name="account_id">
              <option value="">Group records only</option>
              {accounts.filter(account => account.currency === editor.row?.currency).map(account =>
                <option key={account.id} value={account.id}>{account.name}</option>)}
            </select></Field>}
          {editor.mode === "settlements" && <>
            <Field label="Paid by"><select name="sender" required><option value="">Select member</option>
              {editor.row?.members?.filter(name => (editor.row?.balances?.[name] ?? 0) < 0).map(name => <option key={name}>{name}</option>)}</select></Field>
            <Field label="Received by"><select name="recipient" required><option value="">Select member</option>
              {editor.row?.members?.filter(name => (editor.row?.balances?.[name] ?? 0) > 0).map(name => <option key={name}>{name}</option>)}</select></Field>
          </>}
          {editor.mode === "expenses" && <>
            <Field label="Scan a receipt"><input type="file" accept=".jpg,.jpeg,.png,.pdf" onChange={event => {
              const file = event.target.files?.[0];
              if (file) void scanReceipt(file);
            }} /></Field>
            {receipt?.currency_code && receipt.currency_code !== editor.row?.currency &&
              <p>The receipt uses {receipt.currency_code}. Enter the expense in the group currency.</p>}
            <Text key={"title" + receipt?.merchant} name="title" label="Expense title" value={receipt?.merchant} />
            <Text name="category" label="Expense category" value="Shared Expense" />
            <Field label="Split method"><select value={split} onChange={event => setSplit(event.target.value)}>
              <option value="equal">Equal</option><option value="exact">Exact amount</option>
              <option value="percentage">Percentage</option><option value="shares">Weighted shares</option>
            </select></Field>
            {editor.row?.members?.map((name, i) => <div className="pf-member" key={name}>
              <strong>{name}</strong>
              <Text name={"pay" + i} label="Amount paid" type="number" required={false} />
              <label><input type="checkbox" name={"include" + i} defaultChecked /> Include in split</label>
              {split !== "equal" && <Text name={"share" + i} label={split === "exact" ? "Amount owed" : split === "percentage" ? "Percent" : "Shares"} type="number" required={false} />}
            </div>)}
          </>}
          {!["invite", "respond", "schedule", "members"].includes(editor.mode) && <Field label="Notes"><textarea name="notes" defaultValue={editor.mode === "edit" ? editor.row?.notes : ""} maxLength={2000} /></Field>}
          </div>
          {preview && editor.row && <div role="status">
            <h3>Individual shares</h3>
            <ul>{Object.entries(preview.shares).map(([name, share]) =>
              <li key={name}>{name} · {money(editor.row!, share)}</li>)}</ul>
            {preview.debts.map(debt => <p key={JSON.stringify(debt)}>
              {debt.sender} owes {debt.recipient} {money(editor.row!, debt.amount)}
            </p>)}
          </div>}
          <div className="pf-actions">
            <button className="dash-button dash-button-primary" type="submit">{pending ? "Working…" : editor.mode === "respond" ? "Accept" : "Save"}</button>
            {editor.mode === "respond" && <button className="dash-button" type="submit" value="decline">Decline</button>}
            {editor.mode === "expenses" && <button className="dash-button" type="submit" value="preview">Preview split</button>}
            <button className="dash-button" type="button" onClick={() => setEditor(null)}>Cancel</button>
          </div>
        </fieldset>
      </form>
    </div>}
    {kind === "savings" && currencies.length > 0 && <SavingsCalculator currencies={currencies} />}
    <div className="pf-actions">
      <Field label="Search"><input type="search" value={search} onChange={event => setSearch(event.target.value)} /></Field>
      <Field label="Filter"><select value={filter} onChange={event => setFilter(event.target.value)}>
        {tabs.map(tab => <option key={tab}>{tab}</option>)}
      </select></Field>
      {error && !editor && <button className="dash-button" onClick={() => { setLoading(true); setError(""); setReload(value => value + 1); }}>Retry</button>}
    </div>
    {loading ? <p role="status">Loading {meta.title.toLowerCase()}…</p> : visible.length === 0 ? <p>No records match this view.</p> :
      <div className="pf-cards">{visible.map(row => {
        const active = !["Archived", "Deleted", "Paused", "Cancelled"].includes(row.status);
        return <article className="dash-panel pf-panel" key={row.id}>
          <div className="pf-card-heading"><h2>{row.name}</h2><span>{row.status}{row.role && " · " + row.role}</span></div>
          <p>{row.category ?? row.direction}{row.priority && " · " + row.priority}</p>
          {row.notes && <p>{row.notes}</p>}
          {row.schedule && <p>{row.schedule.frequency} · Next scheduled for {row.schedule.next_date}</p>}
          {kind === "savings" && <>
            <p><strong>{money(row, row.current)}</strong> of {money(row, row.target)}</p>
            <progress aria-label="Savings progress" max={row.target} value={row.current} />
            <p>{money(row, row.remaining)} remaining · Target {row.target_date}</p>
          </>}
          {kind === "loans" && <>
            <p><strong>{money(row, row.outstanding)}</strong> outstanding · {money(row, row.repaid)} repaid</p>
            <p>{money(row, row.principal)} principal · {money(row, row.interest)} interest</p>
            <p>{row.deadline} · Due {row.due_date}</p>
            {row.attachment_id && <a href={apiBase + "/finance/attachments/" + row.attachment_id + "/download"}>Download agreement</a>}
          </>}
          {kind === "groups" && <>
            <ul>{Object.entries(row.balances ?? {}).map(([name, amount]) => <li key={name}>{name} · {money(row, amount)}</li>)}</ul>
            {row.debts?.map(debt => <p key={JSON.stringify(debt)}>{debt.sender} owes {debt.recipient} {money(row, debt.amount)}</p>)}
          </>}
          <div className="pf-actions">
            {active && kind === "savings" && <>
              <button className="dash-button" onClick={() => open("contributions", row)}>Add Savings</button>
              <button className="dash-button" disabled={!row.current} onClick={() => open("withdrawals", row)}>Withdraw Savings</button>
            </>}
            {active && kind === "loans" && !!row.outstanding && <button className="dash-button" onClick={() => open("repayments", row)}>Record Repayment</button>}
            {active && kind === "groups" && row.role !== "Viewer" && <>
              {row.role === "Owner" && <>
                <button className="dash-button" onClick={() => open("invite", row)}>Invite Member</button>
                <button className="dash-button" onClick={() => open("members", row)}>Add Members</button>
              </>}
              <button className="dash-button" onClick={() => open("expenses", row)}>Add Expense</button>
              <button className="dash-button" disabled={!row.debts?.length} onClick={() => open("settlements", row)}>Record Settlement</button>
            </>}
            {active && (kind === "savings" || (kind === "groups" && row.role === "Owner" && row.history.some(entry => entry.kind === "expense"))) &&
              <button className="dash-button" onClick={() => open("schedule", row)}>{row.schedule ? "Edit Schedule" : "Set Schedule"}</button>}
            {row.schedule && (kind === "savings" || row.role === "Owner") &&
              <button className="dash-button" disabled={pending} onClick={() => {
                if (window.confirm("Stop this schedule? Existing entries will be kept.")) {
                  void mutate("/" + kind + "/" + row.id + "/schedule", undefined, "DELETE");
                }
              }}>Stop Schedule</button>}
            {active && <button className="dash-button" onClick={() => open("reminder", row)}>Set Reminder</button>}
            <button className="dash-button" aria-expanded={expanded === row.id} onClick={() => setExpanded(expanded === row.id ? null : row.id)}>History</button>
            {(kind !== "groups" || row.role === "Owner") && <button className="dash-button" onClick={() => open("edit", row)}>Edit</button>}
            {row.status !== "Cancelled" && (kind !== "groups" || row.role === "Owner") && <button className="dash-button" disabled={pending} onClick={() => changeStatus(row, active ? "Archived" : "Active")}>{active ? "Archive" : "Restore"}</button>}
            {kind === "loans" && row.status === "Active" && row.history.length === 0 &&
              <button className="dash-button" disabled={pending} onClick={() => {
                if (window.confirm("Cancel this loan and reverse any linked origination entry?")) {
                  void mutate("/loans/" + row.id + "/cancel", { date: today() });
                }
              }}>Cancel Loan</button>}
            {kind === "savings" && active && <button className="dash-button" disabled={pending} onClick={() => changeStatus(row, "Paused")}>Pause</button>}
            {kind === "savings" && row.status !== "Deleted" && <button className="dash-button" disabled={pending} onClick={() => changeStatus(row, "Deleted")}>Delete</button>}
          </div>
          {row.role === "Owner" && <GroupAccess recordId={row.id} />}
          {expanded === row.id && <section aria-label="Record history">
            {row.installment_schedule && <>
              <h3>Installments</h3>
              <ul>{row.installment_schedule.map(item => <li key={item.number}>
                {item.date} · {money(row, item.total)} · {money(row, item.remaining)} remaining · {item.status}
              </li>)}</ul>
            </>}
            <h3>History</h3>
            {row.history.length === 0 && <p>No entries yet.</p>}
            <ul>{row.history.map(entry => <li key={entry.id}>
              {entry.request.date} {entry.request.title ?? entry.kind} {entry.amount !== undefined && money(row, entry.amount)}
              {entry.sender && " · " + entry.sender + " → " + entry.recipient}
              {entry.entry_id && " · Settlement #" + entry.entry_id}
              {entry.reference && " · " + entry.reference}
              {entry.principal !== undefined && " · Principal " + money(row, entry.principal)}
              {entry.interest !== undefined && " · Interest " + money(row, entry.interest)}
              {entry.request.notes && " · " + entry.request.notes}
              {entry.attachment_id && <> · <a href={apiBase + "/finance/attachments/" + entry.attachment_id + "/download"}>Download receipt</a></>}
              {active && ["Owner", "Administrator"].includes(row.role ?? "") && entry.kind === "settlement" && !row.history.some(item => item.entry_id === entry.id) &&
                <button className="dash-button" disabled={pending} onClick={() => {
                  if (window.confirm("Reverse this settlement and restore the member balances?")) {
                    void mutate("/groups/" + row.id + "/settlements/" + entry.id + "/reverse", { request_key: crypto.randomUUID() });
                  }
                }}>Reverse</button>}
            </li>)}</ul>
          </section>}
        </article>;
      })}</div>}
  </section>;
}

type Calculation = {
  currency: string; precision: number; remaining: number; daily: number | null;
  weekly: number | null; monthly: number | null; progress: number; estimated_months: number | null;
};

function SavingsCalculator({ currencies }: { currencies: string[] }) {
  const [result, setResult] = useState<Calculation | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setResult(null);
    setPending(true);
    try {
      setResult(await apiRequest(base + "/savings/calculator", {
        method: "POST", body: Object.fromEntries(new FormData(event.currentTarget)),
      }));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  return <details className="dash-panel pf-panel">
    <summary>Savings calculator</summary>
    <form onSubmit={calculate}>
      <fieldset disabled={pending}>
        <div className="pf-fields">
          <Field label="Currency"><select name="currency">{currencies.map(code => <option key={code}>{code}</option>)}</select></Field>
          <Text name="target" label="Target amount" type="number" />
          <Text name="current" label="Current savings" type="number" value="0" />
          <Text name="target_date" label="Target date" type="date" />
          <Text name="monthly_contribution" label="Monthly contribution" type="number" value="0" />
        </div>
        <div className="pf-actions"><button className="dash-button" type="submit">Calculate</button></div>
      </fieldset>
    </form>
    {error && <p role="alert">{error}</p>}
    {result && <div role="status">
      <p>{money(result, result.remaining)} remaining · {result.progress}% saved</p>
      {result.daily !== null && result.weekly !== null && result.monthly !== null
        ? <p>Required savings {money(result, result.daily)} daily · {money(result, result.weekly)} weekly · {money(result, result.monthly)} per 30-day month</p>
        : result.remaining > 0 && <p>Choose a future target date for required savings.</p>}
      {result.estimated_months !== null && <p>Estimated time to target {result.estimated_months} months</p>}
    </div>}
  </details>;
}

function MonthlyActivity({ kind, trend }: { kind: Kind; trend: TrendPoint[] }) {
  const title = kind === "savings" ? "Monthly net savings" : kind === "loans" ? "Monthly repayments" : "Monthly spending in owned groups";
  const currencies = new Map(trend.map(point => [point.currency + ":" + point.precision, point]));
  return <details className="dash-panel pf-panel">
    <summary>{title}</summary>
    {[...currencies].map(([key, currency]) => {
      const points = trend.filter(point => point.currency === currency.currency && point.precision === currency.precision).slice(-12);
      return <figure key={key} className="pf-chart">
        <figcaption>{currency.currency}</figcaption>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={points} accessibilityLayer title={title + " in " + currency.currency}>
            <CartesianGrid vertical={false} stroke="var(--border-color)" />
            <XAxis dataKey="month" />
            <YAxis tickFormatter={(value: number) => minorAmountText(value, currency.precision)} allowDecimals={false} />
            <Tooltip formatter={value => typeof value === "number" ? money(currency, value) : ""}
              contentStyle={{ background: "var(--bg-secondary)", color: "var(--text-primary)" }} />
            <Bar dataKey="amount" fill="#6366f1" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </figure>;
    })}
  </details>;
}

function ContactDirectory({ contacts, onSaved }: { contacts: Contact[]; onSaved: () => void }) {
  const [selected, setSelected] = useState<Contact>();
  const [related, setRelated] = useState<{ loans: FinanceRecord[]; groups: { id: number; name: string }[] }>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [version, setVersion] = useState(0);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      await apiRequest(base + "/contacts" + (selected ? "/" + selected.id : ""), {
        method: selected ? "PUT" : "POST", body: Object.fromEntries(new FormData(event.currentTarget)),
      });
      setSelected(undefined);
      setRelated(undefined);
      setVersion(value => value + 1);
      onSaved();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  async function view(contact: Contact) {
    setSelected(contact);
    setRelated(undefined);
    setError("");
    setPending(true);
    try {
      setRelated(await apiRequest(base + "/contacts/" + contact.id));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  return <details className="dash-panel pf-panel">
    <summary>Financial contacts</summary>
    {contacts.length > 0 && <ul>{contacts.map(contact => <li key={contact.id}>
      <button className="dash-button" type="button" disabled={pending} onClick={() => void view(contact)}>{contact.name}</button>
    </li>)}</ul>}
    {related && <>
      <p>{related.loans.length} linked loans · {related.groups.length} shared expense groups</p>
      {related.loans.map(loan => <p key={loan.id}>{loan.direction} · {money(loan, loan.outstanding)} outstanding</p>)}
      {related.groups.map(group => <p key={group.id}>{group.name}</p>)}
    </>}
    {error && <p role="alert">{error}</p>}
    <form key={selected?.id ?? version} onSubmit={save}>
      <fieldset disabled={pending}>
        <div className="pf-fields">
          <Text name="name" label="Full name" value={selected?.name} />
          <Text name="email" label="Email" type="email" value={selected?.email} required={false} />
          <Text name="phone" label="Phone" type="tel" value={selected?.phone} required={false} />
          <Text name="relationship" label="Relationship" value={selected?.relationship} required={false} />
          <Field label="Notes"><textarea name="notes" defaultValue={selected?.notes} maxLength={2000} /></Field>
        </div>
        <div className="pf-actions">
          <button className="dash-button" type="submit">{selected ? "Save Contact" : "Create Contact"}</button>
          {selected && <button className="dash-button" type="button" onClick={() => { setSelected(undefined); setRelated(undefined); }}>New Contact</button>}
        </div>
      </fieldset>
    </form>
  </details>;
}

type AccessRow = { id: number; member_name: string; accepted: boolean; role: string };

function GroupAccess({ recordId }: { recordId: number }) {
  const path = base + "/groups/" + recordId + "/access";
  const [rows, setRows] = useState<AccessRow[]>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  async function manage(id?: number, role?: string) {
    setPending(true);
    setFailure("");
    try {
      if (id) {
        await apiRequest(path + "/" + id, { method: role ? "PATCH" : "DELETE", body: role ? { role } : undefined });
      }
      setRows(await apiRequest<AccessRow[]>(path));
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return <details onToggle={event => { if (event.currentTarget.open && !pending) void manage(); }}>
    <summary>Registered member access</summary>
    {pending && <p role="status">Loading access…</p>}
    {failure && <p role="alert">{failure}</p>}
    {!pending && rows?.length === 0 && <p>No registered members or pending invitations.</p>}
    {rows?.map(row => <div className="pf-actions" key={row.id}>
      <span>{row.member_name} · {row.accepted ? "Joined" : "Invited"}</span>
      <Field label={"Role for " + row.member_name}><select value={row.role} disabled={pending} onChange={event => void manage(row.id, event.target.value)}>
        <option>Administrator</option><option>Member</option><option>Viewer</option>
      </select></Field>
      <button className="dash-button" disabled={pending} onClick={() => {
        if (window.confirm("Remove this account's access? The member's expense history and balance will be kept.")) void manage(row.id);
      }}>Remove Access</button>
    </div>)}
  </details>;
}