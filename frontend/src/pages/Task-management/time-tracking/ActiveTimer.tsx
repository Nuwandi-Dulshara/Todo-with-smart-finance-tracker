import { useEffect, useState } from "react";
import { Pause, Play, Square, Timer } from "lucide-react";
import {
  formatClockHMS,
  formatDisplayDateTime,
  type TaskItem,
} from "../all-tasks/taskApi";
import type { ActiveTimerData } from "./timeApi";

type ActiveTimerProps = {
  timer: ActiveTimerData | null;
  availableTasks: TaskItem[];
  pickerOpen: boolean;
  busy: boolean;
  onOpenPicker: () => void;
  onClosePicker: () => void;
  onStart: (taskId: number, description: string) => Promise<void>;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onStop: () => Promise<void>;
};

export default function ActiveTimer({
  timer,
  availableTasks,
  pickerOpen,
  busy,
  onOpenPicker,
  onClosePicker,
  onStart,
  onPause,
  onResume,
  onStop,
}: ActiveTimerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!timer || timer.status !== "running") return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timer]);

  let liveSeconds = 0;
  if (timer) {
    if (timer.status === "running" && timer.resumedAt) {
      const resumedMs = new Date(timer.resumedAt).getTime();
      const delta = Number.isFinite(resumedMs)
        ? Math.max(0, Math.floor((nowMs - resumedMs) / 1000))
        : 0;
      liveSeconds = timer.accumulatedSeconds + delta;
    } else {
      liveSeconds = timer.accumulatedSeconds;
    }
  }

  return (
    <div className="dash-panel tt-timer-panel">
      {timer ? (
        <div className="tt-active-banner">
          <div className="tt-active-info">
            <div className="tt-timer-status-row">
              <span
                className={`at-badge ${timer.status === "running" ? "at-status-completed" : "at-status-on-hold"}`}
              >
                {timer.status === "running" ? "Running" : "Paused"}
              </span>
              <span className="at-muted">Category: {timer.category}</span>
              <span className="at-muted">
                Started: {formatDisplayDateTime(timer.startedAt)}
              </span>
            </div>
            <h2 className="tt-active-task-title">
              #{timer.taskId} · {timer.taskName}
            </h2>
          </div>

          <div className="tt-active-controls">
            <div className="tt-clock-readout" aria-live="off">
              {formatClockHMS(liveSeconds)}
            </div>
            <div className="at-row-actions">
              {timer.status === "running" ? (
                <button
                  type="button"
                  disabled={busy}
                  className="dash-button dash-button-outline"
                  onClick={() => void onPause()}
                >
                  <Pause size={16} />
                  Pause
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  className="dash-button dash-button-primary"
                  onClick={() => void onResume()}
                >
                  <Play size={16} />
                  Resume
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                className="dash-button dash-button-outline at-danger-btn"
                onClick={() => void onStop()}
              >
                <Square size={16} />
                Stop
              </button>
            </div>
          </div>
        </div>
      ) : pickerOpen ? (
        <div className="tt-start-picker">
          <h3>
            <Timer size={18} /> Start Timer Session
          </h3>
          <div className="tt-picker-grid">
            <div className="at-field">
              <label htmlFor="tt-pick-task">Select Active Task</label>
              <select
                id="tt-pick-task"
                disabled={busy}
                value={selectedTaskId}
                onChange={(e) => setSelectedTaskId(e.target.value)}
              >
                <option value="">Choose a task...</option>
                {availableTasks.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    #{t.id} — {t.title} ({t.category})
                  </option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="tt-pick-desc">Session Note (optional)</label>
              <input
                id="tt-pick-desc"
                type="text"
                maxLength={500}
                disabled={busy}
                placeholder="What are you working on?"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="at-row-actions">
              <button
                type="button"
                disabled={busy}
                className="dash-button dash-button-outline"
                onClick={onClosePicker}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !selectedTaskId}
                className="dash-button dash-button-primary"
                onClick={() => {
                  const id = Number(selectedTaskId);
                  if (id > 0) {
                    void onStart(id, note).then(() => {
                      setSelectedTaskId("");
                      setNote("");
                    });
                  }
                }}
              >
                <Play size={16} />
                Start
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="tt-idle-banner">
          <div>
            <strong>No active timer running</strong>
            <p className="at-muted">
              Select an active task to track work time in real time across pages.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            className="dash-button dash-button-primary"
            onClick={onOpenPicker}
          >
            <Play size={16} />
            Start Timer
          </button>
        </div>
      )}
    </div>
  );
}

