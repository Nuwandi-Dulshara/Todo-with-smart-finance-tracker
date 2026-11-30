import { formatDateTime, type ExchangeRateHistoryItem } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  items?: ExchangeRateHistoryItem[];
};

export default function ExchangeRateHistory({ items = [] }: Props) {
  if (items.length === 0) {
    return (
      <div className="dash-panel fin-chart-card">
        <h3>Exchange Rate History</h3>
        <p style={{ color: "var(--text-secondary)", margin: 0 }}>
          No exchange rate changes recorded yet.
        </p>
      </div>
    );
  }

  return (
    <div className="dash-panel" style={{ padding: "20px" }}>
      <h3 style={{ margin: "0 0 14px", fontSize: "16px" }}>Exchange Rate History</h3>
      <div style={{ overflowX: "auto" }}>
        <table className="at-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Currency</th>
              <th>Rate</th>
              <th>Source</th>
              <th>Recorded At</th>
            </tr>
          </thead>
          <tbody>
            {items.map(row => (
              <tr key={row.id}>
                <td className="at-id-cell">{row.id}</td>
                <td>
                  <strong>{row.currencyCode}</strong>
                </td>
                <td className="fin-amount-neutral">
                  1 {row.currencyCode} = {row.rate.toFixed(6)} {row.baseCurrencyCode}
                </td>
                <td>
                  <span className="at-badge at-priority-low">{row.source}</span>
                </td>
                <td className="at-date-cell">{formatDateTime(row.recordedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

