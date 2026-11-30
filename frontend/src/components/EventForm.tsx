import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, FolderKanban, Save } from "lucide-react";
import { DashboardApiError } from "../lib/dashboardApi";
import {
  CALENDAR_EVENT_TYPES,
  CALENDAR_PRIORITIES,
  EVENT_RECURRENCE_OPTIONS,
  EVENT_STATUS_OPTIONS,
  EVENT_TYPE_COLORS,
  REMINDER_LEAD_OPTIONS,
  calendarRequest,
  todayIso,
  type CalendarBootstrap,
  type CalendarEventItem,
  type CalendarEventStatus,
  type CalendarEventType,
  type CalendarPriority,
  type EventRecurrenceType,
  type WorkspaceProjectItem,
} from "../lib/calendarApi";
import ProjectsManagerModal from "./ProjectsManagerModal";

type EventFormProps = {
  mode: "create" | "edit";
  initialEvent?: CalendarEventItem;
  prefillDate?: string;
  prefillTime?: string;
  returnTo?: string;
};

const COLOR_SWATCHES = [
  "#8b5cf6",
  "#3b82f6",
  "#06b6d4",
  "#ec4899",
  "#10b981",
  "#14b8a6",
  "#f59e0b",
  "#f97316",
  "#ef4444",
];

