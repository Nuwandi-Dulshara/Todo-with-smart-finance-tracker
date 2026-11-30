import { Trash2 } from "lucide-react";
import { formatMoney, type AccountTransferItem } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  items?: AccountTransferItem[];
  onDelete?: (item: AccountTransferItem) => void;
};

export default function AccountTransfers({ items = [], onDelete }: Props) {
  if (items.length === 0) {
    return (
      <div className="dash-panel at-load-state">
        <p>No internal account transfers recorded yet.</p>
      </div>
    );
  }

  return (
    <div className="dash-panel" style={{ overflowX: "auto" }}>
      <table className="at-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Date</th>
            <th>From Account</th>
            <th>To Account</th>
            <th>Debited</th>
            <th>Credited</th>
            <th>Fee</th>
            <th>Rate</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map(tr => (
            <tr key={tr.id}>
              <td className="at-id-cell">{tr.id}</td>
              <td className="at-date-cell">{tr.transferDate}</td>
              <td><strong>{tr.fromAccountName}</strong></td>
              <td><strong>{tr.toAccountName}</strong></td>
              <td className="fin-amount-expense">
                -{formatMoney(tr.amount, "")} {tr.fromCurrency}
              </td>
              <td className="fin-amount-income">
                +{formatMoney(tr.convertedAmount, "")} {tr.toCurrency}
              </td>
              <td>
                {tr.feeAmount > 0
                  ? `${formatMoney(tr.feeAmount, "")} ${tr.fromCurrency}`
                  : "—"}
              </td>
              <td>{tr.exchangeRate.toFixed(4)}</td>
              <td>
                <div className="at-row-actions">
                  {onDelete && (
                    <button
                      type="button"
                      className="dash-button dash-button-outline at-icon-action at-danger-btn"
                      title="Delete Transfer (Reverses Both Legs)"
                      aria-label={`Delete transfer ${tr.id}`}
                      onClick={() => onDelete(tr)}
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
    </div>
  );
}

