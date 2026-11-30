import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarClock,
  CreditCard,
  Download,
  Eye,
  Pencil,
  XCircle,
} from "lucide-react";
import {
  downloadFinanceFile,
  financeRequest,
  formatMoney,
  parsePositiveRecordId,
  type FinanceBillItem,
  type FinanceBootstrap,
} from "../../../lib/financeApi";
import BillPaymentModal from "./BillPaymentModal";
import RescheduleBillModal from "./RescheduleBillModal";
import "../Finance.css";

export default function ViewBill() {
  const { billId } = useParams();
  const id = parsePositiveRecordId(billId);
  const navigate = useNavigate();

  const [bill, setBill] = useState<FinanceBillItem | null>(null);
  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [showPay, setShowPay] = useState(false);
  const [showReschedule, setShowReschedule] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<FinanceBillItem>(`/bills/${id}`, { signal: ctrl.signal }),
      financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal }),
    ])
      .then(([b, bData]) => {
        setBill(b);
        setBoot(bData);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load bill.");
        }
      });
    return () => ctrl.abort();
  }, [id, reloadKey]);

  async function handleCancelBill() {
    if (!bill) return;
    try {
      await financeRequest(`/bills/${bill.id}/cancel`, { method: "POST" });
      setNotice("Bill cancelled.");
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to cancel bill.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>{bill ? `${bill.name} (#${bill.id})` : "Bill Details"}</h1>
          <p>Payment tracking, remaining balance, invoice attachment, and linked expense history.</p>
        </div>
        <div className="fin-header-actions">
          {bill && bill.status !== "Paid" && bill.status !== "Cancelled" && (
            <>
              <button
                type="button"
                className="dash-button dash-button-primary"
                onClick={() => setShowPay(true)}
              >
                <CreditCard size={16} /> Record Payment
              </button>
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={() => setShowReschedule(true)}
              >
                <CalendarClock size={16} /> Reschedule
              </button>
              <button
                type="button"
                className="dash-button dash-button-outline at-danger-btn"
                onClick={handleCancelBill}
              >
                <XCircle size={16} /> Cancel Bill
              </button>
            </>
          )}
          {bill && (
            <Link
              to={`/finance/bills-upcoming-transactions/${bill.id}/edit`}
              className="dash-button dash-button-outline"
            >
              <Pencil size={16} /> Edit
            </Link>
          )}
          <Link
            to="/finance/bills-upcoming-transactions"
            className="dash-button dash-button-outline"
          >
            <ArrowLeft size={16} /> Back
          </Link>
        </div>
      </div>

      {notice && <div className="at-notice" role="status">{notice}</div>}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {bill && (
        <>
          <div className="fin-summary-grid">
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Total Bill Amount</span>
              <span className="fin-kpi-value">
                {formatMoney(bill.amount, bill.currencySymbol)} {bill.currencyCode}
              </span>
              <span className="fin-kpi-sub">{bill.payee || bill.category}</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Paid So Far</span>
              <span className="fin-kpi-value fin-amount-income">
                {formatMoney(bill.paidAmount, bill.currencySymbol)}
              </span>
              <span className="fin-kpi-sub">{bill.payments.length} payment(s)</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Remaining Balance</span>
              <span className="fin-kpi-value fin-amount-expense">
                {formatMoney(bill.remainingBalance, bill.currencySymbol)}
              </span>
              <span className="fin-kpi-sub">Due {bill.dueDate}</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Status</span>
              <span className="fin-kpi-value">{bill.displayStatus}</span>
              <span className="fin-kpi-sub">Priority: {bill.priority}</span>
            </div>
          </div>

          {bill.attachment && (
            <div className="dash-panel" style={{ padding: "16px 20px", marginBottom: "20px" }}>
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={() =>
                  downloadFinanceFile(
                    `/attachments/${bill.attachment!.id}/download`,
                    bill.attachment!.originalName,
                  )
                }
              >
                <Download size={16} /> Download Invoice ({bill.attachment.originalName})
              </button>
            </div>
          )}

          <div className="dash-panel" style={{ padding: "20px", overflowX: "auto" }}>
            <h3 style={{ margin: "0 0 14px" }}>Payment History ({bill.payments.length})</h3>
            {bill.payments.length === 0 ? (
              <p style={{ color: "var(--text-secondary)", margin: 0 }}>
                No payments recorded toward this bill yet.
              </p>
            ) : (
              <table className="at-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Date</th>
                    <th>Account</th>
                    <th>Amount Paid</th>
                    <th>Reference</th>
                    <th>Linked Expense</th>
                  </tr>
                </thead>
                <tbody>
                  {bill.payments.map(p => (
                    <tr key={p.id}>
                      <td className="at-id-cell">{p.id}</td>
                      <td className="at-date-cell">{p.paymentDate}</td>
                      <td>{p.accountName}</td>
                      <td className="fin-amount-expense">
                        {formatMoney(p.amount, bill.currencySymbol)} {p.currencyCode}
                      </td>
                      <td>{p.referenceNumber || "—"}</td>
                      <td>
                        {p.transactionId ? (
                          <button
                            type="button"
                            className="dash-button dash-button-outline at-icon-action"
                            title="View Linked Expense"
                            aria-label={`View expense ${p.transactionId}`}
                            onClick={() =>
                              navigate(`/finance/expense-management/${p.transactionId}`)
                            }
                          >
                            <Eye size={16} />
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {showPay && bill && boot && (
        <BillPaymentModal
          bill={bill}
          accounts={boot.accounts}
          paymentMethods={boot.paymentMethods}
          onClose={() => setShowPay(false)}
          onPaid={() => {
            setShowPay(false);
            setNotice("Payment recorded and linked expense transaction created.");
            setReloadKey(k => k + 1);
          }}
        />
      )}

      {showReschedule && bill && (
        <RescheduleBillModal
          bill={bill}
          onClose={() => setShowReschedule(false)}
          onRescheduled={() => {
            setShowReschedule(false);
            setNotice("Bill due date rescheduled.");
            setReloadKey(k => k + 1);
          }}
        />
      )}
    </section>
  );
}

