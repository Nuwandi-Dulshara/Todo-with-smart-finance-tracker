import { useState, type FormEvent } from "react";
import { financeRequest, type FinanceBillItem } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  bill?: FinanceBillItem | null;
  onClose?: () => void;
  onRescheduled?: () => void;
};

export default function RescheduleBillModal({ bill, onClose, onRescheduled }: Props) {
  const [dueDate, setDueDate] = useState(bill?.dueDate ?? "");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!bill) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!bill) return;
    setSaving(true);
    setError("");
    try {
      await financeRequest(`/bills/${bill.id}/reschedule`, {
        method: "POST",
        body: { dueDate, reason: reason.trim() },
      });
      onRescheduled?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reschedule bill.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fin-modal-backdrop" role="dialog" aria-modal="true">
      <form className="dash-panel fin-modal-card" onSubmit={handleSubmit}>
        <div className="fin-modal-header">
          <h2>Reschedule Bill — {bill.name}</h2>
        </div>

        {error && <div className="at-alert-error">{error}</div>}

        <div className="at-field" style={{ marginBottom: "14px" }}>
          <label htmlFor="rs-due">New Due Date *</label>
          <input
            id="rs-due"
            type="date"
            value={dueDate}
            onChange={e => setDueDate(e.target.value)}
            required
          />
        </div>
        <div className="at-field">
          <label htmlFor="rs-reason">Reason (optional)</label>
          <input
            id="rs-reason"
            type="text"
            maxLength={500}
            value={reason}
            onChange={e => setReason(e.target.value)}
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
            {saving ? "Saving..." : "Reschedule"}
          </button>
        </div>
      </form>
    </div>
  );
}

