import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  AlarmClock,
  ArrowLeft,
  CheckCircle2,
  PauseCircle,
  Pencil,
  PlayCircle,
  Repeat,
  Trash2,
} from "lucide-react";
import SnoozeReminderModal from "../../../components/SnoozeReminderModal";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  calendarRequest,
  formatShortDate,
  formatTimeDisplay,
  type ScheduleReminderItem,
} from "../../../lib/calendarApi";
import "../CalendarScheduling.css";

export default function ViewReminder() {
  const { reminderId } = useParams<{ reminderId: string }>();
  const navigate = useNavigate();
  const locationState = useLocation().state as { notice?: string } | null;

  const [reminder, setReminder] = useState<ScheduleReminderItem | null>(null);
  const [notice, setNotice] = useState(locationState?.notice || "");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    calendarRequest<ScheduleReminderItem>(`/reminders/${reminderId}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setReminder(data);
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
          err instanceof Error ? err.message : "Unable to load reminder.",
        );
      });
    return () => controller.abort();
  }, [reminderId, navigate, reloadKey]);

  async function runAction(action: "complete" | "pause" | "resume") {
    if (!reminder) return;
    setBusy(true);
    try {
      await calendarRequest(`/reminders/${reminder.id}/${action}`, {
        method: "POST",
      });
      setNotice(
        action === "complete"
          ? `Marked "${reminder.name}" as completed.`
          : action === "pause"
            ? `Paused "${reminder.name}".`
            : `Resumed "${reminder.name}".`,
      );
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update reminder.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!reminder) return;
    if (!window.confirm(`Delete reminder "${reminder.name}" (#${reminder.id})?`)) {
      return;
    }
    setBusy(true);
    try {
      await calendarRequest(`/reminders/${reminder.id}`, { method: "DELETE" });
      navigate("/calendar/reminders-and-schedules", {
        state: { notice: `Deleted reminder "${reminder.name}".` },
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete reminder.",
      );
      setBusy(false);
    }
  }

  if (error && !reminder) {
    return (
      <section className="cal-page all-tasks-section">
        <div className="at-alert-error" role="alert">
          {error}
        </div>
        <button
          type="button"
          className="dash-button dash-button-outline"
          onClick={() => navigate("/calendar/reminders-and-schedules")}
        >
          <ArrowLeft size={16} /> Back to Reminders
        </button>
      </section>
    );
  }

  if (!reminder) {
    return (
      <section className="cal-page all-tasks-section" aria-busy="true">
        <p>Loading reminder details...</p>
      </section>
    );
  }

  return (
    <section className="cal-page all-tasks-section">
      <div className="at-heading">
        <div>
          <span className="cal-type-badge" style={{ marginBottom: 8 }}>
            #{reminder.id} • {reminder.reminderType}
          </span>
          <h1>{reminder.name}</h1>
          <p>Reminder Details</p>
        </div>

        <div className="cal-header-actions">
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => navigate("/calendar/reminders-and-schedules")}
          >
            <ArrowLeft size={16} />
            Reminders
          </button>
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() =>
              navigate(`/calendar/reminders-and-schedules/${reminder.id}/edit`)
            }
            disabled={busy}
          >
            <Pencil size={16} />
            Edit
          </button>
          {reminder.status !== "Completed" && (
            <button
              type="button"
              className="dash-button dash-button-outline"
              onClick={() => setSnoozeOpen(true)}
              disabled={busy}
            >
              <AlarmClock size={16} />
              Snooze
            </button>
          )}
          {reminder.status === "Paused" ? (
            <button
              type="button"
              className="dash-button dash-button-outline"
              onClick={() => runAction("resume")}
              disabled={busy}
            >
              <PlayCircle size={16} />
              Resume
            </button>
          ) : (
            reminder.status !== "Completed" && (
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={() => runAction("pause")}
                disabled={busy}
              >
                <PauseCircle size={16} />
                Pause
              </button>
            )
          )}
          {reminder.status !== "Completed" && (
            <button
              type="button"
              className="dash-button dash-button-primary"
              onClick={() => runAction("complete")}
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
            <small style={{ color: "var(--text-secondary)" }}>
              Scheduled Date & Time
            </small>
            <p style={{ margin: "4px 0 0", fontWeight: 700 }}>
              {formatShortDate(reminder.scheduledDate)} at{" "}
              {formatTimeDisplay(reminder.scheduledTime)}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>
              Next Notification Trigger
            </small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              {reminder.nextTriggerAt
                ? new Date(reminder.nextTriggerAt).toLocaleString()
                : "None (Inactive / Completed)"}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Priority</small>
            <p style={{ margin: "4px 0 0" }}>
              <span
                className={`at-badge priority-${reminder.priority.toLowerCase()}`}
              >
                {reminder.priority}
              </span>
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Status</small>
            <p style={{ margin: "4px 0 0" }}>
              <span className="at-badge">{reminder.status}</span>
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>Frequency</small>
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
              {reminder.frequency === "Once"
                ? "Once"
                : `${reminder.frequency} (every ${reminder.repeatInterval} ${reminder.repeatUnit})${reminder.endDate ? ` until ${formatShortDate(reminder.endDate)}` : ""}`}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>
              Notification Method
            </small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              {reminder.notificationMethod}
            </p>
          </div>
          <div>
            <small style={{ color: "var(--text-secondary)" }}>
              Linked Record
            </small>
            <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
              {reminder.linkedRecordLabel ? (
                reminder.linkedRecordRoute ? (
                  <Link to={reminder.linkedRecordRoute}>
                    {reminder.linkedRecordLabel}
                  </Link>
                ) : (
                  reminder.linkedRecordLabel
                )
              ) : (
                "None"
              )}
            </p>
          </div>
          {reminder.snoozedUntil && (
            <div>
              <small style={{ color: "var(--text-secondary)" }}>
                Snoozed Until
              </small>
              <p style={{ margin: "4px 0 0", fontWeight: 600 }}>
                {new Date(reminder.snoozedUntil).toLocaleString()}
              </p>
            </div>
          )}
        </div>

        <hr
          style={{
            border: "none",
            borderTop: "1px solid var(--border)",
            margin: "20px 0",
          }}
        />

        <div>
          <small style={{ color: "var(--text-secondary)" }}>Description</small>
          <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>
            {reminder.description || "No description provided."}
          </p>
        </div>
      </div>

      {snoozeOpen && (
        <SnoozeReminderModal
          reminder={reminder}
          onClose={() => setSnoozeOpen(false)}
          onSnoozed={(updated, msg) => {
            setSnoozeOpen(false);
            setReminder(updated);
            setNotice(msg);
          }}
        />
      )}
    </section>
  );
}

