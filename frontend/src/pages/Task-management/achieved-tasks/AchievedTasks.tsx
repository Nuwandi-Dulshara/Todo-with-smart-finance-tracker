import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import Swal from "sweetalert2";
import {
  Archive,
  ArchiveRestore,
  Award,
  ChevronLeft,
  ChevronRight,
  Eye,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { PriorityBadge } from "../all-tasks/TaskBadges";
import {
  confirmArchiveTask,
  confirmDeleteTask,
  confirmReopenTask,
  formatDisplayDate,
  formatDisplayDateTime,
  formatHoursMinutes,
  taskAlertTheme,
  taskApi,
  userTimezone,
  type AchievedListResponse,
  type CategoryOption,
  type TaskItem,
} from "../all-tasks/taskApi";
import { TASK_PRIORITIES } from "../all-tasks/taskValidation";
import AchievedTaskSummary from "./AchievedTaskSummary";
import { ACHIEVED_PATH } from "./ViewAchievedTask";
import "../all-tasks/AllTasks.css";
import "../today-upcoming/TodayUpcoming.css";
import "./AchievedDeleted.css";

type AchievedTab = "all" | "completed" | "archived";

export default function AchievedTasks() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  const rawTab = params.get("tab") ?? "all";
  const tab: AchievedTab = ["all", "completed", "archived"].includes(rawTab)
    ? (rawTab as AchievedTab)
    : "all";
  const search = params.get("search") ?? "";
  const categoryId = params.get("category_id") ?? "";
  const priority = params.get("priority") ?? "";
  const completedDate = params.get("completed_date") ?? "";
  const archiveStatus = params.get("archive_status") ?? "all";
  const requestedPage = Number(params.get("page") || 1);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedSize = Number(params.get("page_size") || 10);
  const pageSize = [10, 25, 50].includes(requestedSize) ? requestedSize : 10;

  const query = new URLSearchParams({
    tab,
    archive_status: ["all", "archived", "unarchived"].includes(archiveStatus)
      ? archiveStatus
      : "all",
    page: String(page),
    page_size: String(pageSize),
    tz: userTimezone(),
  });
  if (search.trim()) query.set("search", search.trim());
  if (categoryId) query.set("category_id", categoryId);
  if (priority && TASK_PRIORITIES.includes(priority as never)) {
    query.set("priority", priority);
  }
  if (completedDate) {
    query.set("completed_from", completedDate);
    query.set("completed_to", completedDate);
  }
  const queryString = query.toString();

  const [revision, setRevision] = useState(0);
  const key = `${queryString}:${revision}`;
  const [state, setState] = useState<{
    key: string;
    data?: AchievedListResponse;
    error?: string;
  } | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [notice, setNotice] = useState<string>(() =>
    typeof location.state?.achievedNotice === "string"
      ? location.state.achievedNotice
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
    if (location.state?.achievedNotice) {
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
        .listAchieved(queryString, controller.signal)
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
                : "Unable to load achieved tasks.",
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
  const items = data?.items ?? [];
  const allVisibleSelected =
    items.length > 0 && items.every((t) => selectedIds.includes(t.id));
  const hasFilters = Boolean(
    search ||
      categoryId ||
      priority ||
      completedDate ||
      (archiveStatus && archiveStatus !== "all")
  );

  function setFilter(name: string, value: string) {
    setSelectedIds([]);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value && value !== "all") next.set(name, value);
        else next.delete(name);
        next.set("page", "1");
        return next;
      },
      { replace: true }
    );
  }

  async function runSingle(
    confirmFn: (() => Promise<boolean>) | null,
    apiFn: () => Promise<unknown>,
    doneMsg: string
  ) {
    if (lock.current) return;
    lock.current = true;
    try {
      if (confirmFn) {
        const ok = await confirmFn();
        if (!ok || !mounted.current) return;
      }
      setBusy(true);
      setActionError("");
      await apiFn();
      if (mounted.current) {
        setNotice(doneMsg);
        setSelectedIds([]);
        setRevision((v) => v + 1);
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      setActionError(
        reason instanceof Error ? reason.message : "Operation failed."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function runBulk(action: "archive" | "reopen" | "delete") {
    if (lock.current || selectedIds.length === 0) return;
    lock.current = true;
    try {
      const label =
        action === "archive"
          ? "Archive"
          : action === "reopen"
            ? "Reopen"
            : "Delete";
      const confirm = await Swal.fire({
        ...taskAlertTheme,
        title: `${label} ${selectedIds.length} Selected Task(s)?`,
        text: `Confirm bulk ${action} for ${selectedIds.length} selected task(s).`,
        icon: action === "delete" ? "warning" : "question",
        showCancelButton: true,
        confirmButtonText: `Yes, ${label}`,
        cancelButtonText: "Cancel",
        focusCancel: true,
      });
      if (!confirm.isConfirmed || !mounted.current) return;
      setBusy(true);
      setActionError("");
      await taskApi.bulkAchieved({ ids: selectedIds, action });
      if (mounted.current) {
        setNotice(`Bulk ${action} completed for ${selectedIds.length} task(s).`);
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

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Achieved Tasks</h1>
          <p>Review completed accomplishments and manage archived task history.</p>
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

      <AchievedTaskSummary summary={data?.summary} />

      <div className="ad-tabs-row" role="tablist" aria-label="Achieved task tabs">
        {(
          [
            { key: "all", label: "All Achieved Tasks" },
            { key: "completed", label: "Completed Tasks" },
            { key: "archived", label: "Archived Tasks" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={`ad-tab-btn ${tab === t.key ? "is-active" : ""}`}
            onClick={() => setFilter("tab", t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="at-filters dash-panel">
        <div className="at-field at-search-field">
          <label htmlFor="ach-search">Search tasks</label>
          <div className="at-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              id="ach-search"
              type="search"
              placeholder="Search achieved tasks by name"
              value={search}
              onChange={(e) => setFilter("search", e.target.value)}
            />
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="ach-cat">Category</label>
          <select
            id="ach-cat"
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
          <label htmlFor="ach-pri">Priority</label>
          <select
            id="ach-pri"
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
          <label htmlFor="ach-comp-date">Completion Date</label>
          <input
            id="ach-comp-date"
            type="date"
            value={completedDate}
            onChange={(e) => setFilter("completed_date", e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="ach-arc-status">Archive Status</label>
          <select
            id="ach-arc-status"
            value={archiveStatus}
            onChange={(e) => setFilter("archive_status", e.target.value)}
          >
            <option value="all">All</option>
            <option value="unarchived">Unarchived</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        <button
          type="button"
          className="dash-button dash-button-outline"
          disabled={!hasFilters}
          onClick={() =>
            setParams(
              { ...(tab !== "all" ? { tab } : {}), page_size: String(pageSize) },
              { replace: true }
            )
          }
        >
          Clear Filters
        </button>
      </div>

      {selectedIds.length > 0 && (
        <div className="dash-panel ad-bulk-bar">
          <span>
            <strong>{selectedIds.length}</strong> task(s) selected
          </span>
          <div className="at-row-actions">
            <button
              type="button"
              disabled={busy}
              className="dash-button dash-button-outline"
              onClick={() => void runBulk("archive")}
            >
              <Archive size={15} />
              Bulk Archive
            </button>
            <button
              type="button"
              disabled={busy}
              className="dash-button dash-button-outline"
              onClick={() => void runBulk("reopen")}
            >
              <RotateCcw size={15} />
              Bulk Reopen
            </button>
            <button
              type="button"
              disabled={busy}
              className="dash-button dash-button-outline at-danger-btn"
              onClick={() => void runBulk("delete")}
            >
              <Trash2 size={15} />
              Bulk Delete
            </button>
          </div>
        </div>
      )}

      <div className="at-table-panel dash-panel" aria-busy={loading || busy}>
        <div className="at-table-scroll">
          <table className="at-table">
            <caption className="at-sr-only">Achieved tasks</caption>
            <thead>
              <tr>
                <th scope="col">
                  <input
                    type="checkbox"
                    className="at-checkbox"
                    aria-label="Select all visible achieved tasks"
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
                <th scope="col">Start Date</th>
                <th scope="col">Due Date</th>
                <th scope="col">Completion Date</th>
                <th scope="col">Total Tracked Time</th>
                <th scope="col">Archive Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((task: TaskItem) => {
                const archived = task.isArchived || task.bucket === "archived";
                return (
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
                        to={`${ACHIEVED_PATH}/${task.id}`}
                      >
                        {task.title}
                      </Link>
                    </th>
                    <td>{task.category}</td>
                    <td>
                      <PriorityBadge priority={task.priority} />
                    </td>
                    <td className="at-date-cell">
                      {formatDisplayDate(task.startDate)}
                    </td>
                    <td className="at-date-cell">
                      {formatDisplayDate(task.dueDate)}
                    </td>
                    <td className="at-date-cell">
                      {formatDisplayDateTime(task.completedAt || task.updatedAt)}
                    </td>
                    <td className="at-date-cell">
                      {formatHoursMinutes(task.trackedSeconds)}
                    </td>
                    <td>
                      <span
                        className={`at-badge ${archived ? "at-status-on-hold" : "at-status-completed"}`}
                      >
                        {archived ? "Archived" : "Completed"}
                      </span>
                    </td>
                    <td>
                      <div className="at-row-actions">
                        <Link
                          className="dash-button dash-button-outline at-icon-action"
                          to={`${ACHIEVED_PATH}/${task.id}`}
                          title="View achieved task"
                          aria-label={`View ${task.title}`}
                        >
                          <Eye size={16} />
                        </Link>
                        <button
                          type="button"
                          disabled={busy}
                          className="dash-button dash-button-outline at-icon-action"
                          title="Reopen Task"
                          aria-label={`Reopen ${task.title}`}
                          onClick={() =>
                            void runSingle(
                              confirmReopenTask,
                              () => taskApi.reopen(task.id),
                              `"${task.title}" reopened.`
                            )
                          }
                        >
                          <RotateCcw size={16} />
                        </button>
                        {archived ? (
                          <button
                            type="button"
                            disabled={busy}
                            className="dash-button dash-button-outline at-icon-action"
                            title="Unarchive task"
                            aria-label={`Unarchive ${task.title}`}
                            onClick={() =>
                              void runSingle(
                                null,
                                () => taskApi.unarchive(task.id),
                                `"${task.title}" unarchived.`
                              )
                            }
                          >
                            <ArchiveRestore size={16} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            className="dash-button dash-button-outline at-icon-action"
                            title="Archive task"
                            aria-label={`Archive ${task.title}`}
                            onClick={() =>
                              void runSingle(
                                confirmArchiveTask,
                                () => taskApi.archive(task.id),
                                `"${task.title}" archived.`
                              )
                            }
                          >
                            <Archive size={16} />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          className="dash-button dash-button-outline at-icon-action at-danger-btn"
                          title="Delete task"
                          aria-label={`Delete ${task.title}`}
                          onClick={() =>
                            void runSingle(
                              confirmDeleteTask,
                              () => taskApi.remove(task.id),
                              "Task moved to Deleted Tasks."
                            )
                          }
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {(loading || error || items.length === 0) && (
                <tr>
                  <td colSpan={11}>
                    <div className="at-load-state">
                      {loading ? (
                        <p role="status">Loading achieved tasks...</p>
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
                          <Award size={28} />
                          <strong>No achieved tasks found</strong>
                          <p>
                            Completed and archived tasks will automatically appear here.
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

