import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import Swal from "sweetalert2";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { PriorityBadge, StatusBadge } from "../all-tasks/TaskBadges";
import {
  confirmEmptyTrash,
  confirmPermanentDeleteTask,
  confirmRestoreTask,
  formatDisplayDateTime,
  taskAlertTheme,
  taskApi,
  userTimezone,
  type CategoryOption,
  type TaskItem,
  type TaskListResponse,
} from "../all-tasks/taskApi";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskStatus,
} from "../all-tasks/taskValidation";
import { DELETED_PATH } from "./ViewDeletedTask";
import "../all-tasks/AllTasks.css";
import "../achieved-tasks/AchievedDeleted.css";

export default function DeletedTasks() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  const search = params.get("search") ?? "";
  const categoryId = params.get("category_id") ?? "";
  const priority = params.get("priority") ?? "";
  const previousStatus = params.get("previous_status") ?? "";
  const deletedDate = params.get("deleted_date") ?? "";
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
  if (previousStatus && TASK_STATUSES.includes(previousStatus as never)) {
    query.set("previous_status", previousStatus);
  }
  if (deletedDate) {
    query.set("deleted_from", deletedDate);
    query.set("deleted_to", deletedDate);
  }
  const queryString = query.toString();

  const [revision, setRevision] = useState(0);
  const key = `${queryString}:${revision}`;
  const [state, setState] = useState<{
    key: string;
    data?: TaskListResponse;
    error?: string;
  } | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [notice, setNotice] = useState<string>(() =>
    typeof location.state?.deletedNotice === "string"
      ? location.state.deletedNotice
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
    if (location.state?.deletedNotice) {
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
      taskApi
        .listDeleted(queryString, controller.signal)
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
                : "Unable to load deleted tasks.",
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
  const items = data?.items ?? [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : page;
  const allVisibleSelected =
    items.length > 0 && items.every((t) => selectedIds.includes(t.id));
  const hasFilters = Boolean(
    search || categoryId || priority || previousStatus || deletedDate
  );

  function setFilter(name: string, value: string) {
    setSelectedIds([]);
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

  async function handleRestore(task: TaskItem) {
    if (lock.current) return;
    lock.current = true;
    try {
      const ok = await confirmRestoreTask();
      if (!ok || !mounted.current) return;
      setBusy(true);
      setActionError("");
      await taskApi.restore(task.id);
      if (mounted.current) {
        setNotice(`"${task.title}" restored successfully.`);
        setSelectedIds((prev) => prev.filter((id) => id !== task.id));
        setRevision((v) => v + 1);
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

  async function handlePermanentDelete(task: TaskItem) {
    if (lock.current) return;
    lock.current = true;
    try {
      const ok = await confirmPermanentDeleteTask();
      if (!ok || !mounted.current) return;
      setBusy(true);
      setActionError("");
      await taskApi.permanentDelete(task.id);
      if (mounted.current) {
        setNotice("Task permanently deleted.");
        setSelectedIds((prev) => prev.filter((id) => id !== task.id));
        setRevision((v) => v + 1);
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

  async function handleBulk(action: "restore" | "permanent_delete") {
    if (lock.current || selectedIds.length === 0) return;
    lock.current = true;
    try {
      const isPerm = action === "permanent_delete";
      const confirm = await Swal.fire({
        ...taskAlertTheme,
        confirmButtonColor: isPerm ? "#e11d48" : "var(--primary)",
        title: isPerm
          ? `Permanently Delete ${selectedIds.length} Task(s)?`
          : `Restore ${selectedIds.length} Task(s)?`,
        text: isPerm
          ? "Selected tasks will be permanently deleted. This action cannot be undone."
          : `Restore ${selectedIds.length} selected task(s) to their previous status?`,
        icon: isPerm ? "warning" : "question",
        showCancelButton: true,
        confirmButtonText: isPerm ? "Yes, Permanently Delete" : "Yes, Restore",
        cancelButtonText: "Cancel",
        focusCancel: true,
      });
      if (!confirm.isConfirmed || !mounted.current) return;
      setBusy(true);
      setActionError("");
      await taskApi.bulkDeleted({ ids: selectedIds, action });
      if (mounted.current) {
        setNotice(
          isPerm
            ? `${selectedIds.length} task(s) permanently deleted.`
            : `${selectedIds.length} task(s) restored.`
        );
        setSelectedIds([]);
        setRevision((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error ? reason.message : "Bulk operation failed."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function handleEmptyTrash() {
    if (lock.current) return;
    lock.current = true;
    try {
      const ok = await confirmEmptyTrash();
      if (!ok || !mounted.current) return;
      setBusy(true);
      setActionError("");
      const res = await taskApi.emptyTrash();
      if (mounted.current) {
        setNotice(
          res.count > 0
            ? `Trash emptied (${res.count} task(s) permanently removed).`
            : "Trash is already empty."
        );
        setSelectedIds([]);
        setRevision((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error ? reason.message : "Unable to empty trash."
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
          <h1>Deleted Tasks</h1>
          <p>Restore soft-deleted tasks or permanently remove items from trash.</p>
        </div>
        <button
          type="button"
          disabled={busy || (data?.total ?? 0) === 0}
          className="dash-button dash-button-outline at-danger-btn"
          onClick={() => void handleEmptyTrash()}
        >
          <Trash2 size={17} />
          Empty Trash
        </button>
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
          <label htmlFor="del-search">Search deleted tasks</label>
          <div className="at-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              id="del-search"
              type="search"
              placeholder="Search deleted tasks by name"
              value={search}
              onChange={(e) => setFilter("search", e.target.value)}
            />
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="del-cat">Category</label>
          <select
            id="del-cat"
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
          <label htmlFor="del-pri">Priority</label>
          <select
            id="del-pri"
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
          <label htmlFor="del-prev-status">Previous Status</label>
          <select
            id="del-prev-status"
            value={previousStatus}
            onChange={(e) => setFilter("previous_status", e.target.value)}
          >
            <option value="">All statuses</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="del-date">Deleted Date</label>
          <input
            id="del-date"
            type="date"
            value={deletedDate}
            onChange={(e) => setFilter("deleted_date", e.target.value)}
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

      {selectedIds.length > 0 && (
        <div className="dash-panel ad-bulk-bar">
          <span>
            <strong>{selectedIds.length}</strong> deleted task(s) selected
          </span>
          <div className="at-row-actions">
            <button
              type="button"
              disabled={busy}
              className="dash-button dash-button-outline"
              onClick={() => void handleBulk("restore")}
            >
              <RotateCcw size={15} />
              Restore Selected Tasks
            </button>
            <button
              type="button"
              disabled={busy}
              className="dash-button dash-button-outline at-danger-btn"
              onClick={() => void handleBulk("permanent_delete")}
            >
              <Trash2 size={15} />
              Permanently Delete Selected Tasks
            </button>
            <button
              type="button"
              disabled={busy}
              className="dash-button dash-button-outline at-danger-btn"
              onClick={() => void handleEmptyTrash()}
            >
              Empty Trash
            </button>
          </div>
        </div>
      )}

      <div className="at-table-panel dash-panel" aria-busy={loading || busy}>
        <div className="at-table-scroll">
          <table className="at-table">
            <caption className="at-sr-only">Deleted tasks</caption>
            <thead>
              <tr>
                <th scope="col">
                  <input
                    type="checkbox"
                    className="at-checkbox"
                    aria-label="Select all visible deleted tasks"
                    checked={allVisibleSelected}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds((prev) => [
                          ...new Set([...prev, ...items.map((t) => t.id)]),
                        ]);
                      } else {
                        setSelectedIds((prev) =>
                          prev.filter((id) => !items.some((t) => t.id === id))
                        );
                      }
                    }}
                  />
                </th>
                <th scope="col">ID</th>
                <th scope="col">Task Name</th>
                <th scope="col">Category</th>
                <th scope="col">Priority</th>
                <th scope="col">Previous Status</th>
                <th scope="col">Created Date</th>
                <th scope="col">Deleted Date</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((task) => (
                <tr key={task.id}>
                  <td>
                    <input
                      type="checkbox"
                      className="at-checkbox"
                      aria-label={`Select ${task.title}`}
                      checked={selectedIds.includes(task.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds((prev) => [...prev, task.id]);
                        } else {
                          setSelectedIds((prev) =>
                            prev.filter((id) => id !== task.id)
                          );
                        }
                      }}
                    />
                  </td>
                  <td className="at-id-cell">{task.id}</td>
                  <th scope="row" className="at-title-cell">
                    <Link
                      className="at-task-link"
                      to={`${DELETED_PATH}/${task.id}`}
                    >
                      {task.title}
                    </Link>
                  </th>
                  <td>{task.category}</td>
                  <td>
                    <PriorityBadge priority={task.priority} />
                  </td>
                  <td>
                    <StatusBadge
                      status={(task.previousStatus || task.status) as TaskStatus}
                    />
                  </td>
                  <td className="at-date-cell">
                    {formatDisplayDateTime(task.createdAt)}
                  </td>
                  <td className="at-date-cell">
                    {formatDisplayDateTime(task.deletedAt || task.updatedAt)}
                  </td>
                  <td>
                    <div className="at-row-actions">
                      <Link
                        className="dash-button dash-button-outline at-icon-action"
                        to={`${DELETED_PATH}/${task.id}`}
                        title="View deleted task"
                        aria-label={`View ${task.title}`}
                      >
                        <Eye size={16} />
                      </Link>
                      <button
                        type="button"
                        disabled={busy}
                        className="dash-button dash-button-outline at-icon-action"
                        title="Restore task"
                        aria-label={`Restore ${task.title}`}
                        onClick={() => void handleRestore(task)}
                      >
                        <RotateCcw size={16} />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        className="dash-button dash-button-outline at-icon-action at-danger-btn"
                        title="Permanently Delete"
                        aria-label={`Permanently delete ${task.title}`}
                        onClick={() => void handlePermanentDelete(task)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {(loading || error || items.length === 0) && (
                <tr>
                  <td colSpan={9}>
                    <div className="at-load-state">
                      {loading ? (
                        <p role="status">Loading deleted tasks...</p>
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
                          <Trash2 size={28} />
                          <strong>
                            {hasFilters
                              ? "No matching deleted tasks"
                              : "Trash is empty"}
                          </strong>
                          <p>
                            {hasFilters
                              ? "Clear filters to see all items in Deleted Tasks."
                              : "Soft-deleted tasks appear here and can be restored anytime."}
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
