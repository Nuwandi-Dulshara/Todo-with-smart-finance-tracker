import { useNavigate } from "react-router-dom";
import { Pencil, Trash2 } from "lucide-react";
import type { PaymentMethodItem } from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  items?: PaymentMethodItem[];
  onDelete?: (item: PaymentMethodItem) => void;
};

export default function PaymentMethods({ items = [], onDelete }: Props) {
  const navigate = useNavigate();

  if (items.length === 0) {
    return (
      <div className="dash-panel at-load-state">
        <p>No payment methods configured yet.</p>
      </div>
    );
  }

  return (
    <div className="dash-panel" style={{ overflowX: "auto" }}>
      <table className="at-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Method Name</th>
            <th>Type</th>
            <th>Linked Account</th>
            <th>Transactions</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map(pm => (
            <tr key={pm.id}>
              <td className="at-id-cell">{pm.id}</td>
              <td>
                <strong>{pm.name}</strong>
                {pm.description && <p className="at-desc-snippet">{pm.description}</p>}
              </td>
              <td>{pm.methodType}</td>
              <td>{pm.linkedAccountName || "—"}</td>
              <td>{pm.transactionCount}</td>
              <td>
                <span
                  className={`at-badge ${
                    pm.status === "Active" ? "at-status-completed" : "at-status-todo"
                  }`}
                >
                  {pm.status}
                </span>
              </td>
              <td>
                <div className="at-row-actions">
                  <button
                    type="button"
                    className="dash-button dash-button-outline at-icon-action"
                    title="Edit Payment Method"
                    aria-label={`Edit ${pm.name}`}
                    onClick={() =>
                      navigate(`/finance/accounts-payment-methods/payment-methods/${pm.id}/edit`)
                    }
                  >
                    <Pencil size={16} />
                  </button>
                  {onDelete && (
                    <button
                      type="button"
                      className="dash-button dash-button-outline at-icon-action at-danger-btn"
                      title="Delete Payment Method"
                      aria-label={`Delete ${pm.name}`}
                      onClick={() => onDelete(pm)}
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

