import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  financeRequest,
  parsePositiveRecordId,
  type TransactionCategoryItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function UpdateTransactionCategory() {
  const { categoryId } = useParams();
  const id = parsePositiveRecordId(categoryId);
  const navigate = useNavigate();

  const [item, setItem] = useState<TransactionCategoryItem | null>(null);
  const [name, setName] = useState("");
  const [transactionType, setTransactionType] = useState<"income" | "expense">("expense");
  const [color, setColor] = useState("#6366f1");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    financeRequest<TransactionCategoryItem>(`/categories/${id}`, { signal: ctrl.signal })
      .then(data => {
        setItem(data);
        setName(data.name);
        setTransactionType(data.transactionType);
        setColor(data.color || "#6366f1");
        setDescription(data.description || "");
        setStatus(data.status);
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load category.");
        }
      });
    return () => ctrl.abort();
  }, [id]);

  if (!id) {
    return (
      <section className="finance-section">
        <div className="at-alert-error">Invalid category ID.</div>
      </section>
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await financeRequest(`/categories/${id}`, {
        method: "PATCH",
        body: {
          name: name.trim(),
          transactionType,
          color,
          description: description.trim(),
          status,
        },
      });
      navigate("/finance/transaction-categories", {
        state: { notice: `Category "${name.trim()}" updated.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update category.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Update Transaction Category</h1>
          <p>Edit category details. Existing linked transactions update automatically when renamed.</p>
        </div>
        <Link to="/finance/transaction-categories" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back to Categories
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!item && !error ? (
        <div className="dash-panel at-load-state"><p>Loading category...</p></div>
      ) : item ? (
        <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
          <div className="fin-form-grid">
            <div className="at-field">
              <label htmlFor="utc-name">Category Name *</label>
              <input
                id="utc-name"
                type="text"
                maxLength={60}
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="utc-type">Transaction Type</label>
              <select
                id="utc-type"
                value={transactionType}
                onChange={e => setTransactionType(e.target.value as "income" | "expense")}
                disabled={item.transactionCount > 0}
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="utc-color">Badge Color</label>
              <input
                id="utc-color"
                type="color"
                value={color}
                onChange={e => setColor(e.target.value)}
              />
            </div>
            <div className="at-field">
              <label htmlFor="utc-status">Status</label>
              <select
                id="utc-status"
                value={status}
                onChange={e => setStatus(e.target.value as "Active" | "Inactive")}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="at-field">
            <label htmlFor="utc-desc">Description</label>
            <textarea
              id="utc-desc"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={e => setDescription(e.target.value)}
            />
          </div>

          <div className="fin-form-actions">
            <Link to="/finance/transaction-categories" className="dash-button dash-button-outline">
              Cancel
            </Link>
            <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
              {saving ? "Updating..." : "Update Category"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

