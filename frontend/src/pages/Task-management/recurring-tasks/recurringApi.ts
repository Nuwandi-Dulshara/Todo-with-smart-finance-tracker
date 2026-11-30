import Swal from "sweetalert2";
import { apiRequest } from "../../../lib/dashboardApi";
import {
  localIsoDate,
  type NoteDraft,
  type SubtaskDraft,
  type TaskPriority,
} from "../all-tasks/taskValidation";
import {
  nextDraftKey,
  taskAlertTheme,
  userTimezone,
  type TaskItem,
} from "../all-tasks/taskApi";

export const RECURRING_PATH = "/task-management/recurring-tasks";
export const RECURRING_API = "/recurring-tasks";

export type RecurrenceType = "Daily" | "Weekly" | "Monthly" | "Yearly" | "Custom";
export type RepeatUnit = "days" | "weeks" | "months" | "years";
export type EndType = "never" | "on_date" | "after_count";
export type RecurringStatus = "Active" | "Paused" | "Completed" | "Stopped";

export const RECURRENCE_TYPES: RecurrenceType[] = [
  "Daily",
  "Weekly",
  "Monthly",
  "Yearly",
  "Custom",
];

export const WEEKDAY_LABELS = [
  { value: 0, short: "Mon", full: "Monday" },
  { value: 1, short: "Tue", full: "Tuesday" },
  { value: 2, short: "Wed", full: "Wednesday" },
  { value: 3, short: "Thu", full: "Thursday" },
  { value: 4, short: "Fri", full: "Friday" },
  { value: 5, short: "Sat", full: "Saturday" },
  { value: 6, short: "Sun", full: "Sunday" },
];

export type RecurringTaskItem = {
  id: number;
  title: string;
  description: string;
  categoryId: number;
  category: string;
  priority: TaskPriority;
  startDate: string;
  dueTime: string;
  recurrenceType: RecurrenceType;
  repeatInterval: number;
  repeatUnit: RepeatUnit;
  daysOfWeek: number[];
  dayOfMonth: number | null;
  endType: EndType;
  endDate: string;
  maxOccurrences: number | null;
  occurrencesGenerated: number;
  nextOccurrenceDate: string;
  lastGeneratedDate: string;
  status: RecurringStatus;
  subtasks: { title: string; completed?: boolean }[];
  notes: { content: string }[];
  timezone: string;
  previewDates: string[];
  generatedTasks: TaskItem[];
  createdAt: string;
  updatedAt: string;
};

export type RecurringListResponse = {
  items: RecurringTaskItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type RecurringFormValues = {
  title: string;
  description: string;
  categoryId: string;
  priority: TaskPriority;
  startDate: string;
  dueTime: string;
  recurrenceType: RecurrenceType;
  repeatInterval: number;
  repeatUnit: RepeatUnit;
  daysOfWeek: number[];
  dayOfMonth: string;
  endType: EndType;
  endDate: string;
  maxOccurrences: string;
  subtasks: SubtaskDraft[];
  notes: NoteDraft[];
  applyScope: "selected_only" | "this_and_future";
};

export function emptyRecurringFormValues(defaultCategoryId = ""): RecurringFormValues {
  const today = localIsoDate();
  return {
    title: "",
    description: "",
    categoryId: defaultCategoryId,
    priority: "Medium",
    startDate: today,
    dueTime: "",
    recurrenceType: "Weekly",
    repeatInterval: 1,
    repeatUnit: "weeks",
    daysOfWeek: [0],
    dayOfMonth: "1",
    endType: "never",
    endDate: "",
    maxOccurrences: "10",
    subtasks: [],
    notes: [],
    applyScope: "this_and_future",
  };
}

export function recurringToFormValues(item: RecurringTaskItem): RecurringFormValues {
  return {
    title: item.title,
    description: item.description || "",
    categoryId: String(item.categoryId),
    priority: item.priority,
    startDate: item.startDate || localIsoDate(),
    dueTime: item.dueTime || "",
    recurrenceType: item.recurrenceType,
    repeatInterval: item.repeatInterval || 1,
    repeatUnit: item.repeatUnit || "days",
    daysOfWeek: item.daysOfWeek || [],
    dayOfMonth: item.dayOfMonth ? String(item.dayOfMonth) : "1",
    endType: item.endType || "never",
    endDate: item.endDate || "",
    maxOccurrences: item.maxOccurrences ? String(item.maxOccurrences) : "10",
    subtasks: (item.subtasks || []).map((s) => ({
      key: nextDraftKey(),
      title: s.title,
      completed: false,
    })),
    notes: (item.notes || []).map((n) => ({
      key: nextDraftKey(),
      content: n.content,
    })),
    applyScope: "this_and_future",
  };
}

export const recurringApi = {
  list: (query: string, signal?: AbortSignal) =>
    apiRequest<RecurringListResponse>(`${RECURRING_API}?${query}`, { signal }),
  get: (id: number, signal?: AbortSignal) =>
    apiRequest<RecurringTaskItem>(`${RECURRING_API}/${id}`, { signal }),
  preview: (body: Record<string, unknown>, signal?: AbortSignal) =>
    apiRequest<{ nextOccurrence: string; occurrences: string[] }>(
      `${RECURRING_API}/preview`,
      { method: "POST", body, signal }
    ),
  create: (body: Record<string, unknown>) =>
    apiRequest<RecurringTaskItem>(RECURRING_API, { method: "POST", body }),
  update: (id: number, body: Record<string, unknown>) =>
    apiRequest<RecurringTaskItem>(`${RECURRING_API}/${id}`, {
      method: "PUT",
      body,
    }),
  pause: (id: number) =>
    apiRequest<RecurringTaskItem>(`${RECURRING_API}/${id}/pause`, {
      method: "POST",
    }),
  resume: (id: number) =>
    apiRequest<RecurringTaskItem>(
      `${RECURRING_API}/${id}/resume?tz=${encodeURIComponent(userTimezone())}`,
      { method: "POST" }
    ),
  remove: (
    id: number,
    mode: "occurrence_only" | "stop_and_remove_future",
    taskId?: number
  ) => {
    const q = new URLSearchParams({ mode });
    if (taskId !== undefined) q.set("task_id", String(taskId));
    return apiRequest<{ message: string }>(
      `${RECURRING_API}/${id}?${q.toString()}`,
      { method: "DELETE" }
    );
  },
};

export async function confirmRecurringDelete(): Promise<
  "occurrence_only" | "stop_and_remove_future" | null
> {
  const result = await Swal.fire({
    ...taskAlertTheme,
    title: "Delete Recurring Task?",
    text: "Choose whether to delete only the latest uncompleted occurrence or stop the recurrence and remove future uncompleted occurrences (completed occurrences are preserved).",
    icon: "warning",
    showDenyButton: true,
    showCancelButton: true,
    confirmButtonText: "Stop & Remove Uncompleted",
    denyButtonText: "Delete Latest Occurrence Only",
    confirmButtonColor: "#e11d48",
    denyButtonColor: "var(--primary)",
    cancelButtonText: "Cancel",
    focusCancel: true,
  });
  if (result.isConfirmed) return "stop_and_remove_future";
  if (result.isDenied) return "occurrence_only";
  return null;
}