export default function EventForm({
  mode,
  initialEvent,
  prefillDate,
  prefillTime,
  returnTo = "/calendar/calendar",
}: EventFormProps) {
  const navigate = useNavigate();
  const defaultStart = prefillDate || todayIso();

  const [title, setTitle] = useState(initialEvent?.title || "");
  const [eventType, setEventType] = useState<CalendarEventType>(
    initialEvent?.eventType || "Personal Events",
  );
  const [description, setDescription] = useState(initialEvent?.description || "");
  const [startDate, setStartDate] = useState(
    initialEvent?.startDate || defaultStart,
  );
  const [startTime, setStartTime] = useState(
    initialEvent ? initialEvent.startTime : prefillTime || "09:00",
  );
  const [endDate, setEndDate] = useState(initialEvent?.endDate || defaultStart);
  const [endTime, setEndTime] = useState(
    initialEvent ? initialEvent.endTime : "10:00",
  );
  const [allDay, setAllDay] = useState<boolean>(
    initialEvent ? initialEvent.allDay : false,
  );
  const [color, setColor] = useState(
    initialEvent?.color || EVENT_TYPE_COLORS["Personal Events"],
  );
  const [colorTouched, setColorTouched] = useState<boolean>(Boolean(initialEvent));
  const [priority, setPriority] = useState<CalendarPriority>(
    initialEvent?.priority || "Medium",
  );
  const [status, setStatus] = useState<CalendarEventStatus>(
    initialEvent?.status || "Scheduled",
  );
  const [location, setLocation] = useState(initialEvent?.location || "");
  const [categoryName, setCategoryName] = useState(
    initialEvent?.categoryName || "",
  );
  const [linkedTaskId, setLinkedTaskId] = useState(
    initialEvent?.linkedTaskId ? String(initialEvent.linkedTaskId) : "",
  );
  const [linkedProjectId, setLinkedProjectId] = useState(
    initialEvent?.linkedProjectId ? String(initialEvent.linkedProjectId) : "",
  );
  const [linkedTransactionId, setLinkedTransactionId] = useState(
    initialEvent?.linkedTransactionId
      ? String(initialEvent.linkedTransactionId)
      : "",
  );
  const [recurrenceType, setRecurrenceType] = useState<EventRecurrenceType>(
    initialEvent?.recurrenceType || "None",
  );
  const [repeatInterval, setRepeatInterval] = useState(
    String(initialEvent?.repeatInterval || 1),
  );
  const [repeatUnit, setRepeatUnit] = useState<
    "days" | "weeks" | "months" | "years"
  >(initialEvent?.repeatUnit || "days");
  const [recurrenceEndDate, setRecurrenceEndDate] = useState(
    initialEvent?.recurrenceEndDate || "",
  );
  const [reminderMinutes, setReminderMinutes] = useState(
    initialEvent?.reminderMinutesBefore !== null &&
      initialEvent?.reminderMinutesBefore !== undefined
      ? String(initialEvent.reminderMinutesBefore)
      : "30",
  );
  const [notes, setNotes] = useState(initialEvent?.notes || "");

  const [bootstrap, setBootstrap] = useState<CalendarBootstrap | null>(null);
  const [projectsModalOpen, setProjectsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    calendarRequest<CalendarBootstrap>("/bootstrap", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setBootstrap(data);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DashboardApiError && err.status === 401) {
          navigate("/login", { replace: true });
        }
      });
    return () => controller.abort();
  }, [navigate]);

  function handleEventTypeChange(nextType: CalendarEventType) {
    setEventType(nextType);
    if (!colorTouched) {
      setColor(EVENT_TYPE_COLORS[nextType] || "#8b5cf6");
    }
  }

  function validate(): string | null {
    if (!title.trim()) return "Event Name is required.";
    if (!startDate) return "Start Date is required.";
    if (!endDate) return "End Date is required.";
    if (endDate < startDate) {
      return "End Date cannot be earlier than Start Date.";
    }
    if (!allDay && startDate === endDate && startTime && endTime && endTime < startTime) {
      return "End Time cannot be earlier than Start Time on the same day.";
    }
    if (recurrenceType !== "None") {
      const iv = Number(repeatInterval);
      if (!Number.isInteger(iv) || iv < 1) {
        return "Repeat interval must be at least 1.";
      }
      if (recurrenceEndDate && recurrenceEndDate < startDate) {
        return "Recurrence end date cannot be earlier than Start Date.";
      }
    }
    return null;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError("");
    try {
      const parsedTaskId = linkedTaskId ? Number(linkedTaskId) : null;
      const parsedProjectId = linkedProjectId ? Number(linkedProjectId) : null;
      const parsedTxId = linkedTransactionId ? Number(linkedTransactionId) : null;
      const parsedRem =
        reminderMinutes !== "" ? Number(reminderMinutes) : null;

      if (mode === "create") {
        await calendarRequest<CalendarEventItem>("/events", {
          method: "POST",
          body: {
            title: title.trim(),
            eventType,
            description: description.trim(),
            startDate,
            startTime: allDay ? "" : startTime,
            endDate,
            endTime: allDay ? "" : endTime,
            allDay,
            color,
            priority,
            status,
            location: location.trim(),
            categoryName: categoryName.trim(),
            linkedTaskId: parsedTaskId,
            linkedProjectId: parsedProjectId,
            linkedTransactionId: parsedTxId,
            recurrenceType,
            repeatInterval: Math.max(1, Number(repeatInterval) || 1),
            repeatUnit,
            recurrenceEndDate:
              recurrenceType !== "None" && recurrenceEndDate
                ? recurrenceEndDate
                : null,
            reminderMinutesBefore: parsedRem,
            notes: notes.trim(),
          },
        });
        navigate(returnTo, {
          state: { notice: `Event "${title.trim()}" created.` },
        });
      } else if (initialEvent) {
        await calendarRequest<CalendarEventItem>(`/events/${initialEvent.id}`, {
          method: "PATCH",
          body: {
            title: title.trim(),
            eventType,
            description: description.trim(),
            startDate,
            startTime: allDay ? "" : startTime,
            endDate,
            endTime: allDay ? "" : endTime,
            allDay,
            color,
            priority,
            status,
            location: location.trim(),
            categoryName: categoryName.trim(),
            linkedTaskId: parsedTaskId,
            clearLinkedTask: !parsedTaskId,
            linkedProjectId: parsedProjectId,
            clearLinkedProject: !parsedProjectId,
            linkedTransactionId: parsedTxId,
            clearLinkedTransaction: !parsedTxId,
            recurrenceType,
            repeatInterval: Math.max(1, Number(repeatInterval) || 1),
            repeatUnit,
            recurrenceEndDate:
              recurrenceType !== "None" && recurrenceEndDate
                ? recurrenceEndDate
                : null,
            clearRecurrenceEndDate:
              recurrenceType === "None" || !recurrenceEndDate,
            reminderMinutesBefore: parsedRem,
            clearReminder: parsedRem === null,
            notes: notes.trim(),
          },
        });
        navigate(`/calendar/calendar/events/${initialEvent.id}`, {
          state: { notice: `Event "${title.trim()}" updated.` },
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save event.");
      setSaving(false);
    }
  }

  const projects: WorkspaceProjectItem[] = bootstrap?.projects || [];

  return (
    <section className="cal-page all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>{mode === "create" ? "Add Event" : "Update Event"}</h1>
          <p>
            {mode === "create"
              ? "Schedule a calendar event with optional recurrence, reminders, and linked workspace records."
              : `Editing event #${initialEvent?.id}`}
          </p>
        </div>
        <div className="cal-header-actions">
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => setProjectsModalOpen(true)}
          >
            <FolderKanban size={16} />
            Manage Projects
          </button>
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => navigate(returnTo)}
          >
            <ArrowLeft size={16} />
            Back
          </button>
        </div>
      </div>

      {error && (
        <div className="at-alert-error" role="alert">
          {error}
        </div>
      )}

      <form className="dash-panel" style={{ padding: 24 }} onSubmit={handleSubmit}>
        <div className="at-form-grid">
          <div className="at-field">
            <label htmlFor="ev-name">Event Name *</label>
            <input
              id="ev-name"
              type="text"
              required
              placeholder="e.g. Quarterly Planning Review"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="at-field">
            <label htmlFor="ev-type">Event Type</label>
            <select
              id="ev-type"
              value={eventType}
              onChange={(e) =>
                handleEventTypeChange(e.target.value as CalendarEventType)
              }
            >
              {CALENDAR_EVENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="ev-priority">Priority</label>
            <select
              id="ev-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as CalendarPriority)}
            >
              {CALENDAR_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="ev-status">Status</label>
            <select
              id="ev-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as CalendarEventStatus)}
            >
              {EVENT_STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="ev-start-date">Start Date *</label>
            <input
              id="ev-start-date"
              type="date"
              required
              value={startDate}
              onChange={(e) => {
                const v = e.target.value;
                setStartDate(v);
                if (endDate < v) setEndDate(v);
              }}
            />
          </div>

          <div className="at-field">
            <label htmlFor="ev-end-date">End Date *</label>
            <input
              id="ev-end-date"
              type="date"
              required
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          {!allDay && (
            <>
              <div className="at-field">
                <label htmlFor="ev-start-time">Start Time</label>
                <input
                  id="ev-start-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>

              <div className="at-field">
                <label htmlFor="ev-end-time">End Time</label>
                <input
                  id="ev-end-time"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="at-field" style={{ justifyContent: "center" }}>
            <label
              htmlFor="ev-all-day"
              style={{ display: "inline-flex", alignItems: "center", gap: 10, cursor: "pointer" }}
            >
              <input
                id="ev-all-day"
                type="checkbox"
                style={{ width: 18, height: 18, minHeight: 18 }}
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
              />
              All Day Event
            </label>
          </div>

          <div className="at-field">
            <label>Event Color</label>
            <div className="cal-swatches">
              {COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`cal-swatch-btn ${color === c ? "selected" : ""}`}
                  style={{ background: c }}
                  onClick={() => {
                    setColor(c);
                    setColorTouched(true);
                  }}
                  aria-label={`Choose event color ${c}`}
                />
              ))}
              <input
                type="color"
                aria-label="Custom event color"
                value={color}
                onChange={(e) => {
                  setColor(e.target.value);
                  setColorTouched(true);
                }}
                style={{ width: 36, height: 32, minHeight: 32, padding: 2 }}
              />
            </div>
          </div>

          <div className="at-field">
            <label htmlFor="ev-location">Location (Optional)</label>
            <input
              id="ev-location"
              type="text"
              placeholder="e.g. Conference Room A / Zoom"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>

          <div className="at-field">
            <label htmlFor="ev-category">Task Category (Optional)</label>
            <select
              id="ev-category"
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
            >
              <option value="">None</option>
              {(bootstrap?.categories || []).map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="ev-linked-task">Linked Task (Optional)</label>
            <select
              id="ev-linked-task"
              value={linkedTaskId}
              onChange={(e) => setLinkedTaskId(e.target.value)}
            >
              <option value="">No linked task</option>
              {(bootstrap?.tasks || []).map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.id} — {t.title} ({t.status})
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="ev-linked-project">Linked Project (Optional)</label>
            <select
              id="ev-linked-project"
              value={linkedProjectId}
              onChange={(e) => setLinkedProjectId(e.target.value)}
            >
              <option value="">No linked project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.id} — {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="ev-linked-tx">Linked Transaction (Optional)</label>
            <select
              id="ev-linked-tx"
              value={linkedTransactionId}
              onChange={(e) => setLinkedTransactionId(e.target.value)}
            >
              <option value="">No linked transaction</option>
              {(bootstrap?.transactions || []).map((tx) => (
                <option key={tx.id} value={tx.id}>
                  #{tx.id} — {tx.title} ({tx.type})
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="ev-reminder">Reminder Settings</label>
            <select
              id="ev-reminder"
              value={reminderMinutes}
              onChange={(e) => setReminderMinutes(e.target.value)}
            >
              {REMINDER_LEAD_OPTIONS.map((opt) => (
                <option key={opt.label} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="ev-recurrence">Recurrence Settings</label>
            <select
              id="ev-recurrence"
              value={recurrenceType}
              onChange={(e) =>
                setRecurrenceType(e.target.value as EventRecurrenceType)
              }
            >
              {EVENT_RECURRENCE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r === "None" ? "Does not repeat" : r}
                </option>
              ))}
            </select>
          </div>

          {recurrenceType !== "None" && (
            <>
              <div className="at-field">
                <label htmlFor="ev-repeat-interval">Repeat Interval</label>
                <input
                  id="ev-repeat-interval"
                  type="number"
                  min={1}
                  max={365}
                  value={repeatInterval}
                  onChange={(e) => setRepeatInterval(e.target.value)}
                />
              </div>

              {recurrenceType === "Custom" && (
                <div className="at-field">
                  <label htmlFor="ev-repeat-unit">Repeat Unit</label>
                  <select
                    id="ev-repeat-unit"
                    value={repeatUnit}
                    onChange={(e) =>
                      setRepeatUnit(
                        e.target.value as "days" | "weeks" | "months" | "years",
                      )
                    }
                  >
                    <option value="days">Days</option>
                    <option value="weeks">Weeks</option>
                    <option value="months">Months</option>
                    <option value="years">Years</option>
                  </select>
                </div>
              )}

              <div className="at-field">
                <label htmlFor="ev-rec-end">Recurrence End Date (Optional)</label>
                <input
                  id="ev-rec-end"
                  type="date"
                  value={recurrenceEndDate}
                  onChange={(e) => setRecurrenceEndDate(e.target.value)}
                />
              </div>
            </>
          )}
        </div>

        <div className="at-field" style={{ marginTop: 18 }}>
          <label htmlFor="ev-description">Description</label>
          <textarea
            id="ev-description"
            rows={3}
            placeholder="Agenda, objectives, or preparation details..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="at-field" style={{ marginTop: 16 }}>
          <label htmlFor="ev-notes">Notes (Optional)</label>
          <textarea
            id="ev-notes"
            rows={2}
            placeholder="Additional personal notes..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 12,
            marginTop: 22,
          }}
        >
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => navigate(returnTo)}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="dash-button dash-button-primary"
            disabled={saving}
          >
            <Save size={16} />
            {saving
              ? "Saving..."
              : mode === "create"
                ? "Save Event"
                : "Update Event"}
          </button>
        </div>
      </form>

      {projectsModalOpen && (
        <ProjectsManagerModal
          projects={projects}
          onClose={() => setProjectsModalOpen(false)}
          onUpdated={(nextProjects) =>
            setBootstrap((prev) =>
              prev ? { ...prev, projects: nextProjects } : null,
            )
          }
        />
      )}
    </section>
  );
}

