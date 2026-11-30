import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { PriorityBadge } from "../all-tasks/TaskBadges";
import {
  formatDisplayDate,
  taskApi,
  userTimezone,
  type CategoryOption,
} from "../all-tasks/taskApi";
import { TASK_PRIORITIES } from "../all-tasks/taskValidation";
import {
  confirmRecurringDelete,
  RECURRENCE_TYPES,
  RECURRING_PATH,
  recurringApi,
  type RecurringListResponse,
  type RecurringTaskItem,
} from "./recurringApi";
import "../all-tasks/AllTasks.css";
import "./RecurringTasks.css";

const RECURRING_STATUS_FILTERS = ["Active", "Paused", "Completed"] as const;

export default function RecurringTasks() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  const search = params.get("search") ?? "";
  const categoryId = params.get("category_id") ?? "";
  const priority = params.get("priority") ?? "";
  const recurrenceType = params.get("recurrence_type") ?? "";
  const status = params.get("status") ?? "";
  const nextDate = params.get("next_date") ?? "";
  const requestedPage = Number(params.get("page") || 1);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedSize = Number(params.get("page_size") || 10);
  const pageSize = [10, 25, 50].includes(requestedSize) ? requestedSize : 10;

  const query = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
    tz: userTimezone(),
  });
  if (search.trim()) query.set("search", search.trim());
  if (categoryId) query.set("category_id", categoryId);
  if (priority && TASK_PRIORITIES.includes(priority as never)) {
    query.set("priority", priority);
  }
  if (recurrenceType && RECURRENCE_TYPES.includes(recurrenceType as never)) {
    query.set("recurrence_type", recurrenceType);
  }
  if (status && RECURRING_STATUS_FILTERS.includes(status as never)) {
    query.set("status", status);
  }
  if (nextDate) query.set("next_date", nextDate);
  const queryString = query.toString();

  const [revision, setRevision] = useState(0);
  const key = `${queryString}:${revision}`;
  const [state, setState] = useState<{
    key: string;
    data?: RecurringListResponse;
    error?: string;
  } | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [notice, setNotice] = useState<string>(() =>
    typeof location.state?.recurringNotice === "string"
      ? location.state.recurringNotice
      : ""
  );
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const lock = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (location.state?.recurringNotice) {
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
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      recurringApi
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
                : "Unable to load recurring tasks.",
          });
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, navigate, page, pageSize, queryString, setParams]);

  const current = state?.key === key ? state : null;
  const data = current?.data;
  const error = current?.error;
  const loading = !current;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : page;
  const hasFilters = Boolean(
    search || categoryId || priority || recurrenceType || status || nextDate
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

  async function handlePauseResume(item: RecurringTaskItem) {
    if (lock.current) return;
    lock.current = true;
    setBusyId(item.id);
    setActionError("");
    try {
      if (item.status === "Paused") {
        await recurringApi.resume(item.id);
        if (mounted.current) setNotice(`"${item.title}" resumed.`);
      } else {
        await recurringApi.pause(item.id);
        if (mounted.current) setNotice(`"${item.title}" paused.`);
      }
      if (mounted.current) setRevision((v) => v + 1);
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error ? reason.message : "Unable to update status."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusyId(null);
    }
  }

  async function handleDelete(item: RecurringTaskItem) {
    if (lock.current) return;
    lock.current = true;
    try {
      const mode = await confirmRecurringDelete();
      if (!mode || !mounted.current) return;
      setBusyId(item.id);
      setActionError("");
      const res = await recurringApi.remove(item.id, mode);
      if (mounted.current) {
        setNotice(res.message);
        setRevision((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error
          ? reason.message
          : "Unable to delete recurring task."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusyId(null);
    }
  }

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Recurring Tasks</h1>
          <p>Automate repeating routines with scheduled task generation.</p>
        </div>
        <Link
          className="dash-button dash-button-primary"
          to={`${RECURRING_PATH}/create`}
        >
          <Plus size={18} />
          Add Recurring Task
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

      <div className="at-filters dash-panel">
        <div className="at-field at-search-field">
          <label htmlFor="rec-search">Search recurring tasks</label>
          <div className="at-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              id="rec-search"
              type="search"
              placeholder="Search by task name"
              value={search}
              onChange={(e) => setFilter("search", e.target.value)}
            />
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="rec-filter-cat">Category</label>
          <select
            id="rec-filter-cat"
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
          <label htmlFor="rec-filter-pri">Priority</label>
          <select
            id="rec-filter-pri"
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
          <label htmlFor="rec-filter-type">Recurrence Type</label>
          <select
            id="rec-filter-type"
            value={recurrenceType}
            onChange={(e) => setFilter("recurrence_type", e.target.value)}
          >
            <option value="">All types</option>
            {RECURRENCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="rec-filter-status">Status</label>
          <select
            id="rec-filter-status"
            value={status}
            onChange={(e) => setFilter("status", e.target.value)}
          >
            <option value="">All statuses</option>
            {RECURRING_STATUS_FILTERS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="rec-filter-next">Next Occurrence</label>
          <input
            id="rec-filter-next"
            type="date"
            value={nextDate}
            onChange={(e) => setFilter("next_date", e.target.value)}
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

      <div
        className="at-table-panel dash-panel"
        aria-busy={loading || busyId !== null}
      >
        <div className="at-table-scroll">
          <table className="at-table">
            <caption className="at-sr-only">Recurring tasks</caption>
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Task Name</th>
                <th scope="col">Category</th>
                <th scope="col">Priority</th>
                <th scope="col">Recurrence Type</th>
                <th scope="col">Next Occurrence</th>
                <th scope="col">End Date</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((item) => (
                <tr key={item.id}>
                  <td className="at-id-cell">{item.id}</td>
                  <th scope="row" className="at-title-cell">
                    <Link
                      className="at-task-link"
                      to={`${RECURRING_PATH}/${item.id}`}
                    >
                      {item.title}
                    </Link>
                  </th>
                  <td>{item.category}</td>
                  <td>
                    <PriorityBadge priority={item.priority} />
                  </td>
                  <td>{item.recurrenceType}</td>
                  <td className="at-date-cell">
                    {formatDisplayDate(item.nextOccurrenceDate)}
                  </td>
                  <td className="at-date-cell">
                    {item.endType === "on_date"
                      ? formatDisplayDate(item.endDate)
                      : item.endType === "after_count"
                        ? `${item.occurrencesGenerated}/${item.maxOccurrences} runs`
                        : "Never"}
                  </td>
                  <td>
                    <span
                      className={`at-badge ${item.status === "Active" ? "at-status-completed" : item.status === "Paused" ? "at-status-on-hold" : "at-status-todo"}`}
                    >
                      {item.status}
                    </span>
                  </td>
                  <td>
                    <div className="at-row-actions">
                      <Link
                        className="dash-button dash-button-outline at-icon-action"
                        to={`${RECURRING_PATH}/${item.id}`}
                        title="View recurring task"
                        aria-label={`View ${item.title}`}
                      >
                        <Eye size={16} />
                      </Link>
                      <Link
                        className="dash-button dash-button-outline at-icon-action"
                        to={`${RECURRING_PATH}/${item.id}/edit`}
                        title="Edit recurring task"
                        aria-label={`Edit ${item.title}`}
                      >
                        <Pencil size={16} />
                      </Link>
                      {item.status === "Active" && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          className="dash-button dash-button-outline at-icon-action"
                          title="Pause recurrence"
                          aria-label={`Pause ${item.title}`}
                          onClick={() => void handlePauseResume(item)}
                        >
                          <Pause size={16} />
                        </button>
                      )}
                      {item.status === "Paused" && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          className="dash-button dash-button-outline at-icon-action"
                          title="Resume recurrence"
                          aria-label={`Resume ${item.title}`}
                          onClick={() => void handlePauseResume(item)}
                        >
                          <Play size={16} />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId !== null}
                        className="dash-button dash-button-outline at-icon-action at-danger-btn"
                        title="Delete recurring task"
                        aria-label={`Delete ${item.title}`}
                        onClick={() => void handleDelete(item)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {(loading || error || data?.items.length === 0) && (
                <tr>
                  <td colSpan={9}>
                    <div className="at-load-state">
                      {loading ? (
                        <p role="status">Loading recurring tasks...</p>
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
                          <Repeat size={28} />
                          <strong>
                            {hasFilters
                              ? "No matching recurring tasks"
                              : "No recurring tasks yet"}
                          </strong>
                          <p>
                            {hasFilters
                              ? "Adjust or clear the filters to see more rules."
                              : "Create a recurring task to automate repeating schedules."}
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
              ? `${data.total} ${data.total === 1 ? "rule" : "rules"} · Page ${page} of ${totalPages}`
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
