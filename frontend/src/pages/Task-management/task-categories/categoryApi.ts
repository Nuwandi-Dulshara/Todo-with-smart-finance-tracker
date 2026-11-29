import { apiRequest } from "../../../lib/dashboardApi";
import type { CategoryValues } from "./categoryValidation";

export const CATEGORY_PATH = "/task-management/task-categories";
export const CATEGORY_API = "/task-categories";
export type TaskCategory = CategoryValues & { id: number; createdAt: string };
export type CategoryList = { items: TaskCategory[]; total: number; page: number; pageSize: number };

export const categoryApi = {
  list: (query: string, signal: AbortSignal) => apiRequest<CategoryList>(`${CATEGORY_API}?${query}`, { signal }),
  get: (id: number, signal: AbortSignal) => apiRequest<TaskCategory>(`${CATEGORY_API}/${id}`, { signal }),
  create: (values: CategoryValues) => apiRequest<TaskCategory>(CATEGORY_API, { method: "POST", body: values }),
  update: (id: number, values: CategoryValues) => apiRequest<TaskCategory>(`${CATEGORY_API}/${id}`, { method: "PUT", body: values }),
  remove: (id: number) => apiRequest<{ message: string }>(`${CATEGORY_API}/${id}`, { method: "DELETE" }),
};

export const categoryAlertTheme = {
  background: "var(--background-secondary)",
  color: "var(--text)",
  confirmButtonColor: "var(--primary)",
  cancelButtonColor: "var(--text-muted)",
};
