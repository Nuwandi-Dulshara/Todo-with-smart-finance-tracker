import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  financeRequest,
  parsePositiveRecordId,
  type FinanceBootstrap,
  type RecurringTransactionItem,
} from "../../../lib/financeApi";
import TransactionRecurrenceSettings from "./TransactionRecurrenceSettings";
import "../Finance.css";

export default function UpdateRecurringTransaction() {
  const { recurringId } = useParams();
  const id = parsePositiveRecordId(recurringId);
  const navigate = useNavigate();

  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<"income" | "expense">("expense");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [amount, setAmount] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [party, setParty] = useState("");
  const [startDate, setStartDate] = useState("");
  const [frequency, setFrequency] = useState("Monthly");
  const [repeatInterval, setRepeatInterval] = useState("1");
  const [repeatUnit, setRepeatUnit] = useState("months");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([]);
  const [dayOfMonth, setDayOfMonth] = useState("");
  const [endType, setEndType] = useState<"never" | "on_date" | "after_count">("never");
  const [endDate, setEndDate] = useState("");
  const [maxOccurrences, setMaxOccurrences] = useState("");
  const [autoComplete, setAutoComplete] = useState(false);
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal }),
      financeRequest<RecurringTransactionItem>(`/recurring/${id}`, {
        signal: ctrl.signal,
      }),
    ])
      .then(([b, item]) => {
        setBoot(b);
        setTitle(item.title);
        setType(item.type);
        setCategoryId(item.categoryId ? String(item.categoryId) : "");
        setAccountId(item.accountId ? String(item.accountId) : "");
        setPaymentMethodId(item.paymentMethodId ? String(item.paymentMethodId) : "");
        setAmount(String(item.amount));
        setCurrencyCode(item.currencyCode);
        setParty(item.party);
        setStartDate(item.startDate);
        setFrequency(item.frequency);
        setRepeatInterval(String(item.repeatInterval));
        setRepeatUnit(item.repeatUnit);
        setDaysOfWeek(item.daysOfWeek || []);
        setDayOfMonth(item.dayOfMonth ? String(item.dayOfMonth) : "");
        setEndType(item.endType);
        setEndDate(item.endDate || "");
        setMaxOccurrences(item.maxOccurrences ? String(item.maxOccurrences) : "");
        setAutoComplete(item.autoComplete);
        setDescription(item.description);
        setLoaded(true);
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load recurring rule.");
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
      await financeRequest(`/recurring/${id}`, {
        method: "PATCH",
        body: {
          title: title.trim(),
          type,
          categoryId: categoryId ? Number(categoryId) : null,
          accountId: accountId ? Number(accountId) : null,
          paymentMethodId: paymentMethodId ? Number(paymentMethodId) : null,
          clearPaymentMethod: !paymentMethodId,
          amount: Number(amount),
          currencyCode,
          party: party.trim(),
          startDate,
          frequency,
          repeatInterval: Number(repeatInterval || 1),
          repeatUnit,
          daysOfWeek,
          dayOfMonth: dayOfMonth ? Number(dayOfMonth) : null,
          endType,
          endDate: endType === "on_date" ? endDate : null,
          maxOccurrences: endType === "after_count" ? Number(maxOccurrences) : null,
          autoComplete,
          description: description.trim(),
        },
      });
      navigate(`/finance/recurring-transactions/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update recurring rule.");
    } finally {
      setSaving(false);
    }
  }

  const cats = (boot?.categories ?? []).filter(
    c => c.transactionType === type && (c.status === "Active" || String(c.id) === categoryId),
  );

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Update Recurring Transaction</h1>
          <p>Update future occurrences. Previously generated transactions remain unchanged.</p>
        </div>
        <Link to="/finance/recurring-transactions" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!loaded && !error ? (
        <div className="dash-panel at-load-state"><p>Loading schedule...</p></div>
      ) : loaded ? (
        <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
          <div className="fin-form-grid">
            <div className="at-field">
              <label htmlFor="urt-title">Schedule Title *</label>
              <input
                id="urt-title"
                type="text"
                maxLength={120}
                value={title}
                onChange={e => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="urt-cat">Category *</label>
              <select
                id="urt-cat"
                value={categoryId}
                onChange={e => setCategoryId(e.target.value)}
                required
              >
                {cats.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="urt-acc">Account *</label>
              <select
                id="urt-acc"
                value={accountId}
                onChange={e => setAccountId(e.target.value)}
                required
              >
                {(boot?.accounts ?? []).map(a => (
                  <option key={a.id} value={a.id}>{a.name} ({a.currencyCode})</option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="urt-amt">Amount *</label>
              <input
                id="urt-amt"
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="urt-start">Start Date *</label>
              <input
                id="urt-start"
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="urt-party">Party / Payee</label>
              <input
                id="urt-party"
                type="text"
                maxLength={160}
                value={party}
                onChange={e => setParty(e.target.value)}
              />
            </div>
          </div>

          <TransactionRecurrenceSettings
            frequency={frequency}
            setFrequency={setFrequency}
            repeatInterval={repeatInterval}
            setRepeatInterval={setRepeatInterval}
            repeatUnit={repeatUnit}
            setRepeatUnit={setRepeatUnit}
            daysOfWeek={daysOfWeek}
            setDaysOfWeek={setDaysOfWeek}
            dayOfMonth={dayOfMonth}
            setDayOfMonth={setDayOfMonth}
            endType={endType}
            setEndType={setEndType}
            endDate={endDate}
            setEndDate={setEndDate}
            maxOccurrences={maxOccurrences}
            setMaxOccurrences={setMaxOccurrences}
            autoComplete={autoComplete}
            setAutoComplete={setAutoComplete}
          />

          <div className="at-field" style={{ marginTop: "16px" }}>
            <label htmlFor="urt-desc">Description</label>
            <textarea
              id="urt-desc"
              rows={2}
              maxLength={5000}
              value={description}
              onChange={e => setDescription(e.target.value)}
            />
          </div>

          <div className="fin-form-actions">
            <Link to="/finance/recurring-transactions" className="dash-button dash-button-outline">
              Cancel
            </Link>
            <button type="submit" className="dash-button dash-button-primary" disabled={saving}>
              {saving ? "Updating..." : "Update Schedule"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

