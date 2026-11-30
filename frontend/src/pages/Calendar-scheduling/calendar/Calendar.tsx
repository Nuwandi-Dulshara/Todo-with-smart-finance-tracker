import { useEffect, useMemo, useState, type DragEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FolderKanban,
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
  EVENT_TYPE_COLORS,
  addDaysIso,
  addMonthsIso,
  buildMonthGrid,
  buildWeekDays,
  calendarRequest,
  computeOverlapLanes,
  formatShortDate,
  formatTimeDisplay,
  itemOccursOnDate,
  parseLocalIso,
  subscribeCalendarChanged,
  todayIso,
  type CalendarBootstrap,
  type CalendarFeedResponse,
  type UnifiedCalendarItem,
} from "../../../lib/calendarApi";
import "../CalendarScheduling.css";

type CalendarViewMode = "month" | "week" | "day" | "agenda";

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOURS = Array.from({ length: 24 }, (_, idx) => idx);
const HOUR_HEIGHT = 52;

function formatHour(h: number): string {
  if (h === 0) return "12 AM";
  if (h < 12) return `${h} AM`;
  if (h === 12) return "12 PM";
  return `${h - 12} PM`;
}

export default function Calendar() {
  const navigate = useNavigate();
  const locationState = useLocation().state as { notice?: string } | null;

  const [view, setView] = useState<CalendarViewMode>("month");
  const [anchorDate, setAnchorDate] = useState<string>(todayIso);
  const [search, setSearch] = useState("");
  const [eventType, setEventType] = useState("");
  const [category, setCategory] = useState("");
  const [projectId, setProjectId] = useState("");
  const [priority, setPriority] = useState("");
  const [status, setStatus] = useState("");
  const [showCompleted, setShowCompleted] = useState(true);

  const [feed, setFeed] = useState<CalendarFeedResponse | null>(null);
  const [bootstrap, setBootstrap] = useState<CalendarBootstrap | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(locationState?.notice || "");

  const [draggingUid, setDraggingUid] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const [rescheduleItem, setRescheduleItem] =
    useState<UnifiedCalendarItem | null>(null);
  const [projectsModalOpen, setProjectsModalOpen] = useState(false);

  const windowRange = useMemo(() => {
    if (view === "month") {
      const cells = buildMonthGrid(anchorDate);
      return {
        start: cells[0].date,
        end: cells[cells.length - 1].date,
      };
    }
    if (view === "week") {
      const days = buildWeekDays(anchorDate);
      return { start: days[0].date, end: days[6].date };
    }
    if (view === "day") {
      return { start: anchorDate, end: anchorDate };
    }
    // Agenda view shows 60-day window from 14 days prior to 45 days ahead
    return {
      start: addDaysIso(anchorDate, -14),
      end: addDaysIso(anchorDate, 45),
    };
  }, [view, anchorDate]);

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
        /* handled by primary feed request */
      });
    return () => controller.abort();
  }, [reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({
      startDate: windowRange.start,
      endDate: windowRange.end,
    });
    if (search.trim()) qs.set("search", search.trim());
    if (eventType) qs.set("eventType", eventType);
    if (category) qs.set("category", category);
    if (projectId) qs.set("projectId", projectId);
    if (priority) qs.set("priority", priority);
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
          err instanceof Error ? err.message : "Unable to load calendar feed.",
        );
      });
    return () => controller.abort();
  }, [
    windowRange.start,
    windowRange.end,
    search,
    eventType,
    category,
    projectId,
    priority,
    status,
    reloadKey,
    navigate,
  ]);

  const allVisibleItems = useMemo(() => {
    if (!feed) return [];
    return showCompleted
      ? [...feed.items, ...feed.completedItems]
      : feed.items;
  }, [feed, showCompleted]);

  const itemByUid = useMemo(() => {
    const m = new Map<string, UnifiedCalendarItem>();
    for (const it of allVisibleItems) m.set(it.uid, it);
    return m;
  }, [allVisibleItems]);

  function navigatePeriod(delta: -1 | 1) {
    if (view === "month") {
      setAnchorDate((curr) => addMonthsIso(curr, delta));
    } else if (view === "week") {
      setAnchorDate((curr) => addDaysIso(curr, delta * 7));
    } else if (view === "day") {
      setAnchorDate((curr) => addDaysIso(curr, delta));
    } else {
      setAnchorDate((curr) => addDaysIso(curr, delta * 14));
    }
  }

  const periodHeading = useMemo(() => {
    const dt = parseLocalIso(anchorDate);
    if (view === "month") {
      return dt.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    if (view === "week") {
      const days = buildWeekDays(anchorDate);
      return `${formatShortDate(days[0].date)} – ${formatShortDate(days[6].date)}`;
    }
    if (view === "day") {
      return dt.toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      });
    }
    return `Agenda (${formatShortDate(windowRange.start)} – ${formatShortDate(windowRange.end)})`;
  }, [anchorDate, view, windowRange]);

  function openCreateOnDate(dateIso: string, hhmm?: string) {
    const qs = new URLSearchParams({ date: dateIso, from: "/calendar/calendar" });
    if (hhmm) qs.set("time", hhmm);
    navigate(`/calendar/calendar/events/create?${qs.toString()}`);
  }

  function handleOpenItem(item: UnifiedCalendarItem) {
    if (item.sourceType === "project") {
      setProjectsModalOpen(true);
      return;
    }
    navigate(item.viewRoute);
  }

  function onDragStart(e: DragEvent, item: UnifiedCalendarItem) {
    if (!item.canDrag) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData("text/plain", item.uid);
    e.dataTransfer.effectAllowed = "move";
    setDraggingUid(item.uid);
  }

  async function handleDropOnTarget(
    e: DragEvent,
    targetDateIso: string,
    targetTime?: string,
  ) {
    e.preventDefault();
    setDragOverKey(null);
    const uid = e.dataTransfer.getData("text/plain") || draggingUid;
    setDraggingUid(null);
    if (!uid) return;
    const item = itemByUid.get(uid);
    if (!item || !item.canDrag) return;
    if (
      item.startDate === targetDateIso &&
      (!targetTime || item.startTime === targetTime)
    ) {
      return;
    }

    try {
      await calendarRequest("/items/action", {
        method: "POST",
        body: {
          sourceType: item.sourceType,
          recordId: item.id,
          action: "reschedule",
          targetDate: targetDateIso,
          ...(targetTime ? { targetTime } : {}),
        },
      });
      setNotice(
        `Rescheduled "${item.title}" to ${targetDateIso}${targetTime ? ` ${formatTimeDisplay(targetTime)}` : ""}.`,
      );
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to reschedule item.",
      );
    }
  }

  async function handleQuickComplete(item: UnifiedCalendarItem) {
    try {
      await calendarRequest("/items/action", {
        method: "POST",
        body: {
          sourceType: item.sourceType,
          recordId: item.id,
          action: "complete",
        },
      });
      setNotice(`Completed "${item.title}".`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to complete item.");
    }
  }

  async function handleQuickDelete(item: UnifiedCalendarItem) {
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
    setSearch("");
    setEventType("");
    setCategory("");
    setProjectId("");
    setPriority("");
    setStatus("");
  }

  const hasFilters = Boolean(
    search || eventType || category || projectId || priority || status,
  );

  const currentToday = feed?.today || todayIso();
  const monthCells = useMemo(
    () => buildMonthGrid(anchorDate, currentToday),
    [anchorDate, currentToday],
  );
  const weekDays = useMemo(
    () => buildWeekDays(anchorDate, currentToday),
    [anchorDate, currentToday],
  );
  const singleDayCols = useMemo(() => {
    const dt = parseLocalIso(anchorDate);
    return [
      {
        date: anchorDate,
        shortDay: dt.toLocaleDateString("en-US", { weekday: "short" }),
        dayNum: dt.getDate(),
        monthShort: dt.toLocaleDateString("en-US", { month: "short" }),
        isToday: anchorDate === currentToday,
      },
    ];
  }, [anchorDate, currentToday]);

  const agendaGroups = useMemo(() => {
    const map = new Map<string, UnifiedCalendarItem[]>();
    for (const item of allVisibleItems) {
      const list = map.get(item.startDate) || [];
      list.push(item);
      map.set(item.startDate, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [allVisibleItems]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of bootstrap?.categories || []) set.add(c.name);
    for (const it of allVisibleItems) {
      if (it.category) set.add(it.category);
    }
    return Array.from(set).sort();
  }, [bootstrap, allVisibleItems]);

  function renderTimeGridColumns(
    cols: Array<{
      date: string;
      shortDay: string;
      dayNum: number;
      monthShort: string;
      isToday: boolean;
    }>,
    single: boolean,
  ) {
    return (
      <div className="cal-week-wrap">
        <div className={single ? "cal-day-header-single" : "cal-week-header"}>
          <div className="cal-gutter-label">Time</div>
          {cols.map((col) => (
            <div
              key={col.date}
              className={`cal-week-col-head ${col.isToday ? "is-today" : ""}`}
            >
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                {col.shortDay}
              </div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>
                {col.monthShort} {col.dayNum}
              </div>
            </div>
          ))}
        </div>

        {/* All-Day strip */}
        <div className={`cal-allday-row ${single ? "single-day" : ""}`}>
          <div className="cal-gutter-label">All Day</div>
          {cols.map((col) => {
            const dayAllDay = allVisibleItems.filter(
              (it) => itemOccursOnDate(it, col.date) && it.allDay,
            );
            const dropKey = `allday:${col.date}`;
            return (
              <div
                key={col.date}
                className={`cal-allday-cell ${dragOverKey === dropKey ? "drag-over" : ""}`}
                onClick={(e) => {
                  if (e.target === e.currentTarget) openCreateOnDate(col.date);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverKey(dropKey);
                }}
                onDragLeave={() => setDragOverKey(null)}
                onDrop={(e) => handleDropOnTarget(e, col.date)}
              >
                {dayAllDay.map((it) => (
                  <button
                    key={it.uid}
                    type="button"
                    draggable={it.canDrag}
                    onDragStart={(e) => onDragStart(e, it)}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenItem(it);
                    }}
                    className={`cal-pill ${it.isCompleted ? "is-completed" : ""} ${it.isOverdue ? "is-overdue" : ""}`}
                    style={{ borderLeftColor: it.color }}
                    title={`${it.title} (${it.eventType})`}
                  >
                    <span className="cal-pill-title">{it.title}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>

        {/* 24-Hour Timed Grid with Overlap Lanes */}
        <div className={`cal-timegrid ${single ? "single-day" : ""}`}>
          <div className="cal-time-gutter">
            {HOURS.map((h) => (
              <div key={h} className="cal-hour-label">
                {formatHour(h)}
              </div>
            ))}
          </div>

          {cols.map((col) => {
            const timed = computeOverlapLanes(
              allVisibleItems.filter(
                (it) => itemOccursOnDate(it, col.date) && !it.allDay,
              ),
            );
            return (
              <div key={col.date} className="cal-time-col">
                {HOURS.map((h) => {
                  const hhmm = `${String(h).padStart(2, "0")}:00`;
                  const slotKey = `${col.date}:${hhmm}`;
                  return (
                    <div
                      key={h}
                      className={`cal-hour-slot ${dragOverKey === slotKey ? "drag-over" : ""}`}
                      onClick={() => openCreateOnDate(col.date, hhmm)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverKey(slotKey);
                      }}
                      onDragLeave={() => setDragOverKey(null)}
                      onDrop={(e) => handleDropOnTarget(e, col.date, hhmm)}
                    />
                  );
                })}

                {timed.map((ev) => {
                  const topPx = (ev.startMinutes / 60) * HOUR_HEIGHT;
                  const heightPx = Math.max(
                    26,
                    ((ev.endMinutes - ev.startMinutes) / 60) * HOUR_HEIGHT - 2,
                  );
                  const widthPct = 100 / ev.totalLanes;
                  const leftPct = ev.lane * widthPct;
                  return (
                    <div
                      key={ev.uid}
                      role="button"
                      tabIndex={0}
                      draggable={ev.canDrag}
                      onDragStart={(e) => onDragStart(e, ev)}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenItem(ev);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleOpenItem(ev);
                      }}
                      className={`cal-timed-event ${ev.isCompleted ? "is-completed" : ""}`}
                      style={{
                        top: `${topPx}px`,
                        height: `${heightPx}px`,
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                        borderLeftColor: ev.color,
                        background: `${ev.color}26`,
                      }}
                      title={`${formatTimeDisplay(ev.startTime)} — ${ev.title} (${ev.eventType})`}
                    >
                      <strong
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {ev.title}
                      </strong>
                      <span style={{ fontSize: 11, opacity: 0.85 }}>
                        {formatTimeDisplay(ev.startTime)}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <section className="cal-page all-tasks-section">
      {/* Header */}
      <div className="at-heading" style={{ marginBottom: 4 }}>
        <div>
          <h1>Calendar</h1>
          <p>
            Unified schedule across tasks, subtasks, projects, personal events,
            reminders, bills, and financial commitments.
          </p>
        </div>
        <div className="cal-header-actions">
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
            onClick={() => openCreateOnDate(anchorDate)}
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

      {error && (
        <div className="at-alert-error" role="alert" style={{ marginBottom: 0 }}>
          {error}
        </div>
      )}

      {/* Navigation & View Switcher Toolbar */}
      <div className="dash-panel cal-toolbar">
        <div className="cal-nav-controls">
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => setAnchorDate(currentToday)}
          >
            Today
          </button>
          <button
            type="button"
            className="at-icon-action"
            aria-label="Previous period"
            title="Previous"
            onClick={() => navigatePeriod(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="at-icon-action"
            aria-label="Next period"
            title="Next"
            onClick={() => navigatePeriod(1)}
          >
            <ChevronRight size={18} />
          </button>
          <h2 className="cal-period-title">{periodHeading}</h2>
          <input
            type="date"
            aria-label="Jump to date"
            className="cal-date-jump"
            value={anchorDate}
            onChange={(e) => {
              if (e.target.value) setAnchorDate(e.target.value);
            }}
          />
        </div>

        <div className="cal-view-tabs" role="tablist" aria-label="Calendar views">
          {(
            [
              ["month", "Monthly View"],
              ["week", "Weekly View"],
              ["day", "Daily View"],
              ["agenda", "Agenda View"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              className={`cal-view-tab ${view === key ? "active" : ""}`}
              onClick={() => setView(key)}
            >
              {label.replace(" View", "")}
            </button>
          ))}
        </div>
      </div>

      {/* Search & Filters */}
      <div className="dash-panel at-filters" style={{ marginBottom: 0 }}>
        <div className="at-field at-search-field">
          <label htmlFor="cal-search">Search</label>
          <input
            id="cal-search"
            type="search"
            placeholder="Search events, tasks, bills, projects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="cal-filter-type">Event Type</label>
          <select
            id="cal-filter-type"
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
          <label htmlFor="cal-filter-cat">Task Category</label>
          <select
            id="cal-filter-cat"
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
          <label htmlFor="cal-filter-proj">Project</label>
          <select
            id="cal-filter-proj"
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
          <label htmlFor="cal-filter-prio">Priority</label>
          <select
            id="cal-filter-prio"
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
          <label htmlFor="cal-filter-status">Status</label>
          <select
            id="cal-filter-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="Scheduled">Scheduled</option>
            <option value="To Do">To Do</option>
            <option value="In Progress">In Progress</option>
            <option value="Active">Active</option>
            <option value="Pending">Pending</option>
            <option value="Unpaid">Unpaid</option>
            <option value="Overdue">Overdue</option>
            <option value="Completed">Completed</option>
          </select>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={showCompleted}
              onChange={(e) => setShowCompleted(e.target.checked)}
            />
            Completed
          </label>
          {hasFilters && (
            <button
              type="button"
              className="dash-button dash-button-outline"
              onClick={clearFilters}
            >
              <RotateCcw size={15} />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Color Legend for all 9 Event Types */}
      <div className="dash-panel cal-legend">
        <strong style={{ color: "var(--text)" }}>Event Types:</strong>
        {CALENDAR_EVENT_TYPES.map((typeName) => (
          <button
            key={typeName}
            type="button"
            className={`cal-legend-item ${eventType === typeName ? "active" : ""}`}
            onClick={() =>
              setEventType((curr) => (curr === typeName ? "" : typeName))
            }
          >
            <span
              className="cal-dot"
              style={{ background: EVENT_TYPE_COLORS[typeName] }}
            />
            {typeName}
          </button>
        ))}
      </div>

      {/* Main Calendar Canvas */}
      <div className="dash-panel" style={{ padding: view === "agenda" ? 20 : 0, overflow: "hidden" }}>
        {!feed ? (
          <p style={{ padding: 24 }}>Loading calendar...</p>
        ) : view === "month" ? (
          <div className="cal-month-wrap">
            <div className="cal-month-weekdays">
              {WEEKDAY_NAMES.map((day) => (
                <div key={day} className="cal-weekday-cell">
                  {day}
                </div>
              ))}
            </div>
            <div className="cal-month-grid">
              {monthCells.map((cell) => {
                const dayItems = allVisibleItems.filter((it) =>
                  itemOccursOnDate(it, cell.date),
                );
                const isExpanded = expandedDay === cell.date;
                const shown = isExpanded ? dayItems : dayItems.slice(0, 4);
                const hiddenCount = dayItems.length - shown.length;

                return (
                  <div
                    key={cell.date}
                    className={`cal-day-cell ${!cell.inMonth ? "outside-month" : ""} ${cell.isToday ? "is-today" : ""} ${dragOverKey === cell.date ? "drag-over" : ""}`}
                    onClick={(e) => {
                      if (e.target === e.currentTarget) {
                        openCreateOnDate(cell.date);
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverKey(cell.date);
                    }}
                    onDragLeave={() => setDragOverKey(null)}
                    onDrop={(e) => handleDropOnTarget(e, cell.date)}
                  >
                    <div
                      className="cal-day-top"
                      onClick={() => openCreateOnDate(cell.date)}
                    >
                      <span className="cal-day-num">{cell.dayNum}</span>
                      <span className="cal-day-quick-add">+ Add</span>
                    </div>

                    <div className="cal-day-events">
                      {shown.map((item) => (
                        <button
                          key={item.uid}
                          type="button"
                          draggable={item.canDrag}
                          onDragStart={(e) => onDragStart(e, item)}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenItem(item);
                          }}
                          className={`cal-pill ${item.isCompleted ? "is-completed" : ""} ${item.isOverdue ? "is-overdue" : ""}`}
                          style={{ borderLeftColor: item.color }}
                          title={`${item.title} • ${item.eventType}${item.startTime ? ` (${formatTimeDisplay(item.startTime)})` : ""}`}
                        >
                          {item.startTime && (
                            <span className="cal-pill-time">
                              {item.startTime}
                            </span>
                          )}
                          <span className="cal-pill-title">{item.title}</span>
                        </button>
                      ))}
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          className="cal-more-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedDay(cell.date);
                          }}
                        >
                          +{hiddenCount} more
                        </button>
                      )}
                      {isExpanded && dayItems.length > 4 && (
                        <button
                          type="button"
                          className="cal-more-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedDay(null);
                          }}
                        >
                          Show less
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : view === "week" ? (
          renderTimeGridColumns(weekDays, false)
        ) : view === "day" ? (
          renderTimeGridColumns(singleDayCols, true)
        ) : (
          /* Agenda View */
          <div className="cal-agenda-list">
            {agendaGroups.length === 0 ? (
              <div className="at-empty">
                <p>No scheduled items in this period.</p>
                <button
                  type="button"
                  className="dash-button dash-button-primary"
                  onClick={() => openCreateOnDate(anchorDate)}
                >
                  <Plus size={16} /> Add Event
                </button>
              </div>
            ) : (
              agendaGroups.map(([dateIso, items]) => (
                <div key={dateIso} className="cal-date-group">
                  <div className="cal-date-group-head">
                    <span>
                      {parseLocalIso(dateIso).toLocaleDateString("en-US", {
                        weekday: "long",
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                      {dateIso === currentToday && " • Today"}
                    </span>
                    <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                      {items.length} {items.length === 1 ? "item" : "items"}
                    </span>
                  </div>
                  <div className="cal-agenda-items">
                    {items.map((it) => (
                      <div
                        key={it.uid}
                        className={`cal-agenda-row ${it.isOverdue ? "is-overdue" : ""}`}
                      >
                        <div className="cal-agenda-left">
                          <span
                            className="cal-color-bar"
                            style={{ background: it.color }}
                          />
                          <div>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                flexWrap: "wrap",
                              }}
                            >
                              <strong
                                style={{
                                  textDecoration: it.isCompleted
                                    ? "line-through"
                                    : "none",
                                }}
                              >
                                {it.title}
                              </strong>
                              <span className="cal-type-badge">
                                <span
                                  className="cal-dot"
                                  style={{ background: it.color }}
                                />
                                {it.eventType}
                              </span>
                              {it.amount !== null && (
                                <span className="at-badge">
                                  {it.currencySymbol}
                                  {it.amount.toFixed(2)}
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                color: "var(--text-secondary)",
                                marginTop: 3,
                              }}
                            >
                              {it.allDay
                                ? "All Day"
                                : `${formatTimeDisplay(it.startTime)}${it.endTime ? ` – ${formatTimeDisplay(it.endTime)}` : ""}`}
                              {it.projectName && ` • Project: ${it.projectName}`}
                              {it.category && ` • ${it.category}`}
                            </div>
                          </div>
                        </div>

                        <div className="at-row-actions">
                          <button
                            type="button"
                            className="at-icon-action"
                            title="View"
                            aria-label={`View ${it.title}`}
                            onClick={() => handleOpenItem(it)}
                          >
                            <Eye size={16} />
                          </button>
                          {it.canEdit && it.editRoute && (
                            <button
                              type="button"
                              className="at-icon-action"
                              title="Edit"
                              aria-label={`Edit ${it.title}`}
                              onClick={() => navigate(it.editRoute!)}
                            >
                              <Pencil size={16} />
                            </button>
                          )}
                          {it.canReschedule && (
                            <button
                              type="button"
                              className="at-icon-action"
                              title="Reschedule"
                              aria-label={`Reschedule ${it.title}`}
                              onClick={() => setRescheduleItem(it)}
                            >
                              <CalendarClock size={16} />
                            </button>
                          )}
                          {it.canComplete && (
                            <button
                              type="button"
                              className="at-icon-action"
                              title="Mark as Completed"
                              aria-label={`Complete ${it.title}`}
                              onClick={() => handleQuickComplete(it)}
                            >
                              <CheckCircle2 size={16} />
                            </button>
                          )}
                          {it.canDelete && (
                            <button
                              type="button"
                              className="at-icon-action danger"
                              title="Delete"
                              aria-label={`Delete ${it.title}`}
                              onClick={() => handleQuickDelete(it)}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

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
