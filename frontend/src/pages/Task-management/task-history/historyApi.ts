import { apiRequest } from "../../../lib/dashboardApi";
import type { TaskHistoryItem } from "../all-tasks/taskApi";

export const HISTORY_PATH = "/task-management/task-history";
export const HISTORY_API = "/task-history";

export type HistorySummaryData = {
  totalActivities: number;
  activitiesToday: number;
  tasksCreated: number;
  tasksCompleted: number;
  tasksUpdated: number;
};

export type HistoryListResponse = {
  summary: HistorySummaryData;
  items: TaskHistoryItem[];
  activityTypes: string[];
  total: number;
  page: number;
  pageSize: number;
};

export const historyApi = {
  list: (query: string, signal?: AbortSignal) =>
    apiRequest<HistoryListResponse>(`${HISTORY_API}?${query}`, { signal }),
  get: (id: number, signal?: AbortSignal) =>
    apiRequest<TaskHistoryItem>(`${HISTORY_API}/${id}`, { signal }),
};

