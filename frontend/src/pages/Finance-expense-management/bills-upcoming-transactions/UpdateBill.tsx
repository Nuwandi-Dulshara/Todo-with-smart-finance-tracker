import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  financeRequest,
  parsePositiveRecordId,
  type FinanceBillItem,
  type FinanceBootstrap,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function UpdateBill() {
  const { billId } = useParams();
  const id = parsePositiveRecordId(billId);
  const navigate = useNavigate();

  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [payee, setPayee] = useState("");
  const [amount, setAmount] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [expectedAccountId, setExpectedAccountId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [priority, setPriority] = useState("Medium");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceFrequency, setRecurrenceFrequency] = useState("Monthly");
  const [reminderDaysBefore, setReminderDaysBefore] = useState("3");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal }),
      financeRequest<FinanceBillItem>(`/bills/${id}`, { signal: ctrl.signal }),
    ])
      .then(([b, bill]) => {
        setBoot(b);
        setName(bill.name);
        setCategoryId(bill.categoryId ? String(bill.categoryId) : "");
        setPayee(bill.payee);
        setAmount(String(bill.amount));
        setCurrencyCode(bill.currencyCode);
        setExpectedAccountId(
          bill.expectedAccountId ? String(bill.expectedAccountId) : "",
        );
        setDueDate(bill.dueDate);
        setPriority(bill.priority);
        setReferenceNumber(bill.referenceNumber);
        setIsRecurring(bill.isRecurring);
        setRecurrenceFrequency(bill.recurrenceFrequency || "Monthly");
        setReminderDaysBefore(String(bill.reminderDaysBefore));
        setDescription(bill.description);
        setLoaded(true);
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load bill.");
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
      await financeRequest(`/bills/${id}`, {
        method: "PATCH",
        body: {
          name: name.trim(),
          categoryId: categoryId ? Number(categoryId) : null,
          payee: payee.trim(),
          amount: Number(amount),
          currencyCode,
          expectedAccountId: expectedAccountId ? Number(expectedAccountId) : null,
          clearExpectedAccount: !expectedAccountId,
          dueDate,
          priority,
          referenceNumber: referenceNumber.trim(),
          isRecurring,
          recurrenceFrequency: isRecurring ? recurrenceFrequency : null,
          reminderDaysBefore: Number(reminderDaysBefore || 0),
          description: description.trim(),
        },
      });
      navigate(`/finance/bills-upcoming-transactions/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update bill.");
    } finally {
      setSaving(false);
    }
  }

  const expenseCats = (boot?.categories ?? []).filter(
    c => c.transactionType === "expense" && (c.status === "Active" || String(c.id) === categoryId),
  );

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Update Bill</h1>
          <p>Update bill details, due date, priority, or recurrence configuration.</p>
        </div>
        <Link
          to="/finance/bills-upcoming-transactions"
          className="dash-button dash-button-outline"
        >
          <ArrowLeft size={16} /> Back to Bills
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!loaded && !error ? (
        <div className="dash-panel at-load-state"><p>Loading bill...</p></div>
      ) : loaded ? (
        <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
          <div className="fin-form-grid">
            <div className="at-field">
              <label htmlFor="ubl-name">Bill Name *</label>
              <input
                id="ubl-name"
                type="text"
                maxLength={120}
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ubl-payee">Payee</label>
              <input
                id="ubl-payee"
                type="text"
                maxLength={160}
                value={payee}
                onChange={e => setPayee(e.target.value)}
              />
            </div>
            <div className="at-field">
              <label htmlFor="ubl-cat">Category *</label>
              <select
                id="ubl-cat"
                value={categoryId}
                onChange={e => setCategoryId(e.target.value)}
                required
              >
                {expenseCats.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="ubl-amt">Amount *</label>
              <input
                id="ubl-amt"
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ubl-due">Due Date *</label>
              <input
                id="ubl-due"
                type="date"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="ubl-prio">Priority</label>
              <select
                id="ubl-prio"
                value={priority}
                onChange={e => setPriority(e.target.value)}
              >
                {["Low", "Medium", "High", "Urgent"].map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="at-field">
            <label htmlFor="ubl-desc">Description</label>
            <textarea
              id="ubl-desc"
              rows={2}
              maxLength={5000}
              value={description}
              onChange={e => setDescription(e.target.value)}
            />
          </div>

          <div className="fin-form-actions">
            <Link
              to="/finance/bills-upcoming-transactions"
              className="dash-button dash-button-outline"
            >
              Cancel
            </Link>
            <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
              {saving ? "Updating..." : "Update Bill"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

