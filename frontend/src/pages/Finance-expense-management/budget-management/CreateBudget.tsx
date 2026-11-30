import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  financeRequest,
  todayIso,
  type FinanceBootstrap,
} from "../../../lib/financeApi";
import "../Finance.css";

function defaultMonthRange(): { start: string; end: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  const mm = String(m + 1).padStart(2, "0");
  return {
    start: `${y}-${mm}-01`,
    end: `${y}-${mm}-${String(last).padStart(2, "0")}`,
  };
}

export default function CreateBudget() {
  const navigate = useNavigate();
  const range = defaultMonthRange();
  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [periodType, setPeriodType] = useState("Monthly");
  const [startDate, setStartDate] = useState(range.start || todayIso());
  const [endDate, setEndDate] = useState(range.end || todayIso());
  const [alertThreshold, setAlertThreshold] = useState("80");
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [autoRenew, setAutoRenew] = useState(false);
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal })
      .then(b => {
        setBoot(b);
        setCurrencyCode(b.defaultCurrency.code);
        const firstExp = b.categories.find(
          c => c.transactionType === "expense" && c.status === "Active",
        );
        if (firstExp) setCategoryId(String(firstExp.id));
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  const expenseCategories = (boot?.categories ?? []).filter(
    c => c.transactionType === "expense" && c.status === "Active",
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (endDate < startDate) {
      setError("End date cannot be earlier than start date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await financeRequest("/budgets", {
        method: "POST",
        body: {
          name: name.trim(),
          categoryId: Number(categoryId),
          accountId: accountId ? Number(accountId) : null,
          amount: Number(amount),
          currencyCode,
          periodType,
          startDate,
          endDate,
          alertThreshold: Number(alertThreshold),
          notificationsEnabled,
          autoRenew,
          description: description.trim(),
        },
      });
      navigate("/finance/budget-management", {
        state: { notice: `Budget "${name.trim()}" created.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create budget.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Create Budget</h1>
          <p>Set spending limits with threshold alerts and automatic period renewal.</p>
        </div>
        <Link to="/finance/budget-management" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back to Budgets
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="bg-name">Budget Name *</label>
            <input
              id="bg-name"
              type="text"
              maxLength={120}
              placeholder="e.g. Monthly Groceries Limit"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="bg-cat">Expense Category *</label>
            <select
              id="bg-cat"
              value={categoryId}
              onChange={e => setCategoryId(e.target.value)}
              required
            >
              <option value="">Select category...</option>
              {expenseCategories.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bg-acc">Account Scope</label>
            <select
              id="bg-acc"
              value={accountId}
              onChange={e => setAccountId(e.target.value)}
            >
              <option value="">All Accounts</option>
              {(boot?.accounts ?? []).map(a => (
                <option key={a.id} value={a.id}>{a.name} ({a.currencyCode})</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bg-amt">Budget Limit *</label>
            <input
              id="bg-amt"
              type="number"
              step="0.01"
              min="0.01"
              placeholder="500.00"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="bg-curr">Currency *</label>
            <select
              id="bg-curr"
              value={currencyCode}
              onChange={e => setCurrencyCode(e.target.value)}
            >
              {(boot?.currencies ?? []).map(c => (
                <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bg-period">Period Type</label>
            <select
              id="bg-period"
              value={periodType}
              onChange={e => setPeriodType(e.target.value)}
            >
              {["Weekly", "Monthly", "Quarterly", "Yearly", "Custom"].map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bg-start">Start Date *</label>
            <input
              id="bg-start"
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="bg-end">End Date *</label>
            <input
              id="bg-end"
              type="date"
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="bg-thresh">Alert Threshold (%)</label>
            <input
              id="bg-thresh"
              type="number"
              min="1"
              max="100"
              value={alertThreshold}
              onChange={e => setAlertThreshold(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="at-field" style={{ marginBottom: "14px" }}>
          <label htmlFor="bg-desc">Description (optional)</label>
          <textarea
            id="bg-desc"
            rows={2}
            maxLength={2000}
            value={description}
            onChange={e => setDescription(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", gap: "24px", flexWrap: "wrap" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={notificationsEnabled}
              onChange={e => setNotificationsEnabled(e.target.checked)}
            />
            <span>Enable Threshold & Overrun Alerts</span>
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={autoRenew}
              onChange={e => setAutoRenew(e.target.checked)}
            />
            <span>Auto-Renew for Next Period</span>
          </label>
        </div>

        <div className="fin-form-actions">
          <Link to="/finance/budget-management" className="dash-button dash-button-outline">
            Cancel
          </Link>
          <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
            {saving ? "Saving..." : "Save Budget"}
          </button>
        </div>
      </form>
    </section>
  );
}

