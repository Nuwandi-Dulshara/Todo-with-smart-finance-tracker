import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, FolderKanban, Save } from "lucide-react";
import { DashboardApiError } from "../lib/dashboardApi";
import {
  CALENDAR_PRIORITIES,
  NOTIFICATION_METHODS,
  REMINDER_FREQUENCIES,
  REMINDER_TYPES,
  calendarRequest,
  todayIso,
  type CalendarBootstrap,
  type CalendarPriority,
  type NotificationMethod,
  type ReminderFrequency,
  type ReminderType,
  type ScheduleReminderItem,
} from "../lib/calendarApi";
import ProjectsManagerModal from "./ProjectsManagerModal";

type ReminderFormProps = {
  mode: "create" | "edit";
  initialReminder?: ScheduleReminderItem;
  returnTo?: string;
  linkedProjectId?: number;
  linkedTaskId?: number;
};

type LinkedType = "task" | "project" | "bill" | "transaction" | "budget" | "";

function defaultLinkedTypeForReminderType(rType: ReminderType): LinkedType {
  if (rType === "Task Reminder") return "task";
  if (rType === "Project Reminder") return "project";
  if (rType === "Bill Reminder") return "bill";
  if (rType === "Transaction Reminder") return "transaction";
  if (rType === "Budget Reminder") return "budget";
  return "";
}

