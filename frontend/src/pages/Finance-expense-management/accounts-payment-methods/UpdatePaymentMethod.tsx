import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  PAYMENT_METHOD_TYPES,
  financeRequest,
  parsePositiveRecordId,
  type FinanceAccountItem,
  type PaymentMethodItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function UpdatePaymentMethod() {
  const { methodId } = useParams();
  const id = parsePositiveRecordId(methodId);
  const navigate = useNavigate();

  const [accounts, setAccounts] = useState<FinanceAccountItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [methodType, setMethodType] = useState("Debit Card");
  const [linkedAccountId, setLinkedAccountId] = useState("");
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<PaymentMethodItem[]>("/payment-methods", { signal: ctrl.signal }),
      financeRequest<FinanceAccountItem[]>("/accounts", { signal: ctrl.signal }),
    ])
      .then(([methods, accs]) => {
        setAccounts(accs);
        const found = methods.find(m => m.id === id);
        if (!found) {
          setError("Payment method not found.");
          return;
        }
        setName(found.name);
        setMethodType(found.methodType);
        setLinkedAccountId(found.linkedAccountId ? String(found.linkedAccountId) : "");
        setStatus(found.status);
        setDescription(found.description);
        setLoaded(true);
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load payment method.");
        }
      });
    return () => ctrl.abort();
  }, [id]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    setSaving(true);
    setError("");
    try {
      await financeRequest(`/payment-methods/${id}`, {
        method: "PATCH",
        body: {
          name: name.trim(),
          methodType,
          linkedAccountId: linkedAccountId ? Number(linkedAccountId) : null,
          clearLinkedAccount: !linkedAccountId,
          status,
          description: description.trim(),
        },
      });
      navigate("/finance/accounts-payment-methods?tab=methods", {
        state: { notice: `Payment method "${name.trim()}" updated.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update payment method.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Update Payment Method</h1>
          <p>Update linked account, type, or status.</p>
        </div>
        <Link
          to="/finance/accounts-payment-methods?tab=methods"
          className="dash-button dash-button-outline"
        >
          <ArrowLeft size={16} /> Back
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!loaded && !error ? (
        <div className="dash-panel at-load-state"><p>Loading payment method...</p></div>
      ) : loaded ? (
        <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
          <div className="fin-form-grid">
            <div className="at-field">
              <label htmlFor="upm-name">Method Name *</label>
              <input
                id="upm-name"
                type="text"
                maxLength={80}
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="upm-type">Method Type</label>
              <select
                id="upm-type"
                value={methodType}
                onChange={e => setMethodType(e.target.value)}
              >
                {PAYMENT_METHOD_TYPES.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="upm-acc">Linked Account</label>
              <select
                id="upm-acc"
                value={linkedAccountId}
                onChange={e => setLinkedAccountId(e.target.value)}
              >
                <option value="">None</option>
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>{a.name} ({a.currencyCode})</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="upm-status">Status</label>
              <select
                id="upm-status"
                value={status}
                onChange={e => setStatus(e.target.value as "Active" | "Inactive")}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="at-field">
            <label htmlFor="upm-desc">Description</label>
            <textarea
              id="upm-desc"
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
              {saving ? "Updating..." : "Update Payment Method"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

