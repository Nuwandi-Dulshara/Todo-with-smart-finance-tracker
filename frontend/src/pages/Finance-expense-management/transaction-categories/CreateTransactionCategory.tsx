import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { financeRequest, type TransactionCategoryItem } from "../../../lib/financeApi";
import "../Finance.css";

export default function CreateTransactionCategory() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [transactionType, setTransactionType] = useState<"income" | "expense">("expense");
  const [color, setColor] = useState("#6366f1");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Category name is required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await financeRequest<TransactionCategoryItem>("/categories", {
        method: "POST",
        body: {
          name: name.trim(),
          transactionType,
          color,
          description: description.trim(),
          status,
        },
      });
      navigate("/finance/transaction-categories", {
        state: { notice: `Category "${name.trim()}" created.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create category.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Add Transaction Category</h1>
          <p>Organize income and expenses into color-coded categories for budgeting and analytics.</p>
        </div>
        <Link to="/finance/transaction-categories" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back to Categories
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="tc-name">Category Name *</label>
            <input
              id="tc-name"
              type="text"
              maxLength={60}
              placeholder="e.g. Cloud Infrastructure"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="tc-type">Transaction Type *</label>
            <select
              id="tc-type"
              value={transactionType}
              onChange={e => setTransactionType(e.target.value as "income" | "expense")}
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="tc-color">Badge Color</label>
            <input
              id="tc-color"
              type="color"
              value={color}
              onChange={e => setColor(e.target.value)}
            />
          </div>
          <div className="at-field">
            <label htmlFor="tc-status">Status</label>
            <select
              id="tc-status"
              value={status}
              onChange={e => setStatus(e.target.value as "Active" | "Inactive")}
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="tc-desc">Description (optional)</label>
          <textarea
            id="tc-desc"
            rows={3}
            maxLength={2000}
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="Describe what belongs in this category..."
          />
        </div>

        <div className="fin-form-actions">
          <Link to="/finance/transaction-categories" className="dash-button dash-button-outline">
            Cancel
          </Link>
          <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
            {saving ? "Saving..." : "Save Category"}
          </button>
        </div>
      </form>
    </section>
  );
}

