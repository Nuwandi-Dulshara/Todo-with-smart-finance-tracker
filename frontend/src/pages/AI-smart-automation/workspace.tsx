import type { ReactNode } from "react";
import type { Option } from "./workspaceData";
import "./AutomationWorkspace.css";

export function Header({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="ai-heading"><h1>{title}</h1><div className="ai-actions">{children}</div></header>;
}

export function Feedback({ error, loading, notice }: { error?: string; loading?: boolean; notice?: string }) {
  return <>
    {error && <p className="ai-feedback ai-error" role="alert">{error}</p>}
    {notice && <p className="ai-feedback" role="status">{notice}</p>}
    {loading && <p className="ai-feedback" role="status">Loading…</p>}
  </>;
}

export function Tabs({ items, current, select }: { items: string[]; current: string; select: (item: string) => void }) {
  return <div className="ai-tabs" role="group" aria-label="Workspace sections">
    {items.map(item => <button key={item} type="button" aria-pressed={current === item} onClick={() => select(item)}>{item}</button>)}
  </div>;
}

export function Metrics({ items }: { items: [string, ReactNode][] }) {
  return <div className="ai-metrics">{items.map(([label, value]) =>
    <article key={label} className="ai-panel"><span>{label}</span><strong>{value ?? "—"}</strong></article>,
  )}</div>;
}

export function Pagination({ page, total, size, select }: {
  page: number; total: number; size: number; select: (page: number) => void;
}) {
  return <div className="ai-actions ai-pagination">
    <button type="button" disabled={page <= 1} onClick={() => select(page - 1)}>Previous</button>
    <span>Page {page} of {Math.max(1, Math.ceil(total / size))}</span>
    <button type="button" disabled={page * size >= total} onClick={() => select(page + 1)}>Next</button>
  </div>;
}

export function Table({ columns, rows, empty }: { columns: string[]; rows: { id: number; cells: ReactNode[] }[]; empty: string }) {
  if (rows.length === 0) return <p className="ai-empty">{empty}</p>;
  return <div className="ai-table-scroll"><table><thead><tr>{columns.map(column => <th key={column}>{column}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}>{row.cells.map((cell, index) => <td key={columns[index]}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function Field({ name, children }: { name: string; children: ReactNode }) {
  return <label className="ai-field"><span>{name}</span>{children}</label>;
}

export function RecordOption({ options, value, change, empty = "Select…" }: {
  options: Option[]; value?: number | null; change: (value: number | null) => void; empty?: string;
}) {
  return <select value={value ?? ""} onChange={event => change(event.target.value ? Number(event.target.value) : null)}>
    <option value="">{empty}</option>
    {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
  </select>;
}
