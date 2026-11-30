import { useState } from "react";
import { Link } from "react-router-dom";
import {
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  Trash2,
} from "lucide-react";
import { PriorityBadge, StatusBadge } from "../all-tasks/TaskBadges";
import {
  formatDisplayDate,
  formatTime12h,
  TASKS_PATH,
  type TaskItem,
} from "../all-tasks/taskApi";

type ScheduledTaskTableProps = {
  title: string;
  emptyMessage: string;
  tasks: TaskItem[];
  highlightOverdue?: boolean;
  busyId: number | null;
  onComplete: (task: TaskItem) => void;
  onReschedule: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
};

export default function ScheduledTaskTable({
  title,
  emptyMessage,
  tasks,
  highlightOverdue = false,
  busyId,
  onComplete,
  onReschedule,
  onDelete,
}: ScheduledTaskTableProps) {
  const [page, setPage] = useState(1);
  const pageSize = 5;
  const totalPages = Math.max(1, Math.ceil(tasks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visible = tasks.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <section
      className={`dash-panel at-table-panel tu-section ${highlightOverdue && tasks.length > 0 ? "tu-section-overdue" : ""}`}
    >
      <div className="tu-section-header">
        <div className="tu-section-title">
          <h2>{title}</h2>
          <span className="kb-count-pill">{tasks.length}</span>
        </div>
      </div>

      <div className="at-table-scroll">
        <table className="at-table">
          <caption className="at-sr-only">{title}</caption>
          <thead>
            <tr>
              <th scope="col">ID</th>
              <th scope="col">Task Name</th>
              <th scope="col">Category</th>
              <th scope="col">Priority</th>
              <th scope="col">Status</th>
              <th scope="col">Start Date</th>
              <th scope="col">Due Date</th>
              <th scope="col">Due Time</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((task) => (
              <tr
                key={task.id}
                className={highlightOverdue ? "at-row-overdue" : undefined}
              >
                <td className="at-id-cell">{task.id}</td>
                <th scope="row" className="at-title-cell">
                  <div className="at-title-wrap">
                    <Link className="at-task-link" to={`${TASKS_PATH}/${task.id}`}>
                      {task.title}
                    </Link>
                    {highlightOverdue && (
                      <span className="at-badge at-overdue-badge">Overdue</span>
                    )}
                  </div>
                </th>
                <td>{task.category}</td>
                <td>
                  <PriorityBadge priority={task.priority} />
                </td>
                <td>
                  <StatusBadge status={task.status} />
                </td>
                <td className="at-date-cell">
                  {formatDisplayDate(task.startDate)}
                </td>
                <td
                  className={`at-date-cell ${highlightOverdue ? "at-overdue-text" : ""}`}
                >
                  {formatDisplayDate(task.dueDate)}
                </td>
                <td className="at-date-cell">
                  {task.dueTime ? formatTime12h(task.dueTime) : "—"}
                </td>
                <td>
                  <div className="at-row-actions">
                    <Link
                      className="dash-button dash-button-outline at-icon-action"
                      to={`${TASKS_PATH}/${task.id}`}
                      title="View task"
                      aria-label={`View ${task.title}`}
                    >
                      <Eye size={16} />
                    </Link>
                    <Link
                      className="dash-button dash-button-outline at-icon-action"
                      to={`${TASKS_PATH}/${task.id}/edit`}
                      title="Edit task"
                      aria-label={`Edit ${task.title}`}
                    >
                      <Pencil size={16} />
                    </Link>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      className="dash-button dash-button-outline at-icon-action"
                      title="Mark as Completed"
                      aria-label={`Mark ${task.title} as Completed`}
                      onClick={() => onComplete(task)}
                    >
                      <CheckCircle2 size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      className="dash-button dash-button-outline at-icon-action"
                      title="Reschedule task"
                      aria-label={`Reschedule ${task.title}`}
                      onClick={() => onReschedule(task)}
                    >
                      <CalendarClock size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      className="dash-button dash-button-outline at-icon-action at-danger-btn"
                      title="Delete task"
                      aria-label={`Delete ${task.title}`}
                      onClick={() => onDelete(task)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}

            {tasks.length === 0 && (
              <tr>
                <td colSpan={9}>
                  <div className="tu-empty-row">{emptyMessage}</div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {tasks.length > pageSize && (
        <div className="at-pagination">
          <span>
            {tasks.length} tasks · Page {safePage} of {totalPages}
          </span>
          <div className="at-page-buttons">
            <button
              type="button"
              className="dash-button dash-button-outline"
              disabled={safePage <= 1}
              aria-label={`Previous ${title} page`}
              onClick={() => setPage(safePage - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="dash-button dash-button-outline"
              disabled={safePage >= totalPages}
              aria-label={`Next ${title} page`}
              onClick={() => setPage(safePage + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

