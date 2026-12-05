export type TaskPriority = "Urgent" | "High" | "Medium" | "Low";
export type TransactionType = "income" | "expense";
export type Task = {
  id: number;
  title: string;
  category: string;
  priority: TaskPriority;
  dueDate: string;
  completed: boolean;
  createdAt: string;
};
export type Transaction = {
  id: number;
  title: string;
  amount: number;
  type: TransactionType;
  category: string;
  date: string;
  taskId?: number | null;
  createdAt: string;
};
export type WidgetKey = "tasks" | "finances" | "priorities" | "transactions" | "deadlines" | "activity" | "insights" | "weekly" | "linked";
export type WidgetSettings = Record<WidgetKey, boolean>;
export type DashboardUser = { id: number; full_name: string; email: string };
export type DashboardData = {
  user: DashboardUser;
  tasks: Task[];
  transactions: Transaction[];
  monthlyBudget: number;
  widgets: WidgetSettings;
};

export const defaultWidgets: WidgetSettings = {
  tasks: true, finances: true, priorities: true, transactions: true,
  deadlines: true, activity: true, insights: true, weekly: true, linked: true,
};

const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "/api/v1").replace(/\/+$/, "");

export class DashboardApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DashboardApiError";
    this.status = status;
  }
}

type RequestOptions = { method?: string; body?: unknown; signal?: AbortSignal; requestKey?: string; timeoutMs?: number };

export function formatApiErrorDetail(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item: { msg?: string }) => item.msg || "Invalid value")
      .join(" ");
  }
  return fallback;
}

export function dashboardRequest<T>(path = "", options: RequestOptions = {}): Promise<T> {
  return apiRequest<T>(`/dashboard${path}`, options);
}

export async function apiRequest<T>(
  path = "",
  options: RequestOptions = {},
): Promise<T> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 15_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method: options.method || "GET",
      credentials: "include",
      cache: "no-store",
      headers: {
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(options.requestKey ? { "Idempotency-Key": options.requestKey } : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal,
    });
    if (response.status === 401) {
      throw new DashboardApiError("Your session has expired. Please sign in again.", 401);
    }
    const body = await response.json().catch(() => {
      throw new DashboardApiError("The server returned an invalid response. Please try again.", response.status);
    });
    if (!response.ok) {
      throw new DashboardApiError(
        formatApiErrorDetail(body, "Unable to save or load your workspace. Please try again."),
        response.status,
      );
    }
    return body as T;
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted) {
      throw new DashboardApiError("The server took too long to respond. Please try again.", 0);
    }
    if (error instanceof DashboardApiError) throw error;
    throw new DashboardApiError("Unable to reach the backend. Please check that the API is running.", 0);
  }
}
