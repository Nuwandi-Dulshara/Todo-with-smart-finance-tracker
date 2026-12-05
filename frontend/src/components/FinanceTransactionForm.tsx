import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Paperclip, X } from "lucide-react";
import {
  downloadFinanceFile,
  financeRequest,
  todayIso,
  uploadFinanceAttachment,
  type FinanceAttachmentItem,
  type FinanceBootstrap,
  type FinanceTransactionItem,
} from "../lib/financeApi";
import { apiRequest } from "../lib/dashboardApi";
import "../pages/Finance-expense-management/Finance.css";

type Props = {
  mode: "create" | "edit";
  fixedType?: "income" | "expense";
  transactionId?: number | null;
  linkedTaskId?: number;
  pageTitle: string;
  pageSubtitle: string;
  backRoute: string;
};

export default function FinanceTransactionForm({
  mode,
  fixedType,
  transactionId,
  linkedTaskId,
  pageTitle,
  pageSubtitle,
  backRoute,
}: Props) {
  const navigate = useNavigate();
  const [requestId] = useState(() => crypto.randomUUID());
  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [loadedTx, setLoadedTx] = useState<FinanceTransactionItem | null>(null);

  const [title, setTitle] = useState("");
  const [type, setType] = useState<"income" | "expense">(fixedType ?? "expense");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [amount, setAmount] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [exchangeRate, setExchangeRate] = useState("");
  const [date, setDate] = useState(todayIso());
  const [transactionTime, setTransactionTime] = useState("");
  const [status, setStatus] = useState<"Completed" | "Pending" | "Cancelled">("Completed");
  const [party, setParty] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [taskId, setTaskId] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [attachment, setAttachment] = useState<FinanceAttachmentItem | null>(null);
  const [clearAttachment, setClearAttachment] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    const promises: [
      Promise<FinanceBootstrap>,
      Promise<FinanceTransactionItem | null>,
    ] = [
      financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal }),
      mode === "edit" && transactionId
        ? financeRequest<FinanceTransactionItem>(`/transactions/${transactionId}`, {
            signal: ctrl.signal,
          })
        : Promise.resolve(null),
    ];

    Promise.all(promises)
      .then(([b, tx]) => {
        setBoot(b);
        if (tx) {
          setLoadedTx(tx);
          setTitle(tx.title);
          setType(tx.type);
          setCategoryId(tx.categoryId ? String(tx.categoryId) : "");
          setAccountId(tx.accountId ? String(tx.accountId) : "");
          setPaymentMethodId(tx.paymentMethodId ? String(tx.paymentMethodId) : "");
          setAmount(String(tx.amount));
          setCurrencyCode(tx.currencyCode);
          setExchangeRate(
            tx.currencyCode !== b.defaultCurrency.code ? String(tx.exchangeRate) : "",
          );
          setDate(tx.date);
          setTransactionTime(tx.transactionTime || "");
          setStatus(tx.status);
          setParty(tx.party || "");
          setReferenceNumber(tx.referenceNumber || "");
          setTaskId(tx.taskId ? String(tx.taskId) : "");
          setDescription(tx.description || "");
          setNotes(tx.notes || "");
          setAttachment(tx.attachment);
        } else {
          const effType = fixedType ?? "expense";
          const firstCat = b.categories.find(
            c => c.transactionType === effType && c.status === "Active",
          );
          const defAcc =
            b.accounts.find(a => a.isDefault && a.status === "Active") ??
            b.accounts.find(a => a.status === "Active");
          if (firstCat) setCategoryId(String(firstCat.id));
          if (defAcc) {
            setAccountId(String(defAcc.id));
            setCurrencyCode(defAcc.currencyCode);
          } else {
            setCurrencyCode(b.defaultCurrency.code);
          }
        }
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load form data.");
        }
      });
    return () => ctrl.abort();
  }, [mode, transactionId, fixedType]);

  function handleTypeChange(nextType: "income" | "expense") {
    setType(nextType);
    if (nextType === "income") setTaskId("");
    if (boot) {
      const matchingCat = boot.categories.find(
        c => c.transactionType === nextType && c.status === "Active",
      );
      setCategoryId(matchingCat ? String(matchingCat.id) : "");
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const uploaded = await uploadFinanceAttachment(file);
      setAttachment(uploaded);
      setClearAttachment(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Receipt upload failed.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const amt = Number(amount);
    if (!title.trim()) {
      setError("Transaction title is required.");
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Amount must be greater than zero.");
      return;
    }
    if (!categoryId) {
      setError("Select a transaction category.");
      return;
    }
    if (!accountId) {
      setError("Select a financial account.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload: Record<string, unknown> = {
        title: title.trim(),
        type,
        categoryId: Number(categoryId),
        accountId: Number(accountId),
        paymentMethodId: paymentMethodId ? Number(paymentMethodId) : null,
        amount: amt,
        currencyCode,
        exchangeRate: exchangeRate.trim() ? Number(exchangeRate) : null,
        date,
        transactionTime,
        status,
        party: party.trim(),
        referenceNumber: referenceNumber.trim(),
        description: description.trim(),
        notes: notes.trim(),
        attachmentId: attachment ? attachment.id : null,
        taskId: type === "expense" && taskId ? Number(taskId) : null,
      };
      if (mode === "edit") {
        payload.clearPaymentMethod = !paymentMethodId;
        payload.clearAttachment = clearAttachment && !attachment;
        payload.clearTask = type === "income" || !taskId;
        await financeRequest(`/transactions/${transactionId}`, {
          method: "PATCH",
          body: payload,
        });
      } else if (linkedTaskId) {
        await apiRequest("/task-finance/linked-transactions", {
          method: "POST",
          body: { task_id: linkedTaskId, transaction: { ...payload, taskId: null }, request_id: requestId },
        });
      } else {
        await financeRequest("/transactions", {
          method: "POST",
          body: payload,
        });
      }
      navigate(backRoute, {
        state: {
          notice:
            mode === "edit"
              ? `Transaction "${title.trim()}" updated.`
              : `Transaction "${title.trim()}" recorded.`,
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save transaction.");
    } finally {
      setSaving(false);
    }
  }

  const filteredCategories = (boot?.categories ?? []).filter(
    c =>
      c.transactionType === type &&
      (c.status === "Active" || String(c.id) === categoryId),
  );
  const availableAccounts = (boot?.accounts ?? []).filter(
    a => a.status === "Active" || String(a.id) === accountId,
  );
  const availableMethods = (boot?.paymentMethods ?? []).filter(
    m => m.status === "Active" || String(m.id) === paymentMethodId,
  );
  const showCustomRate = Boolean(
    boot && currencyCode && currencyCode !== boot.defaultCurrency.code,
  );

  if (mode === "edit" && !transactionId) {
    return (
      <section className="finance-section">
        <div className="at-alert-error">Invalid transaction ID.</div>
      </section>
    );
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>{pageTitle}</h1>
          <p>{pageSubtitle}</p>
        </div>
        <Link to={backRoute} className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!boot || (mode === "edit" && !loadedTx && !error) ? (
        <div className="dash-panel at-load-state"><p>Loading transaction form...</p></div>
      ) : (
        <form className="dash-panel fin-form-card" onSubmit={handleSubmit}>
          <div className="fin-form-grid">
            <div className="at-field">
              <label htmlFor="tx-title">Title *</label>
              <input
                id="tx-title"
                type="text"
                maxLength={120}
                placeholder={type === "income" ? "e.g. Monthly Salary" : "e.g. AWS Cloud Invoice"}
                value={title}
                onChange={e => setTitle(e.target.value)}
                required
              />
            </div>

            {!fixedType && (
              <div className="at-field">
                <label htmlFor="tx-type">Transaction Type *</label>
                <select
                  id="tx-type"
                  value={type}
                  onChange={e => handleTypeChange(e.target.value as "income" | "expense")}
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
              </div>
            )}

            <div className="at-field">
              <label htmlFor="tx-cat">Category *</label>
              <select
                id="tx-cat"
                value={categoryId}
                onChange={e => setCategoryId(e.target.value)}
                required
              >
                <option value="">Select category...</option>
                {filteredCategories.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div className="at-field">
              <label htmlFor="tx-acc">Account *</label>
              <select
                id="tx-acc"
                value={accountId}
                onChange={e => setAccountId(e.target.value)}
                required
              >
                <option value="">Select account...</option>
                {availableAccounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currencySymbol}{a.currentBalance.toFixed(2)} {a.currencyCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="at-field">
              <label htmlFor="tx-pm">Payment Method</label>
              <select
                id="tx-pm"
                value={paymentMethodId}
                onChange={e => setPaymentMethodId(e.target.value)}
              >
                <option value="">Unspecified</option>
                {availableMethods.map(pm => (
                  <option key={pm.id} value={pm.id}>{pm.name} ({pm.methodType})</option>
                ))}
              </select>
            </div>

            <div className="at-field">
              <label htmlFor="tx-amt">Amount *</label>
              <input
                id="tx-amt"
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
              <label htmlFor="tx-curr">Currency *</label>
              <select
                id="tx-curr"
                value={currencyCode}
                onChange={e => setCurrencyCode(e.target.value)}
              >
                {boot.currencies
                  .filter(c => c.status === "Active" || c.code === currencyCode)
                  .map(c => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol})
                    </option>
                  ))}
              </select>
            </div>

            {showCustomRate && (
              <div className="at-field">
                <label htmlFor="tx-rate">
                  Exchange Rate (1 {currencyCode} → {boot.defaultCurrency.code})
                </label>
                <input
                  id="tx-rate"
                  type="number"
                  step="0.00000001"
                  min="0.00000001"
                  placeholder="Uses configured rate if blank"
                  value={exchangeRate}
                  onChange={e => setExchangeRate(e.target.value)}
                />
              </div>
            )}

            <div className="at-field">
              <label htmlFor="tx-date">Transaction Date *</label>
              <input
                id="tx-date"
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                required
              />
            </div>

            <div className="at-field">
              <label htmlFor="tx-time">Time (optional)</label>
              <input
                id="tx-time"
                type="time"
                value={transactionTime}
                onChange={e => setTransactionTime(e.target.value)}
              />
            </div>

            <div className="at-field">
              <label htmlFor="tx-status">Status *</label>
              <select
                id="tx-status"
                value={status}
                onChange={e =>
                  setStatus(e.target.value as "Completed" | "Pending" | "Cancelled")
                }
              >
                <option value="Completed">Completed</option>
                <option value="Pending">Pending</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>

            <div className="at-field">
              <label htmlFor="tx-party">
                {type === "income" ? "Income Source / Payer" : "Merchant / Payee"}
              </label>
              <input
                id="tx-party"
                type="text"
                maxLength={160}
                placeholder={type === "income" ? "e.g. Acme Corp" : "e.g. Amazon Web Services"}
                value={party}
                onChange={e => setParty(e.target.value)}
              />
            </div>

            <div className="at-field">
              <label htmlFor="tx-ref">Reference Number</label>
              <input
                id="tx-ref"
                type="text"
                maxLength={100}
                placeholder="Invoice or receipt #"
                value={referenceNumber}
                onChange={e => setReferenceNumber(e.target.value)}
              />
            </div>

            {type === "expense" && !linkedTaskId && (
              <div className="at-field">
                <label htmlFor="tx-task">Linked Task (Task & Expense Sync)</label>
                <select
                  id="tx-task"
                  value={taskId}
                  onChange={e => setTaskId(e.target.value)}
                >
                  <option value="">Not linked to a task</option>
                  {boot.tasks.map(t => (
                    <option key={t.id} value={t.id}>
                      #{t.id} — {t.title} ({t.status})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="at-field" style={{ marginBottom: "14px" }}>
            <label htmlFor="tx-desc">Description</label>
            <textarea
              id="tx-desc"
              rows={2}
              maxLength={5000}
              value={description}
              onChange={e => setDescription(e.target.value)}
            />
          </div>

          <div className="at-field" style={{ marginBottom: "16px" }}>
            <label htmlFor="tx-notes">Internal Notes</label>
            <textarea
              id="tx-notes"
              rows={2}
              maxLength={5000}
              value={notes}
              onChange={e => setNotes(e.target.value)}
            />
          </div>

          <div className="at-field">
            <label htmlFor="tx-file">Receipt / Invoice Attachment (PDF, PNG, JPG, WEBP up to 5 MB)</label>
            {attachment ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "10px 14px",
                  borderRadius: "10px",
                  border: "1px solid var(--border)",
                  background: "var(--background-secondary)",
                }}
              >
                <Paperclip size={16} />
                <span style={{ flex: 1, fontWeight: 600 }}>{attachment.originalName}</span>
                <button
                  type="button"
                  className="dash-button dash-button-outline at-icon-action"
                  title="Download Receipt"
                  aria-label="Download receipt"
                  onClick={() =>
                    downloadFinanceFile(
                      `/attachments/${attachment.id}/download`,
                      attachment.originalName,
                    )
                  }
                >
                  <Download size={16} />
                </button>
                <button
                  type="button"
                  className="dash-button dash-button-outline at-icon-action at-danger-btn"
                  title="Remove Receipt"
                  aria-label="Remove receipt"
                  onClick={() => {
                    setAttachment(null);
                    setClearAttachment(true);
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            ) : (
              <input
                id="tx-file"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={handleFileChange}
                disabled={uploading}
              />
            )}
          </div>

          <div className="fin-form-actions">
            <Link to={backRoute} className="dash-button dash-button-outline">
              Cancel
            </Link>
            <button
              type="submit"
              className="dash-button dash-button-primary"
              disabled={saving || uploading}
            >
              {saving ? "Saving..." : mode === "edit" ? "Update Transaction" : "Save Transaction"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

