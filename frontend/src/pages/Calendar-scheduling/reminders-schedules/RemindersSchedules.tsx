import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  AlarmClock,
  AlertOctagon,
  Bell,
  BellRing,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  Eye,
  ExternalLink,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import SnoozeReminderModal from "../../../components/SnoozeReminderModal";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  CALENDAR_PRIORITIES,
  REMINDER_FREQUENCIES,
  REMINDER_STATUSES,
  REMINDER_TYPES,
  calendarRequest,
  formatShortDate,
  formatTimeDisplay,
  subscribeCalendarChanged,
  type CalendarNotificationItem,
  type NotificationListResponse,
  type RemindersOverviewResponse,
  type ScheduleReminderItem,
} from "../../../lib/calendarApi";
import "../CalendarScheduling.css";

export default function RemindersSchedules() {
  const navigate = useNavigate();
  const locationState = useLocation().state as { notice?: string } | null;

  const [search, setSearch] = useState("");
  const [reminderType, setReminderType] = useState("");
  const [priority, setPriority] = useState("");
  const [frequency, setFrequency] = useState("");
  const [scheduledDate, setScheduledDate] = useState("");
  const [status, setStatus] = useState("");

  const [overview, setOverview] = useState<RemindersOverviewResponse | null>(
    null,
  );
  const [notifications, setNotifications] =
    useState<NotificationListResponse | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState(locationState?.notice || "");
  const [error, setError] = useState("");
  const [snoozeTarget, setSnoozeTarget] =
    useState<ScheduleReminderItem | null>(null);

  useEffect(() => {
    return subscribeCalendarChanged(() => setReloadKey((k) => k + 1));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams();
    if (search.trim()) qs.set("search", search.trim());
    if (reminderType) qs.set("reminderType", reminderType);
    if (priority) qs.set("priority", priority);
    if (frequency) qs.set("frequency", frequency);
    if (scheduledDate) qs.set("scheduledDate", scheduledDate);
    if (status) qs.set("status", status);

    Promise.all([
      calendarRequest<RemindersOverviewResponse>(
        `/reminders?${qs.toString()}`,
        { signal: controller.signal },
      ),
      calendarRequest<NotificationListResponse>("/notifications", {
        signal: controller.signal,
      }),
    ])
      .then(([remRes, notifRes]) => {
        if (controller.signal.aborted) return;
        setOverview(remRes);
        setNotifications(notifRes);
        setError("");
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DashboardApiError && err.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setError(
          err instanceof Error ? err.message : "Unable to load reminders.",
        );
      });

    return () => controller.abort();
  }, [
    search,
    reminderType,
    priority,
    frequency,
    scheduledDate,
    status,
    reloadKey,
    navigate,
  ]);

  async function runReminderAction(
    rem: ScheduleReminderItem,
    action: "complete" | "pause" | "resume",
  ) {
    try {
      await calendarRequest(`/reminders/${rem.id}/${action}`, {
        method: "POST",
      });
      setNotice(
        action === "complete"
          ? `Marked "${rem.name}" as completed.`
          : action === "pause"
            ? `Paused "${rem.name}".`
            : `Resumed "${rem.name}".`,
      );
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update reminder.",
      );
    }
  }

  async function handleDelete(rem: ScheduleReminderItem) {
    if (!window.confirm(`Delete reminder "${rem.name}" (#${rem.id})?`)) return;
    try {
      await calendarRequest(`/reminders/${rem.id}`, { method: "DELETE" });
      setNotice(`Deleted reminder "${rem.name}".`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete reminder.",
      );
    }
  }

  async function handleMarkAllRead() {
    try {
      await calendarRequest("/notifications/read-all", { method: "POST" });
      setNotice("Marked all notifications as read.");
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to mark notifications read.",
      );
    }
  }

  async function handleOpenNotification(n: CalendarNotificationItem) {
    if (!n.isRead) {
      try {
        await calendarRequest(`/notifications/${n.id}/read`, { method: "POST" });
      } catch {
        /* non-blocking */
      }
    }
    if (n.targetRoute) navigate(n.targetRoute);
    else setReloadKey((k) => k + 1);
  }

  async function handleDeleteNotification(id: number) {
    try {
      await calendarRequest(`/notifications/${id}`, { method: "DELETE" });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to dismiss notification.",
      );
    }
  }

  function clearFilters() {
    setSearch("");
    setReminderType("");
    setPriority("");
    setFrequency("");
    setScheduledDate("");
    setStatus("");
  }

  const hasFilters = Boolean(
    search || reminderType || priority || frequency || scheduledDate || status,
  );

  return (
    <section className="cal-page all-tasks-section">
      {/* Header */}
      <div className="at-heading" style={{ marginBottom: 4 }}>
        <div>
          <h1>Reminders and Schedules</h1>
          <p>
            Manage scheduled alerts, recurring reminders, snooze intervals, and
            live notifications for tasks, bills, budgets, and transactions.
          </p>
        </div>
        <div className="cal-header-actions">
          <button
            type="button"
            className="dash-button dash-button-primary"
            onClick={() => navigate("/calendar/reminders-and-schedules/create")}
          >
            <Plus size={18} />
            Add Reminder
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

      {/* 6 Summary Cards */}
      <div className="cal-kpi-grid">
        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Total Reminders</span>
            <Bell size={17} color="#6366f1" />
          </div>
          <strong className="cal-kpi-value">
            {overview ? overview.totalReminders : "—"}
          </strong>
          <span className="cal-kpi-sub">All configured schedules</span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Active Reminders</span>
            <BellRing size={17} color="#10b981" />
          </div>
          <strong className="cal-kpi-value">
            {overview ? overview.activeReminders : "—"}
          </strong>
          <span className="cal-kpi-sub">Active & snoozed</span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Today&apos;s Reminders</span>
            <AlarmClock size={17} color="#f59e0b" />
          </div>
          <strong className="cal-kpi-value">
            {overview ? overview.todayReminders : "—"}
          </strong>
          <span className="cal-kpi-sub">Scheduled for today</span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Upcoming Reminders</span>
            <CalendarClock size={17} color="#3b82f6" />
          </div>
          <strong className="cal-kpi-value">
            {overview ? overview.upcomingReminders : "—"}
          </strong>
          <span className="cal-kpi-sub">Future scheduled dates</span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Completed Reminders</span>
            <CheckCircle2 size={17} color="#14b8a6" />
          </div>
          <strong className="cal-kpi-value">
            {overview ? overview.completedReminders : "—"}
          </strong>
          <span className="cal-kpi-sub">Finished schedules</span>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-top">
            <span>Missed Reminders</span>
            <AlertOctagon size={17} color="#ef4444" />
          </div>
          <strong
            className="cal-kpi-value"
            style={{
              color:
                overview && overview.missedReminders > 0
                  ? "#ef4444"
                  : "var(--text)",
            }}
          >
            {overview ? overview.missedReminders : "—"}
          </strong>
          <span className="cal-kpi-sub">Past due & unacknowledged</span>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="dash-panel at-filters" style={{ marginBottom: 0 }}>
        <div className="at-field at-search-field">
          <label htmlFor="rem-search">Search</label>
          <input
            id="rem-search"
            type="search"
            placeholder="Search reminders by name, type, description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="rem-f-type">Reminder Type</label>
          <select
            id="rem-f-type"
            value={reminderType}
            onChange={(e) => setReminderType(e.target.value)}
          >
            <option value="">All Types</option>
            {REMINDER_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="rem-f-prio">Priority</label>
          <select
            id="rem-f-prio"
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
          <label htmlFor="rem-f-freq">Frequency</label>
          <select
            id="rem-f-freq"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value)}
          >
            <option value="">All Frequencies</option>
            {REMINDER_FREQUENCIES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="rem-f-date">Scheduled Date</label>
          <input
            id="rem-f-date"
            type="date"
            value={scheduledDate}
            onChange={(e) => setScheduledDate(e.target.value)}
          />
        </div>

        <div className="at-field">
          <label htmlFor="rem-f-status">Status</label>
          <select
            id="rem-f-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            {REMINDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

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

      {/* 10-Column Reminder Table */}
      <div className="dash-panel" style={{ padding: 20 }}>
        {!overview ? (
          <p style={{ margin: 0 }}>Loading reminders...</p>
        ) : overview.items.length === 0 ? (
          <div className="at-empty">
            <p>No reminders match your current filters.</p>
            <button
              type="button"
              className="dash-button dash-button-primary"
              onClick={() =>
                navigate("/calendar/reminders-and-schedules/create")
              }
            >
              <Plus size={16} /> Add Reminder
            </button>
          </div>
        ) : (
          <div className="at-table-wrap">
            <table className="at-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Reminder Name</th>
                  <th>Reminder Type</th>
                  <th>Linked Record</th>
                  <th>Scheduled Date</th>
                  <th>Scheduled Time</th>
                  <th>Frequency</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {overview.items.map((rem) => {
                  const isMissed = rem.status === "Missed";
                  return (
                    <tr
                      key={rem.id}
                      className={`${isMissed ? "cal-row-overdue" : ""} ${rem.priority === "Urgent" && rem.status !== "Completed" ? "cal-row-urgent" : ""}`}
                    >
                      <td>#{rem.id}</td>
                      <td>
                        <strong
                          style={{
                            textDecoration:
                              rem.status === "Completed"
                                ? "line-through"
                                : "none",
                          }}
                        >
                          {rem.name}
                        </strong>
                      </td>
                      <td>{rem.reminderType}</td>
                      <td>
                        {rem.linkedRecordLabel ? (
                          rem.linkedRecordRoute ? (
                            <Link to={rem.linkedRecordRoute}>
                              {rem.linkedRecordLabel}
                            </Link>
                          ) : (
                            rem.linkedRecordLabel
                          )
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>{formatShortDate(rem.scheduledDate)}</td>
                      <td>{formatTimeDisplay(rem.scheduledTime)}</td>
                      <td>
                        {rem.frequency === "Custom"
                          ? `Every ${rem.repeatInterval} ${rem.repeatUnit}`
                          : rem.frequency}
                      </td>
                      <td>
                        <span
                          className={`at-badge priority-${rem.priority.toLowerCase()}`}
                        >
                          {rem.priority}
                        </span>
                      </td>
                      <td>
                        <span className="at-badge">{rem.status}</span>
                      </td>
                      <td>
                        <div className="at-row-actions">
                          <button
                            type="button"
                            className="at-icon-action"
                            title="View"
                            aria-label={`View ${rem.name}`}
                            onClick={() =>
                              navigate(
                                `/calendar/reminders-and-schedules/${rem.id}`,
                              )
                            }
                          >
                            <Eye size={16} />
                          </button>
                          <button
                            type="button"
                            className="at-icon-action"
                            title="Edit"
                            aria-label={`Edit ${rem.name}`}
                            onClick={() =>
                              navigate(
                                `/calendar/reminders-and-schedules/${rem.id}/edit`,
                              )
                            }
                          >
                            <Pencil size={16} />
                          </button>
                          {rem.status !== "Completed" && (
                            <button
                              type="button"
                              className="at-icon-action"
                              title="Snooze"
                              aria-label={`Snooze ${rem.name}`}
                              onClick={() => setSnoozeTarget(rem)}
                            >
                              <AlarmClock size={16} />
                            </button>
                          )}
                          {rem.status !== "Completed" && (
                            <button
                              type="button"
                              className="at-icon-action"
                              title="Mark as Completed"
                              aria-label={`Mark ${rem.name} as completed`}
                              onClick={() => runReminderAction(rem, "complete")}
                            >
                              <CheckCircle2 size={16} />
                            </button>
                          )}
                          {rem.status === "Paused" ? (
                            <button
                              type="button"
                              className="at-icon-action"
                              title="Resume"
                              aria-label={`Resume ${rem.name}`}
                              onClick={() => runReminderAction(rem, "resume")}
                            >
                              <PlayCircle size={16} />
                            </button>
                          ) : (
                            rem.status !== "Completed" && (
                              <button
                                type="button"
                                className="at-icon-action"
                                title="Pause"
                                aria-label={`Pause ${rem.name}`}
                                onClick={() => runReminderAction(rem, "pause")}
                              >
                                <PauseCircle size={16} />
                              </button>
                            )
                          )}
                          <button
                            type="button"
                            className="at-icon-action danger"
                            title="Delete"
                            aria-label={`Delete ${rem.name}`}
                            onClick={() => handleDelete(rem)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live In-App Notifications Feed */}
      <div className="dash-panel" style={{ padding: 20 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 14,
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>
              In-App Schedule & Alert Feed
              {notifications && notifications.unreadCount > 0
                ? ` (${notifications.unreadCount} unread)`
                : ""}
            </h2>
            <p
              style={{
                margin: "4px 0 0",
                fontSize: 12,
                color: "var(--text-secondary)",
              }}
            >
              Real-time alerts for due reminders, upcoming deadlines, overdue
              tasks, bill payments, budget thresholds, and recurring
              transactions.
            </p>
          </div>
          {notifications && notifications.unreadCount > 0 && (
            <button
              type="button"
              className="dash-button dash-button-outline"
              onClick={handleMarkAllRead}
            >
              <CheckCheck size={15} />
              Mark All Read
            </button>
          )}
        </div>

        {!notifications || notifications.items.length === 0 ? (
          <p
            style={{
              margin: 0,
              fontSize: 13,
              color: "var(--text-secondary)",
            }}
          >
            No notifications triggered yet.
          </p>
        ) : (
          <div className="at-table-wrap">
            <table className="at-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Type</th>
                  <th>Alert</th>
                  <th>Priority</th>
                  <th>Triggered</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {notifications.items.map((n) => (
                  <tr
                    key={n.id}
                    style={{
                      background: !n.isRead
                        ? "rgba(99, 102, 241, 0.06)"
                        : undefined,
                    }}
                  >
                    <td>#{n.id}</td>
                    <td>
                      <span className="cal-type-badge">
                        {n.notificationType}
                      </span>
                    </td>
                    <td>
                      <strong>{n.title}</strong>
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--text-secondary)",
                        }}
                      >
                        {n.message}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`at-badge priority-${n.priority.toLowerCase()}`}
                      >
                        {n.priority}
                      </span>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {new Date(n.triggeredAt).toLocaleString()}
                    </td>
                    <td>
                      <span className="at-badge">
                        {n.isRead ? "Read" : "Unread"}
                      </span>
                    </td>
                    <td>
                      <div className="at-row-actions">
                        <button
                          type="button"
                          className="at-icon-action"
                          title="Open"
                          aria-label={`Open ${n.title}`}
                          onClick={() => handleOpenNotification(n)}
                        >
                          <ExternalLink size={15} />
                        </button>
                        {n.reminderId && overview && (
                          <button
                            type="button"
                            className="at-icon-action"
                            title="Snooze reminder"
                            aria-label={`Snooze ${n.title}`}
                            onClick={() => {
                              const found = overview.items.find(
                                (r) => r.id === n.reminderId,
                              );
                              if (found) setSnoozeTarget(found);
                            }}
                          >
                            <AlarmClock size={15} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="at-icon-action danger"
                          title="Dismiss"
                          aria-label={`Dismiss ${n.title}`}
                          onClick={() => handleDeleteNotification(n.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {snoozeTarget && (
        <SnoozeReminderModal
          reminder={snoozeTarget}
          onClose={() => setSnoozeTarget(null)}
          onSnoozed={(_updated, msg) => {
            setSnoozeTarget(null);
            setNotice(msg);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </section>
  );
}

