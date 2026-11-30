import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  Plus,
  Search,
  X,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  confirmDeleteTask,
  TASKS_PATH,
  taskApi,
  userTimezone,
  type CategoryOption,
  type ScheduleOverview,
  type TaskItem,
} from "../all-tasks/taskApi";
import {
  TASK_PRIORITIES,
  validateDateRange,
} from "../all-tasks/taskValidation";
import RescheduleTaskModal from "./RescheduleTaskModal";
import ScheduledTaskTable from "./ScheduledTaskTable";
import "../all-tasks/AllTasks.css";
import "../kanban-board/KanbanBoard.css";
import "./TodayUpcoming.css";

const ACTIVE_STATUS_OPTIONS = ["To Do", "In Progress", "On Hold"] as const;

export default function TodayUpcoming() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const search = params.get("search") ?? "";
  const categoryId = params.get("category_id") ?? "";
  const priority = params.get("priority") ?? "";
  const status = params.get("status") ?? "";
  const dateFrom = params.get("date_from") ?? "";
  const dateTo = params.get("date_to") ?? "";

  const dateError = validateDateRange(dateFrom, dateTo);
  const query = new URLSearchParams({ tz: userTimezone() });
  if (search.trim()) query.set("search", search.trim());
  if (categoryId) query.set("category_id", categoryId);
  if (priority && TASK_PRIORITIES.includes(priority as never)) {
    query.set("priority", priority);
  }
  if (status && ACTIVE_STATUS_OPTIONS.includes(status as never)) {
    query.set("status", status);
  }
  if (dateFrom) query.set("date_from", dateFrom);
  if (dateTo) query.set("date_to", dateTo);
  const queryString = query.toString();

  const [revision, setRevision] = useState(0);
  const key = `${queryString}:${revision}`;
  const [state, setState] = useState<{
    key: string;
    data?: ScheduleOverview;
    error?: string;
  } | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<TaskItem | null>(null);
  const [rescheduleSaving, setRescheduleSaving] = useState(false);

  const lock = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    taskApi
      .categories(controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setCategories(rows);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (dateError) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      taskApi
        .scheduleOverview(queryString, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setState({ key, data });
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return;
          if (reason instanceof DashboardApiError && reason.status === 401) {
            navigate("/login", { replace: true });
            return;
          }
          setState({
            key,
            error:
              reason instanceof Error
                ? reason.message
                : "Unable to load scheduled tasks.",
          });
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [dateError, key, navigate, queryString]);

  const current = state?.key === key ? state : null;
  const data = current?.data;
  const loading = !dateError && !current;
  const hasFilters = Boolean(
    search || categoryId || priority || status || dateFrom || dateTo
  );

  function setFilter(name: string, value: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true }
    );
  }

  async function handleComplete(task: TaskItem) {
    if (lock.current) return;
    lock.current = true;
    setBusyId(task.id);
    setActionError("");
    try {
      await taskApi.patch(task.id, { status: "Completed" });
      if (mounted.current) {
        setNotice(`"${task.title}" marked as Completed.`);
        setRevision((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setActionError(
        reason instanceof Error ? reason.message : "Unable to complete task."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusyId(null);
    }
  }

  async function handleDelete(task: TaskItem) {
    if (lock.current) return;
    lock.current = true;
    try {
      const ok = await confirmDeleteTask();
      if (!ok || !mounted.current) return;
      setBusyId(task.id);
      setActionError("");
      await taskApi.remove(task.id);
      if (mounted.current) {
        setNotice("Task moved to Deleted Tasks.");
        setRevision((v) => v + 1);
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
      lock.current = false;
      if (mounted.current) setBusyId(null);
    }
  }

  async function handleSaveReschedule(values: {
    startDate: string | null;
    dueDate: string;
    dueTime: string;
  }) {
    if (!rescheduleTarget || lock.current) return;
    lock.current = true;
    setRescheduleSaving(true);
    setActionError("");
    try {
      await taskApi.reschedule(rescheduleTarget.id, values);
      if (mounted.current) {
        setRescheduleTarget(null);
        setNotice(`"${rescheduleTarget.title}" rescheduled.`);
        setRevision((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setActionError(
        reason instanceof Error ? reason.message : "Unable to reschedule task."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setRescheduleSaving(false);
    }
  }

  return (
    <section className="all-tasks-section tu-page">
      <div className="at-heading">
        <div>
          <h1>Today and Upcoming</h1>
          <p>Focus on today&apos;s work, overdue priorities, and upcoming deadlines.</p>
        </div>
        <Link className="dash-button dash-button-primary" to={`${TASKS_PATH}/create`}>
          <Plus size={18} />
          Add Task
        </Link>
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

      <div className="tm-summary-grid">
        <div className="dash-panel tm-summary-card">
          <div className="tm-summary-icon tm-icon-cyan">
            <CalendarCheck2 size={20} />
          </div>
          <div>
            <span>Today&apos;s Tasks</span>
            <strong>{data ? data.summary.todaysTasks : "—"}</strong>
          </div>
        </div>
        <div className="dash-panel tm-summary-card">
          <div className="tm-summary-icon tm-icon-violet">
            <CalendarDays size={20} />
          </div>
          <div>
            <span>Upcoming Tasks</span>
            <strong>{data ? data.summary.upcomingTasks : "—"}</strong>
          </div>
        </div>
        <div className="dash-panel tm-summary-card">
          <div className="tm-summary-icon tm-icon-rose">
            <AlertTriangle size={20} />
          </div>
          <div>
            <span>Overdue Tasks</span>
            <strong>{data ? data.summary.overdueTasks : "—"}</strong>
          </div>
        </div>
        <div className="dash-panel tm-summary-card">
          <div className="tm-summary-icon tm-icon-emerald">
            <CheckCircle2 size={20} />
          </div>
          <div>
            <span>Completed Today</span>
            <strong>{data ? data.summary.completedToday : "—"}</strong>
          </div>
        </div>
      </div>

      <div className="at-filters dash-panel">
        <div className="at-field at-search-field">
          <label htmlFor="tu-search">Search tasks</label>
          <div className="at-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              id="tu-search"
              type="search"
              placeholder="Search tasks by name"
              value={search}
              onChange={(e) => setFilter("search", e.target.value)}
            />
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="tu-category">Category</label>
          <select
            id="tu-category"
            value={categoryId}
            onChange={(e) => setFilter("category_id", e.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tu-priority">Priority</label>
          <select
            id="tu-priority"
            value={priority}
            onChange={(e) => setFilter("priority", e.target.value)}
          >
            <option value="">All priorities</option>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tu-status">Status</label>
          <select
            id="tu-status"
            value={status}
            onChange={(e) => setFilter("status", e.target.value)}
          >
            <option value="">All active statuses</option>
            {ACTIVE_STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tu-from">From date</label>
          <input
            id="tu-from"
            type="date"
            value={dateFrom}
            aria-invalid={!!dateError}
            onChange={(e) => setFilter("date_from", e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="tu-to">To date</label>
          <input
            id="tu-to"
            type="date"
            value={dateTo}
            aria-invalid={!!dateError}
            onChange={(e) => setFilter("date_to", e.target.value)}
          />
        </div>

        <button
          type="button"
          className="dash-button dash-button-outline"
          disabled={!hasFilters}
          onClick={() => setParams({}, { replace: true })}
        >
          Clear Filters
        </button>

        {dateError && (
          <p className="at-error at-filter-error" role="alert">
            {dateError}
          </p>
        )}
      </div>

      {loading ? (
        <div className="dash-panel at-load-state">
          <p role="status">Loading your schedule...</p>
        </div>
      ) : current?.error ? (
        <div className="dash-panel at-load-state">
          <p role="alert" className="at-error">
            {current.error}
          </p>
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => setRevision((v) => v + 1)}
          >
            Try again
          </button>
        </div>
      ) : dateError ? (
        <div className="dash-panel at-load-state">
          <p>Correct the date range filter to view scheduled tasks.</p>
        </div>
      ) : data ? (
        <div className="tu-sections-stack">
          <ScheduledTaskTable
            title="Overdue Tasks"
            emptyMessage="No overdue tasks — you're caught up."
            tasks={data.overdue}
            highlightOverdue
            busyId={busyId}
            onComplete={(t) => void handleComplete(t)}
            onReschedule={(t) => setRescheduleTarget(t)}
            onDelete={(t) => void handleDelete(t)}
          />
          <ScheduledTaskTable
            title="Today"
            emptyMessage="No tasks scheduled for today."
            tasks={data.today}
            busyId={busyId}
            onComplete={(t) => void handleComplete(t)}
            onReschedule={(t) => setRescheduleTarget(t)}
            onDelete={(t) => void handleDelete(t)}
          />
          <ScheduledTaskTable
            title="Tomorrow"
            emptyMessage="No tasks scheduled for tomorrow."
            tasks={data.tomorrow}
            busyId={busyId}
            onComplete={(t) => void handleComplete(t)}
            onReschedule={(t) => setRescheduleTarget(t)}
            onDelete={(t) => void handleDelete(t)}
          />
          <ScheduledTaskTable
            title="Next 7 Days"
            emptyMessage="No additional tasks within the next 7 days."
            tasks={data.next7Days}
            busyId={busyId}
            onComplete={(t) => void handleComplete(t)}
            onReschedule={(t) => setRescheduleTarget(t)}
            onDelete={(t) => void handleDelete(t)}
          />
          <ScheduledTaskTable
            title="Later"
            emptyMessage="No future tasks beyond the next 7 days."
            tasks={data.later}
            busyId={busyId}
            onComplete={(t) => void handleComplete(t)}
            onReschedule={(t) => setRescheduleTarget(t)}
            onDelete={(t) => void handleDelete(t)}
          />
        </div>
      ) : null}

      {rescheduleTarget && (
        <RescheduleTaskModal
          task={rescheduleTarget}
          saving={rescheduleSaving}
          onClose={() => setRescheduleTarget(null)}
          onSave={handleSaveReschedule}
        />
      )}
    </section>
  );
}

