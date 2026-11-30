import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatHoursMinutes } from "../all-tasks/taskApi";
import type { TimeReportsData } from "./timeApi";

export default function TimeTrackingReports({
  reports,
}: {
  reports: TimeReportsData | null;
}) {
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly">("daily");

  if (!reports) return null;

  const timelineData =
    period === "daily"
      ? reports.daily.map((d) => ({
          label: d.date.slice(5),
          hours: Number((d.seconds / 3600).toFixed(2)),
        }))
      : period === "weekly"
        ? reports.weekly.map((w) => ({
            label: w.weekStart.slice(5),
            hours: Number((w.seconds / 3600).toFixed(2)),
          }))
        : reports.monthly.map((m) => ({
            label: m.month,
            hours: Number((m.seconds / 3600).toFixed(2)),
          }));

  const taskComparison = reports.byTask.slice(0, 8).map((t) => ({
    name: t.taskName.length > 18 ? `${t.taskName.slice(0, 18)}…` : t.taskName,
    actualHours: Number((t.actualSeconds / 3600).toFixed(2)),
    estimatedHours: Number((t.estimatedSeconds / 3600).toFixed(2)),
  }));

  return (
    <div className="tt-reports-section">
      <div className="tt-reports-grid">
        <section className="dash-panel tt-report-card">
          <div className="at-sub-header">
            <h2>Tracked Time Trend</h2>
            <div className="tt-period-tabs" role="tablist">
              {(["daily", "weekly", "monthly"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={period === p}
                  className={`tt-tab-btn ${period === p ? "is-active" : ""}`}
                  onClick={() => setPeriod(p)}
                >
                  {p[0].toUpperCase() + p.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="tt-chart-box">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={timelineData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={12} />
                <YAxis stroke="var(--text-muted)" fontSize={12} unit="h" />
                <Tooltip
                  contentStyle={{
                    background: "var(--background-secondary)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                  }}
                />
                <Bar
                  dataKey="hours"
                  name="Tracked Hours"
                  fill="var(--primary)"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="dash-panel tt-report-card">
          <div className="at-sub-header">
            <h2>Estimated vs Actual Time by Task</h2>
          </div>
          {taskComparison.length === 0 ? (
            <p className="at-muted">Log time entries to compare task durations.</p>
          ) : (
            <div className="tt-chart-box">
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={taskComparison}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                  <XAxis dataKey="name" stroke="var(--text-muted)" fontSize={12} />
                  <YAxis stroke="var(--text-muted)" fontSize={12} unit="h" />
                  <Tooltip
                    contentStyle={{
                      background: "var(--background-secondary)",
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                    }}
                  />
                  <Legend />
                  <Bar
                    dataKey="actualHours"
                    name="Actual (h)"
                    fill="#22d3ee"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="estimatedHours"
                    name="Estimated (h)"
                    fill="#818cf8"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <div className="tt-reports-grid">
        <section className="dash-panel tt-report-card">
          <h3>Time Spent by Task</h3>
          {reports.byTask.length === 0 ? (
            <p className="at-muted">No task time recorded yet.</p>
          ) : (
            <ul className="tt-breakdown-list">
              {reports.byTask.map((item) => (
                <li key={item.taskId}>
                  <span>
                    <strong>#{item.taskId}</strong> · {item.taskName}
                  </span>
                  <span>
                    {formatHoursMinutes(item.actualSeconds)}
                    {item.estimatedSeconds > 0
                      ? ` / est. ${formatHoursMinutes(item.estimatedSeconds)}`
                      : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="dash-panel tt-report-card">
          <h3>Time Spent by Category</h3>
          {reports.byCategory.length === 0 ? (
            <p className="at-muted">No category time recorded yet.</p>
          ) : (
            <ul className="tt-breakdown-list">
              {reports.byCategory.map((item) => (
                <li key={item.category}>
                  <strong>{item.category}</strong>
                  <span>{formatHoursMinutes(item.seconds)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

