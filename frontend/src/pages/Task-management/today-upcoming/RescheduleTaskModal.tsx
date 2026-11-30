import { useState, type FormEvent } from "react";
import { CalendarClock, Save, X } from "lucide-react";
import { isValidIsoDate, localIsoDate } from "../all-tasks/taskValidation";
import type { TaskItem } from "../all-tasks/taskApi";

type RescheduleModalProps = {
  task: TaskItem;
  saving: boolean;
  onClose: () => void;
  onSave: (values: {
    startDate: string | null;
    dueDate: string;
    dueTime: string;
  }) => Promise<void>;
};

export default function RescheduleTaskModal({
  task,
  saving,
  onClose,
  onSave,
}: RescheduleModalProps) {
  const fallback = localIsoDate();
  const [startDate, setStartDate] = useState(
    task.startDate || task.dueDate || fallback
  );
  const [dueDate, setDueDate] = useState(task.dueDate || task.startDate || fallback);
  const [dueTime, setDueTime] = useState(task.dueTime || "");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (startDate && !isValidIsoDate(startDate)) {
      setError("Enter a valid start date.");
      return;
    }
    if (!dueDate || !isValidIsoDate(dueDate)) {
      setError("Due date is required.");
      return;
    }
    if (startDate && dueDate < startDate) {
      setError("Due date cannot be earlier than start date.");
      return;
    }
    if (dueTime && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(dueTime)) {
      setError("Enter a valid due time in HH:MM format.");
      return;
    }
    setError("");
    await onSave({
      startDate: startDate || null,
      dueDate,
      dueTime,
    });
  }

  return (
    <div
      className="tu-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reschedule-modal-title"
    >
      <div className="dash-panel tu-modal-card">
        <div className="tu-modal-header">
          <div>
            <h2 id="reschedule-modal-title">
              <CalendarClock size={19} /> Reschedule Task
            </h2>
            <p className="at-muted">
              #{task.id} — <strong>{task.title}</strong>
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            className="dash-icon-button"
            aria-label="Close reschedule modal"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={(e) => void submit(e)} className="tu-modal-form" noValidate>
          {error && (
            <p className="at-error" role="alert">
              {error}
            </p>
          )}

          <div className="at-field">
            <label htmlFor="resched-start">Start Date</label>
            <input
              id="resched-start"
              type="date"
              disabled={saving}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setError("");
              }}
            />
          </div>

          <div className="at-field">
            <label htmlFor="resched-due">
              Due Date <span aria-hidden="true">*</span>
            </label>
            <input
              id="resched-due"
              type="date"
              required
              min={startDate || undefined}
              disabled={saving}
              value={dueDate}
              onChange={(e) => {
                setDueDate(e.target.value);
                setError("");
              }}
            />
          </div>

          <div className="at-field">
            <label htmlFor="resched-time">
              Due Time <span className="at-optional">(optional)</span>
            </label>
            <input
              id="resched-time"
              type="time"
              disabled={saving}
              value={dueTime}
              onChange={(e) => {
                setDueTime(e.target.value);
                setError("");
              }}
            />
          </div>

          <div className="at-form-actions">
            <button
              type="button"
              disabled={saving}
              className="dash-button dash-button-outline"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="dash-button dash-button-primary"
            >
              <Save size={16} />
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

