import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  financeRequest,
  parsePositiveRecordId,
  type FinanceBootstrap,
  type FinanceBudgetItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function UpdateBudget() {
  const { budgetId } = useParams();
  const id = parsePositiveRecordId(budgetId);
  const navigate = useNavigate();

  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [periodType, setPeriodType] = useState("Monthly");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [alertThreshold, setAlertThreshold] = useState("80");
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [autoRenew, setAutoRenew] = useState(false);
  const [status, setStatus] = useState<"Active" | "Expired" | "Archived">("Active");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal }),
      financeRequest<FinanceBudgetItem>(`/budgets/${id}`, { signal: ctrl.signal }),
    ])
      .then(([b, item]) => {
        setBoot(b);
        setName(item.name);
        setCategoryId(String(item.categoryId));
        setAccountId(item.accountId ? String(item.accountId) : "");
        setAmount(String(item.amount));
        setCurrencyCode(item.currencyCode);
        setPeriodType(item.periodType);
        setStartDate(item.startDate);
        setEndDate(item.endDate);
        setAlertThreshold(String(item.alertThreshold));
        setNotificationsEnabled(item.notificationsEnabled);
        setAutoRenew(item.autoRenew);
        setStatus(item.status);
        setDescription(item.description);
        setLoaded(true);
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load budget.");
        }
      });
    return () => ctrl.abort();
  }, [id]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    if (endDate < startDate) {
      setError("End date cannot be earlier than start date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await financeRequest(`/budgets/${id}`, {
        method: "PATCH",
        body: {
          name: name.trim(),
          categoryId: Number(categoryId),
          accountId: accountId ? Number(accountId) : null,
          clearAccount: !accountId,
          amount: Number(amount),
          currencyCode,
          periodType,
          startDate,
          endDate,
          alertThreshold: Number(alertThreshold),
          notificationsEnabled,
          autoRenew,
          status,
          description: description.trim(),
        },
      });
      navigate("/finance/budget-management", {
        state: { notice: `Budget "${name.trim()}" updated.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update budget.");
    } finally {
      setSaving(false);
    }
  }

  const expenseCategories = (boot?.categories ?? []).filter(
    c => c.transactionType === "expense" && (c.status === "Active" || String(c.id) === categoryId),
  );

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Update Budget</h1>
          <p>Modify spending limit, period dates, threshold percentage, or status.</p>
        </div>
        <Link to="/finance/budget-management" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back to Budgets
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!loaded && !error ? (
        <div className="dash-panel at-load-state"><p>Loading budget...</p></div>
      ) : loaded ? (
        <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
          <div className="fin-form-grid">
            <div className="at-field">
              <label htmlFor="ubg-name">Budget Name *</label>
              <input
                id="ubg-name"
                type="text"
                maxLength={120}
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ubg-cat">Expense Category *</label>
              <select
                id="ubg-cat"
                value={categoryId}
                onChange={e => setCategoryId(e.target.value)}
                required
              >
                {expenseCategories.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="ubg-acc">Account Scope</label>
              <select
                id="ubg-acc"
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
              <label htmlFor="ubg-amt">Budget Limit *</label>
              <input
                id="ubg-amt"
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ubg-curr">Currency</label>
              <select
                id="ubg-curr"
                value={currencyCode}
                onChange={e => setCurrencyCode(e.target.value)}
              >
                {(boot?.currencies ?? []).map(c => (
                  <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="ubg-period">Period Type</label>
              <select
                id="ubg-period"
                value={periodType}
                onChange={e => setPeriodType(e.target.value)}
              >
                {["Weekly", "Monthly", "Quarterly", "Yearly", "Custom"].map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="ubg-start">Start Date *</label>
              <input
                id="ubg-start"
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ubg-end">End Date *</label>
              <input
                id="ubg-end"
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ubg-thresh">Alert Threshold (%)</label>
              <input
                id="ubg-thresh"
                type="number"
                min="1"
                max="100"
                value={alertThreshold}
                onChange={e => setAlertThreshold(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ubg-status">Status</label>
              <select
                id="ubg-status"
                value={status}
                onChange={e =>
                  setStatus(e.target.value as "Active" | "Expired" | "Archived")
                }
              >
                <option value="Active">Active</option>
                <option value="Expired">Expired</option>
                <option value="Archived">Archived</option>
              </select>
            </div>
          </div>

          <div className="at-field" style={{ marginBottom: "14px" }}>
            <label htmlFor="ubg-desc">Description</label>
            <textarea
              id="ubg-desc"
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
              <span>Enable Alerts</span>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={autoRenew}
                onChange={e => setAutoRenew(e.target.checked)}
              />
              <span>Auto-Renew</span>
            </label>
          </div>

          <div className="fin-form-actions">
            <Link to="/finance/budget-management" className="dash-button dash-button-outline">
              Cancel
            </Link>
            <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
              {saving ? "Updating..." : "Update Budget"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

