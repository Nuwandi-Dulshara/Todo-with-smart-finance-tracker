import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  ListTodo,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { PriorityBadge, StatusBadge } from "./TaskBadges";
import {
  buildDuplicateDraft,
  confirmDeleteTask,
  formatDisplayDate,
  formatTime12h,
  TASKS_PATH,
  taskApi,
  type CategoryOption,
  type TaskItem,
  type TaskListResponse,
} from "./taskApi";
import {
  isTaskOverdue,
  TASK_PRIORITIES,
  TASK_STATUSES,
  validateDateRange,
  type TaskBucket,
} from "./taskValidation";
import "./AllTasks.css";

type SortColumn =
  | "id"
  | "title"
  | "category"
  | "priority"
  | "status"
  | "start_date"
  | "due_date"
  | "created_at";

const SORT_COLUMNS: SortColumn[] = [
  "id",
  "title",
  "category",
  "priority",
  "status",
  "start_date",
  "due_date",
  "created_at",
];

export default function AllTasks({
  initialBucket = "active",
}: {
  initialBucket?: TaskBucket;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  const search = params.get("search") ?? "";
  const categoryId = params.get("category_id") ?? "";
  const priority = params.get("priority") ?? "";
  const status = params.get("status") ?? "";
  const dateFrom = params.get("date_from") ?? "";
  const dateTo = params.get("date_to") ?? "";
  const rawSortBy = params.get("sort_by") ?? "id";
  const sortBy: SortColumn = SORT_COLUMNS.includes(rawSortBy as SortColumn)
    ? (rawSortBy as SortColumn)
    : "id";
  const sortDir: "asc" | "desc" =
    params.get("sort_dir") === "asc" ? "asc" : "desc";
  const requestedPage = Number(params.get("page") || 1);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedSize = Number(params.get("page_size") || 10);
  const pageSize = [10, 25, 50].includes(requestedSize) ? requestedSize : 10;

  const dateError = validateDateRange(dateFrom, dateTo);

  const query = new URLSearchParams({
    bucket: initialBucket,
    sort_by: sortBy,
    sort_dir: sortDir,
    page: String(page),
    page_size: String(pageSize),
  });
  if (search.trim()) query.set("search", search.trim());
  if (categoryId) query.set("category_id", categoryId);
  if (priority && TASK_PRIORITIES.includes(priority as never)) {
    query.set("priority", priority);
  }
  if (status && TASK_STATUSES.includes(status as never)) {
    query.set("status", status);
  }
  if (dateFrom) query.set("date_from", dateFrom);
  if (dateTo) query.set("date_to", dateTo);
  const queryString = query.toString();

  const [revision, setRevision] = useState(0);
  const key = `${queryString}:${revision}`;
  const [result, setResult] = useState<{
    key: string;
    data?: TaskListResponse;
    error?: string;
  } | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [notice, setNotice] = useState<string>(() =>
    typeof location.state?.taskNotice === "string"
      ? location.state.taskNotice
      : ""
  );
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const actionLock = useRef(false);
  const mounted = useRef(true);

  const data = result?.key === key ? result.data : undefined;
  const error = result?.key === key ? result.error : undefined;
  const loading = !dateError && !data && !error;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : page;
  const hasFilters = Boolean(
    search || categoryId || priority || status || dateFrom || dateTo
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (location.state?.taskNotice) {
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
      .catch(() => {
        /* non-blocking filter options */
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (dateError) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      taskApi
        .list(queryString, controller.signal)
        .then((value) => {
          if (controller.signal.aborted) return;
          const lastPage = Math.max(1, Math.ceil(value.total / pageSize));
          if (page > lastPage) {
            setParams(
              (current) => {
                const next = new URLSearchParams(current);
                next.set("page", String(lastPage));
                return next;
              },
              { replace: true }
            );
            return;
          }
          setResult({ key, data: value });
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
                : "Unable to load your tasks.",
          });
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [dateError, key, navigate, page, pageSize, queryString, setParams]);

  function setFilter(name: string, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(name, value);
        else next.delete(name);
        next.set("page", "1");
        return next;
      },
      { replace: true }
    );
  }

  function clearFilters() {
    setParams(
      {
        sort_by: sortBy,
        sort_dir: sortDir,
        page_size: String(pageSize),
      },
      { replace: true }
    );
  }

  function toggleSort(column: SortColumn) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (sortBy === column) {
          next.set("sort_dir", sortDir === "asc" ? "desc" : "asc");
        } else {
          next.set("sort_by", column);
          next.set("sort_dir", column === "title" || column === "category" ? "asc" : "desc");
        }
        next.set("page", "1");
        return next;
      },
      { replace: true }
    );
  }

  function changePage(nextPage: number) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("page", String(nextPage));
      return next;
    });
  }

  async function handleDelete(task: TaskItem) {
    if (actionLock.current) return;
    actionLock.current = true;
    try {
      const confirmed = await confirmDeleteTask();
      if (!confirmed || !mounted.current) return;
      setBusyId(task.id);
      setActionError("");
      await taskApi.remove(task.id);
      if (!mounted.current) return;
      setNotice("Task moved to Deleted Tasks.");
      setRevision((v) => v + 1);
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
      if (mounted.current) setBusyId(null);
    }
  }

  async function handleRestore(task: TaskItem) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusyId(task.id);
    setActionError("");
    try {
      await taskApi.patch(task.id, { bucket: "active" });
      if (!mounted.current) return;
      setNotice("Task restored to My Tasks.");
      setRevision((v) => v + 1);
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setActionError(
        reason instanceof Error ? reason.message : "Unable to restore task."
      );
    } finally {
      actionLock.current = false;
      if (mounted.current) setBusyId(null);
    }
  }

  function renderSortHeader(label: string, column: SortColumn) {
    const active = sortBy === column;
    const ariaSort = active
      ? sortDir === "asc"
        ? "ascending"
        : "descending"
      : "none";
    return (
      <th scope="col" aria-sort={ariaSort}>
        <button
          type="button"
          className={`at-sort-btn ${active ? "is-active" : ""}`}
          onClick={() => toggleSort(column)}
        >
          <span>{label}</span>
          {active ? (
            sortDir === "asc" ? (
              <ArrowUp size={14} aria-hidden="true" />
            ) : (
              <ArrowDown size={14} aria-hidden="true" />
            )
          ) : (
            <ArrowUpDown size={14} aria-hidden="true" />
          )}
        </button>
      </th>
    );
  }

  const pageHeading =
    initialBucket === "archived"
      ? "Archived Tasks"
      : initialBucket === "deleted"
        ? "Deleted Tasks"
        : "My Tasks";
  const pageSubtitle =
    initialBucket === "archived"
      ? "Review archived tasks or restore them to My Tasks."
      : initialBucket === "deleted"
        ? "Review soft-deleted tasks or restore them to My Tasks."
        : "Track, filter, sort, and manage all of your active tasks.";

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>{pageHeading}</h1>
          <p>{pageSubtitle}</p>
        </div>
        {initialBucket === "active" && (
          <Link
            className="dash-button dash-button-primary"
            to={`${TASKS_PATH}/create`}
          >
            <Plus size={18} />
            Add Task
          </Link>
        )}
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
          <label htmlFor="tasks-search">Search tasks</label>
          <div className="at-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              id="tasks-search"
              type="search"
              maxLength={120}
              placeholder="Search by task name or description"
              value={search}
              onChange={(e) => setFilter("search", e.target.value)}
            />
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="tasks-filter-category">Category</label>
          <select
            id="tasks-filter-category"
            value={categoryId}
            onChange={(e) => setFilter("category_id", e.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={String(cat.id)}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tasks-filter-priority">Priority</label>
          <select
            id="tasks-filter-priority"
            value={priority}
            onChange={(e) => setFilter("priority", e.target.value)}
          >
            <option value="">All priorities</option>
            {TASK_PRIORITIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tasks-filter-status">Status</label>
          <select
            id="tasks-filter-status"
            value={status}
            onChange={(e) => setFilter("status", e.target.value)}
          >
            <option value="">All statuses</option>
            {TASK_STATUSES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tasks-date-from">From date</label>
          <input
            id="tasks-date-from"
            type="date"
            value={dateFrom}
            aria-invalid={!!dateError}
            aria-describedby={dateError ? "tasks-date-error" : undefined}
            onChange={(e) => setFilter("date_from", e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="tasks-date-to">To date</label>
          <input
            id="tasks-date-to"
            type="date"
            value={dateTo}
            aria-invalid={!!dateError}
            aria-describedby={dateError ? "tasks-date-error" : undefined}
            onChange={(e) => setFilter("date_to", e.target.value)}
          />
        </div>

        <button
          type="button"
          className="dash-button dash-button-outline"
          disabled={!hasFilters}
          onClick={clearFilters}
        >
          Clear Filters
        </button>

        {dateError && (
          <p
            id="tasks-date-error"
            className="at-error at-filter-error"
            role="alert"
          >
            {dateError}
          </p>
        )}
      </div>

      <div
        className="at-table-panel dash-panel"
        aria-busy={loading || busyId !== null}
      >
        <div className="at-table-scroll">
          <table className="at-table">
            <caption className="at-sr-only">{pageHeading}</caption>
            <thead>
              <tr>
                {renderSortHeader("ID", "id")}
                {renderSortHeader("Task Name", "title")}
                {renderSortHeader("Category", "category")}
                {renderSortHeader("Priority", "priority")}
                {renderSortHeader("Status", "status")}
                {renderSortHeader("Start Date", "start_date")}
                {renderSortHeader("Due Date", "due_date")}
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data &&
                !dateError &&
                data.items.map((task) => {
                  const overdue =
                    initialBucket === "active" && isTaskOverdue(task);
                  return (
                    <tr
                      key={task.id}
                      className={overdue ? "at-row-overdue" : undefined}
                    >
                      <td className="at-id-cell">{task.id}</td>
                      <th scope="row" className="at-title-cell">
                        <div className="at-title-wrap">
                          <Link
                            className="at-task-link"
                            to={`${TASKS_PATH}/${task.id}`}
                          >
                            {task.title}
                          </Link>
                          {overdue && (
                            <span className="at-badge at-overdue-badge">
                              Overdue
                            </span>
                          )}
                        </div>
                        {task.description && (
                          <p className="at-desc-snippet">{task.description}</p>
                        )}
                      </th>
                      <td>{task.category}</td>
                      <td>
                        <PriorityBadge priority={task.priority} />
                      </td>
                      <td>
                        <StatusBadge status={task.status} />
                      </td>
                      <td className="at-date-cell">
                        {formatDisplayDate(task.startDate)}
                      </td>
                      <td
                        className={`at-date-cell ${overdue ? "at-overdue-text" : ""}`}
                      >
                        <div>{formatDisplayDate(task.dueDate)}</div>
                        {task.dueTime && (
                          <small className="at-muted">
                            {formatTime12h(task.dueTime)}
                          </small>
                        )}
                      </td>
                      <td>
                        <div className="at-row-actions">
                          <Link
                            className="dash-button dash-button-outline at-icon-action"
                            to={`${TASKS_PATH}/${task.id}`}
                            title="View task"
                            aria-label={`View ${task.title}`}
                          >
                            <Eye size={16} />
                          </Link>
                          {initialBucket === "active" ? (
                            <>
                              <Link
                                className="dash-button dash-button-outline at-icon-action"
                                to={`${TASKS_PATH}/${task.id}/edit`}
                                title="Edit task"
                                aria-label={`Edit ${task.title}`}
                              >
                                <Pencil size={16} />
                              </Link>
                              <button
                                type="button"
                                disabled={busyId !== null}
                                className="dash-button dash-button-outline at-icon-action"
                                title="Duplicate task"
                                aria-label={`Duplicate ${task.title}`}
                                onClick={() =>
                                  navigate(`${TASKS_PATH}/create`, {
                                    state: {
                                      duplicateFrom: buildDuplicateDraft(task),
                                    },
                                  })
                                }
                              >
                                <Copy size={16} />
                              </button>
                              <button
                                type="button"
                                disabled={busyId !== null}
                                className="dash-button dash-button-outline at-icon-action at-danger-btn"
                                title="Delete task"
                                aria-label={`Delete ${task.title}`}
                                onClick={() => void handleDelete(task)}
                              >
                                <Trash2 size={16} />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId !== null}
                              className="dash-button dash-button-outline at-icon-action"
                              title="Restore task"
                              aria-label={`Restore ${task.title}`}
                              onClick={() => void handleRestore(task)}
                            >
                              <RotateCcw size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

              {(loading || error || dateError || data?.items.length === 0) && (
                <tr>
                  <td colSpan={8}>
                    <div className="at-load-state">
                      {loading ? (
                        <p role="status">Loading tasks...</p>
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
                      ) : dateError ? (
                        <p>Correct the date range filter to view tasks.</p>
                      ) : (
                        <>
                          <ListTodo size={30} />
                          <strong>
                            {hasFilters
                              ? "No matching tasks"
                              : initialBucket === "active"
                                ? "No tasks yet"
                                : `No ${initialBucket} tasks`}
                          </strong>
                          <p>
                            {hasFilters
                              ? "Try adjusting your search or clearing the active filters."
                              : initialBucket === "active"
                                ? "Click Add Task to create your first task."
                                : `Tasks moved to ${pageHeading} will appear here.`}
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
              ? `${data.total} ${data.total === 1 ? "task" : "tasks"} · Page ${page} of ${totalPages}`
              : ""}
          </span>
          <div className="at-page-buttons">
            <button
              type="button"
              className="dash-button dash-button-outline"
              disabled={loading || !!error || !!dateError || page <= 1}
              aria-label="Previous page"
              onClick={() => changePage(page - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="dash-button dash-button-outline"
              disabled={loading || !!error || !!dateError || page >= totalPages}
              aria-label="Next page"
              onClick={() => changePage(page + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
