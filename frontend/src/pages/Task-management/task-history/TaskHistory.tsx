import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  History,
  Search,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  formatDisplayDateTime,
  TASKS_PATH,
  taskApi,
  userTimezone,
  type CategoryOption,
  type TaskItem,
} from "../all-tasks/taskApi";
import { validateDateRange } from "../all-tasks/taskValidation";
import TaskHistorySummary from "./TaskHistorySummary";
import {
  HISTORY_PATH,
  historyApi,
  type HistoryListResponse,
} from "./historyApi";
import "../all-tasks/AllTasks.css";
import "../today-upcoming/TodayUpcoming.css";
import "./TaskHistory.css";

export default function TaskHistory() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const search = params.get("search") ?? "";
  const taskId = params.get("task_id") ?? "";
  const category = params.get("category") ?? "";
  const activityType = params.get("activity_type") ?? "";
  const dateFrom = params.get("date_from") ?? "";
  const dateTo = params.get("date_to") ?? "";
  const requestedPage = Number(params.get("page") || 1);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedSize = Number(params.get("page_size") || 15);
  const pageSize = [15, 30, 50].includes(requestedSize) ? requestedSize : 15;

  const dateError = validateDateRange(dateFrom, dateTo);
  const query = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
    tz: userTimezone(),
  });
  if (search.trim()) query.set("search", search.trim());
  if (taskId) query.set("task_id", taskId);
  if (category) query.set("category", category);
  if (activityType) query.set("activity_type", activityType);
  if (dateFrom) query.set("date_from", dateFrom);
  if (dateTo) query.set("date_to", dateTo);
  const queryString = query.toString();

  const [revision, setRevision] = useState(0);
  const key = `${queryString}:${revision}`;
  const [state, setState] = useState<{
    key: string;
    data?: HistoryListResponse;
    error?: string;
  } | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    taskApi
      .categories(controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setCategories(rows);
      })
      .catch(() => {});
    taskApi
      .list("page=1&page_size=200", controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setTasks(res.items);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (dateError) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      historyApi
        .list(queryString, controller.signal)
        .then((data) => {
          if (controller.signal.aborted) return;
          const lastPage = Math.max(1, Math.ceil(data.total / pageSize));
          if (page > lastPage) {
            setParams(
              (prev) => {
                const next = new URLSearchParams(prev);
                next.set("page", String(lastPage));
                return next;
              },
              { replace: true }
            );
            return;
          }
          setState({ key, data });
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
                : "Unable to load task history.",
          });
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [dateError, key, navigate, page, pageSize, queryString, setParams]);

  const current = state?.key === key ? state : null;
  const data = current?.data;
  const error = current?.error;
  const loading = !dateError && !current;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : page;
  const hasFilters = Boolean(
    search || taskId || category || activityType || dateFrom || dateTo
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

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Task History</h1>
          <p>Immutable audit log of every task, schedule, timer, and status event.</p>
        </div>
      </div>

      <TaskHistorySummary summary={data?.summary} />

      <div className="at-filters dash-panel">
        <div className="at-field at-search-field">
          <label htmlFor="th-search">Search history</label>
          <div className="at-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              id="th-search"
              type="search"
              placeholder="Search by task name or task ID"
              value={search}
              onChange={(e) => setFilter("search", e.target.value)}
            />
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="th-task">Task</label>
          <select
            id="th-task"
            value={taskId}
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
          <label htmlFor="th-cat">Category</label>
          <select
            id="th-cat"
            value={category}
            onChange={(e) => setFilter("category", e.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="th-type">Activity Type</label>
          <select
            id="th-type"
            value={activityType}
            onChange={(e) => setFilter("activity_type", e.target.value)}
          >
            <option value="">All activity types</option>
            {(data?.activityTypes ?? []).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="th-from">From date</label>
          <input
            id="th-from"
            type="date"
            value={dateFrom}
            aria-invalid={!!dateError}
            onChange={(e) => setFilter("date_from", e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="th-to">To date</label>
          <input
            id="th-to"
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

      <div className="at-table-panel dash-panel" aria-busy={loading}>
        <div className="at-table-scroll">
          <table className="at-table">
            <caption className="at-sr-only">Task activity history</caption>
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Task ID</th>
                <th scope="col">Task Name</th>
                <th scope="col">Activity Type</th>
                <th scope="col">Description</th>
                <th scope="col">Previous Value</th>
                <th scope="col">New Value</th>
                <th scope="col">Performed By</th>
                <th scope="col">Activity Date &amp; Time</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((act) => (
                <tr key={act.id}>
                  <td className="at-id-cell">{act.id}</td>
                  <td className="at-id-cell">#{act.taskDisplayId}</td>
                  <th scope="row" className="at-title-cell">
                    {act.taskId ? (
                      <Link
                        className="at-task-link"
                        to={`${TASKS_PATH}/${act.taskId}`}
                      >
                        {act.taskName}
                      </Link>
                    ) : (
                      <span>{act.taskName}</span>
                    )}
                  </th>
                  <td>
                    <span className="at-badge at-status-in-progress">
                      {act.activityType}
                    </span>
                  </td>
                  <td className="th-summary-cell">{act.summary}</td>
                  <td className="th-val-cell">
                    {act.previousValue || <span className="at-muted">—</span>}
                  </td>
                  <td className="th-val-cell">
                    {act.newValue || <span className="at-muted">—</span>}
                  </td>
                  <td>{act.performedBy}</td>
                  <td className="at-date-cell">
                    {formatDisplayDateTime(act.createdAt)}
                  </td>
                  <td>
                    <div className="at-row-actions">
                      <Link
                        className="dash-button dash-button-outline at-icon-action"
                        to={`${HISTORY_PATH}/${act.id}`}
                        title="View Details"
                        aria-label={`View activity ${act.id} details`}
                      >
                        <Eye size={16} />
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}

              {(loading || error || data?.items.length === 0) && (
                <tr>
                  <td colSpan={10}>
                    <div className="at-load-state">
                      {loading ? (
                        <p role="status">Loading activity history...</p>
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
                          <History size={28} />
                          <strong>
                            {hasFilters
                              ? "No matching activities"
                              : "No task history yet"}
                          </strong>
                          <p>
                            {hasFilters
                              ? "Clear or adjust filters to view more activity records."
                              : "Activities are recorded automatically as you manage tasks."}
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
              {[15, 30, 50].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <span>
            {data
              ? `${data.total} ${data.total === 1 ? "activity" : "activities"} · Page ${page} of ${totalPages}`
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
    </section>
  );
}
