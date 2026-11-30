import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BellRing,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  Eye,
  FolderKanban,
  List,
  ListTodo,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import ProjectsManagerModal from "../../../components/ProjectsManagerModal";
import RescheduleModal from "../../../components/RescheduleModal";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  CALENDAR_EVENT_TYPES,
  CALENDAR_PRIORITIES,
  SCHEDULE_SECTIONS,
  addDaysIso,
  calendarRequest,
  formatShortDate,
  formatTimeDisplay,
  parseLocalIso,
  subscribeCalendarChanged,
  todayIso,
  type CalendarBootstrap,
  type CalendarFeedResponse,
  type ScheduleSection,
  type UnifiedCalendarItem,
} from "../../../lib/calendarApi";
import "../CalendarScheduling.css";

type ScheduleDisplayMode = "list" | "timeline";

export default function TodayUpcoming() {
  const navigate = useNavigate();

  const [displayMode, setDisplayMode] = useState<ScheduleDisplayMode>("list");
  const [startDate, setStartDate] = useState(() => addDaysIso(todayIso(), -30));
  const [endDate, setEndDate] = useState(() => addDaysIso(todayIso(), 90));
  const [search, setSearch] = useState("");
  const [eventType, setEventType] = useState("");
  const [priority, setPriority] = useState("");
  const [projectId, setProjectId] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [showCompletedSection, setShowCompletedSection] = useState(true);

  const [feed, setFeed] = useState<CalendarFeedResponse | null>(null);
  const [bootstrap, setBootstrap] = useState<CalendarBootstrap | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [rescheduleItem, setRescheduleItem] =
    useState<UnifiedCalendarItem | null>(null);
  const [projectsModalOpen, setProjectsModalOpen] = useState(false);

  useEffect(() => {
    return subscribeCalendarChanged(() => setReloadKey((k) => k + 1));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    calendarRequest<CalendarBootstrap>("/bootstrap", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setBootstrap(data);
      })
      .catch(() => {
        /* handled by feed request */
      });
    return () => controller.abort();
  }, [reloadKey]);

  useEffect(() => {
    if (startDate && endDate && endDate < startDate) {
      return;
    }
    const controller = new AbortController();
    const qs = new URLSearchParams();
    if (startDate) qs.set("startDate", startDate);
    if (endDate) qs.set("endDate", endDate);
    if (search.trim()) qs.set("search", search.trim());
    if (eventType) qs.set("eventType", eventType);
    if (priority) qs.set("priority", priority);
    if (projectId) qs.set("projectId", projectId);
    if (category) qs.set("category", category);
    if (status) qs.set("status", status);

    calendarRequest<CalendarFeedResponse>(`/feed?${qs.toString()}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setFeed(data);
          setError("");
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DashboardApiError && err.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setError(
          err instanceof Error ? err.message : "Unable to load schedule.",
        );
      });
    return () => controller.abort();
  }, [
    startDate,
    endDate,
    search,
    eventType,
    priority,
    projectId,
    category,
    status,
    reloadKey,
    navigate,
  ]);

  const dateRangeInvalid = Boolean(startDate && endDate && endDate < startDate);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of bootstrap?.categories || []) set.add(c.name);
    for (const it of feed?.items || []) if (it.category) set.add(it.category);
    for (const it of feed?.completedItems || [])
      if (it.category) set.add(it.category);
    return Array.from(set).sort();
  }, [bootstrap, feed]);

  const groupedSections = useMemo(() => {
    const buckets: Record<ScheduleSection, UnifiedCalendarItem[]> = {
      Overdue: [],
      Today: [],
      Tomorrow: [],
      "Next 7 Days": [],
      "Next 30 Days": [],
      Later: [],
    };
    for (const item of feed?.items || []) {
      if (item.section !== "Completed" && buckets[item.section]) {
        buckets[item.section].push(item);
      }
    }
    return buckets;
  }, [feed]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, UnifiedCalendarItem[]>();
    for (const item of feed?.items || []) {
      const arr = map.get(item.startDate) || [];
      arr.push(item);
      map.set(item.startDate, arr);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [feed]);

  function handleViewItem(item: UnifiedCalendarItem) {
    if (item.sourceType === "project") {
      setProjectsModalOpen(true);
      return;
    }
    navigate(item.viewRoute);
  }

  async function handleComplete(item: UnifiedCalendarItem) {
    try {
      await calendarRequest("/items/action", {
        method: "POST",
        body: {
          sourceType: item.sourceType,
          recordId: item.id,
          action: "complete",
        },
      });
      setNotice(`Marked "${item.title}" as completed.`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to complete item.");
    }
  }

  async function handleDelete(item: UnifiedCalendarItem) {
    if (!window.confirm(`Delete "${item.title}" (#${item.id})?`)) return;
    try {
      await calendarRequest("/items/action", {
        method: "POST",
        body: {
          sourceType: item.sourceType,
          recordId: item.id,
          action: "delete",
        },
      });
      setNotice(`Deleted "${item.title}".`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete item.");
    }
  }

  function clearFilters() {
    setStartDate(addDaysIso(todayIso(), -30));
    setEndDate(addDaysIso(todayIso(), 90));
    setSearch("");
    setEventType("");
    setPriority("");
    setProjectId("");
    setCategory("");
    setStatus("");
  }

  function renderActionButtons(item: UnifiedCalendarItem) {
    return (
      <div className="at-row-actions">
        <button
          type="button"
          className="at-icon-action"
          title="View"
          aria-label={`View ${item.title}`}
          onClick={() => handleViewItem(item)}
        >
          <Eye size={16} />
        </button>
        {item.canEdit && item.editRoute && (
          <button
            type="button"
            className="at-icon-action"
            title="Edit"
            aria-label={`Edit ${item.title}`}
            onClick={() => navigate(item.editRoute!)}
          >
            <Pencil size={16} />
          </button>
        )}
        {item.canReschedule && (
          <button
            type="button"
            className="at-icon-action"
            title="Reschedule"
            aria-label={`Reschedule ${item.title}`}
            onClick={() => setRescheduleItem(item)}
          >
            <CalendarClock size={16} />
          </button>
        )}
        {item.canComplete && (
          <button
            type="button"
            className="at-icon-action"
            title="Mark as Completed"
            aria-label={`Mark ${item.title} as completed`}
            onClick={() => handleComplete(item)}
          >
            <CheckCircle2 size={16} />
          </button>
        )}
        {item.canDelete && (
          <button
            type="button"
            className="at-icon-action danger"
            title="Delete"
            aria-label={`Delete ${item.title}`}
            onClick={() => handleDelete(item)}
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
    );
  }

  function renderScheduleTable(rows: UnifiedCalendarItem[]) {
    return (
      <div className="at-table-wrap">
        <table className="at-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Title</th>
              <th>Event Type</th>
              <th>Category</th>
              <th>Project</th>
              <th>Scheduled Date</th>
              <th>Scheduled Time</th>
              <th>Priority</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr
                key={item.uid}
                className={`${item.isOverdue ? "cal-row-overdue" : ""} ${item.priority === "Urgent" && !item.isCompleted ? "cal-row-urgent" : ""}`}
              >
                <td>#{item.id}</td>
                <td>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <strong
                      style={{
                        textDecoration: item.isCompleted
                          ? "line-through"
                          : "none",
                      }}
                    >
                      {item.title}
                    </strong>
                    {item.amount !== null && (
                      <small style={{ color: "var(--text-secondary)" }}>
                        {item.currencySymbol}
                        {item.amount.toFixed(2)}
                      </small>
                    )}
                  </div>
                </td>
                <td>
                  <span className="cal-type-badge">
                    <span
                      className="cal-dot"
                      style={{ background: item.color }}
                    />
                    {item.eventType}
                  </span>
                </td>
                <td>{item.category || "—"}</td>
                <td>{item.projectName || "—"}</td>
                <td>{formatShortDate(item.startDate)}</td>
                <td>
                  {item.allDay
                    ? "All Day"
                    : formatTimeDisplay(item.startTime)}
                </td>
                <td>
                  <span
                    className={`at-badge priority-${item.priority.toLowerCase()}`}
                  >
                    {item.priority}
                  </span>
                </td>
                <td>
                  <span className="at-badge">
                    {item.isOverdue && item.status !== "Overdue"
                      ? `Overdue (${item.status})`
                      : item.status}
                  </span>
                </td>
                <td>{renderActionButtons(item)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const summary = feed?.summary;

  return (
    <section className="cal-page all-tasks-section">
      {/* Header */}
      <div className="at-heading" style={{ marginBottom: 4 }}>
        <div>
          <h1>Today and Upcoming</h1>
          <p>
            Daily agenda, upcoming deadlines, financial commitments, and overdue
            items across your workspace.
          </p>
        </div>
        <div className="cal-header-actions">
          <div className="cal-view-tabs" role="tablist" aria-label="Schedule display mode">
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === "list"}
              className={`cal-view-tab ${displayMode === "list" ? "active" : ""}`}
              onClick={() => setDisplayMode("list")}
            >
              <List size={14} style={{ marginRight: 5, verticalAlign: "middle" }} />
              List View
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === "timeline"}
              className={`cal-view-tab ${displayMode === "timeline" ? "active" : ""}`}
              onClick={() => setDisplayMode("timeline")}
            >
              <CalendarDays
                size={14}
                style={{ marginRight: 5, verticalAlign: "middle" }}
              />
              Timeline View
            </button>
          </div>
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => setProjectsModalOpen(true)}
          >
            <FolderKanban size={17} />
            Projects
          </button>
          <button
            type="button"
            className="dash-button dash-button-primary"
            onClick={() =>
              navigate(
                "/calendar/calendar/events/create?from=/calendar/today-and-upcoming",
              )
            }
          >
            <Plus size={18} />
            Add Event
          </button>
        </div>
      </div>

      {notice && (
        <div className="at-notice" role="status" style={{ marginBottom: 0 }}>
          <span>{notice}</span>
          <button
            type="button"
            className="dash-text-button"
            onClick={() => setNotice("")}
          >
            Dismiss
          </button>
        </div>
      )}

      {(error || dateRangeInvalid) && (
        <div className="at-alert-error" role="alert" style={{ marginBottom: 0 }}>
          {dateRangeInvalid
            ? "End Date cannot be earlier than Start Date."
            : error}
        </div>
      )}

      {/* 6 Summary Cards */}
      <div className="cal-kpi-grid">
        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Today&apos;s Tasks</span>
            <ListTodo size={17} color="#3b82f6" />
          </div>
          <strong className="cal-kpi-value">
            {summary ? summary.todayTasks : "—"}
          </strong>
          <span className="cal-kpi-sub">Active tasks due today</span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Today&apos;s Events</span>
            <CalendarCheck2 size={17} color="#8b5cf6" />
          </div>
          <strong className="cal-kpi-value">
            {summary ? summary.todayEvents : "—"}
          </strong>
          <span className="cal-kpi-sub">Calendar events today</span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Upcoming Events</span>
            <CalendarDays size={17} color="#10b981" />
          </div>
          <strong className="cal-kpi-value">
            {summary ? summary.upcomingEvents : "—"}
          </strong>
          <span className="cal-kpi-sub">Scheduled after today</span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Overdue Tasks</span>
            <AlertTriangle size={17} color="#ef4444" />
          </div>
          <strong
            className="cal-kpi-value"
            style={{
              color:
                summary && summary.overdueTasks > 0
                  ? "#ef4444"
                  : "var(--text)",
            }}
          >
            {summary ? summary.overdueTasks : "—"}
          </strong>
          <span className="cal-kpi-sub">Past due & incomplete</span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Upcoming Payments</span>
            <CreditCard size={17} color="#f97316" />
          </div>
          <strong className="cal-kpi-value">
            {summary ? summary.upcomingPayments : "—"}
          </strong>
          <span className="cal-kpi-sub">
            {summary
              ? `${summary.currencySymbol}${summary.upcomingPaymentsAmount.toFixed(2)} open bills`
              : "Open bills"}
          </span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Pending Reminders</span>
            <BellRing size={17} color="#f59e0b" />
          </div>
          <strong className="cal-kpi-value">
            {summary ? summary.pendingReminders : "—"}
          </strong>
          <span className="cal-kpi-sub">Active & snoozed alerts</span>
        </div>
      </div>

      {/* Search, Date Range & Filters */}
      <div className="dash-panel at-filters" style={{ marginBottom: 0 }}>
        <div className="at-field at-search-field">
          <label htmlFor="tu-search">Search</label>
          <input
            id="tu-search"
            type="search"
            placeholder="Search schedule by title, category, project..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="tu-start">From Date</label>
          <input
            id="tu-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="tu-end">To Date</label>
          <input
            id="tu-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="tu-type">Event Type</label>
          <select
            id="tu-type"
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
          >
            <option value="">All Event Types</option>
            {CALENDAR_EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tu-priority">Priority</label>
          <select
            id="tu-priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option value="">All Priorities</option>
            {CALENDAR_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tu-project">Project</label>
          <select
            id="tu-project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            <option value="">All Projects</option>
            {(bootstrap?.projects || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tu-cat">Category</label>
          <select
            id="tu-cat"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All Categories</option>
            {categoryOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="tu-status">Status</label>
          <select
            id="tu-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="Overdue">Overdue</option>
            <option value="Scheduled">Scheduled</option>
            <option value="To Do">To Do</option>
            <option value="In Progress">In Progress</option>
            <option value="Active">Active</option>
            <option value="Pending">Pending</option>
            <option value="Unpaid">Unpaid</option>
            <option value="Completed">Completed</option>
          </select>
        </div>

        <button
          type="button"
          className="dash-button dash-button-outline"
          onClick={clearFilters}
        >
          <RotateCcw size={15} />
          Reset
        </button>
      </div>

      {/* Schedule Content */}
      {!feed ? (
        <div className="dash-panel" style={{ padding: 24 }}>
          <p>Loading schedule...</p>
        </div>
      ) : displayMode === "list" ? (
        /* List View grouped by Overdue, Today, Tomorrow, Next 7 Days, Next 30 Days, Later */
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {SCHEDULE_SECTIONS.map((sectionName) => {
            const rows = groupedSections[sectionName];
            return (
              <div key={sectionName} className="dash-panel" style={{ padding: 20 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 14,
                  }}
                >
                  <h2
                    style={{
                      margin: 0,
                      fontSize: 16,
                      color:
                        sectionName === "Overdue" && rows.length > 0
                          ? "#ef4444"
                          : "var(--text)",
                    }}
                  >
                    {sectionName}
                  </h2>
                  <span className="at-badge">
                    {rows.length} {rows.length === 1 ? "activity" : "activities"}
                  </span>
                </div>
                {rows.length === 0 ? (
                  <p
                    style={{
                      margin: 0,
                      fontSize: 13,
                      color: "var(--text-secondary)",
                    }}
                  >
                    No {sectionName.toLowerCase()} items in this range.
                  </p>
                ) : (
                  renderScheduleTable(rows)
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* Timeline View grouped chronologically by date */
        <div className="dash-panel" style={{ padding: 22 }}>
          <h2 style={{ margin: "0 0 16px", fontSize: 17 }}>
            Chronological Daily Timeline
          </h2>
          {groupedByDate.length === 0 ? (
            <p style={{ margin: 0, color: "var(--text-secondary)" }}>
              No upcoming activities match your filters.
            </p>
          ) : (
            <div className="cal-timeline-track">
              {groupedByDate.map(([dateIso, items]) => (
                <div key={dateIso} className="cal-timeline-node">
                  <span
                    className="cal-timeline-dot"
                    style={{
                      background:
                        dateIso < feed.today
                          ? "#ef4444"
                          : dateIso === feed.today
                            ? "#6366f1"
                            : "#10b981",
                    }}
                  />
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: 12,
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <strong>
                      {parseLocalIso(dateIso).toLocaleDateString("en-US", {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                        year: "numeric",
                      })}
                      {dateIso === feed.today && " • Today"}
                    </strong>
                    <span className="at-badge">
                      {items.length} scheduled
                    </span>
                  </div>
                  {renderScheduleTable(items)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Separate Completed Activities Section */}
      {feed && (
        <div className="dash-panel" style={{ padding: 20 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              marginBottom: showCompletedSection ? 14 : 0,
            }}
          >
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>
                Completed Activities ({feed.completedItems.length})
              </h2>
              <p
                style={{
                  margin: "4px 0 0",
                  fontSize: 12,
                  color: "var(--text-secondary)",
                }}
              >
                Completed tasks, events, bills, reminders, and settled
                commitments are separated from your active schedule.
              </p>
            </div>
            <button
              type="button"
              className="dash-button dash-button-outline"
              onClick={() => setShowCompletedSection((v) => !v)}
            >
              {showCompletedSection ? "Hide Completed" : "Show Completed"}
            </button>
          </div>

          {showCompletedSection &&
            (feed.completedItems.length === 0 ? (
              <p
                style={{
                  margin: 0,
                  fontSize: 13,
                  color: "var(--text-secondary)",
                }}
              >
                No completed activities in this date range.
              </p>
            ) : (
              renderScheduleTable(feed.completedItems)
            ))}
        </div>
      )}

      {rescheduleItem && (
        <RescheduleModal
          item={rescheduleItem}
          onClose={() => setRescheduleItem(null)}
          onRescheduled={(msg) => {
            setRescheduleItem(null);
            setNotice(msg);
            setReloadKey((k) => k + 1);
          }}
        />
      )}

      {projectsModalOpen && (
        <ProjectsManagerModal
          projects={bootstrap?.projects || []}
          onClose={() => setProjectsModalOpen(false)}
          onUpdated={(_list, msg) => {
            if (msg) setNotice(msg);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </section>
  );
}

