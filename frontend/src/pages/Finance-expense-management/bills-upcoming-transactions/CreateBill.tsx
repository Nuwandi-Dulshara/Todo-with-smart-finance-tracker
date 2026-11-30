import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Paperclip, X } from "lucide-react";
import {
  financeRequest,
  todayIso,
  uploadFinanceAttachment,
  type FinanceAttachmentItem,
  type FinanceBootstrap,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function CreateBill() {
  const navigate = useNavigate();
  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [payee, setPayee] = useState("");
  const [amount, setAmount] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [expectedAccountId, setExpectedAccountId] = useState("");
  const [issueDate, setIssueDate] = useState("");
  const [dueDate, setDueDate] = useState(todayIso());
  const [priority, setPriority] = useState("Medium");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceFrequency, setRecurrenceFrequency] = useState("Monthly");
  const [reminderDaysBefore, setReminderDaysBefore] = useState("3");
  const [description, setDescription] = useState("");
  const [attachment, setAttachment] = useState<FinanceAttachmentItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal })
      .then(b => {
        setBoot(b);
        setCurrencyCode(b.defaultCurrency.code);
        const firstExp = b.categories.find(
          c => c.transactionType === "expense" && c.status === "Active",
        );
        if (firstExp) setCategoryId(String(firstExp.id));
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const att = await uploadFinanceAttachment(file);
      setAttachment(att);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (issueDate && dueDate < issueDate) {
      setError("Due date cannot be earlier than issue date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await financeRequest("/bills", {
        method: "POST",
        body: {
          name: name.trim(),
          categoryId: Number(categoryId),
          payee: payee.trim(),
          amount: Number(amount),
          currencyCode,
          expectedAccountId: expectedAccountId ? Number(expectedAccountId) : null,
          issueDate: issueDate || null,
          dueDate,
          priority,
          referenceNumber: referenceNumber.trim(),
          isRecurring,
          recurrenceFrequency: isRecurring ? recurrenceFrequency : null,
          reminderDaysBefore: Number(reminderDaysBefore || 0),
          attachmentId: attachment ? attachment.id : null,
          description: description.trim(),
        },
      });
      navigate("/finance/bills-upcoming-transactions", {
        state: { notice: `Bill "${name.trim()}" scheduled.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create bill.");
    } finally {
      setSaving(false);
    }
  }

  const expenseCats = (boot?.categories ?? []).filter(
    c => c.transactionType === "expense" && c.status === "Active",
  );

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Add Bill / Upcoming Obligation</h1>
          <p>Schedule upcoming invoices, utilities, taxes, or credit card bills with partial/full payment tracking.</p>
        </div>
        <Link
          to="/finance/bills-upcoming-transactions"
          className="dash-button dash-button-outline"
        >
          <ArrowLeft size={16} /> Back to Bills
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="bl-name">Bill Name *</label>
            <input
              id="bl-name"
              type="text"
              maxLength={120}
              placeholder="e.g. Electricity Utility Bill"
              value={name}
              onChange={e => setName(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="bl-payee">Payee / Vendor</label>
            <input
              id="bl-payee"
              type="text"
              maxLength={160}
              placeholder="e.g. ConEdison"
              value={payee}
              onChange={e => setPayee(e.target.value)}
            />
          </div>
          <div className="at-field">
            <label htmlFor="bl-cat">Category *</label>
            <select
              id="bl-cat"
              value={categoryId}
              onChange={e => setCategoryId(e.target.value)}
              required
            >
              <option value="">Select category...</option>
              {expenseCats.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bl-amt">Total Bill Amount *</label>
            <input
              id="bl-amt"
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="bl-curr">Currency</label>
            <select
              id="bl-curr"
              value={currencyCode}
              onChange={e => setCurrencyCode(e.target.value)}
            >
              {(boot?.currencies ?? []).map(c => (
                <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bl-acc">Expected Payment Account</label>
            <select
              id="bl-acc"
              value={expectedAccountId}
              onChange={e => setExpectedAccountId(e.target.value)}
            >
              <option value="">Decide at payment time</option>
              {(boot?.accounts ?? [])
                .filter(a => a.status === "Active")
                .map(a => (
                  <option key={a.id} value={a.id}>{a.name} ({a.currencyCode})</option>
                ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bl-issue">Issue Date (optional)</label>
            <input
              id="bl-issue"
              type="date"
              value={issueDate}
              onChange={e => setIssueDate(e.target.value)}
            />
          </div>
          <div className="at-field">
            <label htmlFor="bl-due">Due Date *</label>
            <input
              id="bl-due"
              type="date"
              value={dueDate}
              onChange={e => setDueDate(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="bl-prio">Priority</label>
            <select id="bl-prio" value={priority} onChange={e => setPriority(e.target.value)}>
              {["Low", "Medium", "High", "Urgent"].map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="bl-rem">Reminder Days Before Due</label>
            <input
              id="bl-rem"
              type="number"
              min="0"
              max="90"
              value={reminderDaysBefore}
              onChange={e => setReminderDaysBefore(e.target.value)}
            />
          </div>
          <div className="at-field">
            <label htmlFor="bl-ref">Invoice / Reference #</label>
            <input
              id="bl-ref"
              type="text"
              maxLength={100}
              value={referenceNumber}
              onChange={e => setReferenceNumber(e.target.value)}
            />
          </div>
          {isRecurring && (
            <div className="at-field">
              <label htmlFor="bl-freq">Recurrence Cycle</label>
              <select
                id="bl-freq"
                value={recurrenceFrequency}
                onChange={e => setRecurrenceFrequency(e.target.value)}
              >
                {["Weekly", "Monthly", "Quarterly", "Yearly"].map(f => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            marginBottom: "14px",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={isRecurring}
            onChange={e => setIsRecurring(e.target.checked)}
          />
          <span>Recurring Bill (automatically creates next cycle once paid in full)</span>
        </label>

        <div className="at-field" style={{ marginBottom: "14px" }}>
          <label htmlFor="bl-desc">Notes / Description</label>
          <textarea
            id="bl-desc"
            rows={2}
            maxLength={5000}
            value={description}
            onChange={e => setDescription(e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="bl-file">Bill Invoice Attachment (optional)</label>
          {attachment ? (
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <Paperclip size={16} />
              <span>{attachment.originalName}</span>
              <button
                type="button"
                className="dash-button dash-button-outline at-icon-action"
                onClick={() => setAttachment(null)}
              >
                <X size={16} />
              </button>
            </div>
          ) : (
            <input
              id="bl-file"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={handleFile}
              disabled={uploading}
            />
          )}
        </div>

        <div className="fin-form-actions">
          <Link
            to="/finance/bills-upcoming-transactions"
            className="dash-button dash-button-outline"
          >
            Cancel
          </Link>
          <button
            type="submit"
            className="dash-button dash-button-primary"
            disabled={saving || uploading}
          >
            {saving ? "Saving..." : "Save Bill"}
          </button>
        </div>
      </form>
    </section>
  );
}

