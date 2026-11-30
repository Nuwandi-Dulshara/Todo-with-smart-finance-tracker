import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Save } from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  formatHoursMinutes,
  taskApi,
  userTimezone,
  type TaskItem,
} from "../all-tasks/taskApi";
import {
  isValidIsoDate,
  localIsoDate,
  parseRecordId,
} from "../all-tasks/taskValidation";
import { computeMinutesBetween, TIME_PATH, timeApi } from "./timeApi";
import "../all-tasks/AllTasks.css";
import "./TimeTracking.css";

export default function CreateTimeEntry() {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [taskId, setTaskId] = useState("");
  const [entryDate, setEntryDate] = useState(() => localIsoDate());
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const lock = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const q = new URLSearchParams({
      bucket: "active",
      page: "1",
      page_size: "200",
      tz: userTimezone(),
    });
    taskApi
      .list(q.toString(), controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setTasks(res.items);
        if (res.items.length > 0) {
          setTaskId((cur) => cur || String(res.items[0].id));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const durationMinutes = computeMinutesBetween(startTime, endTime);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    if (parseRecordId(taskId) === null) {
      setError("Please select a task.");
      return;
    }
    if (!entryDate || !isValidIsoDate(entryDate)) {
      setError("Please enter a valid date.");
      return;
    }
    if (durationMinutes <= 0) {
      setError("End time must be after start time.");
      return;
    }

    lock.current = true;
    setSaving(true);
    setError("");
    try {
      await timeApi.createEntry({
        taskId: Number(taskId),
        entryDate,
        startTime,
        endTime,
        description: description.trim(),
      });
      if (mounted.current) {
        navigate(TIME_PATH, {
          replace: true,
          state: { timeNotice: "Time entry saved successfully." },
        });
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setError(
        reason instanceof Error ? reason.message : "Unable to save time entry."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Add Time Entry</h1>
          <p>Record a manual time session with automatic duration and overlap checks.</p>
        </div>
        <Link className="dash-button dash-button-outline" to={TIME_PATH}>
          <ArrowLeft size={17} />
          Back to Time Tracking
        </Link>
      </div>

      <form
        className="at-form dash-panel"
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        aria-busy={saving}
      >
        {error && (
          <div className="at-alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="at-form-grid">
          <div className="at-field at-field-full">
            <label htmlFor="te-task">
              Select Task <span aria-hidden="true">*</span>
            </label>
            <select
              id="te-task"
              required
              disabled={saving}
              value={taskId}
              onChange={(e) => {
                setTaskId(e.target.value);
                setError("");
              }}
            >
              <option value="">Choose a task...</option>
              {tasks.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  #{t.id} — {t.title} ({t.category})
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="te-date">
              Date <span aria-hidden="true">*</span>
            </label>
            <input
              id="te-date"
              type="date"
              required
              disabled={saving}
              value={entryDate}
              onChange={(e) => {
                setEntryDate(e.target.value);
                setError("");
              }}
            />
          </div>

          <div className="at-field">
            <label htmlFor="te-start">
              Start Time <span aria-hidden="true">*</span>
            </label>
            <input
              id="te-start"
              type="time"
              required
              disabled={saving}
              value={startTime}
              onChange={(e) => {
                setStartTime(e.target.value);
                setError("");
              }}
            />
          </div>

          <div className="at-field">
            <label htmlFor="te-end">
              End Time <span aria-hidden="true">*</span>
            </label>
            <input
              id="te-end"
              type="time"
              required
              disabled={saving}
              value={endTime}
              onChange={(e) => {
                setEndTime(e.target.value);
                setError("");
              }}
            />
          </div>

          <div className="at-field at-field-full">
            <label>Duration (Automatically Calculated)</label>
            <div className="tt-duration-preview">
              {durationMinutes > 0 ? (
                <strong>{formatHoursMinutes(durationMinutes * 60)}</strong>
              ) : (
                <span className="at-error">
                  End time must be later than start time
                </span>
              )}
            </div>
          </div>

          <div className="at-field at-field-full">
            <label htmlFor="te-desc">
              Description <span className="at-optional">(optional)</span>
            </label>
            <textarea
              id="te-desc"
              rows={3}
              maxLength={1000}
              disabled={saving}
              placeholder="Describe work completed during this session..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <div className="at-form-actions">
          <button
            type="button"
            disabled={saving}
            className="dash-button dash-button-outline"
            onClick={() => navigate(TIME_PATH)}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="dash-button dash-button-primary"
          >
            <Save size={17} />
            {saving ? "Saving..." : "Save Time Entry"}
          </button>
        </div>
      </form>
    </section>
  );
}

