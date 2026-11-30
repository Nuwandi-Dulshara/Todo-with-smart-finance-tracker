import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Eye, Pause, Pencil, Play, Square, Zap } from "lucide-react";
import {
  financeRequest,
  formatMoney,
  parsePositiveRecordId,
  type RecurringTransactionItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function ViewRecurringTransaction() {
  const { recurringId } = useParams();
  const id = parsePositiveRecordId(recurringId);
  const navigate = useNavigate();

  const [item, setItem] = useState<RecurringTransactionItem | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    financeRequest<RecurringTransactionItem>(`/recurring/${id}`, {
      signal: ctrl.signal,
    })
      .then(data => {
        setItem(data);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load schedule.");
        }
      });
    return () => ctrl.abort();
  }, [id, reloadKey]);

  async function runAction(action: "pause" | "resume" | "stop" | "generate-now") {
    if (!id) return;
    try {
      await financeRequest(`/recurring/${id}/${action}`, { method: "POST" });
      setNotice(
        action === "generate-now"
          ? "Generated next occurrence immediately."
          : `Schedule ${action}d.`,
      );
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>{item ? `${item.title} (#${item.id})` : "Recurring Schedule Details"}</h1>
          <p>{item?.scheduleSummary ?? "Automated transaction generation rule."}</p>
        </div>
        <div className="fin-header-actions">
          {item && item.status === "Active" && (
            <>
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={() => runAction("generate-now")}
              >
                <Zap size={16} /> Generate Now
              </button>
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={() => runAction("pause")}
              >
                <Pause size={16} /> Pause
              </button>
            </>
          )}
          {item && item.status === "Paused" && (
            <button
              type="button"
              className="dash-button dash-button-outline"
              onClick={() => runAction("resume")}
            >
              <Play size={16} /> Resume
            </button>
          )}
          {item && (item.status === "Active" || item.status === "Paused") && (
            <button
              type="button"
              className="dash-button dash-button-outline at-danger-btn"
              onClick={() => runAction("stop")}
            >
              <Square size={16} /> Stop
            </button>
          )}
          {item && (
            <Link
              to={`/finance/recurring-transactions/${item.id}/edit`}
              className="dash-button dash-button-primary"
            >
              <Pencil size={16} /> Edit
            </Link>
          )}
          <Link to="/finance/recurring-transactions" className="dash-button dash-button-outline">
            <ArrowLeft size={16} /> Back
          </Link>
        </div>
      </div>

      {notice && <div className="at-notice" role="status">{notice}</div>}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {item && (
        <>
          <div className="fin-summary-grid">
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Scheduled Amount</span>
              <span
                className={`fin-kpi-value ${
                  item.type === "income" ? "fin-amount-income" : "fin-amount-expense"
                }`}
              >
                {formatMoney(item.amount, item.currencySymbol)} {item.currencyCode}
              </span>
              <span className="fin-kpi-sub">{item.type.toUpperCase()}</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Next Occurrence</span>
              <span className="fin-kpi-value">{item.nextOccurrenceDate || "—"}</span>
              <span className="fin-kpi-sub">Status: {item.status}</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Generated Count</span>
              <span className="fin-kpi-value">{item.occurrencesGenerated}</span>
              <span className="fin-kpi-sub">
                Last: {item.lastGeneratedDate || "None yet"}
              </span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Completion Mode</span>
              <span className="fin-kpi-value" style={{ fontSize: "17px" }}>
                {item.autoComplete ? "Auto-Complete" : "Pending Confirmation"}
              </span>
              <span className="fin-kpi-sub">{item.accountName}</span>
            </div>
          </div>

          {item.upcomingDates.length > 0 && (
            <div className="dash-panel" style={{ padding: "18px 20px", marginBottom: "20px" }}>
              <h3 style={{ margin: "0 0 10px", fontSize: "15px" }}>Upcoming Scheduled Dates</h3>
              <div className="fin-day-pills">
                {item.upcomingDates.map(d => (
                  <span key={d} className="at-badge at-priority-low">{d}</span>
                ))}
              </div>
            </div>
          )}

          <div className="dash-panel" style={{ padding: "20px", overflowX: "auto" }}>
            <h3 style={{ margin: "0 0 14px" }}>
              Generated Transactions ({item.generatedTransactions?.length ?? 0})
            </h3>
            {!item.generatedTransactions || item.generatedTransactions.length === 0 ? (
              <p style={{ color: "var(--text-secondary)", margin: 0 }}>
                No transactions generated yet.
              </p>
            ) : (
              <table className="at-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Date</th>
                    <th>Title</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {item.generatedTransactions.map(g => (
                    <tr key={g.id}>
                      <td className="at-id-cell">{g.id}</td>
                      <td className="at-date-cell">{g.date}</td>
                      <td><strong>{g.title}</strong></td>
                      <td>
                        {formatMoney(g.amount, g.currencySymbol)} {g.currencyCode}
                      </td>
                      <td>
                        <span
                          className={`at-badge ${
                            g.status === "Completed"
                              ? "at-status-completed"
                              : "at-status-on-hold"
                          }`}
                        >
                          {g.status}
                        </span>
                      </td>
                      <td>
                        <div className="at-row-actions">
                          <button
                            type="button"
                            className="dash-button dash-button-outline at-icon-action"
                            title="View Generated Transaction"
                            aria-label={`View transaction ${g.id}`}
                            onClick={() => navigate(`/finance/all-transactions/${g.id}`)}
                          >
                            <Eye size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  );
}

