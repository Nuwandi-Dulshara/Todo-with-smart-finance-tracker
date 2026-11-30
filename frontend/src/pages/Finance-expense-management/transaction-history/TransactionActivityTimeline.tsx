import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  financeRequest,
  formatDateTime,
  type TransactionActivityItem,
  type TransactionHistoryListResponse,
} from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  transactionId?: number;
};

export default function TransactionActivityTimeline({ transactionId }: Props) {
  const [items, setItems] = useState<TransactionActivityItem[] | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = transactionId ? `?transactionId=${transactionId}&pageSize=30` : "?pageSize=15";
    financeRequest<TransactionHistoryListResponse>(`/history${qs}`, {
      signal: ctrl.signal,
    })
      .then(res => setItems(res.items))
      .catch(() => {
        if (!ctrl.signal.aborted) setItems([]);
      });
    return () => ctrl.abort();
  }, [transactionId]);

  return (
    <div className="dash-panel" style={{ padding: "20px" }}>
      <h3 style={{ margin: "0 0 14px", fontSize: "16px" }}>Audit Activity Timeline</h3>
      {!items ? (
        <p style={{ color: "var(--text-secondary)", margin: 0 }}>Loading activity...</p>
      ) : items.length === 0 ? (
        <p style={{ color: "var(--text-secondary)", margin: 0 }}>
          No activity logs recorded yet.
        </p>
      ) : (
        <div className="fin-timeline">
          {items.map(act => (
            <div key={act.id} className="fin-timeline-item">
              <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                <strong>
                  <Link to={`/finance/transaction-history/${act.id}`} className="at-task-link">
                    {act.activityType}
                  </Link>
                </strong>
                <span style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                  {formatDateTime(act.createdAt)} • {act.performedBy}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: "13.5px" }}>{act.description}</p>
              {(act.previousValue || act.newValue) && (
                <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                  {act.previousValue && <span>Before: {act.previousValue} </span>}
                  {act.newValue && <span>→ After: {act.newValue}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

