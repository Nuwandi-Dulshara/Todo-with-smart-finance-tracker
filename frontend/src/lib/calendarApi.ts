import { DashboardApiError, formatApiErrorDetail } from "./dashboardApi";

const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "/api/v1").replace(/\/+$/, "");

export const CALENDAR_EVENT_TYPES = [
  "Tasks",
  "Subtasks",
  "Personal Events",
  "Project Deadlines",
  "Reminders",
  "Bills and Payments",
  "Recurring Transactions",
  "Upcoming Income",
  "Upcoming Expenses",
] as const;

export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number];

export const EVENT_TYPE_COLORS: Record<CalendarEventType, string> = {
  Tasks: "#3b82f6",
  Subtasks: "#06b6d4",
  "Personal Events": "#8b5cf6",
  "Project Deadlines": "#ec4899",
  Reminders: "#f59e0b",
  "Bills and Payments": "#ef4444",
  "Recurring Transactions": "#14b8a6",
  "Upcoming Income": "#10b981",
  "Upcoming Expenses": "#f97316",
};

export const CALENDAR_PRIORITIES = ["Low", "Medium", "High", "Urgent"] as const;
export type CalendarPriority = (typeof CALENDAR_PRIORITIES)[number];

export const EVENT_STATUS_OPTIONS = [
  "Scheduled",
  "In Progress",
  "Completed",
  "Cancelled",
] as const;
export type CalendarEventStatus = (typeof EVENT_STATUS_OPTIONS)[number];

export const EVENT_RECURRENCE_OPTIONS = [
  "None",
  "Daily",
  "Weekly",
  "Monthly",
  "Yearly",
  "Custom",
] as const;
export type EventRecurrenceType = (typeof EVENT_RECURRENCE_OPTIONS)[number];

export const REMINDER_LEAD_OPTIONS = [
  { label: "None", value: "" },
  { label: "At time of event", value: "0" },
  { label: "5 minutes before", value: "5" },
  { label: "15 minutes before", value: "15" },
  { label: "30 minutes before", value: "30" },
  { label: "1 hour before", value: "60" },
  { label: "1 day before", value: "1440" },
] as const;

export const REMINDER_TYPES = [
  "Personal Reminder",
  "Task Reminder",
  "Project Reminder",
  "Bill Reminder",
  "Transaction Reminder",
  "Budget Reminder",
  "Custom Reminder",
] as const;
export type ReminderType = (typeof REMINDER_TYPES)[number];

export const REMINDER_FREQUENCIES = [
  "Once",
  "Daily",
  "Weekly",
  "Monthly",
  "Yearly",
  "Custom",
] as const;
export type ReminderFrequency = (typeof REMINDER_FREQUENCIES)[number];

export const REMINDER_STATUSES = [
  "Active",
  "Paused",
  "Snoozed",
  "Completed",
  "Missed",
] as const;
type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export const NOTIFICATION_METHODS = [
  "In-App",
  "Banner & Feed",
  "Silent Log",
] as const;
export type NotificationMethod = (typeof NOTIFICATION_METHODS)[number];

export const SNOOZE_OPTIONS = [
  { preset: "5_minutes", label: "5 Minutes" },
  { preset: "15_minutes", label: "15 Minutes" },
  { preset: "30_minutes", label: "30 Minutes" },
  { preset: "1_hour", label: "1 Hour" },
  { preset: "tomorrow", label: "Tomorrow" },
  { preset: "custom", label: "Custom" },
] as const;
export type SnoozePreset = (typeof SNOOZE_OPTIONS)[number]["preset"];

export const SCHEDULE_SECTIONS = [
  "Overdue",
  "Today",
  "Tomorrow",
  "Next 7 Days",
  "Next 30 Days",
  "Later",
] as const;
export type ScheduleSection = (typeof SCHEDULE_SECTIONS)[number];

