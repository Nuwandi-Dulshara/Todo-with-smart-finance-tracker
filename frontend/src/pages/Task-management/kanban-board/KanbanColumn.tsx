import { useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { StatusBadge } from "../all-tasks/TaskBadges";
import {
  TASKS_PATH,
  type KanbanColumnStatus,
  type TaskItem,
} from "../all-tasks/taskApi";
import KanbanTaskCard from "./KanbanTaskCard";

type KanbanColumnProps = {
  status: KanbanColumnStatus;
  tasks: TaskItem[];
  disabled?: boolean;
  onDragStart: (event: DragEvent<HTMLElement>, taskId: number) => void;
  onDropAtEnd: (status: KanbanColumnStatus) => void;
  onDropBeforeCard: (status: KanbanColumnStatus, targetTaskId: number) => void;
  onDuplicate: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
};

export default function KanbanColumn({
  status,
  tasks,
  disabled = false,
  onDragStart,
  onDropAtEnd,
  onDropBeforeCard,
  onDuplicate,
  onDelete,
}: KanbanColumnProps) {
  const [columnOver, setColumnOver] = useState(false);

  return (
    <section
      className={`kb-column dash-panel ${columnOver ? "kb-column-over" : ""}`}
      aria-label={`${status} column`}
      onDragOver={(e) => {
        e.preventDefault();
        if (!columnOver) setColumnOver(true);
      }}
      onDragLeave={() => setColumnOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setColumnOver(false);
        onDropAtEnd(status);
      }}
    >
      <header className="kb-column-header">
        <div className="kb-column-title">
          <StatusBadge status={status} />
          <span className="kb-count-pill">{tasks.length}</span>
        </div>
        <Link
          className="dash-button dash-button-outline kb-col-add-btn"
          to={`${TASKS_PATH}/create`}
          state={{ defaultStatus: status }}
          title={`Add task to ${status}`}
        >
          <Plus size={15} />
          Add Task
        </Link>
      </header>

      <div className="kb-column-body">
        {tasks.length === 0 ? (
          <div className="kb-empty-col">
            <p>No tasks in {status}.</p>
          </div>
        ) : (
          tasks.map((task) => (
            <KanbanTaskCard
              key={task.id}
              task={task}
              disabled={disabled}
              onDragStart={onDragStart}
              onDropBefore={(targetId) => onDropBeforeCard(status, targetId)}
              onDuplicate={onDuplicate}
              onDelete={onDelete}
            />
          ))
        )}
      </div>
    </section>
  );
}

