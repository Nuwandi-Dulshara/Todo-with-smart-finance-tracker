import type { TaskPriority, TaskStatus } from "./taskValidation";

const prioritySlug: Record<TaskPriority, string> = {
  Low: "low",
  Medium: "medium",
  High: "high",
  Urgent: "urgent",
};

const statusSlug: Record<TaskStatus, string> = {
  "To Do": "todo",
  "In Progress": "in-progress",
  "On Hold": "on-hold",
  Completed: "completed",
  Cancelled: "cancelled",
};

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return (
    <span className={`at-badge at-priority-${prioritySlug[priority]}`}>
      {priority}
    </span>
  );
}

export function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <span className={`at-badge at-status-${statusSlug[status]}`}>
      {status}
    </span>
  );
}

