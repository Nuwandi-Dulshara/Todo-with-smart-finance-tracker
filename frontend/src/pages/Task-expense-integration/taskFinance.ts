import Swal from "sweetalert2";
import { apiRequest } from "../../lib/dashboardApi";
import { useResource, type Options } from "../AI-smart-automation/workspaceData";

export const linkedRoute = "/task-expense-integration/linked-tasks-expenses";
export const budgetRoute = "/task-expense-integration/task-budget-cost-tracking";
export const projectRoute = "/task-expense-integration/project-financial-insights";
export const taskRoute = "/task-management/all-tasks";
export const transactionRoute = "/finance/all-transactions";

export const request = <T,>(path: string, method = "GET", body?: unknown) =>
  apiRequest<T>(`/task-finance${path}`, { method, body, timeoutMs: 85_000 });

export const useTaskFinance = <T,>(path: string, revision = 0) => useResource<T>(path, revision, request);

export type Money = string | number;
export type TaskRow = {
  id: number; title: string; category: string; status: string; priority: string; bucket: string;
  description: string; currency: string; transaction_count: number; amount: Money; income: Money;
  expense: Money; net: Money; actual: Money; remaining: Money; utilisation: Money | null;
  budget_status: string; updated_at: string; estimated: Money; variance: Money; budget_id: number | null;
  completed: boolean; budget: Budget | null; transactions: Allocation[]; costs: Cost[];
  start_date: string | null; due_date: string | null; completion_date: string | null;
  unpaid: Money; paid_manual_cost: Money; labour: Money; extra_labour: Money;
  estimated_labour: Money; estimated_minutes: number; tracked_seconds: number;
  trend: Record<string, Money>; categories: Record<string, Money>;
};
export type Allocation = {
  id: number | null; transaction_id: number; title: string; category: string; type: string;
  amount: Money; allocated: Money; currency_code: string; converted: Money; rate: Money;
  conversion_date: string; date: string; status: string; bucket: string; notes: string;
};
export type Transaction = {
  id: number; title: string; type: string; amount: Money; remaining: Money;
  currency_code: string; category: string; date: string;
};
export type Budget = {
  id: number; task_id: number; name: string; amount: Money; currency_code: string;
  start_date: string | null; end_date: string | null; threshold: number; notify: boolean;
  description: string; notes: string; track_time: boolean; hourly_rate: Money;
  hourly_currency_code: string; labour_adjustment: Money; adjustment_reason: string;
};
export type Cost = {
  id: number; task_id: number; name: string; category: string; cost_type: string; currency_code: string;
  estimated: Money; actual: Money; cost_date: string; unpaid: boolean; allocation_id: number | null;
  attachment_id: number | null; description: string; converted_estimate: Money;
  converted_actual: Money; variance: Money; rate: Money; conversion_date: string;
};
export type TaskList = {
  items: TaskRow[]; total: number; page: number; size: number;
  totals: Record<string, Record<string, Money>>;
  counts: Record<string, number>;
};
export const statuses = ["To Do", "In Progress", "On Hold", "Completed", "Cancelled"];
export const budgetStatuses = ["Not Started", "Within Budget", "Near Budget Limit", "Budget Reached", "Over Budget"];
export const priorities = ["Low", "Medium", "High", "Urgent"];
export const money = (value: Money | null | undefined, currency: string) => value == null ? "—"
  : `${currency} ${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
export const percent = (value: Money | null | undefined) => value == null ? "—" : `${Number(value).toFixed(1)}%`;
export const aggregateMoney = (result: TaskList | undefined, field: string) => result
  ? Object.entries(result.totals).map(([currency, totals]) => money(totals[field], currency)).join(" · ") || "—" : "—";

export async function confirmRemoval(title: string) {
  return (await Swal.fire({
    title, icon: "warning", showCancelButton: true, confirmButtonText: "Remove", reverseButtons: true,
  })).isConfirmed;
}

export function optionRecords(options: Options["categories"]) {
  return options.map(item => ({ value: String(item.id), label: item.name }));
}

export const useTaskFinanceOptions = () => useResource<Options>("/options");
