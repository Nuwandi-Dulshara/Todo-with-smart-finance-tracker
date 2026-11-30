import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  PAYMENT_METHOD_TYPES,
  financeRequest,
  type FinanceAccountItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function CreatePaymentMethod() {
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState<FinanceAccountItem[]>([]);
  const [name, setName] = useState("");
  const [methodType, setMethodType] = useState<string>("Debit Card");
  const [linkedAccountId, setLinkedAccountId] = useState("");
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<FinanceAccountItem[]>("/accounts", { signal: ctrl.signal })
      .then(setAccounts)
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await financeRequest("/payment-methods", {
        method: "POST",
        body: {
          name: name.trim(),
          methodType,
          linkedAccountId: linkedAccountId ? Number(linkedAccountId) : null,
          status,
          description: description.trim(),
        },
      });
      navigate("/finance/accounts-payment-methods?tab=methods", {
        state: { notice: `Payment method "${name.trim()}" created.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create payment method.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Add Payment Method</h1>
          <p>Register cards, transfers, or digital payment instruments linked to your accounts.</p>
        </div>
        <Link
          to="/finance/accounts-payment-methods?tab=methods"
          className="dash-button dash-button-outline"
        >
          <ArrowLeft size={16} /> Back
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="pm-name">Method Name *</label>
            <input
              id="pm-name"
              type="text"
              maxLength={80}
              placeholder="e.g. Corporate Visa *9021"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="pm-type">Method Type *</label>
            <select id="pm-type" value={methodType} onChange={e => setMethodType(e.target.value)}>
              {PAYMENT_METHOD_TYPES.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="pm-acc">Linked Account (optional)</label>
            <select
              id="pm-acc"
              value={linkedAccountId}
              onChange={e => setLinkedAccountId(e.target.value)}
            >
              <option value="">None</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currencyCode})
                </option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="pm-status">Status</label>
            <select
              id="pm-status"
              value={status}
              onChange={e => setStatus(e.target.value as "Active" | "Inactive")}
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="pm-desc">Description (optional)</label>
          <textarea
            id="pm-desc"
            rows={3}
            maxLength={2000}
            value={description}
            onChange={e => setDescription(e.target.value)}
          />
        </div>

        <div className="fin-form-actions">
          <Link
            to="/finance/accounts-payment-methods?tab=methods"
            className="dash-button dash-button-outline"
          >
            Cancel
          </Link>
          <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
            {saving ? "Saving..." : "Save Payment Method"}
          </button>
        </div>
      </form>
    </section>
  );
}

