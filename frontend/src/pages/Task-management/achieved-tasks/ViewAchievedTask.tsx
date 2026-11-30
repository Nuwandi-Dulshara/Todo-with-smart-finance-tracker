import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { PriorityBadge, StatusBadge } from "../all-tasks/TaskBadges";
import {
  confirmArchiveTask,
  confirmDeleteTask,
  confirmReopenTask,
  formatDisplayDate,
  formatDisplayDateTime,
  formatHoursMinutes,
  taskApi,
  type TaskItem,
} from "../all-tasks/taskApi";
import { parseRecordId } from "../all-tasks/taskValidation";
import TaskActivityTimeline from "../task-history/TaskActivityTimeline";
import "../all-tasks/AllTasks.css";

export const ACHIEVED_PATH = "/task-management/archived-tasks";

export default function ViewAchievedTask() {
  const { taskId: rawId = "" } = useParams();
  const taskId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [retry, setRetry] = useState(0);
  const key = `${rawId}:${retry}`;
  const [result, setResult] = useState<{
    key: string;
    task?: TaskItem;
    error?: string;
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
    if (taskId === null) return;
    const controller = new AbortController();
    taskApi
      .get(taskId, controller.signal)
      .then((task) => {
        if (!controller.signal.aborted) setResult({ key, task });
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
              : "Unable to load achieved task.",
        });
      });
    return () => controller.abort();
  }, [key, navigate, taskId]);

  const current =
    taskId === null
      ? { key, error: "Task not found." }
      : result?.key === key
        ? result
        : null;
  const task = current?.task;

  async function runAction(
    confirmFn: (() => Promise<boolean>) | null,
    apiFn: () => Promise<TaskItem | unknown>,
    doneMsg: string,
    redirect = false
  ) {
    if (!task || lock.current) return;
    lock.current = true;
    try {
      if (confirmFn) {
        const ok = await confirmFn();
        if (!ok || !mounted.current) return;
      }
      setBusy(true);
      setActionError("");
      await apiFn();
      if (!mounted.current) return;
      if (redirect) {
        navigate(ACHIEVED_PATH, {
          replace: true,
          state: { achievedNotice: doneMsg },
        });
      } else {
        setNotice(doneMsg);
        setRetry((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error ? reason.message : "Action failed."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Achieved Task Details</h1>
          <p>Inspect completed and archived task outcomes, tracked time, and history.</p>
        </div>
        <div className="at-detail-top-actions">
          <Link className="dash-button dash-button-outline" to={ACHIEVED_PATH}>
            <ArrowLeft size={17} />
            Back
          </Link>
          {task && (
            <>
              <button
                type="button"
                disabled={busy}
                className="dash-button dash-button-primary"
                onClick={() =>
                  void runAction(
                    confirmReopenTask,
                    () => taskApi.reopen(task.id),
                    "Task reopened and returned to active tasks.",
                    true
                  )
                }
              >
                <RotateCcw size={16} />
                Reopen Task
              </button>
              {task.isArchived || task.bucket === "archived" ? (
                <button
                  type="button"
                  disabled={busy}
                  className="dash-button dash-button-outline"
                  onClick={() =>
                    void runAction(
                      null,
                      () => taskApi.unarchive(task.id),
                      "Task unarchived (remains Completed)."
                    )
                  }
                >
                  <ArchiveRestore size={16} />
                  Unarchive
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  className="dash-button dash-button-outline"
                  onClick={() =>
                    void runAction(
                      confirmArchiveTask,
                      () => taskApi.archive(task.id),
                      "Task archived."
                    )
                  }
                >
                  <Archive size={16} />
                  Archive
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                className="dash-button dash-button-outline at-danger-btn"
                onClick={() =>
                  void runAction(
                    confirmDeleteTask,
                    () => taskApi.remove(task.id),
                    "Task moved to Deleted Tasks.",
                    true
                  )
                }
              >
                <Trash2 size={16} />
                Delete
              </button>
            </>
          )}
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

      {task ? (
        <>
          <div className="at-detail-layout">
            <div className="dash-panel at-detail-card">
              <div className="at-detail-title-row">
                <div>
                  <span className="at-id-chip">Task ID #{task.id}</span>
                  <h2 className="at-detail-title">{task.title}</h2>
                </div>
                <div className="at-detail-badges">
                  <PriorityBadge priority={task.priority} />
                  <StatusBadge status={task.status} />
                  <span
                    className={`at-badge ${task.isArchived || task.bucket === "archived" ? "at-status-on-hold" : "at-status-completed"}`}
                  >
                    {task.isArchived || task.bucket === "archived"
                      ? "Archived"
                      : "Unarchived"}
                  </span>
                </div>
              </div>

              <div className="at-detail-section">
                <h3>Description</h3>
                <p className={task.description ? "at-detail-prose" : "at-muted"}>
                  {task.description || "No description provided."}
                </p>
              </div>

              <dl className="at-meta-grid">
                <div>
                  <dt>Category</dt>
                  <dd>{task.category}</dd>
                </div>
                <div>
                  <dt>Original Start Date</dt>
                  <dd>{formatDisplayDate(task.startDate)}</dd>
                </div>
                <div>
                  <dt>Original Due Date</dt>
                  <dd>{formatDisplayDate(task.dueDate)}</dd>
                </div>
                <div>
                  <dt>Completion Date</dt>
                  <dd>
                    {formatDisplayDateTime(task.completedAt || task.updatedAt)}
                  </dd>
                </div>
                <div>
                  <dt>Completion Status</dt>
                  <dd>{task.status}</dd>
                </div>
                <div>
                  <dt>Total Tracked Time</dt>
                  <dd>{formatHoursMinutes(task.trackedSeconds)}</dd>
                </div>
              </dl>
            </div>

            <div className="at-detail-side">
              <div className="dash-panel at-detail-card">
                <h3>Subtasks ({task.subtasks.length})</h3>
                {task.subtasks.length === 0 ? (
                  <p className="at-muted">No subtasks recorded.</p>
                ) : (
                  <ul className="at-subtask-checklist">
                    {task.subtasks.map((s) => (
                      <li
                        key={s.id}
                        className={s.completed ? "is-completed" : undefined}
                      >
                        <label>
                          <input
                            type="checkbox"
                            className="at-checkbox"
                            checked={s.completed}
                            disabled
                            readOnly
                          />
                          <span>{s.title}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="dash-panel at-detail-card">
                <h3>Task Notes ({task.notes.length})</h3>
                {task.notes.length === 0 ? (
                  <p className="at-muted">No notes recorded.</p>
                ) : (
                  <ul className="at-notes-list">
                    {task.notes.map((n) => (
                      <li key={n.id} className="at-note-card">
                        <p>{n.content}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          <TaskActivityTimeline activities={task.history} />
        </>
      ) : (
        <div className="dash-panel at-load-state">
          {current?.error ? (
            <p role="alert" className="at-error">
              {current.error}
            </p>
          ) : (
            <p role="status">Loading achieved task...</p>
          )}
        </div>
      )}
    </section>
  );
}

