import { useState, type FormEvent } from "react";
import {
  financeRequest,
  formatMoney,
  todayIso,
  type FinanceAccountItem,
  type FinanceBillItem,
  type PaymentMethodItem,
} from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  bill?: FinanceBillItem | null;
  accounts?: FinanceAccountItem[];
  paymentMethods?: PaymentMethodItem[];
  onClose?: () => void;
  onPaid?: () => void;
};

export default function BillPaymentModal({
  bill,
  accounts = [],
  paymentMethods = [],
  onClose,
  onPaid,
}: Props) {
  const activeAccounts = accounts.filter(a => a.status === "Active");
  const [amount, setAmount] = useState(
    bill ? String(bill.remainingBalance) : "",
  );
  const [accountId, setAccountId] = useState(
    String(bill?.expectedAccountId ?? activeAccounts[0]?.id ?? ""),
  );
  const [paymentMethodId, setPaymentMethodId] = useState(
    bill?.paymentMethodId ? String(bill.paymentMethodId) : "",
  );
  const [paymentDate, setPaymentDate] = useState(todayIso());
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!bill) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!bill) return;
    setSaving(true);
    setError("");
    try {
      await financeRequest(`/bills/${bill.id}/pay`, {
        method: "POST",
        body: {
          amount: Number(amount),
          accountId: Number(accountId),
          paymentMethodId: paymentMethodId ? Number(paymentMethodId) : null,
          paymentDate,
          referenceNumber: referenceNumber.trim(),
          notes: notes.trim(),
        },
      });
      onPaid?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fin-modal-backdrop" role="dialog" aria-modal="true">
      <form className="dash-panel fin-modal-card" onSubmit={handleSubmit}>
        <div className="fin-modal-header">
          <h2>Pay Bill — {bill.name}</h2>
        </div>
        <p style={{ margin: "0 0 14px", fontSize: "13.5px", color: "var(--text-secondary)" }}>
          Remaining due:{" "}
          <strong>
            {formatMoney(bill.remainingBalance, bill.currencySymbol)} {bill.currencyCode}
          </strong>{" "}
          (records a linked Completed Expense and updates your account balance).
        </p>

        {error && <div className="at-alert-error">{error}</div>}

        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="bp-amt">Payment Amount ({bill.currencyCode}) *</label>
            <input
              id="bp-amt"
              type="number"
              step="0.01"
              min="0.01"
              max={bill.remainingBalance}
              value={amount}
              onChange={e => setAmount(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="bp-acc">Pay From Account *</label>
            <select
              id="bp-acc"
              value={accountId}
              onChange={e => setAccountId(e.target.value)}
              required
            >
              {activeAccounts.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currencySymbol}{a.currentBalance.toFixed(2)} {a.currencyCode})
                </option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bp-pm">Payment Method</label>
            <select
              id="bp-pm"
              value={paymentMethodId}
              onChange={e => setPaymentMethodId(e.target.value)}
            >
              <option value="">Unspecified</option>
              {paymentMethods
                .filter(p => p.status === "Active")
                .map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bp-date">Payment Date *</label>
            <input
              id="bp-date"
              type="date"
              value={paymentDate}
              onChange={e => setPaymentDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="at-field" style={{ marginBottom: "12px" }}>
          <label htmlFor="bp-ref">Reference / Confirmation #</label>
          <input
            id="bp-ref"
            type="text"
            maxLength={100}
            value={referenceNumber}
            onChange={e => setReferenceNumber(e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="bp-notes">Notes</label>
          <input
            id="bp-notes"
            type="text"
            maxLength={2000}
            value={notes}
            onChange={e => setNotes(e.target.value)}
          />
        </div>

        <div className="fin-form-actions">
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
            {saving ? "Recording..." : "Confirm Payment"}
          </button>
        </div>
      </form>
    </div>
  );
}

