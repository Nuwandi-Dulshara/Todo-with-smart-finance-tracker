import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink } from "lucide-react";
import {
  financeRequest,
  formatDateTime,
  parsePositiveRecordId,
  type TransactionActivityItem,
} from "../../../lib/financeApi";
import "../Finance.css";

export default function ViewTransactionActivity() {
  const { activityId } = useParams();
  const id = parsePositiveRecordId(activityId);
  const [item, setItem] = useState<TransactionActivityItem | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    financeRequest<TransactionActivityItem>(`/history/${id}`, {
      signal: ctrl.signal,
    })
      .then(setItem)
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load activity.");
        }
      });
    return () => ctrl.abort();
  }, [id]);

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Activity Log Entry {item ? `#${item.id}` : ""}</h1>
          <p>Immutable read-only audit log record.</p>
        </div>
        <div className="fin-header-actions">
          {item?.recordAvailable && item.recordRoute && (
            <Link to={item.recordRoute} className="dash-button dash-button-primary">
              <ExternalLink size={16} /> Open Linked Record
            </Link>
          )}
          <Link to="/finance/transaction-history" className="dash-button dash-button-outline">
            <ArrowLeft size={16} /> Back to History
          </Link>
        </div>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {item && (
        <div className="dash-panel fin-detail-grid">
          <div className="fin-detail-item">
            <span>Activity ID</span>
            <strong>{item.id}</strong>
          </div>
          <div className="fin-detail-item">
            <span>Activity Type</span>
            <strong>{item.activityType}</strong>
          </div>
          <div className="fin-detail-item">
            <span>Record Type</span>
            <strong>{item.recordType}</strong>
          </div>
          <div className="fin-detail-item">
            <span>Target Record</span>
            <strong>
              #{item.displayId} — {item.recordTitle || "—"}
            </strong>
          </div>
          <div className="fin-detail-item">
            <span>Account</span>
            <strong>{item.accountName || "—"}</strong>
          </div>
          <div className="fin-detail-item">
            <span>Category</span>
            <strong>{item.categoryName || "—"}</strong>
          </div>
          <div className="fin-detail-item">
            <span>Performed By</span>
            <strong>{item.performedBy}</strong>
          </div>
          <div className="fin-detail-item">
            <span>Timestamp</span>
            <strong>{formatDateTime(item.createdAt)}</strong>
          </div>
          <div className="fin-detail-item" style={{ gridColumn: "1 / -1" }}>
            <span>Description</span>
            <strong>{item.description}</strong>
          </div>
          {item.previousValue && (
            <div className="fin-detail-item">
              <span>Previous Value</span>
              <strong>{item.previousValue}</strong>
            </div>
          )}
          {item.newValue && (
            <div className="fin-detail-item">
              <span>New Value</span>
              <strong>{item.newValue}</strong>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

