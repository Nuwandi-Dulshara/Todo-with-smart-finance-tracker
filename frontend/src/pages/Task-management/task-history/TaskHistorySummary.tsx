import {
  Activity,
  CalendarCheck2,
  CheckCircle2,
  FilePlus2,
  RefreshCw,
} from "lucide-react";
import type { HistorySummaryData } from "./historyApi";

export default function TaskHistorySummary({
  summary,
}: {
  summary: HistorySummaryData | undefined;
}) {
  return (
    <div className="tm-summary-grid tm-summary-grid-5">
      <div className="dash-panel tm-summary-card">
        <div className="tm-summary-icon tm-icon-violet">
          <Activity size={20} />
        </div>
        <div>
          <span>Total Activities</span>
          <strong>{summary ? summary.totalActivities : "—"}</strong>
        </div>
      </div>

      <div className="dash-panel tm-summary-card">
        <div className="tm-summary-icon tm-icon-cyan">
          <CalendarCheck2 size={20} />
        </div>
        <div>
          <span>Activities Today</span>
          <strong>{summary ? summary.activitiesToday : "—"}</strong>
        </div>
      </div>

      <div className="dash-panel tm-summary-card">
        <div className="tm-summary-icon tm-icon-amber">
          <FilePlus2 size={20} />
        </div>
        <div>
          <span>Tasks Created</span>
          <strong>{summary ? summary.tasksCreated : "—"}</strong>
        </div>
      </div>

      <div className="dash-panel tm-summary-card">
        <div className="tm-summary-icon tm-icon-emerald">
          <CheckCircle2 size={20} />
        </div>
        <div>
          <span>Tasks Completed</span>
          <strong>{summary ? summary.tasksCompleted : "—"}</strong>
        </div>
      </div>

      <div className="dash-panel tm-summary-card">
        <div className="tm-summary-icon tm-icon-rose">
          <RefreshCw size={20} />
        </div>
        <div>
          <span>Tasks Updated</span>
          <strong>{summary ? summary.tasksUpdated : "—"}</strong>
        </div>
      </div>
    </div>
  );
}

