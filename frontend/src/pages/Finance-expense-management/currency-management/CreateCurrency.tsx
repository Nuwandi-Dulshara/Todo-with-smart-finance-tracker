import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { financeRequest, type CurrencyItem } from "../../../lib/financeApi";
import "../Finance.css";

const PRESET_CURRENCIES = [
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "GBP", name: "British Pound", symbol: "£" },
  { code: "JPY", name: "Japanese Yen", symbol: "¥" },
  { code: "CAD", name: "Canadian Dollar", symbol: "CA$" },
  { code: "AUD", name: "Australian Dollar", symbol: "A$" },
  { code: "INR", name: "Indian Rupee", symbol: "₹" },
  { code: "LKR", name: "Sri Lankan Rupee", symbol: "Rs" },
  { code: "SGD", name: "Singapore Dollar", symbol: "S$" },
];

export default function CreateCurrency() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [exchangeRate, setExchangeRate] = useState("1.000000");
  const [decimalPrecision, setDecimalPrecision] = useState("2");
  const [isDefault, setIsDefault] = useState(false);
  const [status, setStatus] = useState<"Active" | "Inactive">("Active");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function applyPreset(presetCode: string) {
    const found = PRESET_CURRENCIES.find(p => p.code === presetCode);
    if (!found) return;
    setCode(found.code);
    setName(found.name);
    setSymbol(found.symbol);
    setDecimalPrecision(found.code === "JPY" ? "0" : "2");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const rateNum = Number(exchangeRate);
    if (!code.trim() || !name.trim() || !symbol.trim()) {
      setError("Currency code, name, and symbol are required.");
      return;
    }
    if (!isDefault && (!Number.isFinite(rateNum) || rateNum <= 0)) {
      setError("Exchange rate must be greater than zero.");
      return;
    }
    setSaving(true);
    try {
      await financeRequest<CurrencyItem>("/currencies", {
        method: "POST",
        body: {
          code: code.trim().toUpperCase(),
          name: name.trim(),
          symbol: symbol.trim(),
          exchangeRate: isDefault ? 1 : rateNum,
          decimalPrecision: Number(decimalPrecision),
          isDefault,
          status: isDefault ? "Active" : status,
        },
      });
      navigate("/finance/currency-management", {
        state: { notice: `Currency ${code.trim().toUpperCase()} added.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add currency.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Add Currency</h1>
          <p>Configure a new currency, symbol, precision, and exchange rate for multi-currency tracking.</p>
        </div>
        <Link to="/finance/currency-management" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back to Currencies
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
        <div className="at-field" style={{ marginBottom: "18px" }}>
          <label htmlFor="curr-preset">Quick Fill Preset (optional)</label>
          <select
            id="curr-preset"
            defaultValue=""
            onChange={e => applyPreset(e.target.value)}
          >
            <option value="">Select a common ISO currency...</option>
            {PRESET_CURRENCIES.map(p => (
              <option key={p.code} value={p.code}>
                {p.code} — {p.name} ({p.symbol})
              </option>
            ))}
          </select>
        </div>

        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="curr-code">Currency Code *</label>
            <input
              id="curr-code"
              type="text"
              maxLength={10}
              placeholder="e.g. EUR"
              value={code}
              onChange={e => setCode(e.target.value.toUpperCase())}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="curr-name">Currency Name *</label>
            <input
              id="curr-name"
              type="text"
              maxLength={80}
              placeholder="e.g. Euro"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="curr-symbol">Symbol *</label>
            <input
              id="curr-symbol"
              type="text"
              maxLength={10}
              placeholder="e.g. €"
              value={symbol}
              onChange={e => setSymbol(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="curr-rate">Exchange Rate (1 Unit in Default Currency) *</label>
            <input
              id="curr-rate"
              type="number"
              step="0.00000001"
              min="0.00000001"
              value={isDefault ? "1.000000" : exchangeRate}
              onChange={e => setExchangeRate(e.target.value)}
              disabled={isDefault}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="curr-prec">Decimal Precision</label>
            <select
              id="curr-prec"
              value={decimalPrecision}
              onChange={e => setDecimalPrecision(e.target.value)}
            >
              {[0, 2, 3, 4, 6].map(n => (
                <option key={n} value={n}>{n} decimals</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="curr-status">Status</label>
            <select
              id="curr-status"
              value={isDefault ? "Active" : status}
              onChange={e => setStatus(e.target.value as "Active" | "Inactive")}
              disabled={isDefault}
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        <label style={{ display: "inline-flex", alignItems: "center", gap: "10px", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={isDefault}
            onChange={e => setIsDefault(e.target.checked)}
          />
          <span>Set as Default Workspace Currency (rate fixed at 1.000000)</span>
        </label>

        <div className="fin-form-actions">
          <Link to="/finance/currency-management" className="dash-button dash-button-outline">
            Cancel
          </Link>
          <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
            {saving ? "Saving..." : "Save Currency"}
          </button>
        </div>
      </form>
    </section>
  );
}

