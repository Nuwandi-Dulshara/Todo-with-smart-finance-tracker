import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  ACCOUNT_TYPES,
  financeRequest,
  type CurrencyItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function CreateAccount() {
  const navigate = useNavigate();
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([]);
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<string>("Bank Account");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [openingBalance, setOpeningBalance] = useState("0.00");
  const [institution, setInstitution] = useState("");
  const [accountNumberMasked, setAccountNumberMasked] = useState("");
  const [color, setColor] = useState("#3b82f6");
  const [isDefault, setIsDefault] = useState(false);
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<CurrencyItem[]>("/currencies", { signal: ctrl.signal })
      .then(list => {
        setCurrencies(list);
        const def = list.find(c => c.isDefault);
        if (def) setCurrencyCode(def.code);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await financeRequest("/accounts", {
        method: "POST",
        body: {
          name: name.trim(),
          accountType,
          currencyCode,
          openingBalance: Number(openingBalance || 0),
          institution: institution.trim(),
          accountNumberMasked: accountNumberMasked.trim(),
          color,
          isDefault,
          status,
          description: description.trim(),
        },
      });
      navigate("/finance/accounts-payment-methods", {
        state: { notice: `Account "${name.trim()}" created.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create account.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Create Financial Account</h1>
          <p>Add a bank account, wallet, credit card, or cash vault. Never enter banking passwords or PINs.</p>
        </div>
        <Link to="/finance/accounts-payment-methods" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back to Accounts
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="fa-name">Account Name *</label>
            <input
              id="fa-name"
              type="text"
              maxLength={80}
              placeholder="e.g. Primary Checking"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="fa-type">Account Type *</label>
            <select id="fa-type" value={accountType} onChange={e => setAccountType(e.target.value)}>
              {ACCOUNT_TYPES.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="fa-curr">Currency *</label>
            <select id="fa-curr" value={currencyCode} onChange={e => setCurrencyCode(e.target.value)}>
              {currencies.map(c => (
                <option key={c.code} value={c.code}>{c.code} — {c.name} ({c.symbol})</option>
              ))}
              {currencies.length === 0 && <option value="USD">USD ($)</option>}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="fa-open">Opening Balance *</label>
            <input
              id="fa-open"
              type="number"
              step="0.01"
              value={openingBalance}
              onChange={e => setOpeningBalance(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="fa-inst">Bank / Institution (optional)</label>
            <input
              id="fa-inst"
              type="text"
              maxLength={120}
              placeholder="e.g. Chase, PayPal"
              value={institution}
              onChange={e => setInstitution(e.target.value)}
            />
          </div>
          <div className="at-field">
            <label htmlFor="fa-mask">Last 4 Digits Reference (optional)</label>
            <input
              id="fa-mask"
              type="text"
              maxLength={30}
              placeholder="e.g. **** 4821"
              value={accountNumberMasked}
              onChange={e => setAccountNumberMasked(e.target.value)}
            />
          </div>
          <div className="at-field">
            <label htmlFor="fa-color">Accent Color</label>
            <input
              id="fa-color"
              type="color"
              value={color}
              onChange={e => setColor(e.target.value)}
            />
          </div>
          <div className="at-field">
            <label htmlFor="fa-status">Status</label>
            <select
              id="fa-status"
              value={status}
              onChange={e => setStatus(e.target.value as "Active" | "Inactive")}
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        <div className="at-field" style={{ marginBottom: "14px" }}>
          <label htmlFor="fa-desc">Description (optional)</label>
          <textarea
            id="fa-desc"
            rows={3}
            maxLength={2000}
            value={description}
            onChange={e => setDescription(e.target.value)}
          />
        </div>

        <label style={{ display: "inline-flex", alignItems: "center", gap: "10px", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={isDefault}
            onChange={e => setIsDefault(e.target.checked)}
          />
          <span>Set as Default Account for quick transactions</span>
        </label>

        <div className="fin-form-actions">
          <Link to="/finance/accounts-payment-methods" className="dash-button dash-button-outline">
            Cancel
          </Link>
          <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
            {saving ? "Saving..." : "Save Account"}
          </button>
        </div>
      </form>
    </section>
  );
}