export type WorkspaceProjectItem = {
  id: number;
  name: string;
  description: string;
  color: string;
  targetDate: string | null;
  priority: CalendarPriority;
  status: "Active" | "On Hold" | "Completed" | "Cancelled";
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CalendarEventItem = {
  id: number;
  title: string;
  eventType: CalendarEventType;
  description: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  allDay: boolean;
  color: string;
  priority: CalendarPriority;
  status: CalendarEventStatus;
  location: string;
  categoryName: string;
  linkedTaskId: number | null;
  linkedTaskTitle: string;
  linkedProjectId: number | null;
  linkedProjectName: string;
  linkedTransactionId: number | null;
  linkedTransactionTitle: string;
  recurrenceType: EventRecurrenceType;
  repeatInterval: number;
  repeatUnit: "days" | "weeks" | "months" | "years";
  recurrenceEndDate: string | null;
  reminderMinutesBefore: number | null;
  reminderSummary: string;
  notes: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type CalendarSourceType =
  | "event"
  | "task"
  | "subtask"
  | "project"
  | "project_start"
  | "task_budget"
  | "reminder"
  | "bill"
  | "recurring_tx"
  | "transaction";

export type UnifiedCalendarItem = {
  uid: string;
  id: number;
  sourceType: CalendarSourceType;
  title: string;
  eventType: CalendarEventType;
  description: string;
  category: string;
  projectId: number | null;
  projectName: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  color: string;
  priority: CalendarPriority;
  status: string;
  isCompleted: boolean;
  isOverdue: boolean;
  section: ScheduleSection | "Completed";
  amount: number | null;
  currencySymbol: string;
  canDrag: boolean;
  canReschedule: boolean;
  canComplete: boolean;
  canEdit: boolean;
  canDelete: boolean;
  viewRoute: string;
  editRoute: string | null;
};

type TodayUpcomingSummary = {
  todayTasks: number;
  todayEvents: number;
  upcomingEvents: number;
  overdueTasks: number;
  upcomingPayments: number;
  upcomingPaymentsAmount: number;
  currencySymbol: string;
  pendingReminders: number;
};

export type CalendarFeedResponse = {
  today: string;
  startDate: string;
  endDate: string;
  items: UnifiedCalendarItem[];
  completedItems: UnifiedCalendarItem[];
  summary: TodayUpcomingSummary;
};

export type ScheduleReminderItem = {
  id: number;
  name: string;
  reminderType: ReminderType;
  description: string;
  scheduledDate: string;
  scheduledTime: string;
  nextTriggerAt: string | null;
  snoozedUntil: string | null;
  priority: CalendarPriority;
  linkedRecordType: "task" | "project" | "bill" | "transaction" | "budget" | "event" | null;
  linkedRecordId: number | null;
  linkedRecordLabel: string;
  linkedRecordRoute: string | null;
  frequency: ReminderFrequency;
  repeatInterval: number;
  repeatUnit: "days" | "weeks" | "months" | "years";
  endDate: string | null;
  notificationMethod: NotificationMethod;
  status: ReminderStatus;
  timezone: string;
  lastNotifiedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type RemindersOverviewResponse = {
  totalReminders: number;
  activeReminders: number;
  todayReminders: number;
  upcomingReminders: number;
  completedReminders: number;
  missedReminders: number;
  items: ScheduleReminderItem[];
};

export type CalendarNotificationItem = {
  id: number;
  notificationType: string;
  title: string;
  message: string;
  priority: CalendarPriority;
  reminderId: number | null;
  targetRoute: string | null;
  isRead: boolean;
  triggeredAt: string;
};

export type NotificationListResponse = {
  unreadCount: number;
  items: CalendarNotificationItem[];
};

export type CalendarBootstrap = {
  projects: WorkspaceProjectItem[];
  categories: Array<{ id: number; name: string }>;
  tasks: Array<{ id: number; title: string; status: string; dueDate: string | null }>;
  bills: Array<{ id: number; name: string; dueDate: string; status: string }>;
  transactions: Array<{ id: number; title: string; type: string; date: string }>;
  budgets: Array<{ id: number; name: string; status: string }>;
};

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

export function parseLocalIso(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseLocalIso(iso);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

export function addMonthsIso(iso: string, months: number): string {
  const dt = parseLocalIso(iso);
  const day = dt.getDate();
  dt.setDate(1);
  dt.setMonth(dt.getMonth() + months);
  const maxDay = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  dt.setDate(Math.min(day, maxDay));
  return toIsoDate(dt);
}

export function formatTimeDisplay(hhmm: string): string {
  if (!hhmm || !hhmm.includes(":")) return "All Day";
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function formatShortDate(iso: string): string {
  if (!iso) return "—";
  return parseLocalIso(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function itemOccursOnDate(item: UnifiedCalendarItem, dateIso: string): boolean {
  return item.startDate <= dateIso && dateIso <= item.endDate;
}

export function buildMonthGrid(
  anchorIso: string,
  currentTodayIso: string = todayIso(),
): Array<{ date: string; dayNum: number; inMonth: boolean; isToday: boolean }> {
  const anchor = parseLocalIso(anchorIso);
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const firstOfMonth = new Date(year, month, 1, 12, 0, 0);
  const startOffset = firstOfMonth.getDay(); // 0 = Sunday
  const gridStart = new Date(year, month, 1 - startOffset, 12, 0, 0);

  const cells: Array<{ date: string; dayNum: number; inMonth: boolean; isToday: boolean }> = [];
  for (let i = 0; i < 42; i += 1) {
    const cellDate = new Date(gridStart);
    cellDate.setDate(gridStart.getDate() + i);
    const iso = toIsoDate(cellDate);
    cells.push({
      date: iso,
      dayNum: cellDate.getDate(),
      inMonth: cellDate.getMonth() === month,
      isToday: iso === currentTodayIso,
    });
  }
  return cells;
}

export function buildWeekDays(
  anchorIso: string,
  currentTodayIso: string = todayIso(),
): Array<{
  date: string;
  shortDay: string;
  dayNum: number;
  monthShort: string;
  isToday: boolean;
}> {
  const anchor = parseLocalIso(anchorIso);
  const sunday = new Date(anchor);
  sunday.setDate(anchor.getDate() - anchor.getDay());
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const dt = new Date(sunday);
    dt.setDate(sunday.getDate() + i);
    const iso = toIsoDate(dt);
    days.push({
      date: iso,
      shortDay: dt.toLocaleDateString("en-US", { weekday: "short" }),
      dayNum: dt.getDate(),
      monthShort: dt.toLocaleDateString("en-US", { month: "short" }),
      isToday: iso === currentTodayIso,
    });
  }
  return days;
}

type PositionedTimedItem = UnifiedCalendarItem & {
  startMinutes: number;
  endMinutes: number;
  lane: number;
  totalLanes: number;
};

function hhmmToMinutes(hhmm: string, fallback: number): number {
  if (!hhmm || !hhmm.includes(":")) return fallback;
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
  return Math.max(0, Math.min(1439, h * 60 + m));
}

export function computeOverlapLanes(items: UnifiedCalendarItem[]): PositionedTimedItem[] {
  const sorted = items
    .map((item) => {
      const startMinutes = hhmmToMinutes(item.startTime, 9 * 60);
      const rawEnd = item.endTime ? hhmmToMinutes(item.endTime, startMinutes + 60) : startMinutes + 60;
      const endMinutes = Math.max(startMinutes + 30, Math.min(1440, rawEnd));
      return { ...item, startMinutes, endMinutes, lane: 0, totalLanes: 1 };
    })
    .sort((a, b) => a.startMinutes - b.startMinutes || b.endMinutes - a.endMinutes);

  // Partition into connected overlap clusters
  const result: PositionedTimedItem[] = [];
  let cluster: PositionedTimedItem[] = [];
  let clusterMaxEnd = -1;

  const flushCluster = (group: PositionedTimedItem[]) => {
    if (group.length === 0) return;
    const laneEnds: number[] = [];
    for (const ev of group) {
      let placedLane = laneEnds.findIndex((endMin) => endMin <= ev.startMinutes);
      if (placedLane === -1) {
        placedLane = laneEnds.length;
        laneEnds.push(ev.endMinutes);
      } else {
        laneEnds[placedLane] = ev.endMinutes;
      }
      ev.lane = placedLane;
    }
    const count = Math.max(1, laneEnds.length);
    for (const ev of group) {
      ev.totalLanes = count;
      result.push(ev);
    }
  };

  for (const item of sorted) {
    if (cluster.length > 0 && item.startMinutes >= clusterMaxEnd) {
      flushCluster(cluster);
      cluster = [];
      clusterMaxEnd = -1;
    }
    cluster.push(item);
    clusterMaxEnd = Math.max(clusterMaxEnd, item.endMinutes);
  }
  flushCluster(cluster);
  return result;
}

const CALENDAR_SYNC_EVENT = "organix:calendar-updated";

function emitCalendarChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CALENDAR_SYNC_EVENT));
  }
}

export function subscribeCalendarChanged(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CALENDAR_SYNC_EVENT, callback);
  return () => window.removeEventListener(CALENDAR_SYNC_EVENT, callback);
}

type CalendarRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
};

