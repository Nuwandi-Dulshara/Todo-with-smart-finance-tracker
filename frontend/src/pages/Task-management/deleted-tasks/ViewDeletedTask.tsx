import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, RotateCcw, Trash2 } from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { PriorityBadge, StatusBadge } from "../all-tasks/TaskBadges";
import {
  confirmPermanentDeleteTask,
  confirmRestoreTask,
  formatDisplayDate,
  formatDisplayDateTime,
  formatHoursMinutes,
  taskApi,
  type TaskItem,
} from "../all-tasks/taskApi";
import { parseRecordId, type TaskStatus } from "../all-tasks/taskValidation";
import "../all-tasks/AllTasks.css";

export const DELETED_PATH = "/task-management/deleted-tasks";

export default function ViewDeletedTask() {
  const { taskId: rawId = "" } = useParams();
  const taskId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [result, setResult] = useState<{
    key: string;
    task?: TaskItem;
    error?: string;
  } | null>(null);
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
        if (!controller.signal.aborted) {
          if (task.bucket !== "deleted") {
            setResult({
              key: rawId,
              error: "This task is not in Deleted Tasks.",
            });
          } else {
            setResult({ key: rawId, task });
          }
        }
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
              : "Unable to load deleted task.",
        });
      });
    return () => controller.abort();
  }, [navigate, rawId, taskId]);

  const current =
    taskId === null
      ? { key: rawId, error: "Deleted task not found." }
      : result?.key === rawId
        ? result
        : null;
  const task = current?.task;

  async function handleRestore() {
    if (!task || lock.current) return;
    lock.current = true;
    try {
      const ok = await confirmRestoreTask();
      if (!ok || !mounted.current) return;
      setBusy(true);
      setActionError("");
      await taskApi.restore(task.id);
      if (mounted.current) {
        navigate(DELETED_PATH, {
          replace: true,
          state: { deletedNotice: "Task restored successfully." },
        });
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error ? reason.message : "Unable to restore task."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function handlePermanentDelete() {
    if (!task || lock.current) return;
    lock.current = true;
    try {
      const ok = await confirmPermanentDeleteTask();
      if (!ok || !mounted.current) return;
      setBusy(true);
      setActionError("");
      await taskApi.permanentDelete(task.id);
      if (mounted.current) {
        navigate(DELETED_PATH, {
          replace: true,
          state: { deletedNotice: "Task permanently deleted." },
        });
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error
          ? reason.message
          : "Unable to permanently delete task."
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
          <h1>Deleted Task Details</h1>
          <p>Read-only preview of soft-deleted task information.</p>
        </div>
        <div className="at-detail-top-actions">
          <Link className="dash-button dash-button-outline" to={DELETED_PATH}>
            <ArrowLeft size={17} />
            Back
          </Link>
          {task && (
            <>
              <button
                type="button"
                disabled={busy}
                className="dash-button dash-button-primary"
                onClick={() => void handleRestore()}
              >
                <RotateCcw size={16} />
                Restore Task
              </button>
              <button
                type="button"
                disabled={busy}
                className="dash-button dash-button-outline at-danger-btn"
                onClick={() => void handlePermanentDelete()}
              >
                <Trash2 size={16} />
                Permanently Delete
              </button>
            </>
          )}
        </div>
      </div>

      {actionError && (
        <div className="at-alert-error" role="alert">
          {actionError}
        </div>
      )}

      {task ? (
        <div className="at-detail-layout">
          <div className="dash-panel at-detail-card">
            <div className="at-detail-title-row">
              <div>
                <span className="at-id-chip">Task ID #{task.id}</span>
                <h2 className="at-detail-title">{task.title}</h2>
              </div>
              <div className="at-detail-badges">
                <PriorityBadge priority={task.priority} />
                <StatusBadge
                  status={(task.previousStatus || task.status) as TaskStatus}
                />
                <span className="at-badge at-overdue-badge">Deleted</span>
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
                <dt>Task ID</dt>
                <dd>{task.id}</dd>
              </div>
              <div>
                <dt>Category</dt>
                <dd>{task.category}</dd>
              </div>
              <div>
                <dt>Priority</dt>
                <dd>{task.priority}</dd>
              </div>
              <div>
                <dt>Previous Status</dt>
                <dd>{task.previousStatus || task.status}</dd>
              </div>
              <div>
                <dt>Start Date</dt>
                <dd>{formatDisplayDate(task.startDate)}</dd>
              </div>
              <div>
                <dt>Due Date</dt>
                <dd>{formatDisplayDate(task.dueDate)}</dd>
              </div>
              <div>
                <dt>Total Tracked Time</dt>
                <dd>{formatHoursMinutes(task.trackedSeconds)}</dd>
              </div>
              <div>
                <dt>Deleted Date</dt>
                <dd>{formatDisplayDateTime(task.deletedAt || task.updatedAt)}</dd>
              </div>
            </dl>
          </div>

          <div className="at-detail-side">
            <div className="dash-panel at-detail-card">
              <h3>Subtasks ({task.subtasks.length})</h3>
              {task.subtasks.length === 0 ? (
                <p className="at-muted">No subtasks.</p>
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
              <h3>Notes ({task.notes.length})</h3>
              {task.notes.length === 0 ? (
                <p className="at-muted">No notes.</p>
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
      ) : (
        <div className="dash-panel at-load-state">
          {current?.error ? (
            <p role="alert" className="at-error">
              {current.error}
            </p>
          ) : (
            <p role="status">Loading deleted task...</p>
          )}
        </div>
      )}
    </section>
  );
}

