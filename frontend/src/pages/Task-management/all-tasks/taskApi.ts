import Swal from "sweetalert2";
import { apiRequest } from "../../../lib/dashboardApi";
import {
  localIsoDate,
  type SubtaskDraft,
  type NoteDraft,
  type TaskBucket,
  type TaskFormValues,
  type TaskPriority,
  type TaskStatus,
} from "./taskValidation";

export const TASKS_PATH = "/task-management/all-tasks";
export const TASKS_API = "/tasks";

export type TaskSubtask = {
  id: number;
  title: string;
  completed: boolean;
};

export type TaskNote = {
  id: number;
  content: string;
  createdAt: string;
  updatedAt: string;
};

export type TaskHistoryItem = {
  id: number;
  action: string;
  summary: string;
  changes: Record<string, unknown>;
  createdAt: string;
};

export type TaskItem = {
  id: number;
  title: string;
  description: string;
  categoryId: number;
  category: string;
  priority: TaskPriority;
  status: TaskStatus;
  startDate: string;
  dueDate: string;
  dueTime: string;
  completed: boolean;
  bucket: TaskBucket;
  subtasks: TaskSubtask[];
  notes: TaskNote[];
  history: TaskHistoryItem[];
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
  deletedAt?: string | null;
};

export type TaskListResponse = {
  items: TaskItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type CategoryOption = {
  id: number;
  name: string;
};

export type TaskWritePayload = {
  title: string;
  description: string;
  categoryId: number;
  priority: TaskPriority;
  status: TaskStatus;
  startDate: string | null;
  dueDate: string | null;
  dueTime: string;
  subtasks: { id?: number; title: string; completed: boolean }[];
  notes: { id?: number; content: string }[];
};

let draftSeq = 0;
export function nextDraftKey(): string {
  draftSeq += 1;
  return `draft-${Date.now()}-${draftSeq}`;
}

export function emptyTaskFormValues(defaultCategoryId = ""): TaskFormValues {
  const today = localIsoDate();
  return {
    title: "",
    description: "",
    categoryId: defaultCategoryId,
    priority: "Medium",
    status: "To Do",
    startDate: today,
    dueDate: today,
    dueTime: "",
    subtasks: [],
    notes: [],
  };
}

export function taskToFormValues(task: TaskItem): TaskFormValues {
  const fallbackDate = localIsoDate();
  return {
    title: task.title,
    description: task.description || "",
    categoryId: String(task.categoryId),
    priority: task.priority,
    status: task.status,
    startDate: task.startDate || task.dueDate || fallbackDate,
    dueDate: task.dueDate || task.startDate || fallbackDate,
    dueTime: task.dueTime || "",
    subtasks: task.subtasks.map((sub): SubtaskDraft => ({
      key: `sub-${sub.id}`,
      id: sub.id,
      title: sub.title,
      completed: sub.completed,
    })),
    notes: task.notes.map((note): NoteDraft => ({
      key: `note-${note.id}`,
      id: note.id,
      content: note.content,
    })),
  };
}

export function buildDuplicateDraft(task: TaskItem): TaskFormValues {
  const fallbackDate = localIsoDate();
  const baseTitle = task.title.trim().slice(0, 113);
  return {
    title: `${baseTitle} (Copy)`,
    description: task.description || "",
    categoryId: String(task.categoryId),
    priority: task.priority,
    status: "To Do",
    startDate: task.startDate || task.dueDate || fallbackDate,
    dueDate: task.dueDate || task.startDate || fallbackDate,
    dueTime: task.dueTime || "",
    subtasks: task.subtasks.map((sub) => ({
      key: nextDraftKey(),
      title: sub.title,
      completed: false,
    })),
    notes: task.notes.map((note) => ({
      key: nextDraftKey(),
      content: note.content,
    })),
  };
}

export function toWritePayload(values: TaskFormValues): TaskWritePayload {
  return {
    title: values.title.trim(),
    description: values.description.trim(),
    categoryId: Number(values.categoryId),
    priority: values.priority,
    status: values.status,
    startDate: values.startDate || null,
    dueDate: values.dueDate || null,
    dueTime: values.dueTime || "",
    subtasks: values.subtasks.map((sub) => ({
      ...(sub.id !== undefined ? { id: sub.id } : {}),
      title: sub.title.trim(),
      completed: sub.completed,
    })),
    notes: values.notes.map((note) => ({
      ...(note.id !== undefined ? { id: note.id } : {}),
      content: note.content.trim(),
    })),
  };
}

export const taskApi = {
  list: (query: string, signal?: AbortSignal) =>
    apiRequest<TaskListResponse>(`${TASKS_API}?${query}`, { signal }),
  get: (id: number, signal?: AbortSignal) =>
    apiRequest<TaskItem>(`${TASKS_API}/${id}`, { signal }),
  create: (body: TaskWritePayload, requestKey?: string) =>
    apiRequest<TaskItem>(TASKS_API, { method: "POST", body, requestKey }),
  update: (id: number, body: TaskWritePayload) =>
    apiRequest<TaskItem>(`${TASKS_API}/${id}`, { method: "PUT", body }),
  patch: (id: number, body: Record<string, unknown>) =>
    apiRequest<TaskItem>(`${TASKS_API}/${id}`, { method: "PATCH", body }),
  updateSubtask: (
    taskId: number,
    subtaskId: number,
    body: { completed?: boolean; title?: string }
  ) =>
    apiRequest<TaskItem>(`${TASKS_API}/${taskId}/subtasks/${subtaskId}`, {
      method: "PATCH",
      body,
    }),
  archive: (id: number) =>
    apiRequest<TaskItem>(`${TASKS_API}/${id}/archive`, { method: "POST" }),
  remove: (id: number) =>
    apiRequest<{ message: string; id: number }>(`${TASKS_API}/${id}`, {
      method: "DELETE",
    }),
  categories: (signal?: AbortSignal) =>
    apiRequest<CategoryOption[]>("/task-categories/options", { signal }),
};

export const taskAlertTheme = {
  background: "var(--background-secondary)",
  color: "var(--text)",
  confirmButtonColor: "var(--primary)",
  cancelButtonColor: "var(--text-muted)",
};

export async function confirmDeleteTask(): Promise<boolean> {
  const result = await Swal.fire({
    ...taskAlertTheme,
    title: "Are you sure?",
    text: "Do you want to move this task to Deleted Tasks?",
    icon: "warning",
    showCancelButton: true,
    confirmButtonText: "Yes, Delete",
    cancelButtonText: "Cancel",
    focusCancel: true,
  });
  return result.isConfirmed;
}

export async function confirmArchiveTask(): Promise<boolean> {
  const result = await Swal.fire({
    ...taskAlertTheme,
    title: "Archive Task?",
    text: "Do you want to move this task to Archived Tasks?",
    icon: "question",
    showCancelButton: true,
    confirmButtonText: "Yes, Archive",
    cancelButtonText: "Cancel",
    focusCancel: true,
  });
  return result.isConfirmed;
}

export function formatDisplayDate(value: string): string {
  if (!value) return "—";
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDisplayDateTime(iso: string): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTime12h(hhmm: string): string {
  if (!hhmm) return "";
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  if (!Number.isFinite(h)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 || 12;
  return `${hour12}:${mStr} ${suffix}`;
}