export async function calendarRequest<T>(
  path: string,
  options: CalendarRequestOptions = {},
): Promise<T> {
  const timeout = AbortSignal.timeout(20_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const method = options.method || "GET";

  try {
    const response = await fetch(`${API_BASE}/calendar${path}`, {
      method,
      credentials: "include",
      cache: "no-store",
      headers:
        options.body === undefined ? {} : { "Content-Type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal,
    });

    if (response.status === 401) {
      throw new DashboardApiError(
        "Your session has expired. Please sign in again.",
        401,
      );
    }
    if (response.status === 204) {
      if (method !== "GET") emitCalendarChanged();
      return undefined as T;
    }

    const body = await response.json().catch(() => {
      throw new DashboardApiError(
        "The server returned an invalid response. Please try again.",
        response.status,
      );
    });

    if (!response.ok) {
      throw new DashboardApiError(
        formatApiErrorDetail(
          body,
          "Unable to process your calendar request. Please try again.",
        ),
        response.status,
      );
    }

    if (method !== "GET") {
      emitCalendarChanged();
    }
    return body as T;
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted) {
      throw new DashboardApiError(
        "The server took too long to respond. Please try again.",
        0,
      );
    }
    if (error instanceof DashboardApiError) throw error;
    throw new DashboardApiError(
      "Unable to reach the backend. Please check that the API is running.",
      0,
    );
  }
}

