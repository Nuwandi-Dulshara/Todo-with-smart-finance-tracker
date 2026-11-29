import { useWorkspace } from "../../../layouts/WorkspaceContext";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import Swal from "sweetalert2";

import {
  Archive, ArrowLeft, CalendarDays, Check, CheckCheck,
  CheckCircle2, ChevronDown, ChevronLeft, ChevronRight,
  Clock3, Copy, Edit3, Eye, Filter, Flag,
  Grid2X2, LayoutList, Link2, List, ListTodo, Loader2,
  Menu, Moon, MoreHorizontal, Paperclip, Pause, Play,
  Plus, RotateCcw, Search, Sun, Tag,
  Trash2, X, AlertTriangle,
} from "lucide-react";
import "./AllTasks.css";
import { apiRequest, DashboardApiError, type DashboardUser } from "../../../lib/dashboardApi";

type Status = "To Do" | "In Progress" | "Done";
type Priority = "High" | "Medium" | "Low";
type ViewMode = "table" | "grid" | "compact";
type DrawerMode = "create" | "edit" | "view" | null;
type Bucket = "active" | "archived" | "deleted";
type DueFilter = "all" | "today" | "tomorrow" | "week" | "upcoming" | "overdue";
type Sort = "newest" | "oldest" | "due" | "priority" | "alphabetical";

type Subtask = { id: string; title: string; done: boolean };
type Task = {
  id: string;
  title: string;
  description: string;
  category: string;
  priority: Priority;
  status: Status;
  dueDate: string;
  dueTime: string;
  tags: string[];
  estimatedMinutes: number;
  trackedSeconds: number;
  plannedBudget: number;
  linkedExpenses: number;
  subtasks: Subtask[];
  notes: string;
  attachments: string[];
  links: string[];
  reminder: string;
  recurrence: string;
  dependencies: string[];
  milestones: string[];
  createdAt: string;
  updatedAt: string;
  activity: string[];
  bucket: Bucket;
};

type TaskForm = Omit<
  Task, "id" | "createdAt" | "updatedAt" | "activity" | "bucket" | "trackedSeconds" | "linkedExpenses"
>;

const categories = ["Work", "Personal", "Finance", "Study", "Health", "Other"];
const priorities: Priority[] = ["High", "Medium", "Low"];
const statuses: Status[] = ["To Do", "In Progress", "Done"];

const id = () => Math.random().toString(36).slice(2, 11);


function localDate(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function offset(days: number) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return localDate(d);
}

function readableDate(value: string) {
  return value
    ? new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
        month: "short", day: "numeric", year: "numeric",
      })
    : "No deadline";
}

function money(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD",
  }).format(value);
}

