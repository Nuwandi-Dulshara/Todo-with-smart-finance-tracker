import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Eye,
  Pause,
  Pencil,
  Play,
  Trash2,
  X,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { PriorityBadge, StatusBadge } from "../all-tasks/TaskBadges";
import {
  formatDisplayDate,
  formatTime12h,
  TASKS_PATH,
} from "../all-tasks/taskApi";
import { parseRecordId } from "../all-tasks/taskValidation";
import {
  confirmRecurringDelete,
  RECURRING_PATH,
  recurringApi,
  type RecurringTaskItem,
} from "./recurringApi";
import "../all-tasks/AllTasks.css";
import "./RecurringTasks.css";

export default function ViewRecurringTask() {
  const { recurringId: rawId = "" } = useParams();
  const recurringId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [retry, setRetry] = useState(0);
  const key = `${rawId}:${retry}`;
  const [result, setResult] = useState<{
    key: string;
    item?: RecurringTaskItem;
    error?: string;
    missing?: boolean;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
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
    if (recurringId === null) return;
    const controller = new AbortController();
    recurringApi
      .get(recurringId, controller.signal)
      .then((item) => {
        if (!controller.signal.aborted) setResult({ key, item });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof DashboardApiError && reason.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setResult({
          key,
          error:
            reason instanceof Error
              ? reason.message
              : "Unable to load recurring task.",
          missing:
            reason instanceof DashboardApiError &&
            [404, 422].includes(reason.status),
        });
      });
    return () => controller.abort();
  }, [key, navigate, recurringId]);

  const current =
    recurringId === null
      ? { key, error: "Recurring task not found.", missing: true }
      : result?.key === key
        ? result
        : null;
  const item = current?.item;

  async function togglePauseResume() {
    if (!item || lock.current) return;
    lock.current = true;
    setBusy(true);
    setActionError("");
    try {
      const updated =
        item.status === "Paused"
          ? await recurringApi.resume(item.id)
          : await recurringApi.pause(item.id);
      if (mounted.current) {
        setResult({ key, item: updated });
        setNotice(
          updated.status === "Paused"
            ? "Recurring task paused."
            : "Recurring task resumed."
        );
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error ? reason.message : "Unable to update rule."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function handleDelete() {
    if (!item || lock.current) return;
    lock.current = true;
    try {
      const mode = await confirmRecurringDelete();
      if (!mode || !mounted.current) return;
      setBusy(true);
      setActionError("");
      const res = await recurringApi.remove(item.id, mode);
      if (!mounted.current) return;
      if (mode === "stop_and_remove_future") {
        navigate(RECURRING_PATH, {
          replace: true,
          state: { recurringNotice: res.message },
        });
      } else {
        setNotice(res.message);
        setRetry((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error ? reason.message : "Unable to delete recurring task."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  if (!item) {
    return (
      <section className="all-tasks-section">
        <div className="at-heading">
          <div>
            <h1>Recurring Task Details</h1>
          </div>
          <Link className="dash-button dash-button-outline" to={RECURRING_PATH}>
            <ArrowLeft size={17} />
            Back to Recurring Tasks
          </Link>
        </div>
        <div className="dash-panel at-load-state">
          {current?.error ? (
            <p role="alert" className="at-error">
              {current.error}
            </p>
          ) : (
            <p role="status">Loading recurring task...</p>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Recurring Task Details</h1>
          <p>Review recurrence settings, upcoming schedule, and generated tasks.</p>
        </div>
        <div className="at-detail-top-actions">
          <Link className="dash-button dash-button-outline" to={RECURRING_PATH}>
            <ArrowLeft size={17} />
            Back
          </Link>
          <Link
            className="dash-button dash-button-primary"
            to={`${RECURRING_PATH}/${item.id}/edit`}
          >
            <Pencil size={16} />
            Edit
          </Link>
          {(item.status === "Active" || item.status === "Paused") && (
            <button
              type="button"
              disabled={busy}
              className="dash-button dash-button-outline"
              onClick={() => void togglePauseResume()}
            >
              {item.status === "Paused" ? (
                <>
                  <Play size={16} /> Resume
                </>
              ) : (
                <>
                  <Pause size={16} /> Pause
                </>
              )}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            className="dash-button dash-button-outline at-danger-btn"
            onClick={() => void handleDelete()}
          >
            <Trash2 size={16} />
            Delete
          </button>
        </div>
      </div>

      {notice && (
        <div className="at-notice" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="dash-icon-button"
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            <X size={18} />
          </button>
        </div>
      )}

      {actionError && (
        <div className="at-alert-error" role="alert">
          {actionError}
        </div>
      )}

      <div className="at-detail-layout">
        <div className="dash-panel at-detail-card">
          <div className="at-detail-title-row">
            <div>
              <span className="at-id-chip">Recurring ID #{item.id}</span>
              <h2 className="at-detail-title">{item.title}</h2>
            </div>
            <div className="at-detail-badges">
              <PriorityBadge priority={item.priority} />
              <span
                className={`at-badge ${item.status === "Active" ? "at-status-completed" : item.status === "Paused" ? "at-status-on-hold" : "at-status-todo"}`}
              >
                {item.status}
              </span>
            </div>
          </div>

          <div className="at-detail-section">
            <h3>Description</h3>
            <p className={item.description ? "at-detail-prose" : "at-muted"}>
              {item.description || "No description provided."}
            </p>
          </div>

          <dl className="at-meta-grid">
            <div>
              <dt>Category</dt>
              <dd>{item.category}</dd>
            </div>
            <div>
              <dt>Recurrence Type</dt>
              <dd>
                {item.recurrenceType} (every {item.repeatInterval} {item.repeatUnit})
              </dd>
            </div>
            <div>
              <dt>Start Date</dt>
              <dd>{formatDisplayDate(item.startDate)}</dd>
            </div>
            <div>
              <dt>Due Time</dt>
              <dd>{item.dueTime ? formatTime12h(item.dueTime) : "—"}</dd>
            </div>
            <div>
              <dt>Next Occurrence</dt>
              <dd>{formatDisplayDate(item.nextOccurrenceDate)}</dd>
            </div>
            <div>
              <dt>End Condition</dt>
              <dd>
                {item.endType === "never"
                  ? "Never"
                  : item.endType === "on_date"
                    ? formatDisplayDate(item.endDate)
                    : `After ${item.maxOccurrences} occurrences (${item.occurrencesGenerated} generated)`}
              </dd>
            </div>
          </dl>
        </div>

        <div className="at-detail-side">
          <div className="dash-panel at-detail-card">
            <h3>Upcoming Occurrences Preview</h3>
            {item.previewDates.length === 0 ? (
              <p className="at-muted">No upcoming occurrences scheduled.</p>
            ) : (
              <div className="rec-preview-chips">
                {item.previewDates.map((d) => (
                  <span key={d} className="at-badge at-status-in-progress">
                    {formatDisplayDate(d)}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="dash-panel at-detail-card">
            <h3>Generated Tasks ({item.generatedTasks.length})</h3>
            {item.generatedTasks.length === 0 ? (
              <p className="at-muted">No tasks generated yet.</p>
            ) : (
              <ul className="at-dynamic-list">
                {item.generatedTasks.map((t) => (
                  <li key={t.id} className="at-dynamic-item rec-gen-row">
                    <div>
                      <strong>
                        #{t.id} · {t.title}
                      </strong>
                      <div className="at-muted">
                        Scheduled {formatDisplayDate(t.dueDate)}
                      </div>
                    </div>
                    <div className="at-row-actions">
                      <StatusBadge status={t.status} />
                      <Link
                        className="dash-button dash-button-outline at-icon-action"
                        to={`${TASKS_PATH}/${t.id}`}
                        title="View generated task"
                        aria-label={`View task ${t.id}`}
                      >
                        <Eye size={16} />
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

