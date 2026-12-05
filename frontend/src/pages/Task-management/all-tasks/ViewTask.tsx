import { budgetRoute, linkedRoute, money, useTaskFinance, type TaskRow } from "../../Task-expense-integration/taskFinance";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Archive,
  ArrowLeft,
  Copy,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import TaskActivityTimeline from "../task-history/TaskActivityTimeline";
import { PriorityBadge, StatusBadge } from "./TaskBadges";
import {
  buildDuplicateDraft,
  confirmArchiveTask,
  confirmDeleteTask,
  formatDisplayDate,
  formatDisplayDateTime,
  formatTime12h,
  TASKS_PATH,
  taskApi,
  type TaskItem,
} from "./taskApi";
import {
  isTaskOverdue,
  parseRecordId,
  subtaskProgress,
  TASK_STATUSES,
  type TaskStatus,
} from "./taskValidation";
import "./AllTasks.css";

export default function ViewTask() {
  const { taskId: rawId = "" } = useParams();
  const taskId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [retry, setRetry] = useState(0);
  const key = `${rawId}:${retry}`;
  const [result, setResult] = useState<{
    key: string;
    task?: TaskItem;
    error?: string;
    missing?: boolean;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [togglingSubtask, setTogglingSubtask] = useState<number | null>(null);
  const actionLock = useRef(false);
  const mounted = useRef(true);

  const taskFinance = useTaskFinance<TaskRow>(taskId ? `/tasks/${taskId}` : "");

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
              : "Unable to load task details.",
          missing:
            reason instanceof DashboardApiError &&
            [404, 422].includes(reason.status),
        });
      });
    return () => controller.abort();
  }, [key, navigate, taskId]);

  const current =
    taskId === null
      ? { key, error: "Task not found.", missing: true }
      : result?.key === key
        ? result
        : null;
  const task = current?.task;

  async function handleStatusChange(nextStatus: TaskStatus) {
    if (!task || actionLock.current || nextStatus === task.status) return;
    actionLock.current = true;
    setBusy(true);
    setActionError("");
    try {
      const updated = await taskApi.patch(task.id, { status: nextStatus });
      if (mounted.current) {
        setResult({ key, task: updated });
        setNotice(`Status updated to "${updated.status}".`);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setActionError(
        reason instanceof Error ? reason.message : "Unable to update status."
      );
    } finally {
      actionLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function handleToggleSubtask(subtaskId: number, completed: boolean) {
    if (!task || actionLock.current) return;
    actionLock.current = true;
    setTogglingSubtask(subtaskId);
    setActionError("");
    try {
      const updated = await taskApi.updateSubtask(task.id, subtaskId, {
        completed,
      });
      if (mounted.current) {
        setResult({ key, task: updated });
        setNotice(
          completed ? "Subtask marked as completed." : "Subtask marked incomplete."
        );
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setActionError(
        reason instanceof Error ? reason.message : "Unable to update subtask."
      );
    } finally {
      actionLock.current = false;
      if (mounted.current) setTogglingSubtask(null);
    }
  }

  async function handleArchive() {
    if (!task || actionLock.current) return;
    actionLock.current = true;
    try {
      const confirmed = await confirmArchiveTask();
      if (!confirmed || !mounted.current) return;
      setBusy(true);
      setActionError("");
      await taskApi.archive(task.id);
      if (mounted.current) {
        navigate(TASKS_PATH, {
          replace: true,
          state: { taskNotice: "Task archived successfully." },
        });
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setActionError(
        reason instanceof Error ? reason.message : "Unable to archive task."
      );
    } finally {
      actionLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function handleDelete() {
    if (!task || actionLock.current) return;
    actionLock.current = true;
    try {
      const confirmed = await confirmDeleteTask();
      if (!confirmed || !mounted.current) return;
      setBusy(true);
      setActionError("");
      await taskApi.remove(task.id);
      if (mounted.current) {
        navigate(TASKS_PATH, {
          replace: true,
          state: { taskNotice: "Task moved to Deleted Tasks." },
        });
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setActionError(
        reason instanceof Error ? reason.message : "Unable to delete task."
      );
    } finally {
      actionLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  if (!task) {
    return (
      <section className="all-tasks-section">
        <div className="at-heading">
          <div>
            <h1>Task Details</h1>
          </div>
          <Link className="dash-button dash-button-outline" to={TASKS_PATH}>
            <ArrowLeft size={17} />
            Back to My Tasks
          </Link>
        </div>
        <div className="dash-panel at-load-state">
          {current?.error ? (
            <>
              <p role="alert" className="at-error">
                {current.error}
              </p>
              <div className="at-form-actions">
                <Link className="dash-button dash-button-outline" to={TASKS_PATH}>
                  Back to My Tasks
                </Link>
                {!current.missing && (
                  <button
                    type="button"
                    className="dash-button dash-button-primary"
                    onClick={() => setRetry((v) => v + 1)}
                  >
                    Try again
                  </button>
                )}
              </div>
            </>
          ) : (
            <p role="status" aria-busy="true">
              Loading task details...
            </p>
          )}
        </div>
      </section>
    );
  }

  const overdue = isTaskOverdue(task);
  const progress = subtaskProgress(task.subtasks);

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Task Details</h1>
          <p>View full task information and update status or checklist items.</p>
        </div>
        <div className="at-detail-top-actions">
          <Link className="dash-button dash-button-outline" to={`${linkedRoute}?task=${task.id}`}>
            Linked transactions{taskFinance.data ? ` (${taskFinance.data.transactions.length})` : ""}
          </Link>
          <Link className="dash-button dash-button-outline" to={`${budgetRoute}?task=${task.id}`}>Task budget</Link>
          <Link className="dash-button dash-button-outline" to={TASKS_PATH}>
            <ArrowLeft size={17} />
            Back to My Tasks
          </Link>
          <Link
            className="dash-button dash-button-primary"
            to={`${TASKS_PATH}/${task.id}/edit`}
          >
            <Pencil size={16} />
            Edit Task
          </Link>
          <button
            type="button"
            disabled={busy}
            className="dash-button dash-button-outline"
            onClick={() =>
              navigate(`${TASKS_PATH}/create`, {
                state: { duplicateFrom: buildDuplicateDraft(task) },
              })
            }
          >
            <Copy size={16} />
            Duplicate Task
          </button>
          {task.bucket === "active" && (
            <button
              type="button"
              disabled={busy}
              className="dash-button dash-button-outline"
              onClick={() => void handleArchive()}
            >
              <Archive size={16} />
              Archive Task
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            className="dash-button dash-button-outline at-danger-btn"
            onClick={() => void handleDelete()}
          >
            <Trash2 size={16} />
            Delete Task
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

      {taskFinance.data?.transactions.length ? (
        <section className="dash-panel">
          <h2>Linked transactions</h2>
          <p>Income {money(taskFinance.data.income, taskFinance.data.currency)} / Expenses {money(taskFinance.data.expense, taskFinance.data.currency)}</p>
          <ul>{taskFinance.data.transactions.map(item => <li key={item.transaction_id}>
            <Link to={`/finance/${item.bucket === "archived" ? "archived-transactions" : "all-transactions"}/${item.transaction_id}`}>
              {item.title} / {money(item.allocated, item.currency_code)}
            </Link>
          </li>)}</ul>
        </section>
      ) : null}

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
              {overdue && <span className="at-badge at-overdue-badge">Overdue</span>}
            </div>
          </div>

          <div className="at-status-bar">
            <label htmlFor="detail-status-select">Update Status</label>
            <select
              id="detail-status-select"
              disabled={busy || togglingSubtask !== null}
              value={task.status}
              onChange={(e) =>
                void handleStatusChange(e.target.value as TaskStatus)
              }
            >
              {TASK_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="at-detail-section">
            <h3>Description</h3>
            {task.description ? (
              <p className="at-detail-prose">{task.description}</p>
            ) : (
              <p className="at-muted">No description provided.</p>
            )}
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
              <dd>
                <PriorityBadge priority={task.priority} />
              </dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <StatusBadge status={task.status} />
              </dd>
            </div>
            <div>
              <dt>Start Date</dt>
              <dd>{formatDisplayDate(task.startDate)}</dd>
            </div>
            <div>
              <dt>Due Date &amp; Time</dt>
              <dd className={overdue ? "at-overdue-text" : undefined}>
                {formatDisplayDate(task.dueDate)}
                {task.dueTime ? ` at ${formatTime12h(task.dueTime)}` : ""}
              </dd>
            </div>
            <div>
              <dt>Created Date</dt>
              <dd>{formatDisplayDateTime(task.createdAt)}</dd>
            </div>
            <div>
              <dt>Last Updated Date</dt>
              <dd>{formatDisplayDateTime(task.updatedAt)}</dd>
            </div>
          </dl>
        </div>

        <div className="at-detail-side">
          <div className="dash-panel at-detail-card">
            <div className="at-sub-header">
              <h3>Subtasks</h3>
              <span className="at-muted">
                {progress.completed} of {progress.total} completed ({progress.percent}%)
              </span>
            </div>

            <div
              className="at-progress-track"
              role="progressbar"
              aria-label="Subtask completion progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.percent}
            >
              <div
                className="at-progress-fill"
                style={{ width: `${progress.percent}%` }}
              />
            </div>

            {task.subtasks.length === 0 ? (
              <p className="at-muted">No subtasks for this task.</p>
            ) : (
              <ul className="at-subtask-checklist">
                {task.subtasks.map((sub) => (
                  <li
                    key={sub.id}
                    className={sub.completed ? "is-completed" : undefined}
                  >
                    <label>
                      <input
                        type="checkbox"
                        className="at-checkbox"
                        disabled={busy || togglingSubtask === sub.id}
                        checked={sub.completed}
                        onChange={(e) =>
                          void handleToggleSubtask(sub.id, e.target.checked)
                        }
                      />
                      <span>{sub.title}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="dash-panel at-detail-card">
            <div className="at-sub-header">
              <h3>Notes</h3>
              <span className="at-muted">
                {task.notes.length} {task.notes.length === 1 ? "note" : "notes"}
              </span>
            </div>

            {task.notes.length === 0 ? (
              <p className="at-muted">No notes added for this task.</p>
            ) : (
              <ul className="at-notes-list">
                {task.notes.map((note) => (
                  <li key={note.id} className="at-note-card">
                    <p>{note.content}</p>
                    <small className="at-muted">
                      Note #{note.id} · {formatDisplayDateTime(note.updatedAt)}
                    </small>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      <TaskActivityTimeline activities={task.history} />
    </section>
  );
}

