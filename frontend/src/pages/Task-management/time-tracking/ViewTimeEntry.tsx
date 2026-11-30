import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  formatDisplayDate,
  formatDisplayDateTime,
  formatHoursMinutes,
  TASKS_PATH,
} from "../all-tasks/taskApi";
import { parseRecordId } from "../all-tasks/taskValidation";
import {
  confirmDeleteTimeEntry,
  formatIsoClock,
  TIME_PATH,
  timeApi,
  type TimeEntryItem,
} from "./timeApi";
import "../all-tasks/AllTasks.css";

export default function ViewTimeEntry() {
  const { entryId: rawId = "" } = useParams();
  const entryId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [result, setResult] = useState<{
    key: string;
    entry?: TimeEntryItem;
    error?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (entryId === null) return;
    const controller = new AbortController();
    timeApi
      .getEntry(entryId, controller.signal)
      .then((entry) => {
        if (!controller.signal.aborted) setResult({ key: rawId, entry });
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
              : "Unable to load time entry.",
        });
      });
    return () => controller.abort();
  }, [entryId, navigate, rawId]);

  const current =
    entryId === null
      ? { key: rawId, error: "Time entry not found." }
      : result?.key === rawId
        ? result
        : null;
  const entry = current?.entry;

  async function handleDelete() {
    if (!entry || lock.current) return;
    lock.current = true;
    try {
      const ok = await confirmDeleteTimeEntry();
      if (!ok || !mounted.current) return;
      setBusy(true);
      await timeApi.deleteEntry(entry.id);
      if (mounted.current) {
        navigate(TIME_PATH, {
          replace: true,
          state: { timeNotice: "Time entry deleted." },
        });
      }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Time Entry Details</h1>
          <p>Inspect recorded time session details.</p>
        </div>
        <div className="at-detail-top-actions">
          <Link className="dash-button dash-button-outline" to={TIME_PATH}>
            <ArrowLeft size={17} />
            Back
          </Link>
          {entry && (
            <>
              <Link
                className="dash-button dash-button-primary"
                to={`${TIME_PATH}/${entry.id}/edit`}
              >
                <Pencil size={16} />
                Edit
              </Link>
              <button
                type="button"
                disabled={busy}
                className="dash-button dash-button-outline at-danger-btn"
                onClick={() => void handleDelete()}
              >
                <Trash2 size={16} />
                Delete
              </button>
            </>
          )}
        </div>
      </div>

      {entry ? (
        <div className="dash-panel at-detail-card">
          <div className="at-detail-title-row">
            <div>
              <span className="at-id-chip">Entry ID #{entry.id}</span>
              <h2 className="at-detail-title">
                <Link className="at-task-link" to={`${TASKS_PATH}/${entry.taskId}`}>
                  #{entry.taskId} · {entry.taskName}
                </Link>
              </h2>
            </div>
            <span
              className={`at-badge ${entry.entryType === "Automatic" ? "at-status-in-progress" : "at-priority-medium"}`}
            >
              {entry.entryType}
            </span>
          </div>

          <dl className="at-meta-grid">
            <div>
              <dt>Category</dt>
              <dd>{entry.category}</dd>
            </div>
            <div>
              <dt>Date</dt>
              <dd>{formatDisplayDate(entry.entryDate)}</dd>
            </div>
            <div>
              <dt>Start Time</dt>
              <dd>{formatIsoClock(entry.startTime)}</dd>
            </div>
            <div>
              <dt>End Time</dt>
              <dd>{formatIsoClock(entry.endTime)}</dd>
            </div>
            <div>
              <dt>Duration</dt>
              <dd>{formatHoursMinutes(entry.durationSeconds)}</dd>
            </div>
            <div>
              <dt>Recorded At</dt>
              <dd>{formatDisplayDateTime(entry.createdAt)}</dd>
            </div>
          </dl>

          <div className="at-detail-section">
            <h3>Description</h3>
            <p className={entry.description ? "at-detail-prose" : "at-muted"}>
              {entry.description || "No description recorded."}
            </p>
          </div>
        </div>
      ) : (
        <div className="dash-panel at-load-state">
          {current?.error ? (
            <p role="alert" className="at-error">
              {current.error}
            </p>
          ) : (
            <p role="status">Loading time entry...</p>
          )}
        </div>
      )}
    </section>
  );
}

