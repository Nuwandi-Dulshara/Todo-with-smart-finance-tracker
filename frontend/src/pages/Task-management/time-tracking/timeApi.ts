import Swal from "sweetalert2";
import { apiRequest } from "../../../lib/dashboardApi";
import { taskAlertTheme, userTimezone } from "../all-tasks/taskApi";

export const TIME_PATH = "/task-management/time-tracking";
export const TIME_API = "/time-tracking";

export type ActiveTimerData = {
  id: number;
  taskId: number;
  taskName: string;
  category: string;
  status: "running" | "paused";
  startedAt: string;
  resumedAt: string | null;
  accumulatedSeconds: number;
  elapsedSeconds: number;
  description: string;
};

export type TimeEntryItem = {
  id: number;
  taskId: number;
  taskName: string;
  category: string;
  entryDate: string;
  startTime: string;
  endTime: string;
  durationSeconds: number;
  entryType: "Automatic" | "Manual";
  description: string;
  createdAt: string;
  updatedAt: string;
};

export type TimeOverviewResponse = {
  activeTimer: ActiveTimerData | null;
  summary: {
    todaySeconds: number;
    weekSeconds: number;
    monthSeconds: number;
    totalSeconds: number;
  };
  items: TimeEntryItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type TimeReportsData = {
  daily: { date: string; seconds: number }[];
  weekly: { weekStart: string; seconds: number }[];
  monthly: { month: string; seconds: number }[];
  byTask: {
    taskId: number;
    taskName: string;
    category: string;
    actualSeconds: number;
    estimatedSeconds: number;
  }[];
  byCategory: { category: string; seconds: number }[];
};

export const timeApi = {
  overview: (query: string, signal?: AbortSignal) =>
    apiRequest<TimeOverviewResponse>(`${TIME_API}/overview?${query}`, { signal }),
  reports: (signal?: AbortSignal) =>
    apiRequest<TimeReportsData>(
      `${TIME_API}/reports?tz=${encodeURIComponent(userTimezone())}`,
      { signal }
    ),
  activeTimer: (signal?: AbortSignal) =>
    apiRequest<ActiveTimerData | null>(`${TIME_API}/timer`, { signal }),
  startTimer: (taskId: number, description = "") =>
    apiRequest<ActiveTimerData>(`${TIME_API}/timer/start`, {
      method: "POST",
      body: { taskId, description },
    }),
  pauseTimer: () =>
    apiRequest<ActiveTimerData>(`${TIME_API}/timer/pause`, { method: "POST" }),
  resumeTimer: () =>
    apiRequest<ActiveTimerData>(`${TIME_API}/timer/resume`, { method: "POST" }),
  stopTimer: (description?: string) =>
    apiRequest<TimeEntryItem>(`${TIME_API}/timer/stop`, {
      method: "POST",
      body: { description, timezone: userTimezone() },
    }),
  getEntry: (id: number, signal?: AbortSignal) =>
    apiRequest<TimeEntryItem>(`${TIME_API}/${"entries"}/${id}`, { signal }),
  createEntry: (body: {
    taskId: number;
    entryDate: string;
    startTime: string;
    endTime: string;
    description: string;
  }) =>
    apiRequest<TimeEntryItem>(`${TIME_API}/entries`, {
      method: "POST",
      body: { ...body, timezone: userTimezone() },
    }),
  updateEntry: (
    id: number,
    body: {
      entryDate: string;
      startTime: string;
      endTime: string;
      description: string;
    }
  ) =>
    apiRequest<TimeEntryItem>(`${TIME_API}/entries/${id}`, {
      method: "PUT",
      body: { ...body, timezone: userTimezone() },
    }),
  deleteEntry: (id: number) =>
    apiRequest<{ message: string; id: number }>(`${TIME_API}/entries/${id}`, {
      method: "DELETE",
    }),
};

export async function confirmDeleteTimeEntry(): Promise<boolean> {
  const res = await Swal.fire({
    ...taskAlertTheme,
    title: "Are you sure?",
    text: "Are you sure you want to delete this time entry?",
    icon: "warning",
    showCancelButton: true,
    confirmButtonText: "Yes, Delete",
    cancelButtonText: "Cancel",
    focusCancel: true,
  });
  return res.isConfirmed;
}

export function isoToLocalHHMM(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "09:00";
  return `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
}

export function formatIsoClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function computeMinutesBetween(startHHMM: string, endHHMM: string): number {
  if (
    !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(startHHMM) ||
    !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(endHHMM)
  ) {
    return 0;
  }
  const [sh, sm] = startHHMM.split(":").map(Number);
  const [eh, em] = endHHMM.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

