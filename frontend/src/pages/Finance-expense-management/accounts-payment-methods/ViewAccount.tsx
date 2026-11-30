import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Eye, Pencil, Scale } from "lucide-react";
import {
  financeRequest,
  formatDateTime,
  formatMoney,
  parsePositiveRecordId,
  type FinanceAccountItem,
  type TransactionListResponse,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function ViewAccount() {
  const { accountId } = useParams();
  const id = parsePositiveRecordId(accountId);
  const navigate = useNavigate();

  const [account, setAccount] = useState<FinanceAccountItem | null>(null);
  const [txData, setTxData] = useState<TransactionListResponse | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  // Balance adjustment modal
  const [showAdjust, setShowAdjust] = useState(false);
  const [targetBalance, setTargetBalance] = useState("");
  const [reason, setReason] = useState("Manual balance reconciliation");
  const [adjusting, setAdjusting] = useState(false);

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<FinanceAccountItem>(`/accounts/${id}`, { signal: ctrl.signal }),
      financeRequest<TransactionListResponse>(
        `/transactions?bucket=non_deleted&accountId=${id}&pageSize=50`,
        { signal: ctrl.signal },
      ),
    ])
      .then(([acc, txs]) => {
        setAccount(acc);
        setTxData(txs);
        setTargetBalance(String(acc.currentBalance));
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load account details.");
        }
      });
    return () => ctrl.abort();
  }, [id, reloadKey]);

  async function handleAdjustBalance(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    setAdjusting(true);
    setError("");
    try {
      await financeRequest(`/accounts/${id}/adjust-balance`, {
        method: "POST",
        body: {
          targetBalance: Number(targetBalance),
          reason: reason.trim() || "Manual balance reconciliation",
        },
      });
      setShowAdjust(false);
      setNotice("Account balance reconciled with an audited adjustment transaction.");
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to adjust balance.");
    } finally {
      setAdjusting(false);
    }
  }

  if (!id) {
    return (
      <section className="finance-section">
        <div className="at-alert-error">Invalid account ID.</div>
      </section>
    );
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>{account ? `${account.name} (#${account.id})` : "Account Details"}</h1>
          <p>Real-time ledger balance, inflows, outflows, and full account statement.</p>
        </div>
        <div className="fin-header-actions">
          {account && account.status === "Active" && (
            <button
              type="button"
              className="dash-button dash-button-outline"
              onClick={() => setShowAdjust(true)}
            >
              <Scale size={16} /> Reconcile Balance
            </button>
          )}
          {account && (
            <Link
              to={`/finance/accounts-payment-methods/accounts/${account.id}/edit`}
              className="dash-button dash-button-primary"
            >
              <Pencil size={16} /> Edit Account
            </Link>
          )}
          <Link to="/finance/accounts-payment-methods" className="dash-button dash-button-outline">
            <ArrowLeft size={16} /> Back
          </Link>
        </div>
      </div>

      {notice && <div className="at-notice" role="status">{notice}</div>}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {account && (
        <>
          <div className="fin-summary-grid">
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Current Balance</span>
              <span className="fin-kpi-value">
                {formatMoney(account.currentBalance, account.currencySymbol)} {account.currencyCode}
              </span>
              {account.currencyCode !== account.reportingCurrency && (
                <span className="fin-kpi-sub">
                  ≈ {formatMoney(account.convertedBalance, "")} {account.reportingCurrency}
                </span>
              )}
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Opening Balance</span>
              <span className="fin-kpi-value">
                {formatMoney(account.openingBalance, account.currencySymbol)}
              </span>
              <span className="fin-kpi-sub">{account.accountType}</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Completed Inflows</span>
              <span className="fin-kpi-value fin-amount-income">
                +{formatMoney(account.inflowTotal, account.currencySymbol)}
              </span>
              <span className="fin-kpi-sub">Deposits & transfers in</span>
            </div>
            <div className="dash-panel fin-kpi-card">
              <span className="fin-kpi-label">Completed Outflows</span>
              <span className="fin-kpi-value fin-amount-expense">
                -{formatMoney(account.outflowTotal, account.currencySymbol)}
              </span>
              <span className="fin-kpi-sub">Withdrawals & transfers out</span>
            </div>
          </div>

          <div className="dash-panel fin-detail-grid" style={{ marginBottom: "22px" }}>
            <div className="fin-detail-item">
              <span>Account ID</span>
              <strong>{account.id}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Institution</span>
              <strong>{account.institution || "—"}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Reference</span>
              <strong>{account.accountNumberMasked || "—"}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Status</span>
              <strong>{account.status}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Created</span>
              <strong>{formatDateTime(account.createdAt)}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Description</span>
              <strong>{account.description || "—"}</strong>
            </div>
          </div>

          <div className="dash-panel" style={{ padding: "20px", overflowX: "auto" }}>
            <h3 style={{ margin: "0 0 14px" }}>Recent Account Statement ({txData?.total ?? 0})</h3>
            {!txData || txData.items.length === 0 ? (
              <p style={{ color: "var(--text-secondary)", margin: 0 }}>
                No transactions recorded on this account yet.
              </p>
            ) : (
              <table className="at-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Date</th>
                    <th>Title</th>
                    <th>Category</th>
                    <th>Status</th>
                    <th>Account Impact</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {txData.items.map(tx => (
                    <tr key={tx.id}>
                      <td className="at-id-cell">{tx.id}</td>
                      <td className="at-date-cell">{tx.date}</td>
                      <td><strong>{tx.title}</strong></td>
                      <td>{tx.category}</td>
                      <td>
                        <span
                          className={`at-badge ${
                            tx.status === "Completed"
                              ? "at-status-completed"
                              : tx.status === "Pending"
                                ? "at-status-on-hold"
                                : "at-status-cancelled"
                          }`}
                        >
                          {tx.status}
                        </span>
                      </td>
                      <td
                        className={
                          tx.type === "income" ? "fin-amount-income" : "fin-amount-expense"
                        }
                      >
                        {tx.type === "income" ? "+" : "-"}
                        {formatMoney(tx.accountAmount, account.currencySymbol)}
                      </td>
                      <td>
                        <div className="at-row-actions">
                          <button
                            type="button"
                            className="dash-button dash-button-outline at-icon-action"
                            title="View Transaction"
                            aria-label={`View transaction ${tx.id}`}
                            onClick={() => navigate(`/finance/all-transactions/${tx.id}`)}
                          >
                            <Eye size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {showAdjust && account && (
        <div className="fin-modal-backdrop" role="dialog" aria-modal="true">
          <form className="dash-panel fin-modal-card" onSubmit={handleAdjustBalance}>
            <div className="fin-modal-header">
              <h2>Reconcile Balance — {account.name}</h2>
            </div>
            <div className="at-field" style={{ marginBottom: "14px" }}>
              <label htmlFor="adj-bal">New Target Balance ({account.currencyCode}) *</label>
              <input
                id="adj-bal"
                type="number"
                step="0.01"
                value={targetBalance}
                onChange={e => setTargetBalance(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="adj-reason">Reconciliation Reason *</label>
              <input
                id="adj-reason"
                type="text"
                maxLength={500}
                value={reason}
                onChange={e => setReason(e.target.value)}
                required
              />
            </div>
            <div className="fin-form-actions">
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={() => setShowAdjust(false)}
              >
                Cancel
              </button>
              <button type="submit" className="dash-button dash-button-primary" disabled={adjusting}>
                {adjusting ? "Applying..." : "Apply Adjustment"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

