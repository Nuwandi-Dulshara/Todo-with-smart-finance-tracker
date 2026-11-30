import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, Pause, Pencil, Play, Plus, Trash2, Zap } from "lucide-react";
import Swal from "sweetalert2";
import {
  financeRequest,
  formatMoney,
  type RecurringTransactionItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function RecurringTransactions() {
  const navigate = useNavigate();
  const location = useLocation();
  const [items, setItems] = useState<RecurringTransactionItem[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string>(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<RecurringTransactionItem[]>("/recurring", { signal: ctrl.signal })
      .then(res => {
        setItems(res);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load schedules.");
        }
      });
    return () => ctrl.abort();
  }, [reloadKey]);

  async function handleAction(
    item: RecurringTransactionItem,
    action: "pause" | "resume" | "generate-now",
  ) {
    try {
      await financeRequest(`/recurring/${item.id}/${action}`, { method: "POST" });
      setNotice(
        action === "generate-now"
          ? `Generated next occurrence for "${item.title}".`
          : `Updated "${item.title}".`,
      );
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    }
  }

  async function handleDelete(item: RecurringTransactionItem) {
    const res = await Swal.fire({
      title: `Delete schedule "${item.title}"?`,
      text: "Already generated transactions will remain intact.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete Schedule",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/recurring/${item.id}`, { method: "DELETE" });
      setNotice(`Schedule "${item.title}" deleted.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete schedule.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Recurring Transactions</h1>
          <p>Automated schedules for repeating income deposits and recurring bills/subscriptions.</p>
        </div>
        <Link to="/finance/recurring-transactions/create" className="dash-button dash-button-primary">
          <Plus size={16} /> Add Recurring Transaction
        </Link>
      </div>

      {notice && (
        <div className="at-notice" role="status">
          <span>{notice}</span>
          <button type="button" className="dash-button dash-button-outline" onClick={() => setNotice("")}>
            Dismiss
          </button>
        </div>
      )}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <div className="dash-panel" style={{ overflowX: "auto" }}>
        {!items ? (
          <div className="at-load-state"><p>Loading recurring schedules...</p></div>
        ) : items.length === 0 ? (
          <div className="at-load-state">
            <p>No recurring transactions configured yet.</p>
          </div>
        ) : (
          <table className="at-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Title</th>
                <th>Type</th>
                <th>Category</th>
                <th>Account</th>
                <th>Amount</th>
                <th>Schedule</th>
                <th>Next Date</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map(r => (
                <tr key={r.id}>
                  <td className="at-id-cell">{r.id}</td>
                  <td>
                    <Link
                      to={`/finance/recurring-transactions/${r.id}`}
                      className="at-task-link"
                    >
                      {r.title}
                    </Link>
                  </td>
                  <td>
                    <span
                      className={`at-badge ${r.type === "income" ? "at-status-completed" : "at-priority-urgent"
                        }`}
                    >
                      {r.type === "income" ? "Income" : "Expense"}
                    </span>
                  </td>
                  <td>{r.category}</td>
                  <td>{r.accountName}</td>
                  <td
                    className={
                      r.type === "income" ? "fin-amount-income" : "fin-amount-expense"
                    }
                  >
                    {formatMoney(r.amount, r.currencySymbol)} {r.currencyCode}
                  </td>
                  <td>{r.scheduleSummary}</td>
                  <td className="at-date-cell">{r.nextOccurrenceDate || "—"}</td>
                  <td>
                    <span
                      className={`at-badge ${r.status === "Active"
                        ? "at-status-completed"
                        : r.status === "Paused"
                          ? "at-status-on-hold"
                          : "at-status-todo"
                        }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td>
                    <div className="at-row-actions">
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="View Schedule"
                        aria-label={`View ${r.title}`}
                        onClick={() => navigate(`/finance/recurring-transactions/${r.id}`)}
                      >
                        <Eye size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="Edit Schedule"
                        aria-label={`Edit ${r.title}`}
                        onClick={() =>
                          navigate(`/finance/recurring-transactions/${r.id}/edit`)
                        }
                      >
                        <Pencil size={16} />
                      </button>
                      {r.status === "Active" && (
                        <>
                          <button
                            type="button"
                            className="dash-button dash-button-outline at-icon-action"
                            title="Generate Next Occurrence Now"
                            aria-label={`Generate ${r.title} now`}
                            onClick={() => handleAction(r, "generate-now")}
                          >
                            <Zap size={16} />
                          </button>
                          <button
                            type="button"
                            className="dash-button dash-button-outline at-icon-action"
                            title="Pause Schedule"
                            aria-label={`Pause ${r.title}`}
                            onClick={() => handleAction(r, "pause")}
                          >
                            <Pause size={16} />
                          </button>
                        </>
                      )}
                      {r.status === "Paused" && (
                        <button
                          type="button"
                          className="dash-button dash-button-outline at-icon-action"
                          title="Resume Schedule"
                          aria-label={`Resume ${r.title}`}
                          onClick={() => handleAction(r, "resume")}
                        >
                          <Play size={16} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action at-danger-btn"
                        title="Delete Schedule"
                        aria-label={`Delete ${r.title}`}
                        onClick={() => handleDelete(r)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
