import {
  Award,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
} from "lucide-react";
import type { AchievedSummaryData } from "../all-tasks/taskApi";

export default function AchievedTaskSummary({
  summary,
}: {
  summary: AchievedSummaryData | undefined;
}) {
  return (
    <div className="tm-summary-grid">
      <div className="dash-panel tm-summary-card">
        <div className="tm-summary-icon tm-icon-violet">
          <Award size={20} />
        </div>
        <div>
          <span>Total Achieved Tasks</span>
          <strong>{summary ? summary.totalAchieved : "—"}</strong>
        </div>
      </div>

      <div className="dash-panel tm-summary-card">
        <div className="tm-summary-icon tm-icon-emerald">
          <CheckCircle2 size={20} />
        </div>
        <div>
          <span>Completed Today</span>
          <strong>{summary ? summary.completedToday : "—"}</strong>
        </div>
      </div>

      <div className="dash-panel tm-summary-card">
        <div className="tm-summary-icon tm-icon-cyan">
          <CalendarCheck2 size={20} />
        </div>
        <div>
          <span>Completed This Week</span>
          <strong>{summary ? summary.completedThisWeek : "—"}</strong>
        </div>
      </div>

      <div className="dash-panel tm-summary-card">
        <div className="tm-summary-icon tm-icon-amber">
          <CalendarDays size={20} />
        </div>
        <div>
          <span>Completed This Month</span>
          <strong>{summary ? summary.completedThisMonth : "—"}</strong>
        </div>
      </div>
    </div>
  );
}

