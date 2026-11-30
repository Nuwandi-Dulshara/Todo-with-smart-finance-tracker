import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  History,
  Pencil,
  Play,
  Plus,
  Search,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  formatDisplayDate,
  formatHoursMinutes,
  TASKS_PATH,
  taskApi,
  userTimezone,
  type CategoryOption,
  type TaskItem,
} from "../all-tasks/taskApi";
import { validateDateRange } from "../all-tasks/taskValidation";
import ActiveTimer from "./ActiveTimer";
import TimeTrackingReports from "./TimeTrackingReports";
import {
  confirmDeleteTimeEntry,
  formatIsoClock,
  TIME_PATH,
  timeApi,
  type TimeEntryItem,
  type TimeOverviewResponse,
  type TimeReportsData,
} from "./timeApi";
import "../all-tasks/AllTasks.css";
import "../today-upcoming/TodayUpcoming.css";
import "./TimeTracking.css";

export default function TimeTracking() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  const search = params.get("search") ?? "";
  const taskFilter = params.get("task_id") ?? "";
  const categoryId = params.get("category_id") ?? "";
  const dateFrom = params.get("date_from") ?? "";
  const dateTo = params.get("date_to") ?? "";
  const entryType = params.get("entry_type") ?? "";
  const requestedPage = Number(params.get("page") || 1);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedSize = Number(params.get("page_size") || 10);
  const pageSize = [10, 25, 50].includes(requestedSize) ? requestedSize : 10;

  const dateError = validateDateRange(dateFrom, dateTo);
  const query = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
    tz: userTimezone(),
  });
  if (search.trim()) query.set("search", search.trim());
  if (taskFilter) query.set("task_id", taskFilter);
  if (categoryId) query.set("category_id", categoryId);
  if (dateFrom) query.set("date_from", dateFrom);
  if (dateTo) query.set("date_to", dateTo);
  if (entryType === "Automatic" || entryType === "Manual") {
    query.set("entry_type", entryType);
  }
  const queryString = query.toString();

  const [revision, setRevision] = useState(0);
  const key = `${queryString}:${revision}`;
  const [state, setState] = useState<{
    key: string;
    data?: TimeOverviewResponse;
    error?: string;
  } | null>(null);
  const [reports, setReports] = useState<TimeReportsData | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [notice, setNotice] = useState<string>(() =>
    typeof location.state?.timeNotice === "string"
      ? location.state.timeNotice
      : ""
  );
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
    if (location.state?.timeNotice) {
      navigate(location.pathname + location.search, {
        replace: true,
        state: null,
      });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  useEffect(() => {
    const controller = new AbortController();
    taskApi
      .categories(controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setCategories(rows);
      })
      .catch(() => {});
    const tq = new URLSearchParams({
      bucket: "active",
      page: "1",
      page_size: "200",
      tz: userTimezone(),
    });
    taskApi
      .list(tq.toString(), controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setTasks(res.items);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    if (dateError) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      Promise.all([
        timeApi.overview(queryString, controller.signal),
        timeApi.reports(controller.signal),
      ])
        .then(([overview, rep]) => {
          if (controller.signal.aborted) return;
          setState({ key, data: overview });
          setReports(rep);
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
                : "Unable to load time tracking data.",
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
  const error = current?.error;
  const loading = !dateError && !current;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : page;
  const hasFilters = Boolean(
    search || taskFilter || categoryId || dateFrom || dateTo || entryType
  );
  const trackableTasks = tasks.filter(
    (t) => !t.isArchived && t.status !== "Completed" && t.status !== "Cancelled"
  );

  function setFilter(name: string, value: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(name, value);
        else next.delete(name);
        next.set("page", "1");
        return next;
      },
      { replace: true }
    );
  }

  async function runTimerMutation(
    fn: () => Promise<unknown>,
    successMsg: string
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setActionError("");
    try {
      await fn();
      if (mounted.current) {
        setPickerOpen(false);
        setNotice(successMsg);
        setRevision((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setActionError(
        reason instanceof Error ? reason.message : "Timer operation failed."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function handleDeleteEntry(entry: TimeEntryItem) {
    if (lock.current) return;
    lock.current = true;
    try {
      const ok = await confirmDeleteTimeEntry();
      if (!ok || !mounted.current) return;
      setBusy(true);
      setActionError("");
      await timeApi.deleteEntry(entry.id);
      if (mounted.current) {
        setNotice("Time entry deleted and summaries updated.");
        setRevision((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error ? reason.message : "Unable to delete time entry."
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
          <h1>Time Tracking</h1>
          <p>Track active work sessions, log manual entries, and analyze productivity.</p>
        </div>
        <div className="at-detail-top-actions">
          {!data?.activeTimer && (
            <button
              type="button"
              disabled={busy}
              className="dash-button dash-button-outline"
              onClick={() => setPickerOpen(true)}
            >
              <Play size={16} />
              Start Timer
            </button>
          )}
          <Link
            className="dash-button dash-button-primary"
            to={`${TIME_PATH}/create`}
          >
            <Plus size={18} />
            Add Time Entry
          </Link>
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

      <div className="tm-summary-grid">
        <div className="dash-panel tm-summary-card">
          <div className="tm-summary-icon tm-icon-cyan">
            <Timer size={20} />
          </div>
          <div>
            <span>Time Tracked Today</span>
            <strong>
              {data ? formatHoursMinutes(data.summary.todaySeconds) : "—"}
            </strong>
          </div>
        </div>
        <div className="dash-panel tm-summary-card">
          <div className="tm-summary-icon tm-icon-violet">
            <CalendarClock size={20} />
          </div>
          <div>
            <span>Time Tracked This Week</span>
            <strong>
              {data ? formatHoursMinutes(data.summary.weekSeconds) : "—"}
            </strong>
          </div>
        </div>
        <div className="dash-panel tm-summary-card">
          <div className="tm-summary-icon tm-icon-amber">
            <Clock size={20} />
          </div>
          <div>
            <span>Time Tracked This Month</span>
            <strong>
              {data ? formatHoursMinutes(data.summary.monthSeconds) : "—"}
            </strong>
          </div>
        </div>
        <div className="dash-panel tm-summary-card">
          <div className="tm-summary-icon tm-icon-emerald">
            <History size={20} />
          </div>
          <div>
            <span>Total Time Tracked</span>
            <strong>
              {data ? formatHoursMinutes(data.summary.totalSeconds) : "—"}
            </strong>
          </div>
        </div>
      </div>

      <ActiveTimer
        timer={data?.activeTimer ?? null}
        availableTasks={trackableTasks}
        pickerOpen={pickerOpen}
        busy={busy}
        onOpenPicker={() => setPickerOpen(true)}
        onClosePicker={() => setPickerOpen(false)}
        onStart={(tid, desc) =>
          runTimerMutation(
            () => timeApi.startTimer(tid, desc),
            "Timer started."
          )
        }
        onPause={() =>
          runTimerMutation(() => timeApi.pauseTimer(), "Timer paused.")
        }
        onResume={() =>
          runTimerMutation(() => timeApi.resumeTimer(), "Timer resumed.")
        }
        onStop={() =>
          runTimerMutation(
            () => timeApi.stopTimer(),
            "Timer stopped and session recorded."
          )
        }
      />

      <div className="at-filters dash-panel">
        <div className="at-field at-search-field">
          <label htmlFor="tt-search">Search entries</label>
          <div className="at-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              id="tt-search"
              type="search"
              placeholder="Search entries by task name"
              value={search}
              onChange={(e) => setFilter("search", e.target.value)}
            />
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="tt-task">Task</label>
          <select
            id="tt-task"
            value={taskFilter}
            onChange={(e) => setFilter("task_id", e.target.value)}
          >
            <option value="">All tasks</option>
            {tasks.map((t) => (
              <option key={t.id} value={String(t.id)}>
                #{t.id} — {t.title}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tt-cat">Category</label>
          <select
            id="tt-cat"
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
          <label htmlFor="tt-type">Entry Type</label>
          <select
            id="tt-type"
            value={entryType}
            onChange={(e) => setFilter("entry_type", e.target.value)}
          >
            <option value="">All types</option>
            <option value="Automatic">Automatic</option>
            <option value="Manual">Manual</option>
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tt-from">From date</label>
          <input
            id="tt-from"
            type="date"
            value={dateFrom}
            aria-invalid={!!dateError}
            onChange={(e) => setFilter("date_from", e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="tt-to">To date</label>
          <input
            id="tt-to"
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
          onClick={() =>
            setParams({ page_size: String(pageSize) }, { replace: true })
          }
        >
          Clear Filters
        </button>
      </div>

      <div className="at-table-panel dash-panel" aria-busy={loading || busy}>
        <div className="at-table-scroll">
          <table className="at-table">
            <caption className="at-sr-only">Time entries</caption>
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Task Name</th>
                <th scope="col">Category</th>
                <th scope="col">Date</th>
                <th scope="col">Start Time</th>
                <th scope="col">End Time</th>
                <th scope="col">Duration</th>
                <th scope="col">Entry Type</th>
                <th scope="col">Description</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((entry) => (
                <tr key={entry.id}>
                  <td className="at-id-cell">{entry.id}</td>
                  <th scope="row" className="at-title-cell">
                    <Link
                      className="at-task-link"
                      to={`${TASKS_PATH}/${entry.taskId}`}
                    >
                      {entry.taskName}
                    </Link>
                  </th>
                  <td>{entry.category}</td>
                  <td className="at-date-cell">
                    {formatDisplayDate(entry.entryDate)}
                  </td>
                  <td className="at-date-cell">
                    {formatIsoClock(entry.startTime)}
                  </td>
                  <td className="at-date-cell">
                    {formatIsoClock(entry.endTime)}
                  </td>
                  <td className="at-date-cell">
                    <strong>{formatHoursMinutes(entry.durationSeconds)}</strong>
                  </td>
                  <td>
                    <span
                      className={`at-badge ${entry.entryType === "Automatic" ? "at-status-in-progress" : "at-priority-medium"}`}
                    >
                      {entry.entryType}
                    </span>
                  </td>
                  <td className="tt-desc-cell">
                    {entry.description || <span className="at-muted">—</span>}
                  </td>
                  <td>
                    <div className="at-row-actions">
                      <Link
                        className="dash-button dash-button-outline at-icon-action"
                        to={`${TIME_PATH}/${entry.id}`}
                        title="View entry"
                        aria-label={`View entry ${entry.id}`}
                      >
                        <Eye size={16} />
                      </Link>
                      <Link
                        className="dash-button dash-button-outline at-icon-action"
                        to={`${TIME_PATH}/${entry.id}/edit`}
                        title="Edit entry"
                        aria-label={`Edit entry ${entry.id}`}
                      >
                        <Pencil size={16} />
                      </Link>
                      <button
                        type="button"
                        disabled={busy}
                        className="dash-button dash-button-outline at-icon-action at-danger-btn"
                        title="Delete entry"
                        aria-label={`Delete entry ${entry.id}`}
                        onClick={() => void handleDeleteEntry(entry)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {(loading || error || data?.items.length === 0) && (
                <tr>
                  <td colSpan={10}>
                    <div className="at-load-state">
                      {loading ? (
                        <p role="status">Loading time entries...</p>
                      ) : error ? (
                        <>
                          <p role="alert" className="at-error">
                            {error}
                          </p>
                          <button
                            type="button"
                            className="dash-button dash-button-outline"
                            onClick={() => setRevision((v) => v + 1)}
                          >
                            Try again
                          </button>
                        </>
                      ) : (
                        <>
                          <Clock size={28} />
                          <strong>
                            {hasFilters
                              ? "No matching time entries"
                              : "No time entries recorded yet"}
                          </strong>
                          <p>
                            {hasFilters
                              ? "Try clearing filters or broadening your date range."
                              : "Start a live timer or add a manual time entry."}
                          </p>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="at-pagination">
          <label>
            Rows per page{" "}
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => setFilter("page_size", e.target.value)}
            >
              {[10, 25, 50].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <span>
            {data
              ? `${data.total} ${data.total === 1 ? "entry" : "entries"} · Page ${page} of ${totalPages}`
              : ""}
          </span>
          <div className="at-page-buttons">
            <button
              type="button"
              className="dash-button dash-button-outline"
              disabled={loading || !!error || page <= 1}
              aria-label="Previous page"
              onClick={() =>
                setParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.set("page", String(page - 1));
                  return next;
                })
              }
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="dash-button dash-button-outline"
              disabled={loading || !!error || page >= totalPages}
              aria-label="Next page"
              onClick={() =>
                setParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.set("page", String(page + 1));
                  return next;
                })
              }
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      <TimeTrackingReports reports={reports} />
    </section>
  );
}
