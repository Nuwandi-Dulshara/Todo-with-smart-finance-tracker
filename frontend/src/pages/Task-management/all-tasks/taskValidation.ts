export type TaskPriority = "Low" | "Medium" | "High" | "Urgent";
export type TaskStatus = "To Do" | "In Progress" | "On Hold" | "Completed" | "Cancelled";
export type TaskBucket = "active" | "archived" | "deleted";

export type SubtaskDraft = {
  key: string;
  id?: number;
  title: string;
  completed: boolean;
};

export type NoteDraft = {
  key: string;
  id?: number;
  content: string;
};

export type TaskFormValues = {
  title: string;
  description: string;
  categoryId: string;
  priority: TaskPriority;
  status: TaskStatus;
  startDate: string;
  dueDate: string;
  dueTime: string;
  subtasks: SubtaskDraft[];
  notes: NoteDraft[];
};

export type TaskFormErrors = Partial<Record<keyof TaskFormValues, string>>;

export const TASK_PRIORITIES: TaskPriority[] = ["Low", "Medium", "High", "Urgent"];
export const TASK_STATUSES: TaskStatus[] = [
  "To Do",
  "In Progress",
  "On Hold",
  "Completed",
  "Cancelled",
];

const MAX_RECORD_ID = 2_147_483_647;

export function parseRecordId(value: string): number | null {
  if (!/^[1-9]\d{0,9}$/.test(value)) return null;
  const id = Number(value);
  return id <= MAX_RECORD_ID ? id : null;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function localIsoDate(date = new Date()): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function validateTaskForm(values: TaskFormValues): TaskFormErrors {
  const errors: TaskFormErrors = {};
  const title = values.title.trim();
  if (!title) errors.title = "Task name is required.";
  else if (Array.from(title).length > 120) errors.title = "Use 120 characters or fewer.";

  if (Array.from(values.description.trim()).length > 10_000) {
    errors.description = "Use 10,000 characters or fewer.";
  }

  if (!values.categoryId || parseRecordId(values.categoryId) === null) {
    errors.categoryId = "Please select a category.";
  }

  if (!TASK_PRIORITIES.includes(values.priority)) {
    errors.priority = "Select a valid priority.";
  }

  if (!TASK_STATUSES.includes(values.status)) {
    errors.status = "Select a valid status.";
  }

  if (!values.startDate) {
    errors.startDate = "Start date is required.";
  } else if (!isValidIsoDate(values.startDate)) {
    errors.startDate = "Enter a valid start date.";
  }

  if (!values.dueDate) {
    errors.dueDate = "Due date is required.";
  } else if (!isValidIsoDate(values.dueDate)) {
    errors.dueDate = "Enter a valid due date.";
  } else if (
    values.startDate &&
    isValidIsoDate(values.startDate) &&
    values.dueDate < values.startDate
  ) {
    errors.dueDate = "Due date cannot be earlier than start date.";
  }

  if (values.dueTime && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(values.dueTime)) {
    errors.dueTime = "Enter a valid time in HH:MM format.";
  }

  if (values.subtasks.length > 200) {
    errors.subtasks = "You can add up to 200 subtasks.";
  } else if (values.subtasks.some((sub) => !sub.title.trim())) {
    errors.subtasks = "Every subtask must have a title, or remove blank subtasks.";
  } else if (values.subtasks.some((sub) => Array.from(sub.title.trim()).length > 255)) {
    errors.subtasks = "Subtask titles must be 255 characters or fewer.";
  }

  if (values.notes.length > 200) {
    errors.notes = "You can add up to 200 notes.";
  } else if (values.notes.some((note) => !note.content.trim())) {
    errors.notes = "Every note must contain text, or remove blank notes.";
  } else if (values.notes.some((note) => Array.from(note.content.trim()).length > 5_000)) {
    errors.notes = "Each note must be 5,000 characters or fewer.";
  }

  return errors;
}

export function validateDateRange(from: string, to: string): string {
  for (const value of [from, to]) {
    if (!value) continue;
    if (!isValidIsoDate(value)) return "Enter a valid filter date.";
  }
  return from && to && from > to ? "From date must be on or before To date." : "";
}

export function isTaskOverdue(
  task: { dueDate: string; dueTime: string; status: TaskStatus },
  now = new Date()
): boolean {
  if (!task.dueDate || task.status === "Completed" || task.status === "Cancelled") {
    return false;
  }
  const today = localIsoDate(now);
  if (task.dueDate < today) return true;
  if (task.dueDate > today) return false;
  if (!task.dueTime) return false;
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(
    now.getMinutes()
  ).padStart(2, "0")}`;
  return task.dueTime < hhmm;
}

export function subtaskProgress(subtasks: { completed: boolean }[]): {
  completed: number;
  total: number;
  percent: number;
} {
  const total = subtasks.length;
  if (!total) return { completed: 0, total: 0, percent: 0 };
  const completed = subtasks.filter((item) => item.completed).length;
  return { completed, total, percent: Math.round((completed / total) * 100) };
}

