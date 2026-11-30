import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  financeRequest,
  parsePositiveRecordId,
  type CurrencyItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function UpdateCurrency() {
  const { currencyId } = useParams();
  const id = parsePositiveRecordId(currencyId);
  const navigate = useNavigate();

  const [item, setItem] = useState<CurrencyItem | null>(null);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [decimalPrecision, setDecimalPrecision] = useState("2");
  const [isDefault, setIsDefault] = useState(false);
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    financeRequest<CurrencyItem>(`/currencies/${id}`, { signal: ctrl.signal })
      .then(data => {
        setItem(data);
        setName(data.name);
        setSymbol(data.symbol);
        setExchangeRate(String(data.exchangeRate));
        setDecimalPrecision(String(data.decimalPrecision));
        setIsDefault(data.isDefault);
        setStatus(data.status);
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load currency.");
        }
      });
    return () => ctrl.abort();
  }, [id]);

  if (!id) {
    return (
      <section className="finance-section">
        <div className="at-alert-error">Invalid currency ID.</div>
        <Link to="/finance/currency-management" className="dash-button dash-button-outline">
          Back to Currencies
        </Link>
      </section>
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const rateNum = Number(exchangeRate);
    if (!isDefault && (!Number.isFinite(rateNum) || rateNum <= 0)) {
      setError("Exchange rate must be greater than zero.");
      return;
    }
    setSaving(true);
    try {
      await financeRequest<CurrencyItem>(`/currencies/${id}`, {
        method: "PATCH",
        body: {
          name: name.trim(),
          symbol: symbol.trim(),
          exchangeRate: isDefault ? 1 : rateNum,
          decimalPrecision: Number(decimalPrecision),
          isDefault,
          status: isDefault ? "Active" : status,
        },
      });
      navigate("/finance/currency-management", {
        state: { notice: `Currency ${item?.code ?? ""} updated.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update currency.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Update Currency {item ? `(${item.code})` : ""}</h1>
          <p>Update exchange rates, display symbol, precision, or default reporting status.</p>
        </div>
        <Link to="/finance/currency-management" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back to Currencies
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!item && !error ? (
        <div className="dash-panel at-load-state"><p>Loading currency...</p></div>
      ) : item ? (
        <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
          <div className="fin-form-grid">
            <div className="at-field">
              <label>Currency Code</label>
              <input type="text" value={item.code} disabled />
            </div>
            <div className="at-field">
              <label htmlFor="uc-name">Currency Name *</label>
              <input
                id="uc-name"
                type="text"
                maxLength={80}
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="uc-sym">Symbol *</label>
              <input
                id="uc-sym"
                type="text"
                maxLength={10}
                value={symbol}
                onChange={e => setSymbol(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="uc-rate">
                Exchange Rate (1 {item.code} in {item.baseCurrencyCode}) *
              </label>
              <input
                id="uc-rate"
                type="number"
                step="0.00000001"
                min="0.00000001"
                value={isDefault ? "1" : exchangeRate}
                onChange={e => setExchangeRate(e.target.value)}
                disabled={isDefault}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="uc-prec">Decimal Precision</label>
              <select
                id="uc-prec"
                value={decimalPrecision}
                onChange={e => setDecimalPrecision(e.target.value)}
              >
                {[0, 2, 3, 4, 6].map(n => (
                  <option key={n} value={n}>{n} decimals</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="uc-status">Status</label>
              <select
                id="uc-status"
                value={isDefault ? "Active" : status}
                onChange={e => setStatus(e.target.value as "Active" | "Inactive")}
                disabled={isDefault}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          {!item.isDefault && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: "10px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={isDefault}
                onChange={e => setIsDefault(e.target.checked)}
              />
              <span>Promote {item.code} to Default Workspace Currency</span>
            </label>
          )}

          <div className="fin-form-actions">
            <Link to="/finance/currency-management" className="dash-button dash-button-outline">
              Cancel
            </Link>
            <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
              {saving ? "Updating..." : "Update Currency"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