export default function ReminderForm({
  mode,
  initialReminder,
  linkedProjectId,
  linkedTaskId,
  returnTo = "/calendar/reminders-and-schedules",
}: ReminderFormProps) {
  const navigate = useNavigate();

  const [name, setName] = useState(initialReminder?.name || "");
  const [reminderType, setReminderType] = useState<ReminderType>(
    initialReminder?.reminderType || (linkedProjectId ? "Project Reminder" : linkedTaskId ? "Task Reminder" : "Personal Reminder"),
  );
  const [description, setDescription] = useState(
    initialReminder?.description || "",
  );
  const [scheduledDate, setScheduledDate] = useState(
    initialReminder?.scheduledDate || todayIso(),
  );
  const [scheduledTime, setScheduledTime] = useState(
    initialReminder?.scheduledTime || "09:00",
  );
  const [priority, setPriority] = useState<CalendarPriority>(
    initialReminder?.priority || "Medium",
  );
  const [linkedRecordType, setLinkedRecordType] = useState<LinkedType>(
    (initialReminder?.linkedRecordType === "event"
      ? ""
      : initialReminder?.linkedRecordType) || (linkedProjectId ? "project" : linkedTaskId ? "task" : ""),
  );
  const [linkedRecordId, setLinkedRecordId] = useState(
    initialReminder?.linkedRecordId &&
      initialReminder?.linkedRecordType !== "event"
      ? String(initialReminder.linkedRecordId)
      : String(linkedProjectId ?? linkedTaskId ?? ""),
  );
  const [frequency, setFrequency] = useState<ReminderFrequency>(
    initialReminder?.frequency || "Once",
  );
  const [repeatInterval, setRepeatInterval] = useState(
    String(initialReminder?.repeatInterval || 1),
  );
  const [repeatUnit, setRepeatUnit] = useState<
    "days" | "weeks" | "months" | "years"
  >(initialReminder?.repeatUnit || "days");
  const [endDate, setEndDate] = useState(initialReminder?.endDate || "");
  const [notificationMethod, setNotificationMethod] =
    useState<NotificationMethod>(
      initialReminder?.notificationMethod || "In-App",
    );
  const [status, setStatus] = useState(initialReminder?.status || "Active");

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

  function handleTypeChange(next: ReminderType) {
    setReminderType(next);
    const suggested = defaultLinkedTypeForReminderType(next);
    if (suggested && suggested !== linkedRecordType) {
      setLinkedRecordType(suggested);
      setLinkedRecordId("");
    }
  }

  function validate(): string | null {
    if (!name.trim()) return "Reminder Name is required.";
    if (!scheduledDate) return "Reminder Date is required.";
    if (!scheduledTime) return "Reminder Time is required.";
    const iv = Number(repeatInterval);
    if (!Number.isInteger(iv) || iv < 1) {
      return "Repeat Interval must be at least 1.";
    }
    if (frequency !== "Once" && endDate && endDate < scheduledDate) {
      return "End Date cannot be earlier than Reminder Date.";
    }
    return null;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const validationErr = validate();
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setSaving(true);
    setError("");
    const tz =
      Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

    try {
      const hasLink = Boolean(linkedRecordType && linkedRecordId);
      if (mode === "create") {
        await calendarRequest<ScheduleReminderItem>("/reminders", {
          method: "POST",
          body: {
            name: name.trim(),
            reminderType,
            description: description.trim(),
            scheduledDate,
            scheduledTime,
            priority,
            linkedRecordType: hasLink ? linkedRecordType : null,
            linkedRecordId: hasLink ? Number(linkedRecordId) : null,
            frequency,
            repeatInterval: Math.max(1, Number(repeatInterval) || 1),
            repeatUnit,
            endDate: frequency !== "Once" && endDate ? endDate : null,
            notificationMethod,
            status:
              status === "Paused" || status === "Completed" ? status : "Active",
            timezone: tz,
          },
        });
        navigate(returnTo, {
          state: { notice: `Reminder "${name.trim()}" created.` },
        });
      } else if (initialReminder) {
        await calendarRequest<ScheduleReminderItem>(
          `/reminders/${initialReminder.id}`,
          {
            method: "PATCH",
            body: {
              name: name.trim(),
              reminderType,
              description: description.trim(),
              scheduledDate,
              scheduledTime,
              priority,
              linkedRecordType: hasLink ? linkedRecordType : null,
              linkedRecordId: hasLink ? Number(linkedRecordId) : null,
              clearLinkedRecord: !hasLink,
              frequency,
              repeatInterval: Math.max(1, Number(repeatInterval) || 1),
              repeatUnit,
              endDate: frequency !== "Once" && endDate ? endDate : null,
              clearEndDate: frequency === "Once" || !endDate,
              notificationMethod,
              status,
              timezone: tz,
            },
          },
        );
        navigate(returnTo, {
          state: {
            notice: `Reminder "${name.trim()}" updated and next trigger recalculated.`,
          },
        });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save reminder.",
      );
      setSaving(false);
    }
  }

  const recordOptions = (() => {
    if (!bootstrap) return [];
    if (linkedRecordType === "task") {
      return bootstrap.tasks.map((t) => ({
        id: t.id,
        label: `#${t.id} — ${t.title} (${t.status})`,
      }));
    }
    if (linkedRecordType === "project") {
      return bootstrap.projects.map((p) => ({
        id: p.id,
        label: `#${p.id} — ${p.name}`,
      }));
    }
    if (linkedRecordType === "bill") {
      return bootstrap.bills.map((b) => ({
        id: b.id,
        label: `#${b.id} — ${b.name} (Due ${b.dueDate})`,
      }));
    }
    if (linkedRecordType === "transaction") {
      return bootstrap.transactions.map((tx) => ({
        id: tx.id,
        label: `#${tx.id} — ${tx.title} (${tx.type})`,
      }));
    }
    if (linkedRecordType === "budget") {
      return bootstrap.budgets.map((bg) => ({
        id: bg.id,
        label: `#${bg.id} — ${bg.name} (${bg.status})`,
      }));
    }
    return [];
  })();

  return (
    <section className="cal-page all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>{mode === "create" ? "Add Reminder" : "Update Reminder"}</h1>
          <p>
            {mode === "create"
              ? "Configure scheduled notifications, repeat intervals, and linked workspace records."
              : `Editing reminder #${initialReminder?.id} — updating schedule fields automatically recalculates the next notification trigger.`}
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
            <label htmlFor="rem-name">Reminder Name *</label>
            <input
              id="rem-name"
              type="text"
              required
              placeholder="e.g. Pay Electricity Bill / Submit Sprint Report"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="at-field">
            <label htmlFor="rem-type">Reminder Type</label>
            <select
              id="rem-type"
              value={reminderType}
              onChange={(e) => handleTypeChange(e.target.value as ReminderType)}
            >
              {REMINDER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="rem-date">Reminder Date *</label>
            <input
              id="rem-date"
              type="date"
              required
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
            />
          </div>

          <div className="at-field">
            <label htmlFor="rem-time">Reminder Time *</label>
            <input
              id="rem-time"
              type="time"
              required
              value={scheduledTime}
              onChange={(e) => setScheduledTime(e.target.value)}
            />
          </div>

          <div className="at-field">
            <label htmlFor="rem-priority">Priority</label>
            <select
              id="rem-priority"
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
            <label htmlFor="rem-status">Status</label>
            <select
              id="rem-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
            >
              <option value="Active">Active</option>
              <option value="Paused">Paused</option>
              <option value="Completed">Completed</option>
              {mode === "edit" && <option value="Snoozed">Snoozed</option>}
              {mode === "edit" && <option value="Missed">Missed</option>}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="rem-link-type">Linked Record Type (Optional)</label>
            <select
              id="rem-link-type"
              value={linkedRecordType}
              onChange={(e) => {
                setLinkedRecordType(e.target.value as LinkedType);
                setLinkedRecordId("");
              }}
            >
              <option value="">None</option>
              <option value="task">Task</option>
              <option value="project">Project</option>
              <option value="bill">Bill</option>
              <option value="transaction">Transaction</option>
              <option value="budget">Budget</option>
            </select>
          </div>

          {linkedRecordType && (
            <div className="at-field">
              <label htmlFor="rem-link-id">Linked Record</label>
              <select
                id="rem-link-id"
                value={linkedRecordId}
                onChange={(e) => setLinkedRecordId(e.target.value)}
              >
                <option value="">Select {linkedRecordType}...</option>
                {recordOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="at-field">
            <label htmlFor="rem-freq">Repeat Frequency</label>
            <select
              id="rem-freq"
              value={frequency}
              onChange={(e) =>
                setFrequency(e.target.value as ReminderFrequency)
              }
            >
              {REMINDER_FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="rem-interval">Repeat Interval</label>
            <input
              id="rem-interval"
              type="number"
              min={1}
              max={365}
              disabled={frequency === "Once"}
              value={repeatInterval}
              onChange={(e) => setRepeatInterval(e.target.value)}
            />
          </div>

          {frequency === "Custom" && (
            <div className="at-field">
              <label htmlFor="rem-unit">Repeat Unit</label>
              <select
                id="rem-unit"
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

          {frequency !== "Once" && (
            <div className="at-field">
              <label htmlFor="rem-end-date">End Date (Optional)</label>
              <input
                id="rem-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          )}

          <div className="at-field">
            <label htmlFor="rem-method">Notification Method</label>
            <select
              id="rem-method"
              value={notificationMethod}
              onChange={(e) =>
                setNotificationMethod(e.target.value as NotificationMethod)
              }
            >
              {NOTIFICATION_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="at-field" style={{ marginTop: 18 }}>
          <label htmlFor="rem-desc">Description</label>
          <textarea
            id="rem-desc"
            rows={3}
            placeholder="Instructions or notes to include in the reminder notification..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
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
                ? "Save Reminder"
                : "Update Reminder"}
          </button>
        </div>
      </form>

      {projectsModalOpen && (
        <ProjectsManagerModal
          projects={bootstrap?.projects || []}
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