function duration(minutes: number) {
  if (!minutes) return "Not set";
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function progress(task: Task) {
  if (!task.subtasks.length) return task.status === "Done" ? 100 : 0;
  return Math.round(
    (task.subtasks.filter((s) => s.done).length / task.subtasks.length) * 100
  );
}

function overdue(task: Task) {
  return task.bucket === "active" &&
    task.status !== "Done" &&
    !!task.dueDate &&
    task.dueDate < localDate();
}

function blankForm(): TaskForm {
  return {
    title: "", description: "", category: "Work",
    priority: "Medium", status: "To Do",
    dueDate: localDate(), dueTime: "",
    tags: [], estimatedMinutes: 0, plannedBudget: 0,
    subtasks: [], notes: "", attachments: [], links: [],
    reminder: "None", recurrence: "None",
    dependencies: [], milestones: [],
  };
}

type TaskCollection = { user: DashboardUser; tasks: Task[]; timerId: string | null };

export default function AllTasks({ initialBucket = "active" }: { initialBucket?: Bucket }) {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [user, setUser] = useState<DashboardUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const busyLock = useRef(false);
  const submissionKeys = useRef<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const bucket = initialBucket;
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [dueFilter, setDueFilter] = useState<DueFilter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [view, setView] = useState<ViewMode>("table");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [drawer, setDrawer] = useState<DrawerMode>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TaskForm>(blankForm);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quick, setQuick] = useState({
    title: "", dueDate: localDate(),
    priority: "Medium" as Priority, category: "Work",
  });
  const [bulkOpen, setBulkOpen] = useState(false);
  const [moreId, setMoreId] = useState<string | null>(null);
  const { openNavigation, theme, setTheme } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [timerId, setTimerId] = useState<string | null>(null);
  const [entry, setEntry] = useState({ subtask: "", tag: "", link: "", milestone: "" });

  useEffect(() => {
    document.title = "All Tasks | Organix AI";
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      if (busyLock.current) return;
      void apiRequest<TaskCollection>("/tasks", { signal: controller.signal })
        .then((data) => {
          if (controller.signal.aborted) return;
          setTasks(data.tasks); setTimerId(data.timerId); setUser(data.user);
          setLoadError(""); setLoading(false);
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return;
          if (reason instanceof DashboardApiError && reason.status === 401) {
            navigate("/login", { replace: true });
          } else {
            setLoadError(reason instanceof Error ? reason.message : "Unable to load tasks.");
            setLoading(false);
          }
        });
    };
    load();
    window.addEventListener("focus", load);
    return () => { controller.abort(); window.removeEventListener("focus", load); };
  }, [navigate, reloadKey]);

  useEffect(() => {
    if (timerId === null) return;
    let last = Date.now();
    const interval = window.setInterval(() => {
      const delta = Math.floor((Date.now() - last) / 1000);
      last += delta * 1000;
      setTasks((current) => current.map((task) => task.id === timerId
        ? { ...task, trackedSeconds: task.trackedSeconds + delta } : task));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerId]);

  const active = tasks.filter((t) => t.bucket === "active");
  const counts = {
    total: active.length,
    todo: active.filter((t) => t.status === "To Do").length,
    doing: active.filter((t) => t.status === "In Progress").length,
    done: active.filter((t) => t.status === "Done").length,
    overdue: active.filter(overdue).length,
  };

  const filtered = useMemo(() => {
    const query = search.toLowerCase().trim();
    const today = localDate();
    const tomorrow = offset(1);
    const weekEnd = offset(7);

    return tasks.filter((t) => {
      if (t.bucket !== bucket) return false;
      if (query && ![
        t.title, t.description, t.category, ...t.tags, String(t.id),
      ].join(" ").toLowerCase().includes(query)) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (categoryFilter !== "all" && t.category !== categoryFilter) return false;

      if (dueFilter === "today" && t.dueDate !== today) return false;
      if (dueFilter === "tomorrow" && t.dueDate !== tomorrow) return false;
      if (dueFilter === "week" && !(t.dueDate >= today && t.dueDate <= weekEnd)) return false;
      if (dueFilter === "upcoming" && !(t.dueDate > today)) return false;
      if (dueFilter === "overdue" && !overdue(t)) return false;
      return true;
    }).sort((a, b) => {
      if (sort === "oldest") return a.createdAt.localeCompare(b.createdAt);
      if (sort === "newest") return b.createdAt.localeCompare(a.createdAt);
      if (sort === "priority")
        return priorities.indexOf(a.priority) - priorities.indexOf(b.priority);
      if (sort === "alphabetical") return a.title.localeCompare(b.title);
      return (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
    });
  }, [
    tasks, bucket, search, priorityFilter, statusFilter,
    categoryFilter, dueFilter, sort,
  ]);

  const filterKey = JSON.stringify([bucket, search, priorityFilter, statusFilter, categoryFilter, dueFilter, sort, pageSize]);
  const [previousFilter, setPreviousFilter] = useState(filterKey);
  if (previousFilter !== filterKey) {
    setPreviousFilter(filterKey); setPage(1); setSelected([]);
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const checkedPage = visible.length > 0 && visible.every((t) => selected.includes(t.id));
  const currentTask = tasks.find((t) => t.id === editingId);

  const swalTheme = {
    background: theme === "dark" ? "#151d35" : "#fff",
    color: theme === "dark" ? "#f5f7ff" : "#111a30",
    confirmButtonColor: "#7957ff",
    cancelButtonColor: "#64748b",
  };

  async function notify(message: string) {
    await Swal.fire({
      ...swalTheme, toast: true, position: "top-end",
      icon: "success", title: message, timer: 2300,
      showConfirmButton: false, timerProgressBar: true,
    });
  }

  async function confirmAction(
    title: string, text: string, confirmText: string
  ) {
    const result = await Swal.fire({
      ...swalTheme, icon: "warning", title, text,
      showCancelButton: true, confirmButtonText: confirmText,
      cancelButtonText: "Cancel", reverseButtons: true,
      focusCancel: true,
    });
    return result.isConfirmed;
  }

  function applyCollection(data: TaskCollection) {
    setTasks(data.tasks); setTimerId(data.timerId); setUser(data.user);
  }

  async function mutate(action: () => Promise<void>) {
    if (busyLock.current) return;
    busyLock.current = true; setBusy(true); setError("");
    try { await action(); }
    catch (reason) {
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
      } else {
        setError(reason instanceof Error ? reason.message : "Unable to save task changes.");
      }
    } finally { busyLock.current = false; setBusy(false); }
  }

  function requestKey(action: string) {
    return submissionKeys.current[action] ??= crypto.randomUUID();
  }

  async function updateTask(taskId: string, changes: Partial<Task>, message = "Task updated") {
    await mutate(async () => {
      applyCollection(await apiRequest<TaskCollection>(`/tasks/${taskId}`, { method: "PATCH", body: changes }));
      void notify(message);
    });
  }

  function openCreate() {
    setEditingId(null);
    setForm(blankForm());
    setEntry({ subtask: "", tag: "", link: "", milestone: "" });
    setError("");
    setDrawer("create");
  }

  function openEdit(task: Task) {
    setEditingId(task.id);
    setForm({
      title: task.title, description: task.description,
      category: task.category, priority: task.priority,
      status: task.status, dueDate: task.dueDate,
      dueTime: task.dueTime, tags: [...task.tags],
      estimatedMinutes: task.estimatedMinutes,
      plannedBudget: task.plannedBudget,
      subtasks: task.subtasks.map((s) => ({ ...s })),
      notes: task.notes, attachments: [...task.attachments],
      links: [...task.links], reminder: task.reminder,
      recurrence: task.recurrence,
      dependencies: [...task.dependencies],
      milestones: [...task.milestones],
    });
    setEntry({ subtask: "", tag: "", link: "", milestone: "" });
    setError("");
    setDrawer("edit");
  }

  function closeDrawer() {
    if (busyLock.current) return;
    setDrawer(null);
    setEditingId(null);
    setError("");
  }

  function saveForm(event: FormEvent<HTMLFormElement>, another = false) {
    event.preventDefault();
    if (!form.title.trim()) { setError("Task title is required."); return; }
    void mutate(async () => {
      if (drawer === "edit" && editingId !== null) {
        applyCollection(await apiRequest<TaskCollection>(`/tasks/${editingId}`, { method: "PATCH", body: form }));
      } else {
        const task = await apiRequest<Task>("/tasks", { method: "POST", body: form, requestKey: requestKey("create") });
        delete submissionKeys.current.create;
        setTasks((current) => [task, ...current.filter((item) => item.id !== task.id)]);
      }
      void notify(drawer === "edit" ? "Task updated" : "Task created");
      if (another && drawer === "create") {
        setForm(blankForm()); setEntry({ subtask: "", tag: "", link: "", milestone: "" });
      } else { setDrawer(null); setEditingId(null); }
    });
  }

  function quickAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!quick.title.trim()) { setError("Enter a task title."); return; }
    void mutate(async () => {
      const task = await apiRequest<Task>("/tasks", { method: "POST", body: quick, requestKey: requestKey("quick") });
      delete submissionKeys.current.quick;
      setTasks((current) => [task, ...current.filter((item) => item.id !== task.id)]);
      setQuick({ title: "", dueDate: localDate(), priority: "Medium", category: "Work" });
      setQuickOpen(false); void notify("Task added");
    });
  }

  function duplicate(task: Task) {
    void mutate(async () => {
      const key = `duplicate-${task.id}`;
      const copy = await apiRequest<Task>(`/tasks/${task.id}/duplicate`, { method: "POST", requestKey: requestKey(key) });
      delete submissionKeys.current[key];
      setTasks((current) => [copy, ...current.filter((item) => item.id !== copy.id)]);
      void notify("Task duplicated");
    });
  }

  function markComplete(task: Task) {
    void updateTask(task.id, { status: "Done" }, "Task completed");
  }

  function changeStatus(task: Task, status: Status) {
    void updateTask(task.id, { status }, "Status updated");
  }

  function toggleSubtask(task: Task, subtaskId: string) {
    const subtasks = task.subtasks.map((item) => item.id === subtaskId ? { ...item, done: !item.done } : item);
    void updateTask(task.id, {
      subtasks,
      status: subtasks.length && subtasks.every((item) => item.done) ? "Done" : task.status === "Done" ? "In Progress" : task.status,
    }, "Checklist updated");
  }

  async function moveTasks(ids: string[], destination: "archived" | "deleted") {
    if (!ids.length || busyLock.current) return;
    const deleting = destination === "deleted";
    if (!await confirmAction(deleting ? "Delete Task?" : "Archive Task?",
      `Move ${ids.length} task(s) to ${deleting ? "Deleted" : "Archived"} Tasks? You can restore them later.`,
      deleting ? "Yes, Delete Task" : "Yes, Archive")) return;
    void mutate(async () => {
      applyCollection(await apiRequest<TaskCollection>("/tasks/bulk", { method: "POST", body: { ids, changes: { bucket: destination } } }));
      setSelected([]); setMoreId(null); setDrawer(null); setEditingId(null);
      void notify(deleting ? "Moved to Deleted Tasks" : "Task archived");
    });
  }

  function restore(task: Task) {
    void updateTask(task.id, { bucket: "active" }, "Task restored");
  }

  function bulkUpdate(changes: Partial<Task>, description: string) {
    void mutate(async () => {
      applyCollection(await apiRequest<TaskCollection>("/tasks/bulk", { method: "POST", body: { ids: selected, changes } }));
      setBulkOpen(false); setSelected([]); void notify(description);
    });
  }

  function toggleTimer(task: Task) {
    void mutate(async () => {
      applyCollection(await apiRequest<TaskCollection>(`/tasks/${task.id}/timer`, { method: "PUT", body: { running: timerId !== task.id } }));
    });
  }

  async function chooseBulk(field: "status" | "priority" | "category") {
    const options = field === "status" ? statuses
      : field === "priority" ? priorities : categories;
    const result = await Swal.fire({
      ...swalTheme,
      title: `Change ${field}`,
      input: "select",
      inputOptions: Object.fromEntries(options.map((value) => [value, value])),
      inputPlaceholder: `Choose ${field}`,
      showCancelButton: true,
      confirmButtonText: "Apply",
      inputValidator: (value) => !value ? "Select an option" : undefined,
    });
    if (result.isConfirmed && result.value) {
      bulkUpdate({ [field]: result.value }, `Bulk ${field} updated`);
    }
  }

  function clearFilters() {
    setSearch(""); setPriorityFilter("all"); setStatusFilter("all");
    setCategoryFilter("all"); setDueFilter("all"); setSort("newest");
  }

  function addArrayItem(
    field: "tags" | "links" | "milestones" | "subtasks",
    value: string
  ) {
    if (!value.trim()) return;
    if (field === "subtasks") {
      setForm((f) => ({
        ...f, subtasks: [...f.subtasks, { id: id(), title: value.trim(), done: false }],
      }));
    } else {
      setForm((f) => ({ ...f, [field]: [...f[field], value.trim()] }));
    }
    setEntry((e) => ({ ...e, [field === "tags" ? "tag" :
      field === "links" ? "link" : field === "milestones" ? "milestone" : "subtask"]: "" }));
  }

  function taskActions(task: Task) {
    if (task.bucket !== "active") {
      return (
        <button type="button" className="at-icon-action"
          title="Restore task" onClick={() => restore(task)}>
          <RotateCcw size={18} />
        </button>
      );
    }
    return (
      <div className="at-actions">
        <button type="button" title="View" aria-label="View task"
          onClick={() => { setEditingId(task.id); setDrawer("view"); }}>
          <Eye size={18} />
        </button>
        <button type="button" title="Edit" aria-label="Edit task"
          onClick={() => openEdit(task)}>
          <Edit3 size={17} />
        </button>
        <button type="button" title="Complete" aria-label="Complete task"
          disabled={busy || task.status === "Done"} onClick={() => markComplete(task)}>
          <CheckCheck size={19} />
        </button>
        <div className="at-more-wrap">
          <button type="button" aria-label="More task actions"
            aria-expanded={moreId === task.id}
            onClick={() => setMoreId(moreId === task.id ? null : task.id)}>
            <MoreHorizontal size={20} />
          </button>
          {moreId === task.id && (
            <div className="at-more-menu">
              <button type="button" onClick={() => {
                duplicate(task); setMoreId(null);
              }}><Copy size={16} /> Duplicate</button>
              <button type="button" onClick={() =>
                void moveTasks([task.id], "archived")
              }><Archive size={16} /> Archive</button>
              <button type="button" className="danger" onClick={() =>
                void moveTasks([task.id], "deleted")
              }><Trash2 size={16} /> Delete</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  function taskCard(task: Task) {
    return (
      <article className={`at-task-card ${overdue(task) ? "at-overdue" : ""}`}
        key={task.id}>
        <div className="at-card-top">
          <label className="at-check">
            <input type="checkbox" checked={selected.includes(task.id)}
              onChange={(e) => setSelected((old) =>
                e.target.checked ? [...old, task.id] :
                  old.filter((x) => x !== task.id))} />
          </label>
          <span className="at-task-id">#{task.id.slice(0, 8)}</span>
          <span className={`at-priority ${task.priority.toLowerCase()}`}>
            {task.priority}
          </span>
        </div>
        <h3 className={task.status === "Done" ? "at-completed-title" : ""}>
          {task.title}
        </h3>
        {view === "grid" && <p className="at-card-description">
          {task.description || "No description provided."}
        </p>}
        <div className="at-card-meta">
          <span className={`at-category ${task.category.toLowerCase()}`}>
            {task.category}
          </span>
          <span className={`at-status ${task.status.replaceAll(" ", "-").toLowerCase()}`}>
            {task.status}
          </span>
        </div>
        <div className="at-card-date">
          <CalendarDays size={16} />
          {readableDate(task.dueDate)}
          {overdue(task) && <strong>Overdue</strong>}
        </div>
        <div className="at-progress-label">
          <span>Progress</span><strong>{progress(task)}%</strong>
        </div>
        <div className="at-progress-track">
          <span style={{ width: `${progress(task)}%` }} />
        </div>
        <div className="at-card-actions">{taskActions(task)}</div>
      </article>
    );
  }

  if (loading || loadError || !user) {
    return <div className="at-page"><main className="at-main" aria-busy={loading}>
      <button type="button" className="at-mobile-menu" onClick={openNavigation} aria-label="Open navigation"><Menu size={24} /></button>
      <p role={loadError ? "alert" : "status"}>{loadError || "Loading your tasks..."}</p>
      {loadError && <button className="at-button at-primary" onClick={() => {
        setLoading(true); setLoadError(""); setReloadKey((value) => value + 1);
      }}>Try again</button>}
    </main></div>;
  }
  const initials = user.full_name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="at-page" aria-busy={busy}>
      {error && <p role="alert" className="at-form-error">{error}</p>}
      {/* HEADER */}
      <header className="at-topbar">
        <div className="at-topbar-left">
          <button type="button" className="at-mobile-menu"
            onClick={openNavigation}
            aria-label="Toggle navigation"><Menu size={24} /></button>
          <Link to="/dashboard" className="at-back">
            <ArrowLeft size={18} /> Dashboard
          </Link>
          <span className="at-separator">/</span>
          <strong>Task Management</strong>
          <span className="at-separator">/</span>
          <span>{bucket === "active" ? "All Tasks" : bucket === "archived" ? "Archived Tasks" : "Deleted Tasks"}</span>
        </div>
        <div className="at-topbar-right">
          <button type="button" className="at-theme-toggle"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label="Toggle theme">
            {theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          <span className="at-avatar">{initials}</span>
        </div>
      </header>

      <div className="at-layout">
        <main className="at-main">
          {/* PAGE TITLE */}
          <div className="at-page-header">
            <div>
              <span className="at-eyebrow">TASK MANAGEMENT</span>
              <h1>{bucket === "active" ? "All Tasks" :
                bucket === "archived" ? "Archived Tasks" : "Deleted Tasks"}</h1>
              <p>Manage and organize all your tasks in one place.</p>
            </div>
            <div className="at-header-actions">
              <button type="button" className="at-button at-secondary"
                onClick={() => setQuickOpen(true)}>
                <Plus size={18} /> Quick Add
              </button>
              <button type="button" className="at-button at-primary"
                onClick={openCreate}>
                <Plus size={19} /> Add Task
              </button>
              <div className="at-bulk-menu-wrap">
                <button type="button" className="at-button at-secondary"
                  onClick={() => setBulkOpen(!bulkOpen)}>
                  Bulk Actions <ChevronDown size={17} />
                </button>
                {bulkOpen && (
                  <div className="at-bulk-menu">
                    <span>{selected.length} selected</span>
                    <button disabled={!selected.length} onClick={() =>
                      bulkUpdate({ status: "Done" }, "Selected tasks completed")}>
                      <CheckCheck size={16} /> Mark as Complete
                    </button>
                    <button disabled={!selected.length} onClick={() => void chooseBulk("status")}>
                      Change Status
                    </button>
                    <button disabled={!selected.length} onClick={() => void chooseBulk("priority")}>
                      Change Priority
                    </button>
                    <button disabled={!selected.length} onClick={() => void chooseBulk("category")}>
                      Change Category
                    </button>
                    <button disabled={!selected.length} onClick={() =>
                      void moveTasks(selected, "archived")}>
                      <Archive size={16} /> Archive Selected
                    </button>
                    <button disabled={!selected.length} className="danger"
                      onClick={() => void moveTasks(selected, "deleted")}>
                      <Trash2 size={16} /> Delete Selected
                    </button>
                    <button onClick={() => { setSelected([]); setBulkOpen(false); }}>
                      Clear Selection
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* SUMMARY */}
          <section className="at-summary">
            {[
              { label: "Total Tasks", value: counts.total, icon: ListTodo, tone: "purple" },
              { label: "To Do", value: counts.todo, icon: Clock3, tone: "blue" },
              { label: "In Progress", value: counts.doing, icon: Loader2, tone: "orange" },
              { label: "Completed", value: counts.done, icon: CheckCircle2, tone: "green" },
              { label: "Overdue", value: counts.overdue, icon: AlertTriangle, tone: "red" },
            ].map(({ label, value, icon: Icon, tone }) => (
              <div className="at-summary-card" key={label}>
                <div><span>{label}</span><strong>{value}</strong></div>
                <span className={`at-summary-icon ${tone}`}><Icon size={23} /></span>
              </div>
            ))}
          </section>

          {/* FILTERS */}
          <section className="at-filter-panel">
            <div className="at-filter-heading">
              <div><Filter size={19} /><h2>Find Tasks</h2></div>
              <button type="button" onClick={clearFilters}>
                <RotateCcw size={15} /> Clear Filters
              </button>
            </div>
            <div className="at-search">
              <Search size={21} />
              <input value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tasks by title, description, category or tags..."
                aria-label="Search tasks" />
              {search && <button onClick={() => setSearch("")}
                aria-label="Clear search"><X size={17} /></button>}
            </div>
            <div className="at-filter-controls">
              <label>Priority
                <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
                  <option value="all">All priorities</option>
                  {priorities.map((p) => <option key={p}>{p}</option>)}
                </select>
              </label>
              <label>Status
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All statuses</option>
                  {statuses.map((s) => <option key={s}>{s}</option>)}
                </select>
              </label>
              <label>Category
                <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                  <option value="all">All categories</option>
                  {categories.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label>Due Date
                <select value={dueFilter}
                  onChange={(e) => setDueFilter(e.target.value as DueFilter)}>
                  <option value="all">Any date</option>
                  <option value="today">Today</option>
                  <option value="tomorrow">Tomorrow</option>
                  <option value="week">Next 7 days</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="overdue">Overdue</option>
                </select>
              </label>
              <label>Sort By
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="due">Due date</option>
                  <option value="priority">Priority</option>
                  <option value="alphabetical">Alphabetical</option>
                </select>
              </label>
            </div>
          </section>

          {/* TASK LIST */}
          <section className="at-list-panel">
            <div className="at-list-heading">
              <div>
                <h2>Task List <span>{filtered.length}</span></h2>
                <p>{selected.length ? `${selected.length} tasks selected` :
                  "View, update and organize your tasks"}</p>
              </div>
              <div className="at-view-switch">
                <button type="button" className={view === "table" ? "active" : ""}
                  onClick={() => setView("table")} title="Table view"
                  aria-label="Table view"><LayoutList size={20} /></button>
                <button type="button" className={view === "grid" ? "active" : ""}
                  onClick={() => setView("grid")} title="Grid view"
                  aria-label="Grid view"><Grid2X2 size={20} /></button>
                <button type="button" className={view === "compact" ? "active" : ""}
                  onClick={() => setView("compact")} title="Compact view"
                  aria-label="Compact view"><List size={20} /></button>
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="at-empty-state">
                <ListTodo size={40} />
                <h3>No tasks found</h3>
                <p>There are no tasks matching your current filters.</p>
                <div>
                  <button className="at-button at-secondary" onClick={clearFilters}>
                    Clear Filters
                  </button>
                  <button className="at-button at-primary" onClick={openCreate}>
                    <Plus size={17} /> Add Task
                  </button>
                </div>
              </div>
            ) : view === "table" ? (
              <div className="at-table-scroll">
                <table className="at-table">
                  <thead><tr>
                    <th><input type="checkbox" aria-label="Select visible tasks"
                      checked={checkedPage}
                      onChange={(e) => setSelected((old) =>
                        e.target.checked
                          ? [...new Set([...old, ...visible.map((t) => t.id)])]
                          : old.filter((x) => !visible.some((t) => t.id === x))
                      )} /></th>
                    <th>ID</th><th>Task Title</th><th>Category</th>
                    <th>Priority</th><th>Status</th><th>Due Date</th>
                    <th>Progress</th><th>Actions</th>
                  </tr></thead>
                  <tbody>
                    {visible.map((task) => (
                      <tr key={task.id} className={overdue(task) ? "at-row-overdue" : ""}>
                        <td><input type="checkbox" checked={selected.includes(task.id)}
                          aria-label={`Select ${task.title}`}
                          onChange={(e) => setSelected((old) =>
                            e.target.checked ? [...old, task.id] :
                              old.filter((x) => x !== task.id))} /></td>
                        <td className="at-task-id">#{task.id.slice(0, 8)}</td>
                        <td className="at-title-cell">
                          <button className={task.status === "Done" ? "at-completed-title" : ""}
                            onClick={() => { setEditingId(task.id); setDrawer("view"); }}>
                            {task.title}
                          </button>
                          {overdue(task) && <span className="at-overdue-label">Overdue</span>}
                        </td>
                        <td><span className={`at-category ${task.category.toLowerCase()}`}>
                          {task.category}</span></td>
                        <td><span className={`at-priority ${task.priority.toLowerCase()}`}>
                          <Flag size={13} /> {task.priority}</span></td>
                        <td><select aria-label={`Status of ${task.title}`}
                          className={`at-status-select ${task.status.replaceAll(" ", "-").toLowerCase()}`}
                          disabled={task.bucket !== "active"}
                          value={task.status}
                          onChange={(e) => changeStatus(task, e.target.value as Status)}>
                          {statuses.map((s) => <option key={s}>{s}</option>)}
                        </select></td>
                        <td><span className="at-due-date">
                          <CalendarDays size={15} /> {readableDate(task.dueDate)}
                        </span></td>
                        <td>
                          <div className="at-table-progress">
                            <div><span style={{ width: `${progress(task)}%` }} /></div>
                            <small>{progress(task)}%</small>
                          </div>
                        </td>
                        <td>{taskActions(task)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className={`at-card-list ${view === "grid" ? "grid" : "compact"}`}>
                {visible.map(taskCard)}
              </div>
            )}

            {filtered.length > 0 && (
              <div className="at-pagination">
                <span>Showing {(currentPage - 1) * pageSize + 1}–
                  {Math.min(currentPage * pageSize, filtered.length)} of {filtered.length}</span>
                <div className="at-pagination-controls">
                  <label>Rows per page
                    <select value={pageSize}
                      onChange={(e) => setPageSize(Number(e.target.value))}>
                      {[5, 10, 20, 50].map((n) => <option key={n}>{n}</option>)}
                    </select>
                  </label>
                  <button disabled={currentPage === 1}
                    onClick={() => setPage(currentPage - 1)}
                    aria-label="Previous page"><ChevronLeft size={19} /></button>
                  <strong>{currentPage} / {totalPages}</strong>
                  <button disabled={currentPage === totalPages}
                    onClick={() => setPage(currentPage + 1)}
                    aria-label="Next page"><ChevronRight size={19} /></button>
                </div>
              </div>
            )}
          </section>
        </main>
      </div>

      {/* QUICK ADD MODAL */}
      {quickOpen && (
        <div className="at-overlay" onMouseDown={(e) => {
          if (e.target === e.currentTarget) setQuickOpen(false);
        }}>
          <div className="at-quick-modal" role="dialog" aria-modal="true"
            aria-labelledby="at-quick-title">
            <div className="at-modal-heading">
              <div><h2 id="at-quick-title">Quick Add Task</h2>
                <p>Add a task with the essential details.</p></div>
              <button onClick={() => setQuickOpen(false)} aria-label="Close">
                <X size={21} /></button>
            </div>
            <form onSubmit={quickAdd} className="at-form" inert={busy}>
              <label>Task Title <span>*</span>
                <input required autoFocus placeholder="Enter task title"
                  value={quick.title} onChange={(e) =>
                    setQuick((q) => ({ ...q, title: e.target.value }))} />
              </label>
              <label>Due Date
                <input type="date" value={quick.dueDate} onChange={(e) =>
                  setQuick((q) => ({ ...q, dueDate: e.target.value }))} />
              </label>
              <div className="at-two-fields">
                <label>Priority
                  <select value={quick.priority} onChange={(e) =>
                    setQuick((q) => ({ ...q, priority: e.target.value as Priority }))}>
                    {priorities.map((p) => <option key={p}>{p}</option>)}
                  </select>
                </label>
                <label>Category
                  <select value={quick.category} onChange={(e) =>
                    setQuick((q) => ({ ...q, category: e.target.value }))}>
                    {categories.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </label>
              </div>
              {error && <p className="at-form-error">{error}</p>}
              <div className="at-form-buttons">
                <button type="button" className="at-button at-secondary"
                  onClick={() => setQuickOpen(false)}>Cancel</button>
                <button className="at-button at-primary" type="submit">
                  <Plus size={18} /> Add Task</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FULL TASK DRAWER */}
      {drawer && (
        <div className="at-overlay at-drawer-overlay"
          onMouseDown={(e) => { if (e.target === e.currentTarget) closeDrawer(); }}>
          <aside className="at-drawer" role="dialog" aria-modal="true"
            aria-labelledby="at-drawer-title">
            <div className="at-drawer-header">
              <div>
                <span className="at-eyebrow">TASK MANAGEMENT</span>
                <h2 id="at-drawer-title">
                  {drawer === "create" ? "Create New Task"
                    : drawer === "edit" ? "Update Task" : "Task Details"}
                </h2>
              </div>
              <button className="at-drawer-close" aria-label="Close drawer"
                onClick={closeDrawer}><X size={22} /></button>
            </div>

            {drawer === "view" && currentTask && (
              <div className="at-drawer-content">
                <div className="at-detail-title">
                  <h3>{currentTask.title}</h3>
                  <span className="at-task-id">#{currentTask.id.slice(0, 8)}</span>
                </div>
                <p className="at-detail-description">
                  {currentTask.description || "No description."}
                </p>
                <div className="at-detail-badges">
                  <span className={`at-category ${currentTask.category.toLowerCase()}`}>
                    {currentTask.category}</span>
                  <span className={`at-priority ${currentTask.priority.toLowerCase()}`}>
                    {currentTask.priority}</span>
                  <span className={`at-status ${currentTask.status.replaceAll(" ", "-").toLowerCase()}`}>
                    {currentTask.status}</span>
                </div>
                <div className="at-detail-grid">
                  <div><span>Due Date</span><strong>{readableDate(currentTask.dueDate)}</strong></div>
                  <div><span>Due Time</span><strong>{currentTask.dueTime || "Not set"}</strong></div>
                  <div><span>Estimated Time</span>
                    <strong>{duration(currentTask.estimatedMinutes)}</strong></div>
                  <div><span>Tracked Time</span>
                    <strong>{duration(Math.floor(currentTask.trackedSeconds / 60))}</strong></div>
                  <div><span>Planned Budget</span>
                    <strong>{money(currentTask.plannedBudget)}</strong></div>
                  <div><span>Linked Expenses</span>
                    <strong>{money(currentTask.linkedExpenses)}</strong></div>
                  <div><span>Reminder</span><strong>{currentTask.reminder}</strong></div>
                  <div><span>Recurring</span><strong>{currentTask.recurrence}</strong></div>
                </div>

                <div className="at-detail-section">
                  <h4>Subtasks & Checklist</h4>
                  <div className="at-progress-label"><span>Completion</span>
                    <strong>{progress(currentTask)}%</strong></div>
                  <div className="at-progress-track"><span
                    style={{ width: `${progress(currentTask)}%` }} /></div>
                  {currentTask.subtasks.length
                    ? currentTask.subtasks.map((s) => (
                      <label className="at-detail-check" key={s.id}>
                        <input type="checkbox" checked={s.done}
                          disabled={currentTask.bucket !== "active"}
                          onChange={() => toggleSubtask(currentTask, s.id)} />
                        <span className={s.done ? "at-completed-title" : ""}>{s.title}</span>
                      </label>
                    ))
                    : <p className="at-muted">No subtasks.</p>}
                </div>
                <div className="at-detail-section">
                  <h4>Tags & Labels</h4>
                  <div className="at-chip-row">
                    {currentTask.tags.length
                      ? currentTask.tags.map((t, i) =>
                          <span className="at-chip" key={i}><Tag size={13} />{t}</span>)
                      : <span className="at-muted">No tags.</span>}
                  </div>
                </div>
                <div className="at-detail-section">
                  <h4>Notes</h4>
                  <p className="at-detail-text">{currentTask.notes || "No notes."}</p>
                </div>
                <div className="at-detail-section">
                  <h4>Attachments</h4>
                  {currentTask.attachments.length
                    ? currentTask.attachments.map((name, i) =>
                        <p className="at-attachment" key={i}>
                          <Paperclip size={15} /> {name}</p>)
                    : <p className="at-muted">No attachments.</p>}
                </div>
                <div className="at-detail-section">
                  <h4>External Links</h4>
                  {currentTask.links.length
                    ? currentTask.links.map((link, i) =>
                        <a className="at-external-link" href={link} target="_blank"
                          rel="noopener noreferrer" key={i}>
                          <Link2 size={15} /> {link}</a>)
                    : <p className="at-muted">No external links.</p>}
                </div>
                <div className="at-detail-section">
                  <h4>Dependencies & Milestones</h4>
                  <p className="at-detail-text">Dependencies: {
                    currentTask.dependencies.length
                      ? currentTask.dependencies.map((n) => `#${n.slice(0, 8)}`).join(", ")
                      : "None"
                  }</p>
                  {currentTask.milestones.length
                    ? currentTask.milestones.map((m, i) =>
                        <p className="at-milestone" key={i}>• {m}</p>)
                    : <p className="at-muted">No milestones.</p>}
                </div>
                <div className="at-detail-section">
                  <h4>Task Information</h4>
                  <p className="at-detail-text">Created: {
                    new Date(currentTask.createdAt).toLocaleString()}</p>
                  <p className="at-detail-text">Last updated: {
                    new Date(currentTask.updatedAt).toLocaleString()}</p>
                </div>
                <div className="at-detail-section">
                  <h4>Recent Activity</h4>
                  {currentTask.activity.map((a, i) =>
                    <p className="at-activity-line" key={i}>
                      <span /> {a}</p>)}
                </div>
                <div className="at-detail-actions">
                  {currentTask.bucket === "active" ? (
                    <>
                      <button className="at-button at-primary"
                        onClick={() => openEdit(currentTask)}>
                        <Edit3 size={17} /> Edit Task</button>
                      <button className="at-button at-secondary"
                        disabled={currentTask.status === "Done"}
                        onClick={() => markComplete(currentTask)}>
                        <CheckCheck size={17} /> Complete</button>
                      <button className="at-button at-secondary"
                        onClick={() => {
                          toggleTimer(currentTask);
                        }}>
                        {timerId === currentTask.id
                          ? <Pause size={17} /> : <Play size={17} />}
                        {timerId === currentTask.id ? "Pause Timer" : "Start Timer"}
                      </button>
                      <button className="at-button at-secondary"
                        onClick={() => duplicate(currentTask)}>
                        <Copy size={17} /> Duplicate</button>
                      <button className="at-button at-secondary"
                        onClick={() => void moveTasks([currentTask.id], "archived")}>
                        <Archive size={17} /> Archive</button>
                      <button className="at-button at-danger"
                        onClick={() => void moveTasks([currentTask.id], "deleted")}>
                        <Trash2 size={17} /> Delete</button>
                    </>
                  ) : (
                    <button className="at-button at-primary"
                      onClick={() => { restore(currentTask); closeDrawer(); }}>
                      <RotateCcw size={17} /> Restore Task
                    </button>
                  )}
                  <button className="at-button at-secondary" onClick={closeDrawer}>
                    Close</button>
                </div>
              </div>
            )}

            {(drawer === "create" || drawer === "edit") && (
              <form className="at-form at-drawer-form" onSubmit={saveForm} inert={busy}>
                <div className="at-form-section">
                  <h3>Basic Information</h3>
                  <label>Task Title <span>*</span>
                    <input required value={form.title}
                      placeholder="What needs to be done?"
                      onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
                  </label>
                  <label>Description
                    <textarea rows={4} value={form.description}
                      placeholder="Describe the task..."
                      onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
                  </label>
                  <div className="at-two-fields">
                    <label>Category
                      <select value={form.category} onChange={(e) =>
                        setForm((f) => ({ ...f, category: e.target.value }))}>
                        {categories.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </label>
                    <label>Priority
                      <select value={form.priority} onChange={(e) =>
                        setForm((f) => ({ ...f, priority: e.target.value as Priority }))}>
                        {priorities.map((p) => <option key={p}>{p}</option>)}
                      </select>
                    </label>
                  </div>
                  <label>Status
                    <select value={form.status} onChange={(e) =>
                      setForm((f) => ({ ...f, status: e.target.value as Status }))}>
                      {statuses.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </label>
                </div>
                <div className="at-form-section">
                  <h3>Schedule & Planning</h3>
                  <div className="at-two-fields">
                    <label>Due Date
                      <input type="date" value={form.dueDate}
                        onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
                    </label>
                    <label>Due Time
                      <input type="time" value={form.dueTime}
                        onChange={(e) => setForm((f) => ({ ...f, dueTime: e.target.value }))} />
                    </label>
                    <label>Estimated Time (minutes)
                      <input type="number" min={0} value={form.estimatedMinutes}
                        onChange={(e) => setForm((f) => ({
                          ...f, estimatedMinutes: Number(e.target.value),
                        }))} />
                    </label>
                    <label>Planned Budget (USD)
                      <input type="number" min={0} step="0.01" value={form.plannedBudget}
                        onChange={(e) => setForm((f) => ({
                          ...f, plannedBudget: Number(e.target.value),
                        }))} />
                    </label>
                  </div>
                  <div className="at-two-fields">
                    <label>Reminder
                      <select value={form.reminder} onChange={(e) =>
                        setForm((f) => ({ ...f, reminder: e.target.value }))}>
                        {["None", "At due time", "15 minutes before",
                          "1 hour before", "1 day before"].map((x) =>
                          <option key={x}>{x}</option>)}
                      </select>
                    </label>
                    <label>Repeat
                      <select value={form.recurrence} onChange={(e) =>
                        setForm((f) => ({ ...f, recurrence: e.target.value }))}>
                        {["None", "Daily", "Weekly", "Monthly", "Yearly"].map((x) =>
                          <option key={x}>{x}</option>)}
                      </select>
                    </label>
                  </div>
                </div>

                <div className="at-form-section">
                  <h3>Tags & Labels</h3>
                  <div className="at-inline-add">
                    <input placeholder="Add a tag" value={entry.tag}
                      onChange={(e) => setEntry((x) => ({ ...x, tag: e.target.value }))} />
                    <button type="button" onClick={() => addArrayItem("tags", entry.tag)}>
                      <Plus size={18} /> Add</button>
                  </div>
                  <div className="at-chip-row">
                    {form.tags.map((tag, i) => <span className="at-chip" key={i}>
                      {tag}<button type="button" aria-label={`Remove ${tag}`}
                        onClick={() => setForm((f) => ({
                          ...f, tags: f.tags.filter((_, index) => index !== i),
                        }))}><X size={14} /></button>
                    </span>)}
                  </div>
                </div>

                <div className="at-form-section">
                  <h3>Subtasks & Checklist</h3>
                  <div className="at-inline-add">
                    <input placeholder="New subtask" value={entry.subtask}
                      onChange={(e) => setEntry((x) => ({ ...x, subtask: e.target.value }))} />
                    <button type="button"
                      onClick={() => addArrayItem("subtasks", entry.subtask)}>
                      <Plus size={18} /> Add</button>
                  </div>
                  {form.subtasks.map((s) => (
                    <div className="at-edit-subtask" key={s.id}>
                      <input type="checkbox" checked={s.done}
                        onChange={() => setForm((f) => ({
                          ...f, subtasks: f.subtasks.map((x) =>
                            x.id === s.id ? { ...x, done: !x.done } : x),
                        }))} />
                      <span className={s.done ? "at-completed-title" : ""}>{s.title}</span>
                      <button type="button" aria-label="Remove subtask"
                        onClick={() => setForm((f) => ({
                          ...f, subtasks: f.subtasks.filter((x) => x.id !== s.id),
                        }))}><X size={17} /></button>
                    </div>
                  ))}
                </div>

                <div className="at-form-section">
                  <h3>Notes & Attachments</h3>
                  <label>Task Notes
                    <textarea rows={4} placeholder="Additional notes..."
                      value={form.notes} onChange={(e) =>
                        setForm((f) => ({ ...f, notes: e.target.value }))} />
                  </label>
                  <label>Attachments <small>(file names only)</small>
                    <input type="file" multiple onChange={(e) => {
                      const names = Array.from(e.target.files || []).map((f) => f.name);
                      setForm((f) => ({
                        ...f, attachments: [...f.attachments, ...names],
                      }));
                      e.target.value = "";
                    }} />
                  </label>
                  {form.attachments.map((name, i) => (
                    <div className="at-attachment at-removable" key={i}>
                      <Paperclip size={16} /> {name}
                      <button type="button" onClick={() => setForm((f) => ({
                        ...f, attachments: f.attachments.filter((_, index) => index !== i),
                      }))}><X size={16} /></button>
                    </div>
                  ))}
                </div>

                <div className="at-form-section">
                  <h3>External Links</h3>
                  <div className="at-inline-add">
                    <input type="url" placeholder="https://example.com"
                      value={entry.link} onChange={(e) =>
                        setEntry((x) => ({ ...x, link: e.target.value }))} />
                    <button type="button" onClick={() => {
                      if (/^https?:\/\/\S+/i.test(entry.link)) {
                        addArrayItem("links", entry.link);
                      } else setError("Enter a valid http or https link.");
                    }}><Plus size={18} /> Add</button>
                  </div>
                  {form.links.map((link, i) => (
                    <div className="at-attachment at-removable" key={i}>
                      <Link2 size={15} /> {link}
                      <button type="button" onClick={() => setForm((f) => ({
                        ...f, links: f.links.filter((_, index) => index !== i),
                      }))}><X size={16} /></button>
                    </div>
                  ))}
                </div>

                <div className="at-form-section">
                  <h3>Dependencies & Milestones</h3>
                  <label>Depends on Task
                    <select value="" onChange={(e) => {
                      const n = e.target.value;
                      if (n) setForm((f) => ({
                        ...f, dependencies: [...new Set([...f.dependencies, n])],
                      }));
                    }}>
                      <option value="">Select a task dependency</option>
                      {active.filter((t) => t.id !== editingId).map((t) => (
                        <option key={t.id} value={t.id}>
                          #{t.id.slice(0, 8)} — {t.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="at-chip-row">
                    {form.dependencies.map((n) => (
                      <span className="at-chip" key={n}>
                        #{n.slice(0, 8)}<button type="button" onClick={() => setForm((f) => ({
                          ...f, dependencies: f.dependencies.filter((x) => x !== n),
                        }))}><X size={14} /></button>
                      </span>
                    ))}
                  </div>
                  <div className="at-inline-add">
                    <input placeholder="Add milestone" value={entry.milestone}
                      onChange={(e) => setEntry((x) => ({
                        ...x, milestone: e.target.value,
                      }))} />
                    <button type="button"
                      onClick={() => addArrayItem("milestones", entry.milestone)}>
                      <Plus size={18} /> Add</button>
                  </div>
                  {form.milestones.map((m, i) => (
                    <div className="at-edit-subtask" key={i}>
                      <Flag size={16} /><span>{m}</span>
                      <button type="button" onClick={() => setForm((f) => ({
                        ...f, milestones: f.milestones.filter((_, index) => index !== i),
                      }))}><X size={16} /></button>
                    </div>
                  ))}
                </div>

                {error && <p role="alert" className="at-form-error">{error}</p>}
                <div className="at-drawer-footer">
                  <button type="button" className="at-button at-secondary"
                    onClick={closeDrawer}>Cancel</button>
                  {drawer === "create" && (
                    <button type="button" className="at-button at-secondary"
                      onClick={() => {
                        const el = document.querySelector<HTMLFormElement>(".at-drawer-form");
                        if (el?.reportValidity()) {
                          saveForm({ preventDefault: () => {} } as FormEvent<HTMLFormElement>, true);
                        }
                      }}>Save & Add Another</button>
                  )}
                  <button type="submit" className="at-button at-primary" disabled={busy}>
                    {busy ? <Loader2 size={17} /> : <Check size={17} />}
                    {drawer === "edit" ? "Update Task" : "Save Task"}
                  </button>
                </div>
              </form>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
