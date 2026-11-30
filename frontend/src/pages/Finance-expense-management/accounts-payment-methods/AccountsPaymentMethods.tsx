import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRightLeft, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import Swal from "sweetalert2";
import {
  financeRequest,
  formatMoney,
  type AccountTransferItem,
  type FinanceAccountItem,
  type PaymentMethodItem,
} from "../../../lib/financeApi";
import AccountTransfers from "./AccountTransfers";
import PaymentMethods from "./PaymentMethods";
import "../Finance.css";

export default function AccountsPaymentMethods() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = (searchParams.get("tab") || "accounts") as
    | "accounts"
    | "methods"
    | "transfers";

  const [accounts, setAccounts] = useState<FinanceAccountItem[] | null>(null);
  const [methods, setMethods] = useState<PaymentMethodItem[]>([]);
  const [transfers, setTransfers] = useState<AccountTransferItem[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string>(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<FinanceAccountItem[]>("/accounts", { signal: ctrl.signal }),
      financeRequest<PaymentMethodItem[]>("/payment-methods", { signal: ctrl.signal }),
      financeRequest<AccountTransferItem[]>("/transfers", { signal: ctrl.signal }),
    ])
      .then(([accs, pms, trs]) => {
        setAccounts(accs);
        setMethods(pms);
        setTransfers(trs);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load accounts.");
        }
      });
    return () => ctrl.abort();
  }, [reloadKey]);

  const reportingCurr = accounts?.[0]?.reportingCurrency ?? "USD";
  const totalCombined = (accounts ?? [])
    .filter(a => a.status === "Active")
    .reduce((sum, a) => sum + a.convertedBalance, 0);

  async function handleDeleteAccount(acc: FinanceAccountItem) {
    const res = await Swal.fire({
      title: `Delete "${acc.name}"?`,
      text: "Accounts with recorded transactions or transfers are protected; deactivate them instead.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete Account",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/accounts/${acc.id}`, { method: "DELETE" });
      setNotice(`Account "${acc.name}" deleted.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete account.");
    }
  }

  async function handleDeleteMethod(pm: PaymentMethodItem) {
    const res = await Swal.fire({
      title: `Delete "${pm.name}"?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete Method",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/payment-methods/${pm.id}`, { method: "DELETE" });
      setNotice(`Payment method "${pm.name}" deleted.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete payment method.");
    }
  }

  async function handleDeleteTransfer(tr: AccountTransferItem) {
    const res = await Swal.fire({
      title: `Delete Transfer #${tr.id}?`,
      text: "Both linked account legs will be soft-deleted and reversed atomically.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete Transfer",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/transfers/${tr.id}`, { method: "DELETE" });
      setNotice(`Transfer #${tr.id} deleted and both account balances reversed.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete transfer.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Accounts & Payment Methods</h1>
          <p>Manage bank accounts, cash wallets, payment cards, and internal cross-account transfers.</p>
        </div>
        <div className="fin-header-actions">
          <Link
            to="/finance/accounts-payment-methods/transfers/create"
            className="dash-button dash-button-outline"
          >
            <ArrowRightLeft size={16} /> Transfer Funds
          </Link>
          <Link
            to="/finance/accounts-payment-methods/payment-methods/create"
            className="dash-button dash-button-outline"
          >
            <Plus size={16} /> Add Payment Method
          </Link>
          <Link
            to="/finance/accounts-payment-methods/accounts/create"
            className="dash-button dash-button-primary"
          >
            <Plus size={16} /> Add Account
          </Link>
        </div>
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

      <div className="fin-summary-grid">
        <div className="dash-panel fin-kpi-card">
          <span className="fin-kpi-label">Combined Active Balance</span>
          <span className="fin-kpi-value">
            {formatMoney(totalCombined, "")} {reportingCurr}
          </span>
          <span className="fin-kpi-sub">Converted to default workspace currency</span>
        </div>
        <div className="dash-panel fin-kpi-card">
          <span className="fin-kpi-label">Financial Accounts</span>
          <span className="fin-kpi-value">{accounts?.length ?? 0}</span>
          <span className="fin-kpi-sub">
            {accounts?.filter(a => a.status === "Active").length ?? 0} active
          </span>
        </div>
        <div className="dash-panel fin-kpi-card">
          <span className="fin-kpi-label">Payment Methods</span>
          <span className="fin-kpi-value">{methods.length}</span>
          <span className="fin-kpi-sub">Cards, wallets & bank rails</span>
        </div>
        <div className="dash-panel fin-kpi-card">
          <span className="fin-kpi-label">Account Transfers</span>
          <span className="fin-kpi-value">{transfers.length}</span>
          <span className="fin-kpi-sub">Atomic dual-leg transfers</span>
        </div>
      </div>

      <div className="fin-tabs">
        <button
          type="button"
          className={`fin-tab ${activeTab === "accounts" ? "is-active" : ""}`}
          onClick={() => setSearchParams({ tab: "accounts" })}
        >
          Accounts ({accounts?.length ?? 0})
        </button>
        <button
          type="button"
          className={`fin-tab ${activeTab === "methods" ? "is-active" : ""}`}
          onClick={() => setSearchParams({ tab: "methods" })}
        >
          Payment Methods ({methods.length})
        </button>
        <button
          type="button"
          className={`fin-tab ${activeTab === "transfers" ? "is-active" : ""}`}
          onClick={() => setSearchParams({ tab: "transfers" })}
        >
          Account Transfers ({transfers.length})
        </button>
      </div>

      {activeTab === "accounts" && (
        <div className="dash-panel" style={{ overflowX: "auto" }}>
          {!accounts ? (
            <div className="at-load-state"><p>Loading accounts...</p></div>
          ) : accounts.length === 0 ? (
            <div className="at-load-state"><p>No accounts yet. Click Add Account to start.</p></div>
          ) : (
            <table className="at-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Account Name</th>
                  <th>Type</th>
                  <th>Institution</th>
                  <th>Opening</th>
                  <th>Current Balance</th>
                  <th>Transactions</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map(acc => (
                  <tr key={acc.id}>
                    <td className="at-id-cell">{acc.id}</td>
                    <td>
                      <div className="at-title-wrap">
                        <span
                          className="fin-color-swatch"
                          style={{ backgroundColor: acc.color }}
                        />
                        <Link
                          to={`/finance/accounts-payment-methods/accounts/${acc.id}`}
                          className="at-task-link"
                        >
                          {acc.name}
                        </Link>
                        {acc.isDefault && (
                          <span className="at-badge at-priority-low">Default</span>
                        )}
                      </div>
                    </td>
                    <td>{acc.accountType}</td>
                    <td>{acc.institution || "—"}</td>
                    <td>{formatMoney(acc.openingBalance, acc.currencySymbol)}</td>
                    <td className="fin-amount-neutral">
                      {formatMoney(acc.currentBalance, acc.currencySymbol)} {acc.currencyCode}
                    </td>
                    <td>{acc.transactionCount}</td>
                    <td>
                      <span
                        className={`at-badge ${
                          acc.status === "Active" ? "at-status-completed" : "at-status-todo"
                        }`}
                      >
                        {acc.status}
                      </span>
                    </td>
                    <td>
                      <div className="at-row-actions">
                        <button
                          type="button"
                          className="dash-button dash-button-outline at-icon-action"
                          title="View Account"
                          aria-label={`View ${acc.name}`}
                          onClick={() =>
                            navigate(`/finance/accounts-payment-methods/accounts/${acc.id}`)
                          }
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          type="button"
                          className="dash-button dash-button-outline at-icon-action"
                          title="Edit Account"
                          aria-label={`Edit ${acc.name}`}
                          onClick={() =>
                            navigate(
                              `/finance/accounts-payment-methods/accounts/${acc.id}/edit`,
                            )
                          }
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          className="dash-button dash-button-outline at-icon-action at-danger-btn"
                          title="Delete Account"
                          aria-label={`Delete ${acc.name}`}
                          onClick={() => handleDeleteAccount(acc)}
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
      )}

      {activeTab === "methods" && (
        <PaymentMethods items={methods} onDelete={handleDeleteMethod} />
      )}

      {activeTab === "transfers" && (
        <AccountTransfers items={transfers} onDelete={handleDeleteTransfer} />
      )}
    </section>
  );
}
