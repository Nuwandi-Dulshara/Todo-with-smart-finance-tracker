import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  financeRequest,
  todayIso,
  type FinanceBootstrap,
} from "../../../lib/financeApi";
import TransactionRecurrenceSettings from "./TransactionRecurrenceSettings";
import "../Finance.css";

export default function CreateRecurringTransaction() {
  const navigate = useNavigate();
  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<"income" | "expense">("expense");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [amount, setAmount] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [party, setParty] = useState("");
  const [startDate, setStartDate] = useState(todayIso());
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
    const ctrl = new AbortController();
    financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal })
      .then(b => {
        setBoot(b);
        setCurrencyCode(b.defaultCurrency.code);
        const firstCat = b.categories.find(
          c => c.transactionType === "expense" && c.status === "Active",
        );
        if (firstCat) setCategoryId(String(firstCat.id));
        const defAcc =
          b.accounts.find(a => a.isDefault && a.status === "Active") ??
          b.accounts.find(a => a.status === "Active");
        if (defAcc) setAccountId(String(defAcc.id));
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  function handleTypeSwitch(next: "income" | "expense") {
    setType(next);
    const match = boot?.categories.find(
      c => c.transactionType === next && c.status === "Active",
    );
    setCategoryId(match ? String(match.id) : "");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      await financeRequest("/recurring", {
        method: "POST",
        body: {
          title: title.trim(),
          type,
          categoryId: Number(categoryId),
          accountId: Number(accountId),
          paymentMethodId: paymentMethodId ? Number(paymentMethodId) : null,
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
          timezone: tz,
        },
      });
      navigate("/finance/recurring-transactions", {
        state: { notice: `Recurring schedule "${title.trim()}" created.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create recurring schedule.");
    } finally {
      setSaving(false);
    }
  }

  const cats = (boot?.categories ?? []).filter(
    c => c.transactionType === type && c.status === "Active",
  );

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Add Recurring Transaction</h1>
          <p>Automate repeating salary deposits, subscriptions, rent, and scheduled payments.</p>
        </div>
        <Link to="/finance/recurring-transactions" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="rt-title">Schedule Title *</label>
            <input
              id="rt-title"
              type="text"
              maxLength={120}
              placeholder="e.g. Monthly Apartment Rent"
              value={title}
              onChange={e => setTitle(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="rt-type">Type *</label>
            <select
              id="rt-type"
              value={type}
              onChange={e => handleTypeSwitch(e.target.value as "income" | "expense")}
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rt-cat">Category *</label>
            <select
              id="rt-cat"
              value={categoryId}
              onChange={e => setCategoryId(e.target.value)}
              required
            >
              <option value="">Select category...</option>
              {cats.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rt-acc">Account *</label>
            <select
              id="rt-acc"
              value={accountId}
              onChange={e => setAccountId(e.target.value)}
              required
            >
              <option value="">Select account...</option>
              {(boot?.accounts ?? [])
                .filter(a => a.status === "Active")
                .map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currencyCode})
                  </option>
                ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rt-pm">Payment Method</label>
            <select
              id="rt-pm"
              value={paymentMethodId}
              onChange={e => setPaymentMethodId(e.target.value)}
            >
              <option value="">None</option>
              {(boot?.paymentMethods ?? [])
                .filter(p => p.status === "Active")
                .map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rt-amt">Amount *</label>
            <input
              id="rt-amt"
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="rt-curr">Currency</label>
            <select
              id="rt-curr"
              value={currencyCode}
              onChange={e => setCurrencyCode(e.target.value)}
            >
              {(boot?.currencies ?? []).map(c => (
                <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rt-start">Start Date *</label>
            <input
              id="rt-start"
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="rt-party">
              {type === "income" ? "Income Source" : "Merchant / Payee"}
            </label>
            <input
              id="rt-party"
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
          <label htmlFor="rt-desc">Description</label>
          <textarea
            id="rt-desc"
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
            {saving ? "Saving..." : "Save Recurring Schedule"}
          </button>
        </div>
      </form>
    </section>
  );
}

