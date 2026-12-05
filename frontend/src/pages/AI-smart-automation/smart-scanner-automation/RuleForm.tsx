import { useState, type FormEvent } from "react";
import { Field } from "../workspace";
import { human, type Action, type Options } from "../workspaceData";

export type Rule = {
  id: number; name: string; description: string; trigger: string;
  condition: Record<string, string>; action: Action;
  frequency: string; enabled: boolean; last_executed?: string;
};
type RuleWrite = Omit<Rule, "id" | "last_executed">;
type Control = { key: string; type?: string; options?: string[]; required?: boolean; label?: string };
const priorities = ["Low", "Medium", "High", "Urgent"];
const frequencies = ["per_event", "daily", "weekly", "monthly", "once"];
const control = (key: string, type?: string, required = true): Control => ({ key, type, required });

function controls(action: string, options: Options): Control[] {
  const title = control("title");
  const priority = { key: "priority", options: priorities };
  const currency = { key: "currency_code", options: options.currencies, required: true };
  switch (action) {
    case "create_task":
      return [title, priority, control("due_date", "date", false)];
    case "remind_about_trigger":
      return [control("scheduled_time", "time")];
    case "schedule_trigger_task":
      return [control("start_time", "time"), control("end_time", "time")];
    case "prioritise_trigger_task":
    case "update_task":
      return [priority];
    case "create_transaction":
      return [title, { key: "type", options: ["expense", "income"], required: true }, currency, control("amount", "number"), control("date", "date")];
    case "create_event":
      return [title, control("start_date", "date"), control("end_date", "date"),
        control("start_time", "time", false), control("end_time", "time", false)];
    case "create_reminder":
      return [control("name"), control("scheduled_date", "date"), control("scheduled_time", "time"), priority];
    case "create_recurring_record":
      return [title, { key: "type", options: ["expense", "income"], required: true }, currency,
        control("amount", "number"), control("start_date", "date"),
        { key: "frequency", options: ["Daily", "Weekly", "Monthly", "Yearly"], required: true },
        { key: "category_id", options: options.categories.map(item => String(item.id)), required: true },
        { key: "account_id", options: options.accounts.map(item => String(item.id)), required: true }];
    default:
      return [control("title", "text", false), control("message", "text", false)];
  }
}

