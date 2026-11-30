import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArchiveRestore, Eye, Trash2 } from "lucide-react";
import Swal from "sweetalert2";
import {
  financeRequest,
  formatDateTime,
  formatMoney,
  type FinanceTransactionItem,
  type TransactionListResponse,
} from "../../../lib/financeApi";
import AchievedTransactionSummary from "./AchievedTransactionSummary";
import "../Finance.css";

export default function ArchivedTransactions() {
  const navigate = useNavigate();
  const [data, setData] = useState<TransactionListResponse | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ bucket: "archived", pageSize: "50" });
    if (search.trim()) qs.set("search", search.trim());
    if (typeFilter) qs.set("type", typeFilter);
    financeRequest<TransactionListResponse>(`/transactions?${qs.toString()}`, {
      signal: ctrl.signal,
    })
      .then(res => {
        setData(res);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load achieved transactions.",
          );
        }
      });
    return () => ctrl.abort();
  }, [search, typeFilter, reloadKey]);

  async function handleUnarchive(tx: FinanceTransactionItem) {
    try {
      await financeRequest(`/transactions/${tx.id}/unarchive`, { method: "POST" });
      setNotice(`Transaction "${tx.title}" unarchived.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to unarchive.");
    }
  }

  async function handleDelete(tx: FinanceTransactionItem) {
    const res = await Swal.fire({
      title: `Move "${tx.title}" to Deleted Transactions?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Move to Trash",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/transactions/${tx.id}`, { method: "DELETE" });
      setNotice(`Transaction "${tx.title}" moved to Deleted Transactions.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Achieved Transactions</h1>
          <p>Completed transactions archived from your active workspace while preserving full historical totals.</p>
        </div>
      </div>

      {notice && <div className="at-notice" role="status">{notice}</div>}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <AchievedTransactionSummary data={data} />

      <div className="dash-panel at-filters">
        <div className="at-field at-search-field">
          <label htmlFor="arch-search">Search Achieved Records</label>
          <input
            id="arch-search"
            type="search"
            placeholder="Search title, category, reference..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="at-field">
          <label htmlFor="arch-type">Type</label>
          <select
            id="arch-type"
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value)}
          >
            <option value="">All Types</option>
            <option value="income">Income</option>
            <option value="expense">Expense</option>
          </select>
        </div>
      </div>

      <div className="dash-panel" style={{ overflowX: "auto" }}>
        {!data ? (
          <div className="at-load-state"><p>Loading achieved transactions...</p></div>
        ) : data.items.length === 0 ? (
          <div className="at-load-state">
            <p>No achieved transactions yet. Archive completed entries from All Transactions.</p>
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
                <th>Date</th>
                <th>Archived At</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map(tx => (
                <tr key={tx.id}>
                  <td className="at-id-cell">{tx.id}</td>
                  <td>
                    <Link
                      to={`/finance/archived-transactions/${tx.id}`}
                      className="at-task-link"
                    >
                      {tx.title}
                    </Link>
                  </td>
                  <td>{tx.type === "income" ? "Income" : "Expense"}</td>
                  <td>{tx.category}</td>
                  <td>{tx.accountName}</td>
                  <td
                    className={
                      tx.type === "income" ? "fin-amount-income" : "fin-amount-expense"
                    }
                  >
                    {formatMoney(tx.amount, tx.currencySymbol)} {tx.currencyCode}
                  </td>
                  <td className="at-date-cell">{tx.date}</td>
                  <td className="at-date-cell">{formatDateTime(tx.archivedAt)}</td>
                  <td>
                    <div className="at-row-actions">
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="View Details"
                        aria-label={`View ${tx.title}`}
                        onClick={() =>
                          navigate(`/finance/archived-transactions/${tx.id}`)
                        }
                      >
                        <Eye size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="Unarchive to Active"
                        aria-label={`Unarchive ${tx.title}`}
                        onClick={() => handleUnarchive(tx)}
                      >
                        <ArchiveRestore size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action at-danger-btn"
                        title="Move to Deleted"
                        aria-label={`Delete ${tx.title}`}
                        onClick={() => handleDelete(tx)}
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
