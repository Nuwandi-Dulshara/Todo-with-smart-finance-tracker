import { Link } from "react-router-dom";
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  ListChecks,
  PlusCircle,
  RefreshCw,
  Repeat,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  formatDisplayDate,
  formatDisplayDateTime,
  type TaskHistoryItem,
} from "../all-tasks/taskApi";
import { HISTORY_PATH } from "./historyApi";
import "./TaskHistory.css";

function iconForActivity(activityType: string) {
  if (activityType.includes("Created")) return <PlusCircle size={15} />;
  if (activityType.includes("Duplicated")) return <Copy size={15} />;
  if (activityType.includes("Completed")) return <CheckCircle2 size={15} />;
  if (activityType.includes("Reopened") || activityType.includes("Restored")) {
    return <RotateCcw size={15} />;
  }
  if (activityType.includes("Archived")) return <Archive size={15} />;
  if (activityType.includes("Deleted")) return <Trash2 size={15} />;
  if (activityType.includes("Rescheduled")) return <CalendarClock size={15} />;
  if (activityType.includes("Subtask")) return <ListChecks size={15} />;
  if (activityType.includes("Note")) return <FileText size={15} />;
  if (activityType.includes("Recurring")) return <Repeat size={15} />;
  if (activityType.includes("Timer") || activityType.includes("Time Entry")) {
    return <Clock size={15} />;
  }
  return <RefreshCw size={15} />;
}

export default function TaskActivityTimeline({
  activities,
}: {
  activities: TaskHistoryItem[];
}) {
  // Display chronological grouped by date (most recent date group first, chronological inside or newest first)
  const ordered = [...activities].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  const groups = new Map<string, TaskHistoryItem[]>();
  for (const item of ordered) {
    const dayKey = item.createdAt ? item.createdAt.slice(0, 10) : "Unknown";
    const list = groups.get(dayKey) ?? [];
    list.push(item);
    groups.set(dayKey, list);
  }

  return (
    <div className="dash-panel at-detail-card th-timeline-panel">
      <div className="at-sub-header">
        <h3>Task Activity Timeline</h3>
        <span className="at-muted">
          {activities.length}{" "}
          {activities.length === 1 ? "activity" : "activities"}
        </span>
      </div>

      {activities.length === 0 ? (
        <p className="at-muted">No activity recorded for this task yet.</p>
      ) : (
        <div className="th-timeline-groups">
          {Array.from(groups.entries()).map(([dayKey, items]) => (
            <div key={dayKey} className="th-day-group">
              <div className="th-day-heading">
                {dayKey === "Unknown" ? dayKey : formatDisplayDate(dayKey)}
              </div>
              <ol className="th-timeline-list">
                {items.map((act) => (
                  <li key={act.id} className="th-timeline-item">
                    <span className="th-timeline-dot" aria-hidden="true">
                      {iconForActivity(act.activityType)}
                    </span>
                    <div className="th-timeline-content">
                      <div className="th-timeline-top">
                        <strong>{act.activityType}</strong>
                        <Link
                          className="th-detail-link"
                          to={`${HISTORY_PATH}/${act.id}`}
                        >
                          #{act.id}
                        </Link>
                      </div>
                      <p>{act.summary}</p>
                      {(act.previousValue || act.newValue) && (
                        <div className="th-diff-inline">
                          {act.previousValue && (
                            <span className="th-prev-pill">
                              {act.previousValue}
                            </span>
                          )}
                          {act.previousValue && act.newValue && <span>→</span>}
                          {act.newValue && (
                            <span className="th-new-pill">{act.newValue}</span>
                          )}
                        </div>
                      )}
                      <small className="at-muted">
                        By {act.performedBy} ·{" "}
                        {formatDisplayDateTime(act.createdAt)}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

