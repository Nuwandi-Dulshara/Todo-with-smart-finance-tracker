import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  MapPin,
  Pencil,
  Repeat,
  Trash2,
} from "lucide-react";
import RescheduleModal from "../../../components/RescheduleModal";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  calendarRequest,
  formatShortDate,
  formatTimeDisplay,
  type CalendarEventItem,
} from "../../../lib/calendarApi";
import "../CalendarScheduling.css";

export default function ViewEvent() {
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();
  const locationState = useLocation().state as { notice?: string } | null;

  const [event, setEvent] = useState<CalendarEventItem | null>(null);
  const [notice, setNotice] = useState(locationState?.notice || "");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    calendarRequest<CalendarEventItem>(`/events/${eventId}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setEvent(data);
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
          err instanceof Error ? err.message : "Unable to load event details.",
        );
      });
    return () => controller.abort();
  }, [eventId, navigate, reloadKey]);

  async function handleComplete() {
    if (!event) return;
    setBusy(true);
    try {
      await calendarRequest("/items/action", {
        method: "POST",
        body: {
          sourceType: "event",
          recordId: event.id,
          action: "complete",
        },
      });
      setNotice(`Marked "${event.title}" as completed.`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to complete event.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!event) return;
    if (!window.confirm(`Delete event "${event.title}" (#${event.id})?`)) return;
    setBusy(true);
    try {
      await calendarRequest(`/events/${event.id}`, { method: "DELETE" });
      navigate("/calendar/calendar", {
        state: { notice: `Deleted event "${event.title}".` },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete event.");
      setBusy(false);
    }
  }

  if (error && !event) {
    return (
      <section className="cal-page all-tasks-section">
        <div className="at-alert-error" role="alert">
          {error}
        </div>
        <button
          type="button"
          className="dash-button dash-button-outline"
          onClick={() => navigate("/calendar/calendar")}
        >
          <ArrowLeft size={16} /> Back to Calendar
        </button>
      </section>
    );
  }

  if (!event) {
    return (
      <section className="cal-page all-tasks-section" aria-busy="true">
        <p>Loading event details...</p>
      </section>
    );
  }

  return (
    <section className="cal-page all-tasks-section">
      <div className="at-heading">
        <div>
          <span
            className="cal-type-badge"
            style={{
              borderLeft: `4px solid ${event.color}`,
              marginBottom: 8,
            }}
          >
            #{event.id} • {event.eventType}
          </span>
          <h1>{event.title}</h1>
          <p>Event Details</p>
        </div>

        <div className="cal-header-actions">
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => navigate("/calendar/calendar")}
          >
            <ArrowLeft size={16} />
            Calendar
          </button>
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => navigate(`/calendar/calendar/events/${event.id}/edit`)}
            disabled={busy}
          >
            <Pencil size={16} />
            Edit
          </button>
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => setRescheduleOpen(true)}
            disabled={busy}
          >
            <CalendarClock size={16} />
            Reschedule
          </button>
          {event.status !== "Completed" && (
            <button
              type="button"
              className="dash-button dash-button-primary"
              onClick={handleComplete}
              disabled={busy}
            >
              <CheckCircle2 size={16} />
              Mark as Completed
            </button>
          )}
          <button
            type="button"
            className="dash-button dash-button-outline"
            style={{ color: "var(--danger, #fb7185)" }}
            onClick={handleDelete}
            disabled={busy}
          >
            <Trash2 size={16} />
            Delete
          </button>
        </div>
      </div>

      {notice && (
        <div className="at-notice" role="status">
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
        <div className="at-alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="dash-panel" style={{ padding: 24 }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 20,
          }}
        >
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Event Name</small>
            <p style={{ margin: "4px 0 0", fontWeight: 700 }}>{event.title}</p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Event Type</small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              <span
                className="cal-dot"
                style={{
                  background: event.color,
                  display: "inline-block",
                  marginRight: 8,
                }}
              />
              {event.eventType}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>
              Start and End Date
            </small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              {event.startDate === event.endDate
                ? formatShortDate(event.startDate)
                : `${formatShortDate(event.startDate)} – ${formatShortDate(event.endDate)}`}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>
              Start and End Time
            </small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              {event.allDay
                ? "All Day"
                : `${formatTimeDisplay(event.startTime)}${event.endTime ? ` – ${formatTimeDisplay(event.endTime)}` : ""}`}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Priority</small>
            <p style={{ margin: "4px 0 0" }}>
              <span
                className={`at-badge priority-${event.priority.toLowerCase()}`}
              >
                {event.priority}
              </span>
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Status</small>
            <p style={{ margin: "4px 0 0" }}>
              <span className="at-badge">{event.status}</span>
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>
              Reminder Settings
            </small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              {event.reminderSummary || "None"}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Recurrence</small>
            <p
              style={{
                margin: "4px 0 0",
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontWeight: 600,
              }}
            >
              <Repeat size={14} />
              {event.recurrenceType === "None"
                ? "Does not repeat"
                : `${event.recurrenceType} (every ${event.repeatInterval} ${event.repeatUnit})${event.recurrenceEndDate ? ` until ${formatShortDate(event.recurrenceEndDate)}` : ""}`}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Linked Task</small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              {event.linkedTaskId ? (
                <Link to={`/task-management/all-tasks/${event.linkedTaskId}`}>
                  #{event.linkedTaskId} — {event.linkedTaskTitle || "View Task"}
                </Link>
              ) : (
                "None"
              )}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>
              Linked Project
            </small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              {event.linkedProjectId
                ? `#${event.linkedProjectId} — ${event.linkedProjectName || "Project"}`
                : "None"}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>
              Linked Transaction
            </small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              {event.linkedTransactionId ? (
                <Link
                  to={`/finance/all-transactions/${event.linkedTransactionId}`}
                >
                  #{event.linkedTransactionId} —{" "}
                  {event.linkedTransactionTitle || "View Transaction"}
                </Link>
              ) : (
                "None"
              )}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Location</small>
            <p
              style={{
                margin: "4px 0 0",
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              {event.location ? (
                <>
                  <MapPin size={14} />
                  {event.location}
                </>
              ) : (
                "None"
              )}
            </p>
          </div>
        </div>

        <hr
          style={{
            border: "none",
            borderTop: "1px solid var(--border)",
            margin: "20px 0",
          }}
        />

        <div style={{ display: "grid", gap: 16 }}>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Description</small>
            <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>
              {event.description || "No description provided."}
            </p>
          </div>
          {event.notes && (
            <div>
              <small style={{ color: "var(--text-secondary)" }}>Notes</small>
              <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>
                {event.notes}
              </p>
            </div>
          )}
        </div>
      </div>

      {rescheduleOpen && (
        <RescheduleModal
          item={{
            id: event.id,
            sourceType: "event",
            title: event.title,
            startDate: event.startDate,
            startTime: event.startTime,
            allDay: event.allDay,
          }}
          onClose={() => setRescheduleOpen(false)}
          onRescheduled={(msg) => {
            setRescheduleOpen(false);
            setNotice(msg);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </section>
  );
}

