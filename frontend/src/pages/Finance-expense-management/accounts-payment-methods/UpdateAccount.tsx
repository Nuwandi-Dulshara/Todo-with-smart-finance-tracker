import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  ACCOUNT_TYPES,
  financeRequest,
  parsePositiveRecordId,
  type CurrencyItem,
  type FinanceAccountItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function UpdateAccount() {
  const { accountId } = useParams();
  const id = parsePositiveRecordId(accountId);
  const navigate = useNavigate();

  const [item, setItem] = useState<FinanceAccountItem | null>(null);
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([]);
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState("Bank Account");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [institution, setInstitution] = useState("");
  const [accountNumberMasked, setAccountNumberMasked] = useState("");
  const [color, setColor] = useState("#3b82f6");
  const [isDefault, setIsDefault] = useState(false);
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<FinanceAccountItem>(`/accounts/${id}`, { signal: ctrl.signal }),
      financeRequest<CurrencyItem[]>("/currencies", { signal: ctrl.signal }),
    ])
      .then(([acc, currs]) => {
        setItem(acc);
        setCurrencies(currs);
        setName(acc.name);
        setAccountType(acc.accountType);
        setCurrencyCode(acc.currencyCode);
        setOpeningBalance(String(acc.openingBalance));
        setInstitution(acc.institution);
        setAccountNumberMasked(acc.accountNumberMasked);
        setColor(acc.color || "#3b82f6");
        setIsDefault(acc.isDefault);
        setStatus(acc.status);
        setDescription(acc.description);
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load account.");
        }
      });
    return () => ctrl.abort();
  }, [id]);

  if (!id) {
    return (
      <section className="finance-section">
        <div className="at-alert-error">Invalid account ID.</div>
      </section>
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await financeRequest(`/accounts/${id}`, {
        method: "PATCH",
        body: {
          name: name.trim(),
          accountType,
          currencyCode,
          openingBalance: Number(openingBalance),
          institution: institution.trim(),
          accountNumberMasked: accountNumberMasked.trim(),
          color,
          isDefault,
          status,
          description: description.trim(),
        },
      });
      navigate("/finance/accounts-payment-methods", {
        state: { notice: `Account "${name.trim()}" updated.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update account.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Update Account</h1>
          <p>Update account metadata, opening balance, or active status.</p>
        </div>
        <Link to="/finance/accounts-payment-methods" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back to Accounts
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!item && !error ? (
        <div className="dash-panel at-load-state"><p>Loading account...</p></div>
      ) : item ? (
        <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
          <div className="fin-form-grid">
            <div className="at-field">
              <label htmlFor="ua-name">Account Name *</label>
              <input
                id="ua-name"
                type="text"
                maxLength={80}
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ua-type">Account Type</label>
              <select id="ua-type" value={accountType} onChange={e => setAccountType(e.target.value)}>
                {ACCOUNT_TYPES.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="ua-curr">Currency</label>
              <select
                id="ua-curr"
                value={currencyCode}
                onChange={e => setCurrencyCode(e.target.value)}
                disabled={item.transactionCount > 0}
              >
                {currencies.map(c => (
                  <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="ua-open">Opening Balance</label>
              <input
                id="ua-open"
                type="number"
                step="0.01"
                value={openingBalance}
                onChange={e => setOpeningBalance(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ua-inst">Institution</label>
              <input
                id="ua-inst"
                type="text"
                maxLength={120}
                value={institution}
                onChange={e => setInstitution(e.target.value)}
              />
            </div>
            <div className="at-field">
              <label htmlFor="ua-mask">Reference / Last 4</label>
              <input
                id="ua-mask"
                type="text"
                maxLength={30}
                value={accountNumberMasked}
                onChange={e => setAccountNumberMasked(e.target.value)}
              />
            </div>
            <div className="at-field">
              <label htmlFor="ua-color">Accent Color</label>
              <input
                id="ua-color"
                type="color"
                value={color}
                onChange={e => setColor(e.target.value)}
              />
            </div>
            <div className="at-field">
              <label htmlFor="ua-status">Status</label>
              <select
                id="ua-status"
                value={status}
                onChange={e => setStatus(e.target.value as "Active" | "Inactive")}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="at-field" style={{ marginBottom: "14px" }}>
            <label htmlFor="ua-desc">Description</label>
            <textarea
              id="ua-desc"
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
            <span>Default Account</span>
          </label>

          <div className="fin-form-actions">
            <Link to="/finance/accounts-payment-methods" className="dash-button dash-button-outline">
              Cancel
            </Link>
            <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
              {saving ? "Updating..." : "Update Account"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

