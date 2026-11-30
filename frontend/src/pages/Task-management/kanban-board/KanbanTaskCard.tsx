import { useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import {
  Calendar,
  CheckSquare,
  Copy,
  Eye,
  GripVertical,
  MoreVertical,
  Pencil,
  Trash2,
} from "lucide-react";
import { PriorityBadge } from "../all-tasks/TaskBadges";
import {
  formatDisplayDate,
  TASKS_PATH,
  type TaskItem,
} from "../all-tasks/taskApi";
import { isTaskOverdue, subtaskProgress } from "../all-tasks/taskValidation";

type KanbanTaskCardProps = {
  task: TaskItem;
  disabled?: boolean;
  onDragStart: (event: DragEvent<HTMLElement>, taskId: number) => void;
  onDropBefore: (targetTaskId: number) => void;
  onDuplicate: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
};

export default function KanbanTaskCard({
  task,
  disabled = false,
  onDragStart,
  onDropBefore,
  onDuplicate,
  onDelete,
}: KanbanTaskCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const overdue = isTaskOverdue(task);
  const progress = subtaskProgress(task.subtasks);

  return (
    <article
      className={`kb-card ${overdue ? "kb-card-overdue" : ""} ${dragOver ? "kb-card-drop-target" : ""}`}
      draggable={!disabled}
      onDragStart={(e) => onDragStart(e, task.id)}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        onDropBefore(task.id);
      }}
    >
      <div className="kb-card-top">
        <span className="kb-card-id">
          <GripVertical size={14} aria-hidden="true" />#{task.id}
        </span>
        <div className="kb-card-badges">
          <PriorityBadge priority={task.priority} />
          {overdue && <span className="at-badge at-overdue-badge">Overdue</span>}
          <div className="kb-menu-wrap">
            <button
              type="button"
              className="dash-icon-button kb-menu-btn"
              aria-label={`Actions for ${task.title}`}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <MoreVertical size={16} />
            </button>
            {menuOpen && (
              <div className="kb-menu-dropdown" onMouseLeave={() => setMenuOpen(false)}>
                <Link
                  className="kb-menu-item"
                  to={`${TASKS_PATH}/${task.id}`}
                  onClick={() => setMenuOpen(false)}
                >
                  <Eye size={14} />
                  View
                </Link>
                <Link
                  className="kb-menu-item"
                  to={`${TASKS_PATH}/${task.id}/edit`}
                  onClick={() => setMenuOpen(false)}
                >
                  <Pencil size={14} />
                  Edit
                </Link>
                <button
                  type="button"
                  className="kb-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onDuplicate(task);
                  }}
                >
                  <Copy size={14} />
                  Duplicate
                </button>
                <button
                  type="button"
                  className="kb-menu-item kb-menu-danger"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(task);
                  }}
                >
                  <Trash2 size={14} />
                  Delete
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <Link className="kb-card-title" to={`${TASKS_PATH}/${task.id}`}>
        {task.title}
      </Link>

      <div className="kb-card-category">{task.category}</div>

      <div className="kb-card-dates">
        <span title="Start Date">
          <Calendar size={13} aria-hidden="true" />
          Start: {formatDisplayDate(task.startDate)}
        </span>
        <span className={overdue ? "at-overdue-text" : undefined} title="Due Date">
          Due: {formatDisplayDate(task.dueDate)}
        </span>
      </div>

      {progress.total > 0 && (
        <div className="kb-card-progress">
          <div className="kb-progress-meta">
            <span>
              <CheckSquare size={13} aria-hidden="true" /> Subtasks
            </span>
            <span>
              {progress.completed}/{progress.total} ({progress.percent}%)
            </span>
          </div>
          <div className="at-progress-track">
            <div
              className="at-progress-fill"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      )}
    </article>
  );
}

