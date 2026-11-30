import { DashboardApiError } from "./dashboardApi";

const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "/api/v1").replace(/\/+$/, "");

export type CurrencyItem = {
  id: number;
  code: string;
  name: string;
  symbol: string;
  exchangeRate: number;
  decimalPrecision: number;
  isDefault: boolean;
  rateSource: string;
  status: "Active" | "Inactive";
  baseCurrencyCode: string;
  transactionCount: number;
  accountCount: number;
  lastUpdatedAt: string;
  createdAt: string;
};

export type ExchangeRateHistoryItem = {
  id: number;
  currencyId: number;
  currencyCode: string;
  baseCurrencyCode: string;
  rate: number;
  source: string;
  recordedAt: string;
};

export type TransactionCategoryItem = {
  id: number;
  name: string;
  transactionType: "income" | "expense";
  description: string;
  color: string;
  icon: string;
  status: "Active" | "Inactive";
  transactionCount: number;
  totalAmount: number;
  reportingCurrency: string;
  budgetCount: number;
  createdAt: string;
  updatedAt: string;
};

export type FinanceAccountItem = {
  id: number;
  name: string;
  accountType: string;
  currencyCode: string;
  currencySymbol: string;
  openingBalance: number;
  currentBalance: number;
  convertedBalance: number;
  reportingCurrency: string;
  inflowTotal: number;
  outflowTotal: number;
  institution: string;
  accountNumberMasked: string;
  color: string;
  isDefault: boolean;
  description: string;
  status: "Active" | "Inactive";
  transactionCount: number;
  paymentMethodCount: number;
  createdAt: string;
  updatedAt: string;
};

export type PaymentMethodItem = {
  id: number;
  name: string;
  methodType: string;
  linkedAccountId: number | null;
  linkedAccountName: string;
  description: string;
  status: "Active" | "Inactive";
  transactionCount: number;
  createdAt: string;
  updatedAt: string;
};

export type AccountTransferItem = {
  id: number;
  fromAccountId: number;
  fromAccountName: string;
  toAccountId: number;
  toAccountName: string;
  amount: number;
  fromCurrency: string;
  toCurrency: string;
  exchangeRate: number;
  convertedAmount: number;
  feeAmount: number;
  transferDate: string;
  referenceNumber: string;
  description: string;
  outflowTxId: number | null;
  inflowTxId: number | null;
  feeTxId: number | null;
  status: string;
  createdAt: string;
};

export type FinanceAttachmentItem = {
  id: number;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  downloadUrl: string;
  createdAt: string;
};

