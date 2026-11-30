import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CalendarClock, CreditCard, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import Swal from "sweetalert2";
import {
  financeRequest,
  formatMoney,
  type BillsOverviewResponse,
  type FinanceBillItem,
  type FinanceBootstrap,
} from "../../../lib/financeApi";
import BillPaymentModal from "./BillPaymentModal";
import RescheduleBillModal from "./RescheduleBillModal";
import "../Finance.css";

export default function BillsUpcomingTransactions() {
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<BillsOverviewResponse | null>(null);
  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [payTarget, setPayTarget] = useState<FinanceBillItem | null>(null);
  const [reschedTarget, setReschedTarget] = useState<FinanceBillItem | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string>(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<BillsOverviewResponse>("/bills", { signal: ctrl.signal }),
      financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal }),
    ])
      .then(([res, b]) => {
        setData(res);
        setBoot(b);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load bills.");
        }
      });
    return () => ctrl.abort();
  }, [reloadKey]);

  const filtered = (data?.bills ?? []).filter(b =>
    statusFilter ? b.displayStatus === statusFilter : true,
  );

  async function handleDelete(bill: FinanceBillItem) {
    const res = await Swal.fire({
      title: `Delete bill "${bill.name}"?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete Bill",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/bills/${bill.id}`, { method: "DELETE" });
      setNotice(`Bill "${bill.name}" deleted.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete bill.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Bills & Upcoming Transactions</h1>
          <p>Monitor overdue bills, due-today obligations, partial payments, and upcoming recurring schedules.</p>
        </div>
        <Link
          to="/finance/bills-upcoming-transactions/create"
          className="dash-button dash-button-primary"
        >
          <Plus size={16} /> Add Bill
        </Link>
      </div>

      {notice && (
        <div className="at-notice" role="status">
          <span>{notice}</span>
          <button type="button" className="dash-button dash-button-outline" onClick={() => setNotice("")}>
            Dismiss
          </button>
        </div>
      )}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {data && (
        <div className="fin-summary-grid">
          <div className="dash-panel fin-kpi-card">
            <span className="fin-kpi-label">Overdue Bills ({data.overdueCount})</span>
            <span className="fin-kpi-value fin-amount-expense">
              {formatMoney(data.overdueAmount, data.currencySymbol)}
            </span>
            <span className="fin-kpi-sub">Immediate attention needed</span>
          </div>
          <div className="dash-panel fin-kpi-card">
            <span className="fin-kpi-label">Due Today ({data.dueTodayCount})</span>
            <span className="fin-kpi-value">
              {formatMoney(data.dueTodayAmount, data.currencySymbol)}
            </span>
            <span className="fin-kpi-sub">Due this week: {formatMoney(data.dueThisWeekAmount, data.currencySymbol)}</span>
          </div>
          <div className="dash-panel fin-kpi-card">
            <span className="fin-kpi-label">Total Upcoming Obligations</span>
            <span className="fin-kpi-value">
              {formatMoney(data.totalUpcomingObligations, data.currencySymbol)}
            </span>
            <span className="fin-kpi-sub">Due this month: {formatMoney(data.dueThisMonthAmount, data.currencySymbol)}</span>
          </div>
          <div className="dash-panel fin-kpi-card">
            <span className="fin-kpi-label">Paid This Month ({data.paidThisMonthCount})</span>
            <span className="fin-kpi-value fin-amount-income">
              {formatMoney(data.paidThisMonthAmount, data.currencySymbol)}
            </span>
            <span className="fin-kpi-sub">{data.reportingCurrency} reporting</span>
          </div>
        </div>
      )}

      <div className="dash-panel at-filters">
        <div className="at-field">
          <label htmlFor="bl-status-filt">Filter by Status</label>
          <select
            id="bl-status-filt"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
          >
            <option value="">All Bills</option>
            <option value="Overdue">Overdue</option>
            <option value="Due Today">Due Today</option>
            <option value="Unpaid">Unpaid</option>
            <option value="Partially Paid">Partially Paid</option>
            <option value="Paid">Paid</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      <div className="dash-panel" style={{ overflowX: "auto", marginBottom: "22px" }}>
        {!data ? (
          <div className="at-load-state"><p>Loading bills...</p></div>
        ) : filtered.length === 0 ? (
          <div className="at-load-state"><p>No bills match your filter.</p></div>
        ) : (
          <table className="at-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Bill Name</th>
                <th>Payee</th>
                <th>Category</th>
                <th>Due Date</th>
                <th>Priority</th>
                <th>Total</th>
                <th>Remaining</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(bill => (
                <tr
                  key={bill.id}
                  className={bill.displayStatus === "Overdue" ? "at-row-overdue" : ""}
                >
                  <td className="at-id-cell">{bill.id}</td>
                  <td>
                    <Link
                      to={`/finance/bills-upcoming-transactions/${bill.id}`}
                      className="at-task-link"
                    >
                      {bill.name}
                    </Link>
                  </td>
                  <td>{bill.payee || "—"}</td>
                  <td>{bill.category}</td>
                  <td className="at-date-cell">{bill.dueDate}</td>
                  <td>
                    <span
                      className={`at-badge at-priority-${bill.priority.toLowerCase()}`}
                    >
                      {bill.priority}
                    </span>
                  </td>
                  <td>
                    {formatMoney(bill.amount, bill.currencySymbol)} {bill.currencyCode}
                  </td>
                  <td className="fin-amount-expense">
                    {formatMoney(bill.remainingBalance, bill.currencySymbol)}
                  </td>
                  <td>
                    <span
                      className={`at-badge ${
                        bill.displayStatus === "Overdue"
                          ? "at-overdue-badge"
                          : bill.displayStatus === "Paid"
                            ? "at-status-completed"
                            : bill.displayStatus === "Due Today" ||
                                bill.displayStatus === "Partially Paid"
                              ? "at-status-on-hold"
                              : "at-status-todo"
                      }`}
                    >
                      {bill.displayStatus}
                    </span>
                  </td>
                  <td>
                    <div className="at-row-actions">
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="View Bill"
                        aria-label={`View ${bill.name}`}
                        onClick={() =>
                          navigate(`/finance/bills-upcoming-transactions/${bill.id}`)
                        }
                      >
                        <Eye size={16} />
                      </button>
                      {bill.status !== "Paid" && bill.status !== "Cancelled" && (
                        <>
                          <button
                            type="button"
                            className="dash-button dash-button-outline at-icon-action"
                            title="Pay Bill"
                            aria-label={`Pay ${bill.name}`}
                            onClick={() => setPayTarget(bill)}
                          >
                            <CreditCard size={16} />
                          </button>
                          <button
                            type="button"
                            className="dash-button dash-button-outline at-icon-action"
                            title="Reschedule Bill"
                            aria-label={`Reschedule ${bill.name}`}
                            onClick={() => setReschedTarget(bill)}
                          >
                            <CalendarClock size={16} />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="Edit Bill"
                        aria-label={`Edit ${bill.name}`}
                        onClick={() =>
                          navigate(
                            `/finance/bills-upcoming-transactions/${bill.id}/edit`,
                          )
                        }
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action at-danger-btn"
                        title="Delete Bill"
                        aria-label={`Delete ${bill.name}`}
                        onClick={() => handleDelete(bill)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {data && data.upcomingRecurring.length > 0 && (
        <div className="dash-panel" style={{ padding: "20px", overflowX: "auto" }}>
          <h3 style={{ margin: "0 0 14px" }}>Upcoming Scheduled Recurring Transactions</h3>
          <table className="at-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Title</th>
                <th>Type</th>
                <th>Next Date</th>
                <th>Amount</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.upcomingRecurring.map(r => (
                <tr key={r.id}>
                  <td className="at-id-cell">{r.id}</td>
                  <td><strong>{r.title}</strong></td>
                  <td>{r.type.toUpperCase()}</td>
                  <td className="at-date-cell">{r.nextOccurrenceDate}</td>
                  <td
                    className={
                      r.type === "income" ? "fin-amount-income" : "fin-amount-expense"
                    }
                  >
                    {formatMoney(r.amount, r.currencySymbol)} {r.currencyCode}
                  </td>
                  <td>
                    <div className="at-row-actions">
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="View Recurring Rule"
                        aria-label={`View schedule ${r.id}`}
                        onClick={() => navigate(`/finance/recurring-transactions/${r.id}`)}
                      >
                        <Eye size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {payTarget && boot && (
        <BillPaymentModal
          bill={payTarget}
          accounts={boot.accounts}
          paymentMethods={boot.paymentMethods}
          onClose={() => setPayTarget(null)}
          onPaid={() => {
            setPayTarget(null);
            setNotice("Bill payment recorded and linked expense added.");
            setReloadKey(k => k + 1);
          }}
        />
      )}

      {reschedTarget && (
        <RescheduleBillModal
          bill={reschedTarget}
          onClose={() => setReschedTarget(null)}
          onRescheduled={() => {
            setReschedTarget(null);
            setNotice("Bill rescheduled.");
            setReloadKey(k => k + 1);
          }}
        />
      )}
    </section>
  );
}
