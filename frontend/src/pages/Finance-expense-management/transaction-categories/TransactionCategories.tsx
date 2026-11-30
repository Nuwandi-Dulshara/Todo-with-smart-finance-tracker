import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Pencil, Plus, Trash2 } from "lucide-react";
import Swal from "sweetalert2";
import {
  financeRequest,
  formatMoney,
  type TransactionCategoryItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function TransactionCategories() {
  const navigate = useNavigate();
  const location = useLocation();
  const [items, setItems] = useState<TransactionCategoryItem[] | null>(null);
  const [tab, setTab] = useState<"all" | "expense" | "income">("all");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string>(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<TransactionCategoryItem[]>("/categories", { signal: ctrl.signal })
      .then(data => {
        setItems(data);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load categories.");
        }
      });
    return () => ctrl.abort();
  }, [reloadKey]);

  const filtered = (items ?? []).filter(c => {
    if (tab !== "all" && c.transactionType !== tab) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q);
    }
    return true;
  });

  async function handleDelete(cat: TransactionCategoryItem) {
    const res = await Swal.fire({
      title: `Delete "${cat.name}"?`,
      text: "Categories in use by transactions, budgets, or bills are protected from deletion.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete Category",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/categories/${cat.id}`, { method: "DELETE" });
      setNotice(`Category "${cat.name}" deleted.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete category.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Transaction Categories</h1>
          <p>Classify income and expense records for accurate budgeting, analytics, and reporting.</p>
        </div>
        <Link to="/finance/transaction-categories/create" className="dash-button dash-button-primary">
          <Plus size={16} /> Add Category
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

      <div className="fin-tabs">
        <button
          type="button"
          className={`fin-tab ${tab === "all" ? "is-active" : ""}`}
          onClick={() => setTab("all")}
        >
          All Categories ({items?.length ?? 0})
        </button>
        <button
          type="button"
          className={`fin-tab ${tab === "expense" ? "is-active" : ""}`}
          onClick={() => setTab("expense")}
        >
          Expense ({items?.filter(c => c.transactionType === "expense").length ?? 0})
        </button>
        <button
          type="button"
          className={`fin-tab ${tab === "income" ? "is-active" : ""}`}
          onClick={() => setTab("income")}
        >
          Income ({items?.filter(c => c.transactionType === "income").length ?? 0})
        </button>
      </div>

      <div className="dash-panel at-filters">
        <div className="at-field at-search-field">
          <label htmlFor="tc-search">Search Categories</label>
          <input
            id="tc-search"
            type="search"
            placeholder="Search by category name or description..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        {search && (
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => setSearch("")}
          >
            Clear
          </button>
        )}
      </div>

      <div className="dash-panel" style={{ overflowX: "auto" }}>
        {!items ? (
          <div className="at-load-state"><p>Loading categories...</p></div>
        ) : filtered.length === 0 ? (
          <div className="at-load-state"><p>No matching transaction categories found.</p></div>
        ) : (
          <table className="at-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Category Name</th>
                <th>Type</th>
                <th>Description</th>
                <th>Transactions</th>
                <th>Total ({filtered[0]?.reportingCurrency ?? "USD"})</th>
                <th>Budgets</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(cat => (
                <tr key={cat.id}>
                  <td className="at-id-cell">{cat.id}</td>
                  <td>
                    <div className="at-title-wrap">
                      <span
                        className="fin-color-swatch"
                        style={{ backgroundColor: cat.color }}
                      />
                      <strong>{cat.name}</strong>
                    </div>
                  </td>
                  <td>
                    <span
                      className={`at-badge ${
                        cat.transactionType === "income"
                          ? "at-status-completed"
                          : "at-priority-urgent"
                      }`}
                    >
                      {cat.transactionType === "income" ? "Income" : "Expense"}
                    </span>
                  </td>
                  <td>
                    <span className="at-desc-snippet">{cat.description || "—"}</span>
                  </td>
                  <td>{cat.transactionCount}</td>
                  <td
                    className={
                      cat.transactionType === "income"
                        ? "fin-amount-income"
                        : "fin-amount-expense"
                    }
                  >
                    {formatMoney(cat.totalAmount, "")} {cat.reportingCurrency}
                  </td>
                  <td>{cat.budgetCount}</td>
                  <td>
                    <span
                      className={`at-badge ${
                        cat.status === "Active" ? "at-status-completed" : "at-status-todo"
                      }`}
                    >
                      {cat.status}
                    </span>
                  </td>
                  <td>
                    <div className="at-row-actions">
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="Edit Category"
                        aria-label={`Edit ${cat.name}`}
                        onClick={() => navigate(`/finance/transaction-categories/${cat.id}/edit`)}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action at-danger-btn"
                        title="Delete Category"
                        aria-label={`Delete ${cat.name}`}
                        onClick={() => handleDelete(cat)}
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
