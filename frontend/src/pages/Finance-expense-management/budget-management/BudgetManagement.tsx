import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Copy, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import Swal from "sweetalert2";
import {
  financeRequest,
  type BudgetSummaryResponse,
  type FinanceBudgetItem,
} from "../../../lib/financeApi";
import BudgetProgress from "./BudgetProgress";
import BudgetSummary from "./BudgetSummary";
import "../Finance.css";

export default function BudgetManagement() {
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<BudgetSummaryResponse | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string>(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<BudgetSummaryResponse>("/budgets", { signal: ctrl.signal })
      .then(res => {
        setData(res);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load budgets.");
        }
      });
    return () => ctrl.abort();
  }, [reloadKey]);

  const filtered = (data?.budgets ?? []).filter(b =>
    statusFilter ? b.status === statusFilter || b.healthStatus === statusFilter : true,
  );

  async function handleDuplicate(b: FinanceBudgetItem) {
    try {
      await financeRequest(`/budgets/${b.id}/duplicate`, { method: "POST" });
      setNotice(`Duplicated "${b.name}" for the next period.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to duplicate budget.");
    }
  }

  async function handleDelete(b: FinanceBudgetItem) {
    const res = await Swal.fire({
      title: `Delete budget "${b.name}"?`,
      text: "Your underlying expense transactions will remain intact.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete Budget",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/budgets/${b.id}`, { method: "DELETE" });
      setNotice(`Budget "${b.name}" deleted.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete budget.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Budget Management</h1>
          <p>Set category limits, track real-time spending progress, and catch overruns early.</p>
        </div>
        <Link to="/finance/budget-management/create" className="dash-button dash-button-primary">
          <Plus size={16} /> Create Budget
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

      <BudgetSummary data={data} />

      <div className="dash-panel at-filters">
        <div className="at-field">
          <label htmlFor="bg-filt">Filter by Health / Status</label>
          <select
            id="bg-filt"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
          >
            <option value="">All Budgets</option>
            <option value="Active">Active</option>
            <option value="Healthy">Healthy</option>
            <option value="Near Limit">Near Limit</option>
            <option value="Exceeded">Exceeded</option>
            <option value="Expired">Expired</option>
            <option value="Archived">Archived</option>
          </select>
        </div>
      </div>

      <div className="dash-panel" style={{ overflowX: "auto" }}>
        {!data ? (
          <div className="at-load-state"><p>Loading budgets...</p></div>
        ) : filtered.length === 0 ? (
          <div className="at-load-state">
            <p>No budgets configured yet. Click Create Budget to establish spending guardrails.</p>
          </div>
        ) : (
          <table className="at-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Budget Name</th>
                <th>Category</th>
                <th>Scope</th>
                <th>Period</th>
                <th>Progress</th>
                <th>Health</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(b => (
                <tr key={b.id}>
                  <td className="at-id-cell">{b.id}</td>
                  <td>
                    <Link to={`/finance/budget-management/${b.id}`} className="at-task-link">
                      {b.name}
                    </Link>
                  </td>
                  <td>
                    <div className="at-title-wrap">
                      <span
                        className="fin-color-swatch"
                        style={{ backgroundColor: b.categoryColor }}
                      />
                      <span>{b.categoryName}</span>
                    </div>
                  </td>
                  <td>{b.accountName}</td>
                  <td className="at-date-cell">
                    {b.periodType}
                    <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                      {b.startDate} → {b.endDate}
                    </div>
                  </td>
                  <td>
                    <BudgetProgress budget={b} />
                  </td>
                  <td>
                    <span
                      className={`at-badge ${
                        b.healthStatus === "Exceeded"
                          ? "at-priority-urgent"
                          : b.healthStatus === "Near Limit"
                            ? "at-priority-high"
                            : b.healthStatus === "Healthy"
                              ? "at-status-completed"
                              : "at-status-todo"
                      }`}
                    >
                      {b.healthStatus}
                    </span>
                  </td>
                  <td>
                    <div className="at-row-actions">
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="View Budget"
                        aria-label={`View ${b.name}`}
                        onClick={() => navigate(`/finance/budget-management/${b.id}`)}
                      >
                        <Eye size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="Edit Budget"
                        aria-label={`Edit ${b.name}`}
                        onClick={() => navigate(`/finance/budget-management/${b.id}/edit`)}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="Duplicate for Next Period"
                        aria-label={`Duplicate ${b.name}`}
                        onClick={() => handleDuplicate(b)}
                      >
                        <Copy size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action at-danger-btn"
                        title="Delete Budget"
                        aria-label={`Delete ${b.name}`}
                        onClick={() => handleDelete(b)}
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
