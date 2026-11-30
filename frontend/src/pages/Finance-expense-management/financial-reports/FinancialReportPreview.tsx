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
import { formatDateTime, type ReportSnapshot } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  title?: string;
  snapshot?: ReportSnapshot | null;
};

export default function FinancialReportPreview({
  title = "Financial Report Preview",
  snapshot,
}: Props) {
  if (!snapshot) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <div className="dash-panel" style={{ padding: "20px" }}>
        <h2 style={{ margin: "0 0 6px" }}>{title}</h2>
        <p style={{ margin: 0, fontSize: "13.5px", color: "var(--text-secondary)" }}>
          {snapshot.reportType} • {snapshot.startDate} to {snapshot.endDate} • Reporting in{" "}
          <strong>{snapshot.reportingCurrency}</strong> • Generated{" "}
          {formatDateTime(snapshot.generatedAt)}
        </p>
      </div>

      {snapshot.includeSummary && snapshot.summaryMetrics.length > 0 && (
        <div className="fin-summary-grid" style={{ marginBottom: 0 }}>
          {snapshot.summaryMetrics.map(m => (
            <div key={m.label} className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">{m.label}</span>
              <span className="fin-kpi-value">{m.value}</span>
            </div>
          ))}
        </div>
      )}

      {snapshot.includeCharts &&
        snapshot.charts?.incomeVsExpense &&
        snapshot.charts.incomeVsExpense.length > 0 && (
          <div className="dash-panel fin-chart-card">
            <h3>Period Summary Chart ({snapshot.reportingCurrency})</h3>
            <div className="fin-chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={snapshot.charts.incomeVsExpense}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="period" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="income" name="Income" fill="#10b981" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="expense" name="Expenses" fill="#fb7185" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

      {snapshot.includeDetails && (
        <div className="dash-panel" style={{ padding: "20px", overflowX: "auto" }}>
          <h3 style={{ margin: "0 0 14px" }}>
            Detailed Report Records ({snapshot.rows.length})
          </h3>
          {snapshot.rows.length === 0 ? (
            <p style={{ color: "var(--text-secondary)", margin: 0 }}>
              No records matched this report range.
            </p>
          ) : (
            <table className="at-table">
              <thead>
                <tr>
                  {snapshot.columns.map(c => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {snapshot.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

