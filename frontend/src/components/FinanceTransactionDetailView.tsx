import { linkedRoute, money, useTaskFinance } from "../pages/Task-expense-integration/taskFinance";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Copy,
  Download,
  Pencil,
  RotateCcw,
  Trash2,
} from "lucide-react";
import Swal from "sweetalert2";
import {
  downloadFinanceFile,
  financeRequest,
  formatDateTime,
  formatMoney,
  type FinanceTransactionItem,
} from "../lib/financeApi";
import TransactionActivityTimeline from "../pages/Finance-expense-management/transaction-history/TransactionActivityTimeline";
import "../pages/Finance-expense-management/Finance.css";

type Props = {
  transactionId: number | null;
  backRoute: string;
  backLabel: string;
  editRoutePrefix: string;
  pageTitle: string;
};

export default function FinanceTransactionDetailView({
  transactionId,
  backRoute,
  backLabel,
  editRoutePrefix,
  pageTitle,
}: Props) {
  const navigate = useNavigate();
  const [tx, setTx] = useState<FinanceTransactionItem | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const linked = useTaskFinance<{ task_id: number; id: number | null; title: string; amount: number; currency_code: string }[]>(
    transactionId ? `/transactions/${transactionId}/allocations` : "",
  );

  useEffect(() => {
    if (!transactionId) return;
    const ctrl = new AbortController();
    financeRequest<FinanceTransactionItem>(`/transactions/${transactionId}`, {
      signal: ctrl.signal,
    })
      .then(data => {
        setTx(data);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load transaction.");
        }
      });
    return () => ctrl.abort();
  }, [transactionId, reloadKey]);

  if (!transactionId) {
    return (
      <section className="finance-section">
        <div className="at-alert-error">Invalid transaction ID.</div>
      </section>
    );
  }

  async function handleStatusChange(nextStatus: "Completed" | "Pending" | "Cancelled") {
    if (!tx) return;
    try {
      await financeRequest(`/transactions/${tx.id}/status`, {
        method: "PATCH",
        body: { status: nextStatus },
      });
      setNotice(`Status updated to ${nextStatus}.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update status.");
    }
  }

  async function handleDuplicate() {
    if (!tx) return;
    try {
      const dup = await financeRequest<FinanceTransactionItem>(
        `/transactions/${tx.id}/duplicate`,
        { method: "POST" },
      );
      navigate(`${editRoutePrefix}/${dup.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to duplicate transaction.");
    }
  }

  async function handleArchiveToggle() {
    if (!tx) return;
    const endpoint = tx.bucket === "archived" ? "unarchive" : "archive";
    try {
      await financeRequest(`/transactions/${tx.id}/${endpoint}`, { method: "POST" });
      setNotice(
        endpoint === "archive"
          ? "Transaction moved to Achieved Transactions."
          : "Transaction unarchived back to active list.",
      );
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to change archive state.");
    }
  }

  async function handleSoftDelete() {
    if (!tx) return;
    const confirm = await Swal.fire({
      title: `Move "${tx.title}" to Deleted Transactions?`,
      text: "Account balances and budgets will reverse immediately. You can restore it anytime.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Move to Trash",
    });
    if (!confirm.isConfirmed) return;
    try {
      await financeRequest(`/transactions/${tx.id}`, { method: "DELETE" });
      navigate(backRoute, {
        state: { notice: `Transaction "${tx.title}" moved to Deleted Transactions.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete transaction.");
    }
  }

  async function handleRestore() {
    if (!tx) return;
    try {
      await financeRequest(`/transactions/${tx.id}/restore`, { method: "POST" });
      setNotice("Transaction restored and balance impact reapplied.");
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to restore transaction.");
    }
  }

  async function handlePermanentDelete() {
    if (!tx) return;
    const confirm = await Swal.fire({
      title: `Permanently delete Transaction #${tx.id}?`,
      text: "This action cannot be undone.",
      icon: "error",
      showCancelButton: true,
      confirmButtonText: "Permanently Delete",
    });
    if (!confirm.isConfirmed) return;
    try {
      await financeRequest(`/transactions/${tx.id}/permanent`, { method: "DELETE" });
      navigate("/finance/deleted-transactions", {
        state: { notice: `Transaction #${tx.id} permanently deleted.` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to permanently delete.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>{tx ? `${pageTitle} #${tx.id}` : pageTitle}</h1>
          <p>{tx?.title ?? "Comprehensive financial record details and audit history."}</p>
        </div>
        <div className="fin-header-actions">
          {tx && tx.bucket !== "deleted" && !tx.isTransfer && (
            <>
              <Link
                to={`${editRoutePrefix}/${tx.id}/edit`}
                className="dash-button dash-button-primary"
              >
                <Pencil size={16} /> Edit
              </Link>
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={handleDuplicate}
              >
                <Copy size={16} /> Duplicate
              </button>
              {tx.status === "Completed" && (
                <button
                  type="button"
                  className="dash-button dash-button-outline"
                  onClick={handleArchiveToggle}
                >
                  {tx.bucket === "archived" ? (
                    <>
                      <ArchiveRestore size={16} /> Unarchive
                    </>
                  ) : (
                    <>
                      <Archive size={16} /> Archive
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                className="dash-button dash-button-outline at-danger-btn"
                onClick={handleSoftDelete}
              >
                <Trash2 size={16} /> Delete
              </button>
            </>
          )}
          {tx && tx.bucket === "deleted" && (
            <>
              <button
                type="button"
                className="dash-button dash-button-primary"
                onClick={handleRestore}
              >
                <RotateCcw size={16} /> Restore
              </button>
              <button
                type="button"
                className="dash-button dash-button-outline at-danger-btn"
                onClick={handlePermanentDelete}
              >
                <Trash2 size={16} /> Permanently Delete
              </button>
            </>
          )}
          <Link to={backRoute} className="dash-button dash-button-outline">
            <ArrowLeft size={16} /> {backLabel}
          </Link>
        </div>
      </div>

      {notice && <div className="at-notice" role="status">{notice}</div>}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!tx && !error ? (
        <div className="dash-panel at-load-state"><p>Loading transaction...</p></div>
      ) : tx ? (
        <>
          <div className="fin-summary-grid">
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Original Amount</span>
              <span
                className={`fin-kpi-value ${
                  tx.type === "income" ? "fin-amount-income" : "fin-amount-expense"
                }`}
              >
                {tx.type === "income" ? "+" : "-"}
                {formatMoney(tx.amount, tx.currencySymbol)} {tx.currencyCode}
              </span>
              <span className="fin-kpi-sub">
                {tx.isTransfer ? "Internal Account Transfer Leg" : tx.type.toUpperCase()}
              </span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Reporting Amount ({tx.reportingCurrency})</span>
              <span className="fin-kpi-value">
                {formatMoney(tx.convertedAmount, "")} {tx.reportingCurrency}
              </span>
              <span className="fin-kpi-sub">Rate: {tx.exchangeRate.toFixed(6)}</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Account Impact</span>
              <span className="fin-kpi-value">
                {formatMoney(tx.accountAmount, "")} {tx.accountCurrencyCode}
              </span>
              <span className="fin-kpi-sub">{tx.accountName}</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Current Status</span>
              {tx.bucket !== "deleted" && !tx.isTransfer ? (
                <select
                  aria-label="Update transaction status"
                  value={tx.status}
                  onChange={e =>
                    handleStatusChange(
                      e.target.value as "Completed" | "Pending" | "Cancelled",
                    )
                  }
                  style={{
                    minHeight: "38px",
                    borderRadius: "8px",
                    padding: "6px 10px",
                    background: "var(--background-secondary)",
                    color: "var(--text)",
                    border: "1px solid var(--border)",
                  }}
                >
                  <option value="Completed">Completed</option>
                  <option value="Pending">Pending</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              ) : (
                <span className="fin-kpi-value">{tx.status}</span>
              )}
              <span className="fin-kpi-sub">Bucket: {tx.bucket}</span>
            </div>
          </div>

          <div className="dash-panel fin-detail-grid" style={{ marginBottom: "22px" }}>
            <div className="fin-detail-item">
              <span>Transaction ID</span>
              <strong>{tx.id}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Category</span>
              <strong>{tx.category}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Date & Time</span>
              <strong>
                {tx.date} {tx.transactionTime ? `at ${tx.transactionTime}` : ""}
              </strong>
            </div>
            <div className="fin-detail-item">
              <span>Payment Method</span>
              <strong>{tx.paymentMethodName || "—"}</strong>
            </div>
            <div className="fin-detail-item">
              <span>{tx.type === "income" ? "Income Source" : "Merchant / Payee"}</span>
              <strong>{tx.party || "—"}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Reference Number</span>
              <strong>{tx.referenceNumber || "—"}</strong>
            </div>
            {linked.data?.filter(item => item.id !== null).map(item => <div key={item.id} className="fin-detail-field">
              <span>Task allocation</span>
              <Link to={`${linkedRoute}?task=${item.task_id}`}>{item.title} ? {money(item.amount, item.currency_code)}</Link>
            </div>)}
            {tx.taskId && (
              <div className="fin-detail-item">
                <span>Linked Task</span>
                <strong>
                  <Link
                    to={`/task-management/all-tasks/${tx.taskId}`}
                    className="at-task-link"
                  >
                    #{tx.taskId} — {tx.taskTitle || "View Task"}
                  </Link>
                </strong>
              </div>
            )}
            {tx.billId && (
              <div className="fin-detail-item">
                <span>Linked Bill</span>
                <strong>
                  <Link
                    to={`/finance/bills-upcoming-transactions/${tx.billId}`}
                    className="at-task-link"
                  >
                    #{tx.billId} — {tx.billName || "View Bill"}
                  </Link>
                </strong>
              </div>
            )}
            {tx.recurringTxId && (
              <div className="fin-detail-item">
                <span>Recurring Schedule</span>
                <strong>
                  <Link
                    to={`/finance/recurring-transactions/${tx.recurringTxId}`}
                    className="at-task-link"
                  >
                    #{tx.recurringTxId} — {tx.recurringTitle || "View Schedule"}
                  </Link>
                </strong>
              </div>
            )}
            <div className="fin-detail-item">
              <span>Created</span>
              <strong>{formatDateTime(tx.createdAt)}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Last Updated</span>
              <strong>{formatDateTime(tx.updatedAt)}</strong>
            </div>
            {tx.attachment && (
              <div className="fin-detail-item">
                <span>Receipt / Invoice</span>
                <button
                  type="button"
                  className="dash-button dash-button-outline"
                  onClick={() =>
                    downloadFinanceFile(
                      `/attachments/${tx.attachment!.id}/download`,
                      tx.attachment!.originalName,
                    )
                  }
                >
                  <Download size={15} /> {tx.attachment.originalName}
                </button>
              </div>
            )}
          </div>

          {(tx.description || tx.notes) && (
            <div className="dash-panel" style={{ padding: "20px", marginBottom: "22px" }}>
              {tx.description && (
                <div style={{ marginBottom: tx.notes ? "14px" : 0 }}>
                  <h4 style={{ margin: "0 0 6px" }}>Description</h4>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{tx.description}</p>
                </div>
              )}
              {tx.notes && (
                <div>
                  <h4 style={{ margin: "0 0 6px" }}>Internal Notes</h4>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{tx.notes}</p>
                </div>
              )}
            </div>
          )}

          <TransactionActivityTimeline transactionId={tx.id} />
        </>
      ) : null}
    </section>
  );
}

