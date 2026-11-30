import { useState, type FormEvent } from "react";
import { AlarmClock, X } from "lucide-react";
import {
  SNOOZE_OPTIONS,
  addDaysIso,
  calendarRequest,
  todayIso,
  type ScheduleReminderItem,
  type SnoozePreset,
} from "../lib/calendarApi";

type SnoozeReminderModalProps = {
  reminder: Pick<ScheduleReminderItem, "id" | "name" | "scheduledTime">;
  onClose: () => void;
  onSnoozed: (updated: ScheduleReminderItem, message: string) => void;
};

export default function SnoozeReminderModal({
  reminder,
  onClose,
  onSnoozed,
}: SnoozeReminderModalProps) {
  const [preset, setPreset] = useState<SnoozePreset>("15_minutes");
  const [customDate, setCustomDate] = useState(() => addDaysIso(todayIso(), 1));
  const [customTime, setCustomTime] = useState(
    reminder.scheduledTime || "09:00",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (preset === "custom" && !customDate) {
      setError("Please select a custom snooze date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await calendarRequest<ScheduleReminderItem>(
        `/reminders/${reminder.id}/snooze`,
        {
          method: "POST",
          body: {
            preset,
            ...(preset === "custom"
              ? { customDate, customTime: customTime || "09:00" }
              : {}),
          },
        },
      );
      const label =
        SNOOZE_OPTIONS.find((s) => s.preset === preset)?.label || preset;
      onSnoozed(updated, `Snoozed "${reminder.name}" (${label}).`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to snooze reminder.",
      );
      setSaving(false);
    }
  }

  return (
    <div
      className="cal-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="snooze-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form className="cal-modal-card" onSubmit={handleSubmit}>
        <div className="cal-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AlarmClock size={19} />
            <h2 id="snooze-modal-title">Snooze Reminder</h2>
          </div>
          <button
            type="button"
            className="at-icon-action"
            onClick={onClose}
            aria-label="Close snooze dialog"
            disabled={saving}
          >
            <X size={17} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>
          Choose how long to snooze <strong>{reminder.name}</strong> (#
          {reminder.id}).
        </p>

        {error && (
          <div className="at-alert-error" role="alert" style={{ marginBottom: 0 }}>
            {error}
          </div>
        )}

        <div className="cal-snooze-grid">
          {SNOOZE_OPTIONS.map((opt) => (
            <button
              key={opt.preset}
              type="button"
              className={`cal-snooze-chip ${preset === opt.preset ? "active" : ""}`}
              onClick={() => setPreset(opt.preset)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {preset === "custom" && (
          <div className="at-form-grid">
            <div className="at-field">
              <label htmlFor="snooze-custom-date">Snooze Until Date *</label>
              <input
                id="snooze-custom-date"
                type="date"
                required
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
              />
            </div>
            <div className="at-field">
              <label htmlFor="snooze-custom-time">Snooze Until Time</label>
              <input
                id="snooze-custom-time"
                type="time"
                value={customTime}
                onChange={(e) => setCustomTime(e.target.value)}
              />
            </div>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="dash-button dash-button-primary"
            disabled={saving}
          >
            {saving ? "Snoozing..." : "Apply Snooze"}
          </button>
        </div>
      </form>
    </div>
  );
}

