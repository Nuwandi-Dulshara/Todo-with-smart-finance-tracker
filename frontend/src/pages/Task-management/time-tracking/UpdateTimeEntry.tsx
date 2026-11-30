import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Save } from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { formatHoursMinutes } from "../all-tasks/taskApi";
import { isValidIsoDate, parseRecordId } from "../all-tasks/taskValidation";
import {
  computeMinutesBetween,
  isoToLocalHHMM,
  TIME_PATH,
  timeApi,
  type TimeEntryItem,
} from "./timeApi";
import "../all-tasks/AllTasks.css";
import "./TimeTracking.css";

function EditTimeEntryForm({ entry }: { entry: TimeEntryItem }) {
  const navigate = useNavigate();
  const [entryDate, setEntryDate] = useState(entry.entryDate);
  const [startTime, setStartTime] = useState(() =>
    isoToLocalHHMM(entry.startTime)
  );
  const [endTime, setEndTime] = useState(() => isoToLocalHHMM(entry.endTime));
  const [description, setDescription] = useState(entry.description || "");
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

  const durationMinutes = computeMinutesBetween(startTime, endTime);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    if (!entryDate || !isValidIsoDate(entryDate)) {
      setError("Enter a valid date.");
      return;
    }
    if (durationMinutes <= 0) {
      setError("End time must be later than start time.");
      return;
    }

    lock.current = true;
    setSaving(true);
    setError("");
    try {
      await timeApi.updateEntry(entry.id, {
        entryDate,
        startTime,
        endTime,
        description: description.trim(),
      });
      if (mounted.current) {
        navigate(TIME_PATH, {
          replace: true,
          state: { timeNotice: "Time entry updated successfully." },
        });
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setError(
        reason instanceof Error ? reason.message : "Unable to update time entry."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return (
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
          <label>Linked Task</label>
          <div className="tt-duration-preview">
            #{entry.taskId} — <strong>{entry.taskName}</strong> ({entry.category})
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="ute-date">
            Date <span aria-hidden="true">*</span>
          </label>
          <input
            id="ute-date"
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
          <label htmlFor="ute-start">
            Start Time <span aria-hidden="true">*</span>
          </label>
          <input
            id="ute-start"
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
          <label htmlFor="ute-end">
            End Time <span aria-hidden="true">*</span>
          </label>
          <input
            id="ute-end"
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
          <label>Recalculated Duration</label>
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
          <label htmlFor="ute-desc">Description</label>
          <textarea
            id="ute-desc"
            rows={3}
            maxLength={1000}
            disabled={saving}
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
          {saving ? "Saving..." : "Update Time Entry"}
        </button>
      </div>
    </form>
  );
}

export default function UpdateTimeEntry() {
  const { entryId: rawId = "" } = useParams();
  const entryId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [result, setResult] = useState<{
    key: string;
    entry?: TimeEntryItem;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (entryId === null) return;
    const controller = new AbortController();
    timeApi
      .getEntry(entryId, controller.signal)
      .then((entry) => {
        if (!controller.signal.aborted) setResult({ key: rawId, entry });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof DashboardApiError && reason.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setResult({
          key: rawId,
          error:
            reason instanceof Error
              ? reason.message
              : "Unable to load time entry.",
        });
      });
    return () => controller.abort();
  }, [entryId, navigate, rawId]);

  const current =
    entryId === null
      ? { key: rawId, error: "Time entry not found." }
      : result?.key === rawId
        ? result
        : null;

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Update Time Entry</h1>
          <p>Update session date, timestamps, and notes.</p>
        </div>
        <Link className="dash-button dash-button-outline" to={TIME_PATH}>
          <ArrowLeft size={17} />
          Back to Time Tracking
        </Link>
      </div>

      {current?.entry ? (
        <EditTimeEntryForm key={current.entry.id} entry={current.entry} />
      ) : (
        <div className="dash-panel at-load-state">
          {current?.error ? (
            <p role="alert" className="at-error">
              {current.error}
            </p>
          ) : (
            <p role="status">Loading time entry...</p>
          )}
        </div>
      )}
    </section>
  );
}

