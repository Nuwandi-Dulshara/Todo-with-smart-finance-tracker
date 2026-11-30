import { useEffect, useRef, useState, type DragEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Search, X } from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  buildDuplicateDraft,
  confirmDeleteTask,
  KANBAN_COLUMNS,
  TASKS_PATH,
  taskApi,
  userTimezone,
  type CategoryOption,
  type KanbanColumnStatus,
  type TaskItem,
} from "../all-tasks/taskApi";
import { TASK_PRIORITIES } from "../all-tasks/taskValidation";
import KanbanColumn from "./KanbanColumn";
import "../all-tasks/AllTasks.css";
import "./KanbanBoard.css";

export default function KanbanBoard() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const search = params.get("search") ?? "";
  const categoryId = params.get("category_id") ?? "";
  const priority = params.get("priority") ?? "";
  const statusFilter = params.get("status") ?? "";
  const dueDate = params.get("due_date") ?? "";

  const query = new URLSearchParams({
    bucket: "active",
    sort_by: "kanban_order",
    sort_dir: "asc",
    page: "1",
    page_size: "500",
    tz: userTimezone(),
  });
  if (search.trim()) query.set("search", search.trim());
  if (categoryId) query.set("category_id", categoryId);
  if (priority && TASK_PRIORITIES.includes(priority as never)) {
    query.set("priority", priority);
  }
  if (statusFilter && KANBAN_COLUMNS.includes(statusFilter as KanbanColumnStatus)) {
    query.set("status", statusFilter);
  }
  if (dueDate) {
    query.set("date_from", dueDate);
    query.set("date_to", dueDate);
  }
  const queryString = query.toString();

  const [revision, setRevision] = useState(0);
  const key = `${queryString}:${revision}`;
  const [boardState, setBoardState] = useState<{
    key: string;
    tasks?: TaskItem[];
    error?: string;
  } | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [moving, setMoving] = useState(false);

  const dragTaskId = useRef<number | null>(null);
  const mounted = useRef(true);
  const lock = useRef(false);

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
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      taskApi
        .list(queryString, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setBoardState({
              key,
              tasks: res.items.filter(
                (t) => !t.isArchived && KANBAN_COLUMNS.includes(t.status as KanbanColumnStatus)
              ),
            });
          }
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return;
          if (reason instanceof DashboardApiError && reason.status === 401) {
            navigate("/login", { replace: true });
            return;
          }
          setBoardState({
            key,
            error:
              reason instanceof Error
                ? reason.message
                : "Unable to load Kanban board.",
          });
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, navigate, queryString]);

  const current = boardState?.key === key ? boardState : null;
  const tasks = current?.tasks ?? [];
  const loading = !current;
  const hasFilters = Boolean(
    search || categoryId || priority || statusFilter || dueDate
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

  function handleDragStart(event: DragEvent<HTMLElement>, taskId: number) {
    dragTaskId.current = taskId;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(taskId));
  }

  async function commitMove(
    movedId: number,
    targetStatus: KanbanColumnStatus,
    beforeTaskId?: number
  ) {
    if (lock.current || !current?.tasks) return;
    const previousTasks = current.tasks;
    const movingTask = previousTasks.find((t) => t.id === movedId);
    if (!movingTask) return;

    const targetColTasks = previousTasks
      .filter((t) => t.status === targetStatus && t.id !== movedId)
      .sort((a, b) => a.kanbanOrder - b.kanbanOrder || a.id - b.id);

    const insertIdx =
      beforeTaskId !== undefined
        ? Math.max(
            0,
            targetColTasks.findIndex((t) => t.id === beforeTaskId)
          )
        : targetColTasks.length;

    const updatedItem: TaskItem = { ...movingTask, status: targetStatus };
    const newColList = [...targetColTasks];
    newColList.splice(insertIdx, 0, updatedItem);
    const orderedIds = newColList.map((item) => item.id);

    const optimistic = previousTasks.map((t) => {
      if (t.id === movedId) {
        return {
          ...t,
          status: targetStatus,
          kanbanOrder: orderedIds.indexOf(movedId) + 1,
        };
      }
      if (t.status === targetStatus) {
        const idx = orderedIds.indexOf(t.id);
        return idx >= 0 ? { ...t, kanbanOrder: idx + 1 } : t;
      }
      return t;
    });

    setBoardState({ key, tasks: optimistic });
    lock.current = true;
    setMoving(true);
    setActionError("");

    try {
      await taskApi.moveKanban({
        taskId: movedId,
        status: targetStatus,
        orderedIds,
      });
      if (mounted.current) {
        setNotice(
          movingTask.status !== targetStatus
            ? `Task #${movedId} moved to ${targetStatus}.`
            : `Task #${movedId} reordered in ${targetStatus}.`
        );
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      // Restore exact previous position & status on failure
      setBoardState({ key, tasks: previousTasks });
      setActionError(
        reason instanceof Error
          ? reason.message
          : "Unable to save board change. Previous position restored."
      );
    } finally {
      lock.current = false;
      dragTaskId.current = null;
      if (mounted.current) setMoving(false);
    }
  }

  function handleDropAtEnd(status: KanbanColumnStatus) {
    if (dragTaskId.current !== null) {
      void commitMove(dragTaskId.current, status);
    }
  }

  function handleDropBeforeCard(
    status: KanbanColumnStatus,
    targetTaskId: number
  ) {
    if (dragTaskId.current !== null && dragTaskId.current !== targetTaskId) {
      void commitMove(dragTaskId.current, status, targetTaskId);
    }
  }

  async function handleDelete(task: TaskItem) {
    if (lock.current) return;
    lock.current = true;
    try {
      const ok = await confirmDeleteTask();
      if (!ok || !mounted.current) return;
      setMoving(true);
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
      if (mounted.current) setMoving(false);
    }
  }

  const visibleColumns = statusFilter
    ? KANBAN_COLUMNS.filter((col) => col === statusFilter)
    : KANBAN_COLUMNS;

  return (
    <section className="all-tasks-section kb-page">
      <div className="at-heading">
        <div>
          <h1>Kanban Board</h1>
          <p>Drag tasks across workflow columns or reorder priorities visually.</p>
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

      <div className="at-filters dash-panel">
        <div className="at-field at-search-field">
          <label htmlFor="kb-search">Search tasks</label>
          <div className="at-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              id="kb-search"
              type="search"
              placeholder="Search tasks by name"
              value={search}
              onChange={(e) => setFilter("search", e.target.value)}
            />
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="kb-category">Category</label>
          <select
            id="kb-category"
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
          <label htmlFor="kb-priority">Priority</label>
          <select
            id="kb-priority"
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
          <label htmlFor="kb-status">Status</label>
          <select
            id="kb-status"
            value={statusFilter}
            onChange={(e) => setFilter("status", e.target.value)}
          >
            <option value="">All columns</option>
            {KANBAN_COLUMNS.map((col) => (
              <option key={col} value={col}>
                {col}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="kb-due">Due Date</label>
          <input
            id="kb-due"
            type="date"
            value={dueDate}
            onChange={(e) => setFilter("due_date", e.target.value)}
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
      </div>

      {loading ? (
        <div className="dash-panel at-load-state">
          <p role="status">Loading Kanban board...</p>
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
      ) : (
        <div className="kb-board-scroll" aria-busy={moving}>
          <div className="kb-board-grid">
            {visibleColumns.map((colStatus) => {
              const colTasks = tasks
                .filter((t) => t.status === colStatus)
                .sort((a, b) => a.kanbanOrder - b.kanbanOrder || a.id - b.id);
              return (
                <KanbanColumn
                  key={colStatus}
                  status={colStatus}
                  tasks={colTasks}
                  disabled={moving}
                  onDragStart={handleDragStart}
                  onDropAtEnd={handleDropAtEnd}
                  onDropBeforeCard={handleDropBeforeCard}
                  onDuplicate={(t) =>
                    navigate(`${TASKS_PATH}/create`, {
                      state: { duplicateFrom: buildDuplicateDraft(t) },
                    })
                  }
                  onDelete={(t) => void handleDelete(t)}
                />
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
