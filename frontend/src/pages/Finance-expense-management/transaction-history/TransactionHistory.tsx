import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye } from "lucide-react";
import {
  financeRequest,
  formatDateTime,
  type TransactionHistoryListResponse,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function TransactionHistory() {
  const navigate = useNavigate();
  const [data, setData] = useState<TransactionHistoryListResponse | null>(null);
  const [search, setSearch] = useState("");
  const [activityType, setActivityType] = useState("");
  const [recordType, setRecordType] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ page: String(page), pageSize: "25" });
    if (search.trim()) qs.set("search", search.trim());
    if (activityType) qs.set("activityType", activityType);
    if (recordType) qs.set("recordType", recordType);
    if (startDate) qs.set("startDate", startDate);
    if (endDate) qs.set("endDate", endDate);

    financeRequest<TransactionHistoryListResponse>(`/history?${qs.toString()}`, {
      signal: ctrl.signal,
    })
      .then(res => {
        setData(res);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load audit log.");
        }
      });
    return () => ctrl.abort();
  }, [search, activityType, recordType, startDate, endDate, page]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Transaction History</h1>
          <p>Immutable chronological financial audit trail across transactions, transfers, budgets, bills, and currencies.</p>
        </div>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <div className="dash-panel at-filters">
        <div className="at-field at-search-field">
          <label htmlFor="th-search">Search Audit Trail</label>
          <input
            id="th-search"
            type="search"
            placeholder="Record title, activity type, description..."
            value={search}
            onChange={e => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="at-field">
          <label htmlFor="th-act">Activity Type</label>
          <select
            id="th-act"
            value={activityType}
            onChange={e => {
              setActivityType(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Events</option>
            {(data?.activityTypes ?? []).map(t => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div className="at-field">
          <label htmlFor="th-rec">Module</label>
          <select
            id="th-rec"
            value={recordType}
            onChange={e => {
              setRecordType(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Modules</option>
            <option value="transaction">Transactions</option>
            <option value="transfer">Transfers</option>
            <option value="budget">Budgets</option>
            <option value="recurring">Recurring</option>
            <option value="bill">Bills</option>
            <option value="currency">Currencies</option>
            <option value="account">Accounts</option>
          </select>
        </div>
        <div className="at-field">
          <label htmlFor="th-start">From</label>
          <input
            id="th-start"
            type="date"
            value={startDate}
            onChange={e => {
              setStartDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="at-field">
          <label htmlFor="th-end">To</label>
          <input
            id="th-end"
            type="date"
            value={endDate}
            onChange={e => {
              setEndDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      <div className="dash-panel" style={{ overflowX: "auto" }}>
        {!data ? (
          <div className="at-load-state"><p>Loading audit history...</p></div>
        ) : data.items.length === 0 ? (
          <div className="at-load-state"><p>No financial activity recorded yet.</p></div>
        ) : (
          <>
            <table className="at-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Timestamp</th>
                  <th>Activity Type</th>
                  <th>Record</th>
                  <th>Description</th>
                  <th>Actor</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map(act => (
                  <tr key={act.id}>
                    <td className="at-id-cell">{act.id}</td>
                    <td className="at-date-cell">{formatDateTime(act.createdAt)}</td>
                    <td>
                      <span className="at-badge at-priority-medium">
                        {act.activityType}
                      </span>
                    </td>
                    <td>
                      {act.recordAvailable && act.recordRoute ? (
                        <Link to={act.recordRoute} className="at-task-link">
                          #{act.displayId} — {act.recordTitle}
                        </Link>
                      ) : (
                        <span>
                          #{act.displayId} — {act.recordTitle || act.recordType}
                        </span>
                      )}
                    </td>
                    <td>{act.description}</td>
                    <td>{act.performedBy}</td>
                    <td>
                      <div className="at-row-actions">
                        <button
                          type="button"
                          className="dash-button dash-button-outline at-icon-action"
                          title="View Audit Details"
                          aria-label={`View activity ${act.id}`}
                          onClick={() =>
                            navigate(`/finance/transaction-history/${act.id}`)
                          }
                        >
                          <Eye size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {totalPages > 1 && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "14px 18px",
                }}
              >
                <span style={{ fontSize: "13.5px", color: "var(--text-secondary)" }}>
                  Page {data.page} of {totalPages} ({data.total} entries)
                </span>
                <div className="at-page-buttons">
                  <button
                    type="button"
                    className="dash-button dash-button-outline"
                    disabled={page <= 1}
                    onClick={() => setPage(p => p - 1)}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="dash-button dash-button-outline"
                    disabled={page >= totalPages}
                    onClick={() => setPage(p => p + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
