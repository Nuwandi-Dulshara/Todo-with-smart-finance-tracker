import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, RotateCcw, Trash2 } from "lucide-react";
import Swal from "sweetalert2";
import {
  financeRequest,
  formatDateTime,
  formatMoney,
  type FinanceTransactionItem,
  type TransactionListResponse,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function DeletedTransactions() {
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<TransactionListResponse | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string>(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ bucket: "deleted", pageSize: "50" });
    if (search.trim()) qs.set("search", search.trim());
    financeRequest<TransactionListResponse>(`/transactions?${qs.toString()}`, {
      signal: ctrl.signal,
    })
      .then(res => {
        setData(res);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load trash.");
        }
      });
    return () => ctrl.abort();
  }, [search, reloadKey]);

  async function handleRestore(tx: FinanceTransactionItem) {
    try {
      await financeRequest(`/transactions/${tx.id}/restore`, { method: "POST" });
      setNotice(`Restored "${tx.title}" and reapplied its account balance impact.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to restore transaction.");
    }
  }

  async function handlePermanentDelete(tx: FinanceTransactionItem) {
    const res = await Swal.fire({
      title: `Permanently delete Transaction #${tx.id}?`,
      text: "This permanently removes the record and scrubs private notes from history.",
      icon: "error",
      showCancelButton: true,
      confirmButtonText: "Permanently Delete",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/transactions/${tx.id}/permanent`, { method: "DELETE" });
      setNotice(`Transaction #${tx.id} permanently deleted.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to permanently delete.");
    }
  }

  async function handleEmptyTrash() {
    const res = await Swal.fire({
      title: "Empty Deleted Transactions?",
      text: "All soft-deleted transactions will be permanently removed.",
      icon: "error",
      showCancelButton: true,
      confirmButtonText: "Empty All",
    });
    if (!res.isConfirmed) return;
    try {
      const out = await financeRequest<{ deletedCount: number }>(
        "/transactions/deleted/empty",
        { method: "DELETE" },
      );
      setNotice(`Permanently deleted ${out.deletedCount} record(s).`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to empty trash.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Deleted Transactions</h1>
          <p>Soft-deleted transactions excluded from active balances. Restore or permanently purge records.</p>
        </div>
        {data && data.total > 0 && (
          <button
            type="button"
            className="dash-button dash-button-outline at-danger-btn"
            onClick={handleEmptyTrash}
          >
            <Trash2 size={16} /> Empty Deleted Transactions
          </button>
        )}
      </div>

      {notice && <div className="at-notice" role="status">{notice}</div>}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <div className="dash-panel at-filters">
        <div className="at-field at-search-field">
          <label htmlFor="del-search">Search Deleted Records</label>
          <input
            id="del-search"
            type="search"
            placeholder="Search by title or category..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="dash-panel" style={{ overflowX: "auto" }}>
        {!data ? (
          <div className="at-load-state"><p>Loading deleted transactions...</p></div>
        ) : data.items.length === 0 ? (
          <div className="at-load-state"><p>Deleted Transactions is empty.</p></div>
        ) : (
          <table className="at-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Title</th>
                <th>Type</th>
                <th>Category</th>
                <th>Amount</th>
                <th>Previous Status</th>
                <th>Deleted At</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map(tx => (
                <tr key={tx.id}>
                  <td className="at-id-cell">{tx.id}</td>
                  <td>
                    <Link
                      to={`/finance/deleted-transactions/${tx.id}`}
                      className="at-task-link"
                    >
                      {tx.title}
                    </Link>
                  </td>
                  <td>{tx.isTransfer ? "Transfer" : tx.type}</td>
                  <td>{tx.category}</td>
                  <td>
                    {formatMoney(tx.amount, tx.currencySymbol)} {tx.currencyCode}
                  </td>
                  <td>{tx.previousStatus || tx.status}</td>
                  <td className="at-date-cell">{formatDateTime(tx.deletedAt)}</td>
                  <td>
                    <div className="at-row-actions">
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="View Details"
                        aria-label={`View ${tx.title}`}
                        onClick={() =>
                          navigate(`/finance/deleted-transactions/${tx.id}`)
                        }
                      >
                        <Eye size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="Restore Transaction"
                        aria-label={`Restore ${tx.title}`}
                        onClick={() => handleRestore(tx)}
                      >
                        <RotateCcw size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action at-danger-btn"
                        title="Permanently Delete"
                        aria-label={`Permanently delete ${tx.title}`}
                        onClick={() => handlePermanentDelete(tx)}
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