function asLocal(value?: string) {
  if (!value) return "";
  const time = new Date(value);
  return new Date(time.valueOf() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function RuleForm({ rule, options, busy, save, close }: {
  rule?: Rule; options: Options; busy: boolean; save: (payload: RuleWrite) => void; close: () => void;
}) {
  const [name, setName] = useState(rule?.name ?? "");
  const [description, setDescription] = useState(rule?.description ?? "");
  const [trigger, setTrigger] = useState(rule?.trigger ?? options.triggers[0]);
  const [frequency, setFrequency] = useState(rule?.frequency ?? "per_event");
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [condition, setCondition] = useState(rule?.condition.field ?? "");
  const [operator, setOperator] = useState(rule?.condition.operator ?? "equals");
  const [comparison, setComparison] = useState(rule?.condition.value ?? "");
  const [schedule, setSchedule] = useState(asLocal(rule?.condition.at));
  const [action, setAction] = useState(rule?.action.kind ?? "notify");
  const [recordId, setRecordId] = useState(rule?.action.record_id?.toString() ?? "");
  const [values, setValues] = useState<Record<string, unknown>>(rule?.action.fields ?? {});
  const fields = controls(action, options);
  const numeric = ["budget_percentage", "amount", "account_id", "category_id", "payment_method_id"].includes(condition);

  function submit(event: FormEvent) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget as HTMLFormElement);
    const payload: Record<string, unknown> = {};
    for (const field of fields) {
      const value = String(formData.get(field.key) ?? "").trim();
      if (value) payload[field.key] = field.key.endsWith("_id") ? Number(value) : value;
    }
    if (action === "create_reminder" || action === "remind_about_trigger") payload.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (action === "create_recurring_record") {
      payload.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const start = new Date(`${payload.start_date}T12:00:00`);
      if (payload.frequency === "Weekly") payload.days_of_week = [(start.getDay() + 6) % 7];
      if (payload.frequency === "Monthly") payload.day_of_month = start.getDate();
    }
    save({
      name, description, trigger, frequency, enabled,
      condition: trigger === "scheduled" ? { at: new Date(schedule).toISOString() }
        : condition ? { field: condition, operator, value: comparison } : {},
      action: { kind: action, record_id: action === "update_task" ? Number(recordId) : null, fields: payload },
    });
  }

  return <form className="ai-panel ai-stack" onSubmit={submit}>
    <div className="ai-heading"><h2>{rule ? `Automation #${rule.id}` : "Create Automation"}</h2><button type="button" onClick={close}>Close</button></div>
    <div className="ai-form-grid">
      <Field name="Automation Name"><input required maxLength={120} value={name} onChange={event => setName(event.target.value)} /></Field>
      <Field name="Description"><textarea rows={1} maxLength={2000} value={description} onChange={event => setDescription(event.target.value)} /></Field>
      <Field name="Trigger"><select value={trigger} onChange={event => setTrigger(event.target.value)}>{options.triggers.map(item => <option value={item} key={item}>{human(item)}</option>)}</select></Field>
      <Field name="Execution Frequency"><select value={frequency} onChange={event => setFrequency(event.target.value)}>{frequencies.map(item => <option value={item} key={item}>{human(item)}</option>)}</select></Field>
      <Field name="Status"><select value={String(enabled)} onChange={event => setEnabled(event.target.value === "true")}><option value="true">Enabled</option><option value="false">Disabled</option></select></Field>
    </div>
    <h3>Condition</h3>
    <div className="ai-form-grid">
      {trigger === "scheduled" ? <Field name="Starts at (your local time)"><input type="datetime-local" required value={schedule} onChange={event => setSchedule(event.target.value)} /></Field> : <>
        <Field name="Field"><select value={condition} onChange={event => { setCondition(event.target.value); setComparison(""); setOperator("equals"); }}>
          <option value="">Always run</option>{options.conditions.map(item => <option value={item} key={item}>{human(item)}</option>)}
        </select></Field>
        {condition && <>
          <Field name="Comparison"><select value={operator} onChange={event => setOperator(event.target.value)}><option value="equals">Equals</option>
            {(numeric || condition === "date") && <><option value="at_least">At least</option><option value="at_most">At most</option></>}
          </select></Field>
          <Field name="Value"><input type={numeric ? "number" : condition === "date" ? "date" : "text"}
            step={numeric ? "any" : undefined} required value={comparison} onChange={event => setComparison(event.target.value)} /></Field>
        </>}
      </>}
    </div>
    <h3>Action</h3>
    <div className="ai-form-grid">
      <Field name="Action Type"><select value={action} onChange={event => { setAction(event.target.value); setValues({}); }}>
        {options.actions.map(item => <option value={item} key={item}>{human(item)}</option>)}
      </select></Field>
      {action === "update_task" && <Field name="Task ID"><input type="number" min={1} required value={recordId} onChange={event => setRecordId(event.target.value)} /></Field>}
      {fields.map(field => {
        const labels = field.key === "category_id" ? options.categories : field.key === "account_id" ? options.accounts : [];
        const value = String(values[field.key] ?? "");
        return <Field key={field.key} name={field.label ?? human(field.key)}>
          {field.options ? <select name={field.key} required={field.required || field.key === "priority"}
            value={value || (field.key === "priority" ? "Medium" : "")}
            onChange={event => setValues(current => ({ ...current, [field.key]: event.target.value }))}>
            {field.key !== "priority" && <option value="">Select…</option>}
            {field.options.map(item => <option value={item} key={item}>{labels.find(label => String(label.id) === item)?.name ?? human(item)}</option>)}
          </select> : <input name={field.key} type={field.type ?? "text"} required={field.required}
            step={field.type === "number" ? ".01" : undefined} min={field.type === "number" ? ".01" : undefined}
            value={value} onChange={event => setValues(current => ({ ...current, [field.key]: event.target.value }))} />}
        </Field>;
      })}
    </div>
    <div className="ai-actions"><button className="ai-primary" disabled={busy}>Save Automation</button></div>
  </form>;
}


