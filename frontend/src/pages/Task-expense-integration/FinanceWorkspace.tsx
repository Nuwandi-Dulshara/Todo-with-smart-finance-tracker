import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Field, Pagination } from "../AI-smart-automation/workspace";
import { query, type Page } from "../AI-smart-automation/workspaceData";
import { useTaskFinance, type TaskRow } from "./taskFinance";

export function Choose({ label, value, options, change, empty }: {
  label: string; value: string; options: (string | { value: string; label: string })[];
  change: (value: string) => void; empty?: string;
}) {
  return <Field name={label}><select value={value} onChange={event => change(event.target.value)}>
    {empty !== undefined && <option value="">{empty}</option>}
    {options.map(item => typeof item === "string" ? <option key={item}>{item}</option>
      : <option key={item.value} value={item.value}>{item.label}</option>)}
  </select></Field>;
}

export function TaskPicker({ select, selected, editable = true }: {
  select: (task: TaskRow) => void; selected?: number; editable?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const result = useTaskFinance<Page<TaskRow>>(`/tasks${query({ search, page, size: 8 })}`);
  return <div className="ai-stack">
    <Field name="Find task"><input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></Field>
    {result.error && <p role="alert">{result.error}</p>}
    {result.loading && <p role="status">Loading tasks…</p>}
    <div className="ai-actions">{result.data?.items.filter(task => !editable || task.bucket === "active").map(task =>
      <button key={task.id} type="button" aria-pressed={selected === task.id} onClick={() => select(task)}>{task.title}</button>,
    )}</div>
    {result.data && <Pagination {...result.data} select={setPage} />}
  </div>;
}

export function FinanceChart({ title, data, unit, comparison }: {
  title: string; data: { name: string; value: number; second?: number }[]; unit: string; comparison?: string;
}) {
  return <article className="ai-panel ai-stack"><h3>{title}</h3>
    {!data.length ? <p className="ai-empty">No records to chart.</p> : <div className="ai-chart">
      <ResponsiveContainer width="100%" height="100%"><BarChart data={data}>
        <CartesianGrid opacity={0.2} strokeDasharray="3 3" />
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--text-secondary)" }} />
        <YAxis tick={{ fontSize: 11, fill: "var(--text-secondary)" }} /><Tooltip />
        {comparison && <Legend />}
        <Bar dataKey="value" name={unit} fill="#7957ff" radius={[4, 4, 0, 0]} />
        {comparison && <Bar dataKey="second" name={comparison} fill="#22a699" radius={[4, 4, 0, 0]} />}
      </BarChart></ResponsiveContainer>
    </div>}
  </article>;
}
