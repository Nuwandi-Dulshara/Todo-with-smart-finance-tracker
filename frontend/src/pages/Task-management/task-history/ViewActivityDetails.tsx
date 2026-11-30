import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  formatDisplayDateTime,
  TASKS_PATH,
  type TaskHistoryItem,
} from "../all-tasks/taskApi";
import { parseRecordId } from "../all-tasks/taskValidation";
import { HISTORY_PATH, historyApi } from "./historyApi";
import "../all-tasks/AllTasks.css";
import "./TaskHistory.css";

export default function ViewActivityDetails() {
  const { activityId: rawId = "" } = useParams();
  const activityId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [result, setResult] = useState<{
    key: string;
    item?: TaskHistoryItem;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (activityId === null) return;
    const controller = new AbortController();
    historyApi
      .get(activityId, controller.signal)
      .then((item) => {
        if (!controller.signal.aborted) setResult({ key: rawId, item });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof DashboardApiError && reason.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setResult({
          key: rawId,
          error:
            reason instanceof Error
              ? reason.message
              : "Unable to load activity details.",
        });
      });
    return () => controller.abort();
  }, [activityId, navigate, rawId]);

  const current =
    activityId === null
      ? { key: rawId, error: "Activity record not found." }
      : result?.key === rawId
        ? result
        : null;
  const item = current?.item;

  const rawDiffs =
    item?.changes && typeof item.changes === "object" && "diffs" in item.changes
      ? (item.changes.diffs as Record<string, { previous: string; new: string }>)
      : null;
  const changedFields =
    item?.changes && Array.isArray(item.changes.fields)
      ? (item.changes.fields as string[])
      : rawDiffs
        ? Object.keys(rawDiffs)
        : [];

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Activity Details</h1>
          <p>Audit log record showing previous and updated task values.</p>
        </div>
        <Link className="dash-button dash-button-outline" to={HISTORY_PATH}>
          <ArrowLeft size={17} />
          Back to Task History
        </Link>
      </div>

      {item ? (
        <div className="dash-panel at-detail-card">
          <div className="at-detail-title-row">
            <div>
              <span className="at-id-chip">Activity ID #{item.id}</span>
              <h2 className="at-detail-title">{item.activityType}</h2>
            </div>
            <span className="at-badge at-status-in-progress">
              {item.performedBy}
            </span>
          </div>

          <dl className="at-meta-grid">
            <div>
              <dt>Activity ID</dt>
              <dd>{item.id}</dd>
            </div>
            <div>
              <dt>Task ID</dt>
              <dd>{item.taskDisplayId}</dd>
            </div>
            <div>
              <dt>Task Name</dt>
              <dd>
                {item.taskId ? (
                  <Link
                    className="at-task-link"
                    to={`${TASKS_PATH}/${item.taskId}`}
                  >
                    {item.taskName}
                  </Link>
                ) : (
                  item.taskName
                )}
              </dd>
            </div>
            <div>
              <dt>Activity Type</dt>
              <dd>{item.activityType}</dd>
            </div>
            <div>
              <dt>Performed By</dt>
              <dd>{item.performedBy}</dd>
            </div>
            <div>
              <dt>Activity Date &amp; Time</dt>
              <dd>{formatDisplayDateTime(item.createdAt)}</dd>
            </div>
            <div>
              <dt>Changed Fields</dt>
              <dd>
                {changedFields.length > 0 ? changedFields.join(", ") : "—"}
              </dd>
            </div>
            <div>
              <dt>Category</dt>
              <dd>{item.categoryName || "—"}</dd>
            </div>
          </dl>

          <div className="at-detail-section">
            <h3>Activity Description</h3>
            <p className="at-detail-prose">{item.summary}</p>
          </div>

          <div className="th-comparison-grid">
            <div className="th-compare-box th-compare-prev">
              <h4>Previous Values</h4>
              <p>{item.previousValue || "None"}</p>
            </div>
            <div className="th-compare-box th-compare-new">
              <h4>New Values</h4>
              <p>{item.newValue || "None"}</p>
            </div>
          </div>

          {rawDiffs && Object.keys(rawDiffs).length > 0 && (
            <div className="at-detail-section">
              <h3>Field-by-Field Changes</h3>
              <div className="at-table-scroll">
                <table className="at-table">
                  <thead>
                    <tr>
                      <th>Field</th>
                      <th>Previous Value</th>
                      <th>New Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(rawDiffs).map(([field, diff]) => (
                      <tr key={field}>
                        <th scope="row">{field}</th>
                        <td>{diff.previous || "—"}</td>
                        <td>{diff.new || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="dash-panel at-load-state">
          {current?.error ? (
            <p role="alert" className="at-error">
              {current.error}
            </p>
          ) : (
            <p role="status">Loading activity details...</p>
          )}
        </div>
      )}
    </section>
  );
}

