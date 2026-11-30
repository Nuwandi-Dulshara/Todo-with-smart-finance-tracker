import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  financeRequest,
  todayIso,
  type FinanceAccountItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function CreateAccountTransfer() {
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState<FinanceAccountItem[]>([]);
  const [fromAccountId, setFromAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [exchangeRate, setExchangeRate] = useState("");
  const [feeAmount, setFeeAmount] = useState("0");
  const [transferDate, setTransferDate] = useState(todayIso());
  const [referenceNumber, setReferenceNumber] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<FinanceAccountItem[]>("/accounts", { signal: ctrl.signal })
      .then(list => {
        const active = list.filter(a => a.status === "Active");
        setAccounts(active);
        if (active[0]) setFromAccountId(String(active[0].id));
        if (active[1]) setToAccountId(String(active[1].id));
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  const fromAcc = accounts.find(a => String(a.id) === fromAccountId);
  const toAcc = accounts.find(a => String(a.id) === toAccountId);
  const crossCurrency = Boolean(
    fromAcc && toAcc && fromAcc.currencyCode !== toAcc.currencyCode,
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!fromAccountId || !toAccountId || fromAccountId === toAccountId) {
      setError("Choose two distinct active accounts.");
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Transfer amount must be greater than zero.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await financeRequest("/transfers", {
        method: "POST",
        body: {
          fromAccountId: Number(fromAccountId),
          toAccountId: Number(toAccountId),
          amount: amt,
          exchangeRate:
            crossCurrency && exchangeRate.trim() ? Number(exchangeRate) : null,
          feeAmount: Number(feeAmount || 0),
          transferDate,
          referenceNumber: referenceNumber.trim(),
          description: description.trim(),
        },
      });
      navigate("/finance/accounts-payment-methods?tab=transfers", {
        state: { notice: "Account transfer completed and balances updated." },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to record transfer.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Transfer Between Accounts</h1>
          <p>Move funds between accounts without inflating your realized income or expense totals.</p>
        </div>
        <Link
          to="/finance/accounts-payment-methods?tab=transfers"
          className="dash-button dash-button-outline"
        >
          <ArrowLeft size={16} /> Back to Transfers
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="tr-from">From Account *</label>
            <select
              id="tr-from"
              value={fromAccountId}
              onChange={e => setFromAccountId(e.target.value)}
              required
            >
              <option value="">Select source account...</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currencySymbol}{a.currentBalance.toFixed(2)} {a.currencyCode})
                </option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="tr-to">To Account *</label>
            <select
              id="tr-to"
              value={toAccountId}
              onChange={e => setToAccountId(e.target.value)}
              required
            >
              <option value="">Select destination account...</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currencySymbol}{a.currentBalance.toFixed(2)} {a.currencyCode})
                </option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="tr-amt">
              Transfer Amount ({fromAcc?.currencyCode ?? "USD"}) *
            </label>
            <input
              id="tr-amt"
              type="number"
              step="0.01"
              min="0.01"
              placeholder="0.00"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="tr-fee">
              Transfer Fee ({fromAcc?.currencyCode ?? "USD"}, optional)
            </label>
            <input
              id="tr-fee"
              type="number"
              step="0.01"
              min="0"
              value={feeAmount}
              onChange={e => setFeeAmount(e.target.value)}
            />
          </div>
          {crossCurrency && (
            <div className="at-field">
              <label htmlFor="tr-rate">
                Custom Rate (1 {fromAcc?.currencyCode} → {toAcc?.currencyCode}, optional)
              </label>
              <input
                id="tr-rate"
                type="number"
                step="0.00000001"
                min="0.00000001"
                placeholder="Auto-calculated from Currency Management if blank"
                value={exchangeRate}
                onChange={e => setExchangeRate(e.target.value)}
              />
            </div>
          )}
          <div className="at-field">
            <label htmlFor="tr-date">Transfer Date *</label>
            <input
              id="tr-date"
              type="date"
              value={transferDate}
              onChange={e => setTransferDate(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="tr-ref">Reference Number (optional)</label>
            <input
              id="tr-ref"
              type="text"
              maxLength={100}
              value={referenceNumber}
              onChange={e => setReferenceNumber(e.target.value)}
            />
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="tr-desc">Notes / Description (optional)</label>
          <textarea
            id="tr-desc"
            rows={2}
            maxLength={2000}
            value={description}
            onChange={e => setDescription(e.target.value)}
          />
        </div>

        <div className="fin-form-actions">
          <Link
            to="/finance/accounts-payment-methods?tab=transfers"
            className="dash-button dash-button-outline"
          >
            Cancel
          </Link>
          <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
            {saving ? "Transferring..." : "Complete Transfer"}
          </button>
        </div>
      </form>
    </section>
  );
}