export type FinanceTransactionItem = {
  id: number;
  title: string;
  type: "income" | "expense";
  category: string;
  categoryId: number | null;
  categoryColor: string;
  accountId: number | null;
  accountName: string;
  paymentMethodId: number | null;
  paymentMethodName: string;
  amount: number;
  currencyCode: string;
  currencySymbol: string;
  accountCurrencyCode: string;
  accountAmount: number;
  exchangeRate: number;
  reportingCurrency: string;
  convertedAmount: number;
  date: string;
  transactionTime: string;
  status: "Completed" | "Pending" | "Cancelled";
  referenceNumber: string;
  description: string;
  party: string;
  notes: string;
  attachment: FinanceAttachmentItem | null;
  taskId: number | null;
  taskTitle: string;
  isTransfer: boolean;
  transferId: number | null;
  transferDirection: string | null;
  recurringTxId: number | null;
  recurringTitle: string;
  billId: number | null;
  billName: string;
  completedAt: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  bucket: "active" | "archived" | "deleted";
  previousStatus: string | null;
  previousBucket: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TransactionSummaryCards = {
  reportingCurrency: string;
  currencySymbol: string;
  totalIncome: number;
  totalExpenses: number;
  netBalance: number;
  thisMonthIncome: number;
  thisMonthExpenses: number;
  pendingCount: number;
  pendingAmount: number;
  completedCount: number;
  archivedCount: number;
  deletedCount: number;
  averageIncome: number;
  averageExpense: number;
  highestCategory: string;
  highestCategoryAmount: number;
};

export type TransactionListResponse = {
  items: FinanceTransactionItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: TransactionSummaryCards;
  monthlySeries: Array<{ month: string; income: number; expense: number; amount: number }>;
  categoryBreakdown: Array<{ category: string; amount: number }>;
  accountBreakdown: Array<{ account: string; amount: number }>;
};

export type FinanceBudgetItem = {
  id: number;
  name: string;
  categoryId: number;
  categoryName: string;
  categoryColor: string;
  accountId: number | null;
  accountName: string;
  amount: number;
  spentAmount: number;
  remainingAmount: number;
  usagePercent: number;
  currencyCode: string;
  currencySymbol: string;
  convertedAmount: number;
  convertedSpent: number;
  reportingCurrency: string;
  periodType: string;
  startDate: string;
  endDate: string;
  alertThreshold: number;
  notificationsEnabled: boolean;
  autoRenew: boolean;
  healthStatus: "Healthy" | "Near Limit" | "Exceeded" | "Expired" | "Archived";
  status: "Active" | "Expired" | "Archived";
  description: string;
  matchingTransactionCount: number;
  createdAt: string;
  updatedAt: string;
};

export type BudgetSummaryResponse = {
  reportingCurrency: string;
  currencySymbol: string;
  totalBudgeted: number;
  totalSpent: number;
  totalRemaining: number;
  activeCount: number;
  nearLimitCount: number;
  exceededCount: number;
  budgets: FinanceBudgetItem[];
};

export type RecurringTransactionItem = {
  id: number;
  title: string;
  type: "income" | "expense";
  categoryId: number | null;
  category: string;
  accountId: number | null;
  accountName: string;
  paymentMethodId: number | null;
  paymentMethodName: string;
  amount: number;
  currencyCode: string;
  currencySymbol: string;
  convertedAmount: number;
  reportingCurrency: string;
  party: string;
  startDate: string;
  frequency: string;
  scheduleSummary: string;
  repeatInterval: number;
  repeatUnit: string;
  daysOfWeek: number[];
  dayOfMonth: number | null;
  endType: "never" | "on_date" | "after_count";
  endDate: string | null;
  maxOccurrences: number | null;
  occurrencesGenerated: number;
  nextOccurrenceDate: string | null;
  lastGeneratedDate: string | null;
  autoComplete: boolean;
  reminderDaysBefore: number;
  description: string;
  timezone: string;
  status: "Active" | "Paused" | "Completed" | "Stopped";
  upcomingDates: string[];
  createdAt: string;
  updatedAt: string;
  generatedTransactions?: Array<{
    id: number;
    title: string;
    date: string;
    amount: number;
    currencyCode: string;
    currencySymbol: string;
    status: string;
    bucket: string;
  }>;
};

export type BillPaymentItem = {
  id: number;
  billId: number;
  transactionId: number | null;
  amount: number;
  currencyCode: string;
  accountId: number;
  accountName: string;
  paymentMethodId: number | null;
  paymentMethodName: string;
  paymentDate: string;
  referenceNumber: string;
  notes: string;
  createdAt: string;
};

export type FinanceBillItem = {
  id: number;
  name: string;
  categoryId: number | null;
  category: string;
  payee: string;
  amount: number;
  paidAmount: number;
  remainingBalance: number;
  currencyCode: string;
  currencySymbol: string;
  convertedRemaining: number;
  reportingCurrency: string;
  expectedAccountId: number | null;
  expectedAccountName: string;
  paymentMethodId: number | null;
  paymentMethodName: string;
  issueDate: string | null;
  dueDate: string;
  daysUntilDue: number;
  priority: "Low" | "Medium" | "High" | "Urgent";
  referenceNumber: string;
  isRecurring: boolean;
  recurrenceFrequency: string | null;
  reminderDaysBefore: number;
  reminderDate: string | null;
  attachment: FinanceAttachmentItem | null;
  description: string;
  status: "Unpaid" | "Partially Paid" | "Paid" | "Cancelled";
  displayStatus: "Overdue" | "Due Today" | "Unpaid" | "Partially Paid" | "Paid" | "Cancelled";
  paidAt: string | null;
  payments: BillPaymentItem[];
  createdAt: string;
  updatedAt: string;
};

export type BillsOverviewResponse = {
  reportingCurrency: string;
  currencySymbol: string;
  overdueCount: number;
  overdueAmount: number;
  dueTodayCount: number;
  dueTodayAmount: number;
  dueThisWeekCount: number;
  dueThisWeekAmount: number;
  dueThisMonthCount: number;
  dueThisMonthAmount: number;
  paidThisMonthCount: number;
  paidThisMonthAmount: number;
  totalUpcomingObligations: number;
  bills: FinanceBillItem[];
  upcomingRecurring: RecurringTransactionItem[];
};

export type TransactionActivityItem = {
  id: number;
  recordType: string;
  recordId: number | null;
  transactionId: number | null;
  displayId: number;
  recordTitle: string;
  accountName: string;
  categoryName: string;
  activityType: string;
  description: string;
  previousValue: string;
  newValue: string;
  changedFields: Record<string, unknown>;
  performedBy: string;
  recordAvailable: boolean;
  recordRoute: string | null;
  createdAt: string;
};

export type TransactionHistoryListResponse = {
  items: TransactionActivityItem[];
  total: number;
  page: number;
  pageSize: number;
  activityTypes: string[];
};

export type FinancialAnalyticsResponse = {
  reportingCurrency: string;
  currencySymbol: string;
  startDate: string;
  endDate: string;
  summary: {
    totalIncome: number;
    totalExpenses: number;
    netCashFlow: number;
    savingsRatePercent: number;
    totalAccountBalances: number;
    activeBudgetsCount: number;
    exceededBudgetsCount: number;
    nearLimitBudgetsCount: number;
    activeBudgetsStatus: string;
    upcomingBillsTotal: number;
    openBillsCount: number;
    monthlyGrowthChangePercent: number;
    transactionCount: number;
  };
  incomeVsExpense: Array<{ period: string; income: number; expense: number; net: number }>;
  cashFlowTrend: Array<{
    date: string;
    income: number;
    expense: number;
    netCashFlow: number;
    cumulativeCashFlow: number;
  }>;
  expenseByCategory: Array<{ category: string; amount: number; sharePercent: number }>;
  incomeByCategory: Array<{ category: string; amount: number; sharePercent: number }>;
  accountBalances: Array<{
    account: string;
    accountType: string;
    balance: number;
    nativeBalance: number;
    currency: string;
  }>;
  budgetVsActual: Array<{
    budget: string;
    category: string;
    budgeted: number;
    actual: number;
    usagePercent: number;
    status: string;
  }>;
  monthlySpendingComparison: Array<{ period: string; income: number; expense: number; net: number }>;
  paymentMethodUsage: Array<{ method: string; amount: number; count: number }>;
  recurringVsOnetime: Array<{ label: string; type: string; amount: number }>;
  topExpenseCategories: Array<{ category: string; amount: number; sharePercent: number }>;
  insights: Array<{ key: string; title: string; value: string; severity: string }>;
};

export type ReportSnapshot = {
  reportType: string;
  startDate: string;
  endDate: string;
  reportingCurrency: string;
  currencySymbol: string;
  generatedAt: string;
  includeSummary: boolean;
  includeCharts: boolean;
  includeDetails: boolean;
  summaryMetrics: Array<{ label: string; value: string }>;
  columns: string[];
  rows: Array<Array<string | number>>;
  totalRowCount: number;
  charts?: {
    incomeVsExpense?: Array<{ period: string; income: number; expense: number; net: number }>;
    expenseByCategory?: Array<{ category: string; amount: number; sharePercent: number }>;
    incomeByCategory?: Array<{ category: string; amount: number; sharePercent: number }>;
    cashFlowTrend?: Array<{
      date: string;
      income: number;
      expense: number;
      netCashFlow: number;
      cumulativeCashFlow: number;
    }>;
  };
};

export type SavedFinancialReportItem = {
  id: number;
  name: string;
  reportType: string;
  startDate: string;
  endDate: string;
  accountId: number | null;
  categoryId: number | null;
  transactionType: string;
  reportingCurrency: string;
  currencySymbol: string;
  includeCharts: boolean;
  includeDetails: boolean;
  includeSummary: boolean;
  preferredFormat: "PDF" | "Excel" | "CSV";
  filtersJson: Record<string, unknown>;
  snapshotJson: ReportSnapshot;
  generatedAt: string;
  createdAt: string;
};

export type FinanceBootstrap = {
  defaultCurrency: CurrencyItem;
  currencies: CurrencyItem[];
  categories: TransactionCategoryItem[];
  accounts: FinanceAccountItem[];
  paymentMethods: PaymentMethodItem[];
  tasks: Array<{ id: number; title: string; status: string }>;
};

export const REPORT_TYPE_OPTIONS = [
  "Income Report",
  "Expense Report",
  "Income vs Expense Summary",
  "Cash Flow Report",
  "Account Balance Report",
  "Account Statement Report",
  "Budget Performance Report",
  "Category Spending Report",
  "Category Income Report",
  "Recurring Transactions Report",
  "Bills and Upcoming Payments Report",
  "Achieved Transactions Report",
  "Deleted Transactions Report",
  "Multi-Currency Summary Report",
  "Custom Financial Report",
] as const;

export const ACCOUNT_TYPES = [
  "Cash",
  "Bank Account",
  "Credit Card",
  "Digital Wallet",
  "Savings Account",
  "Other",
] as const;

export const PAYMENT_METHOD_TYPES = [
  "Cash",
  "Debit Card",
  "Credit Card",
  "Bank Transfer",
  "Mobile Payment",
  "Digital Wallet",
  "Other",
] as const;

export function formatMoney(
  amount: number | string | null | undefined,
  symbol = "$",
  precision = 2,
): string {
  const num = typeof amount === "string" ? Number(amount) : (amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const sign = safe < 0 ? "-" : "";
  const formatted = Math.abs(safe).toLocaleString("en-US", {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  });
  return `${sign}${symbol}${formatted}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parsePositiveRecordId(raw: string | undefined): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed <= 2_147_483_647 ? parsed : null;
}

export type FinanceRequestOptions = {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  requestKey?: string;
};

export async function financeRequest<T = void>(
  path: string,
  options: FinanceRequestOptions = {},
): Promise<T> {
  const timeout = AbortSignal.timeout(20_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  try {
    const response = await fetch(`${API_BASE}/finance${path}`, {
      method: options.method || "GET",
      credentials: "include",
      cache: "no-store",
      headers: {
        ...(options.body === undefined || isFormData
          ? {}
          : { "Content-Type": "application/json" }),
        ...(options.requestKey ? { "Idempotency-Key": options.requestKey } : {}),
      },
      body:
        options.body === undefined
          ? undefined
          : isFormData
            ? (options.body as FormData)
            : JSON.stringify(options.body),
      signal,
    });

    if (response.status === 401) {
      throw new DashboardApiError("Your session has expired. Please sign in again.", 401);
    }
    if (response.status === 204) {
      return undefined as T;
    }

    const body = await response.json().catch(() => {
      throw new DashboardApiError(
        "The server returned an invalid response. Please try again.",
        response.status,
      );
    });

    if (!response.ok) {
      const detail = body?.detail;
      const message =
        typeof detail === "string"
          ? detail
          : Array.isArray(detail)
            ? detail.map((item: { msg?: string }) => item.msg || "Invalid value").join(" ")
            : "Unable to process your financial request. Please try again.";
      throw new DashboardApiError(message, response.status);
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

export async function uploadFinanceAttachment(
  file: File,
): Promise<FinanceAttachmentItem> {
  const form = new FormData();
  form.append("file", file);
  return financeRequest<FinanceAttachmentItem>("/attachments", {
    method: "POST",
    body: form,
  });
}

export async function downloadFinanceFile(
  path: string,
  fallbackFilename: string,
  options: { method?: string; body?: unknown } = {},
): Promise<void> {
  const response = await fetch(`${API_BASE}/finance${path}`, {
    method: options.method || "GET",
    credentials: "include",
    headers: options.body ? { "Content-Type": "application/json" } : {},
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (!response.ok) {
    const errJson = await response.json().catch(() => null);
    throw new DashboardApiError(
      errJson?.detail || "Unable to download the requested file.",
      response.status,
    );
  }
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

