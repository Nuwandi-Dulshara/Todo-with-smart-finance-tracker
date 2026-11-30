import { useState, type FormEvent } from "react";
import { CalendarClock, X } from "lucide-react";
import {
  calendarRequest,
  type UnifiedCalendarItem,
} from "../lib/calendarApi";

type RescheduleModalProps = {
  item: Pick<
    UnifiedCalendarItem,
    "id" | "sourceType" | "title" | "startDate" | "startTime" | "allDay"
  >;
  onClose: () => void;
  onRescheduled: (message: string) => void;
};

export default function RescheduleModal({
  item,
  onClose,
  onRescheduled,
}: RescheduleModalProps) {
  const supportsTime =
    item.sourceType === "event" ||
    item.sourceType === "task" ||
    item.sourceType === "reminder" ||
    item.sourceType === "transaction";

  const [targetDate, setTargetDate] = useState(item.startDate.slice(0, 10));
  const [targetTime, setTargetTime] = useState(item.startTime || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!targetDate) {
      setError("Please select a new date.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await calendarRequest("/items/action", {
        method: "POST",
        body: {
          sourceType: item.sourceType,
          recordId: item.id,
          action: "reschedule",
          targetDate,
          ...(supportsTime && targetTime ? { targetTime } : {}),
        },
      });
      onRescheduled(`Rescheduled "${item.title}" to ${targetDate}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to reschedule item.",
      );
      setSaving(false);
    }
  }

  return (
    <div
      className="cal-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reschedule-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form className="cal-modal-card" onSubmit={handleSubmit}>
        <div className="cal-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <CalendarClock size={19} />
            <h2 id="reschedule-modal-title">Reschedule Activity</h2>
          </div>
          <button
            type="button"
            className="at-icon-action"
            onClick={onClose}
            aria-label="Close reschedule dialog"
            disabled={saving}
          >
            <X size={17} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>
          Updating schedule for <strong>{item.title}</strong> (#{item.id}).
        </p>

        {error && (
          <div className="at-alert-error" role="alert" style={{ marginBottom: 0 }}>
            {error}
          </div>
        )}

        <div className="at-form-grid">
          <div className="at-field">
            <label htmlFor="resched-date">New Date *</label>
            <input
              id="resched-date"
              type="date"
              required
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
            />
          </div>
          {supportsTime && (
            <div className="at-field">
              <label htmlFor="resched-time">Time (Optional)</label>
              <input
                id="resched-time"
                type="time"
                value={targetTime}
                onChange={(e) => setTargetTime(e.target.value)}
              />
            </div>
          )}
        </div>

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
            {saving ? "Saving..." : "Save Schedule"}
          </button>
        </div>
      </form>
    </div>
  );
}

