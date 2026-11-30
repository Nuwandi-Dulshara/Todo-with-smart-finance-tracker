import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRightLeft, Pencil, Plus, RefreshCw, Star, Trash2 } from "lucide-react";
import Swal from "sweetalert2";
import {
  financeRequest,
  formatDateTime,
  formatMoney,
  type CurrencyItem,
  type ExchangeRateHistoryItem,
} from "../../../lib/financeApi";
import ExchangeRateHistory from "./ExchangeRateHistory";
import "../Finance.css";

export default function CurrencyManagement() {
  const navigate = useNavigate();
  const location = useLocation();
  const [currencies, setCurrencies] = useState<CurrencyItem[] | null>(null);
  const [history, setHistory] = useState<ExchangeRateHistoryItem[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string>(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [reloadKey, setReloadKey] = useState(0);
  const [syncing, setSyncing] = useState(false);

  // Converter widget state
  const [convFrom, setConvFrom] = useState("");
  const [convTo, setConvTo] = useState("");
  const [convAmount, setConvAmount] = useState("100");
  const [convResult, setConvResult] = useState<{
    convertedAmount: number;
    exchangeRateUsed: number;
    toCurrency: string;
    precision: number;
  } | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([
      financeRequest<CurrencyItem[]>("/currencies", { signal: ctrl.signal }),
      financeRequest<ExchangeRateHistoryItem[]>("/currencies/history/all", {
        signal: ctrl.signal,
      }),
    ])
      .then(([currList, histList]) => {
        setCurrencies(currList);
        setHistory(histList);
        if (currList.length > 0) {
          setConvFrom(prev => prev || currList[0].code);
          setConvTo(prev => prev || (currList[1]?.code ?? currList[0].code));
        }
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load currencies.");
        }
      });
    return () => ctrl.abort();
  }, [reloadKey]);

  const defaultCurrency = currencies?.find(c => c.isDefault) ?? currencies?.[0];

  async function handleSyncRates() {
    setSyncing(true);
    setError("");
    try {
      const res = await financeRequest<{ message: string }>("/currencies/sync-rates", {
        method: "POST",
      });
      setNotice(res.message);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Live rate sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleSetDefault(item: CurrencyItem) {
    try {
      await financeRequest(`/currencies/${item.id}/set-default`, { method: "POST" });
      setNotice(`${item.code} is now your default workspace currency.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to set default currency.");
    }
  }

  async function handleDelete(item: CurrencyItem) {
    const confirm = await Swal.fire({
      title: `Delete ${item.code}?`,
      text: "Currencies with existing transactions or accounts cannot be deleted.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete Currency",
    });
    if (!confirm.isConfirmed) return;
    try {
      await financeRequest(`/currencies/${item.id}`, { method: "DELETE" });
      setNotice(`Currency ${item.code} deleted.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete currency.");
    }
  }

  async function handleConvert(e: FormEvent) {
    e.preventDefault();
    setError("");
    const amt = Number(convAmount);
    if (!convFrom || !convTo || !Number.isFinite(amt) || amt <= 0) {
      setError("Enter a positive amount to convert.");
      return;
    }
    try {
      const res = await financeRequest<{
        convertedAmount: number;
        exchangeRateUsed: number;
        toCurrency: string;
        precision: number;
      }>("/currencies/convert", {
        method: "POST",
        body: { fromCurrency: convFrom, toCurrency: convTo, amount: amt },
      });
      setConvResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Conversion failed.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Currency Management</h1>
          <p>Manage workspace currencies, default reporting currency, live exchange rates, and conversions.</p>
        </div>
        <div className="fin-header-actions">
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={handleSyncRates}
            disabled={syncing}
          >
            <RefreshCw size={16} /> {syncing ? "Syncing Rates..." : "Update Live Rates"}
          </button>
          <Link to="/finance/currency-management/create" className="dash-button dash-button-primary">
            <Plus size={16} /> Add Currency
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
          <span className="fin-kpi-label">Default Reporting Currency</span>
          <span className="fin-kpi-value">
            {defaultCurrency ? `${defaultCurrency.code} (${defaultCurrency.symbol})` : "—"}
          </span>
          <span className="fin-kpi-sub">{defaultCurrency?.name ?? "Base currency"}</span>
        </div>
        <div className="dash-panel fin-kpi-card">
          <span className="fin-kpi-label">Configured Currencies</span>
          <span className="fin-kpi-value">{currencies?.length ?? 0}</span>
          <span className="fin-kpi-sub">
            {currencies?.filter(c => c.status === "Active").length ?? 0} active
          </span>
        </div>
        <div className="dash-panel fin-kpi-card">
          <span className="fin-kpi-label">Rate History Logs</span>
          <span className="fin-kpi-value">{history.length}</span>
          <span className="fin-kpi-sub">Historical snapshots preserved</span>
        </div>
      </div>

      {currencies && currencies.length > 0 && (
        <form className="dash-panel at-filters" onSubmit={handleConvert}>
          <div className="at-field">
            <label htmlFor="conv-amt">Converter Amount</label>
            <input
              id="conv-amt"
              type="number"
              step="0.01"
              min="0.01"
              value={convAmount}
              onChange={e => setConvAmount(e.target.value)}
            />
          </div>
          <div className="at-field">
            <label htmlFor="conv-from">From Currency</label>
            <select id="conv-from" value={convFrom} onChange={e => setConvFrom(e.target.value)}>
              {currencies.map(c => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="conv-to">To Currency</label>
            <select id="conv-to" value={convTo} onChange={e => setConvTo(e.target.value)}>
              {currencies.map(c => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="dash-button dash-button-primary">
            <ArrowRightLeft size={16} /> Convert
          </button>
          {convResult && (
            <div style={{ padding: "8px 12px", fontWeight: 600 }}>
              Result:{" "}
              <span className="fin-amount-income">
                {formatMoney(
                  convResult.convertedAmount,
                  currencies.find(c => c.code === convResult.toCurrency)?.symbol ?? "",
                  convResult.precision,
                )}{" "}
                {convResult.toCurrency}
              </span>{" "}
              <span style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                (1 {convFrom} = {convResult.exchangeRateUsed.toFixed(6)} {convResult.toCurrency})
              </span>
            </div>
          )}
        </form>
      )}

      <div className="dash-panel" style={{ overflowX: "auto", marginBottom: "22px" }}>
        {!currencies ? (
          <div className="at-load-state"><p>Loading currencies...</p></div>
        ) : (
          <table className="at-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Code</th>
                <th>Name</th>
                <th>Symbol</th>
                <th>Exchange Rate</th>
                <th>Precision</th>
                <th>Usage</th>
                <th>Status</th>
                <th>Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {currencies.map(item => (
                <tr key={item.id}>
                  <td className="at-id-cell">{item.id}</td>
                  <td>
                    <strong>{item.code}</strong>{" "}
                    {item.isDefault && (
                      <span className="at-badge at-status-completed" style={{ marginLeft: "6px" }}>
                        Default
                      </span>
                    )}
                  </td>
                  <td>{item.name}</td>
                  <td><strong>{item.symbol}</strong></td>
                  <td className="fin-amount-neutral">
                    1 {item.code} = {item.exchangeRate.toFixed(6)} {item.baseCurrencyCode}
                  </td>
                  <td>{item.decimalPrecision}</td>
                  <td>
                    {item.accountCount} acct / {item.transactionCount} tx
                  </td>
                  <td>
                    <span
                      className={`at-badge ${
                        item.status === "Active" ? "at-status-completed" : "at-status-todo"
                      }`}
                    >
                      {item.status}
                    </span>
                  </td>
                  <td className="at-date-cell">{formatDateTime(item.lastUpdatedAt)}</td>
                  <td>
                    <div className="at-row-actions">
                      {!item.isDefault && (
                        <button
                          type="button"
                          className="dash-button dash-button-outline at-icon-action"
                          title="Set as Default Currency"
                          aria-label={`Set ${item.code} as default`}
                          onClick={() => handleSetDefault(item)}
                        >
                          <Star size={16} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="dash-button dash-button-outline at-icon-action"
                        title="Edit Currency"
                        aria-label={`Edit ${item.code}`}
                        onClick={() => navigate(`/finance/currency-management/${item.id}/edit`)}
                      >
                        <Pencil size={16} />
                      </button>
                      {!item.isDefault && (
                        <button
                          type="button"
                          className="dash-button dash-button-outline at-icon-action at-danger-btn"
                          title="Delete Currency"
                          aria-label={`Delete ${item.code}`}
                          onClick={() => handleDelete(item)}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ExchangeRateHistory items={history} />
    </section>
  );
}
