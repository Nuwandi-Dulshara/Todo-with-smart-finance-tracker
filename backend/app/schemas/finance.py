from datetime import date as dt_date
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import Field, field_validator, model_validator

from app.schemas import RecordId
from app.schemas.dashboard import DashboardModel

FinanceMoney = Annotated[
    Decimal, Field(gt=0, max_digits=14, decimal_places=2, allow_inf_nan=False)
]
NonNegativeMoney = Annotated[
    Decimal, Field(ge=0, max_digits=14, decimal_places=2, allow_inf_nan=False)
]
SignedMoney = Annotated[
    Decimal, Field(max_digits=14, decimal_places=2, allow_inf_nan=False)
]
ExchangeRateDec = Annotated[
    Decimal, Field(gt=0, max_digits=18, decimal_places=8, allow_inf_nan=False)
]

AccountTypeLiteral = Literal[
    "Cash",
    "Bank Account",
    "Credit Card",
    "Digital Wallet",
    "Savings Account",
    "Other",
]
PaymentMethodTypeLiteral = Literal[
    "Cash",
    "Debit Card",
    "Credit Card",
    "Bank Transfer",
    "Mobile Payment",
    "Digital Wallet",
    "Other",
]
TransactionTypeLiteral = Literal["income", "expense"]
TransactionStatusLiteral = Literal["Completed", "Pending", "Cancelled"]
BudgetPeriodLiteral = Literal["Weekly", "Monthly", "Quarterly", "Yearly", "Custom"]
RecurringFrequencyLiteral = Literal[
    "Daily", "Weekly", "Monthly", "Quarterly", "Yearly", "Custom"
]
RepeatUnitLiteral = Literal["days", "weeks", "months", "years"]
BillPriorityLiteral = Literal["Low", "Medium", "High", "Urgent"]
BillStatusLiteral = Literal["Unpaid", "Partially Paid", "Paid", "Cancelled"]
ReportFormatLiteral = Literal["PDF", "Excel", "CSV"]

REPORT_TYPES = (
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
)
ReportTypeLiteral = Literal[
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
]


# ---------------------------------------------------------------------------
# 1. Currency Management
# ---------------------------------------------------------------------------
class CurrencyCreate(DashboardModel):
    code: str = Field(min_length=2, max_length=10, pattern=r"^[A-Za-z]{2,10}$")
    name: str = Field(min_length=1, max_length=80)
    symbol: str = Field(min_length=1, max_length=10)
    exchange_rate: ExchangeRateDec = Decimal("1.00000000")
    decimal_precision: int = Field(default=2, ge=0, le=6)
    is_default: bool = False
    status: Literal["Active", "Inactive"] = "Active"

    @field_validator("code")
    @classmethod
    def normalize_code(cls, v: str) -> str:
        return v.strip().upper()


class CurrencyUpdate(DashboardModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    symbol: str | None = Field(default=None, min_length=1, max_length=10)
    exchange_rate: ExchangeRateDec | None = None
    decimal_precision: int | None = Field(default=None, ge=0, le=6)
    is_default: bool | None = None
    status: Literal["Active", "Inactive"] | None = None


class ExchangeRateHistoryResponse(DashboardModel):
    id: int
    currency_id: int
    currency_code: str
    base_currency_code: str
    rate: float
    source: str
    recorded_at: str


class CurrencyResponse(DashboardModel):
    id: int
    code: str
    name: str
    symbol: str
    exchange_rate: float
    decimal_precision: int
    is_default: bool
    rate_source: str
    status: str
    base_currency_code: str
    transaction_count: int = 0
    account_count: int = 0
    last_updated_at: str
    created_at: str


class CurrencyConvertRequest(DashboardModel):
    from_currency: str = Field(min_length=2, max_length=10)
    to_currency: str = Field(min_length=2, max_length=10)
    amount: FinanceMoney


class CurrencyConvertResponse(DashboardModel):
    from_currency: str
    to_currency: str
    amount: float
    converted_amount: float
    exchange_rate_used: float
    precision: int


class LiveRatesSyncResponse(DashboardModel):
    updated_count: int
    base_currency: str
    source: str
    updated_codes: list[str]
    message: str


# ---------------------------------------------------------------------------
# 2. Transaction Categories
# ---------------------------------------------------------------------------
class TransactionCategoryCreate(DashboardModel):
    name: str = Field(min_length=1, max_length=60)
    transaction_type: TransactionTypeLiteral
    description: str = Field(default="", max_length=2000)
    color: str = Field(default="#6366f1", max_length=20)
    icon: str = Field(default="Tag", max_length=40)
    status: Literal["Active", "Inactive"] = "Active"


class TransactionCategoryUpdate(DashboardModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    transaction_type: TransactionTypeLiteral | None = None
    description: str | None = Field(default=None, max_length=2000)
    color: str | None = Field(default=None, max_length=20)
    icon: str | None = Field(default=None, max_length=40)
    status: Literal["Active", "Inactive"] | None = None


class TransactionCategoryResponse(DashboardModel):
    id: int
    name: str
    transaction_type: str
    description: str
    color: str
    icon: str
    status: str
    transaction_count: int = 0
    total_amount: float = 0.0
    reporting_currency: str = "USD"
    budget_count: int = 0
    created_at: str
    updated_at: str


# ---------------------------------------------------------------------------
# 3. Accounts, Payment Methods & Transfers
# ---------------------------------------------------------------------------
class FinanceAccountCreate(DashboardModel):
    name: str = Field(min_length=1, max_length=80)
    account_type: AccountTypeLiteral = "Bank Account"
    currency_code: str = Field(default="USD", min_length=2, max_length=10)
    opening_balance: SignedMoney = Decimal("0.00")
    institution: str = Field(default="", max_length=120)
    account_number_masked: str = Field(default="", max_length=30)
    color: str = Field(default="#3b82f6", max_length=20)
    is_default: bool = False
    description: str = Field(default="", max_length=2000)
    status: Literal["Active", "Inactive"] = "Active"

    @field_validator("currency_code")
    @classmethod
    def normalize_curr(cls, v: str) -> str:
        return v.strip().upper()


class FinanceAccountUpdate(DashboardModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    account_type: AccountTypeLiteral | None = None
    currency_code: str | None = Field(default=None, min_length=2, max_length=10)
    opening_balance: SignedMoney | None = None
    institution: str | None = Field(default=None, max_length=120)
    account_number_masked: str | None = Field(default=None, max_length=30)
    color: str | None = Field(default=None, max_length=20)
    is_default: bool | None = None
    description: str | None = Field(default=None, max_length=2000)
    status: Literal["Active", "Inactive"] | None = None


class AccountBalanceAdjustRequest(DashboardModel):
    target_balance: SignedMoney
    reason: str = Field(
        default="Manual balance reconciliation", min_length=1, max_length=500
    )
    adjustment_date: dt_date | None = None


class FinanceAccountResponse(DashboardModel):
    id: int
    name: str
    account_type: str
    currency_code: str
    currency_symbol: str
    opening_balance: float
    current_balance: float
    converted_balance: float
    reporting_currency: str
    inflow_total: float
    outflow_total: float
    institution: str
    account_number_masked: str
    color: str
    is_default: bool
    description: str
    status: str
    transaction_count: int = 0
    payment_method_count: int = 0
    created_at: str
    updated_at: str


class PaymentMethodCreate(DashboardModel):
    name: str = Field(min_length=1, max_length=80)
    method_type: PaymentMethodTypeLiteral = "Debit Card"
    linked_account_id: RecordId | None = None
    description: str = Field(default="", max_length=2000)
    status: Literal["Active", "Inactive"] = "Active"


class PaymentMethodUpdate(DashboardModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    method_type: PaymentMethodTypeLiteral | None = None
    linked_account_id: RecordId | None = None
    clear_linked_account: bool = False
    description: str | None = Field(default=None, max_length=2000)
    status: Literal["Active", "Inactive"] | None = None


class PaymentMethodResponse(DashboardModel):
    id: int
    name: str
    method_type: str
    linked_account_id: int | None
    linked_account_name: str
    description: str
    status: str
    transaction_count: int = 0
    created_at: str
    updated_at: str


class AccountTransferCreate(DashboardModel):
    from_account_id: RecordId
    to_account_id: RecordId
    amount: FinanceMoney
    exchange_rate: ExchangeRateDec | None = None
    fee_amount: NonNegativeMoney = Decimal("0.00")
    transfer_date: dt_date
    reference_number: str = Field(default="", max_length=100)
    description: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def validate_distinct(self):
        if self.from_account_id == self.to_account_id:
            raise ValueError("Source and destination accounts must be different.")
        return self


class AccountTransferResponse(DashboardModel):
    id: int
    from_account_id: int
    from_account_name: str
    to_account_id: int
    to_account_name: str
    amount: float
    from_currency: str
    to_currency: str
    exchange_rate: float
    converted_amount: float
    fee_amount: float
    transfer_date: str
    reference_number: str
    description: str
    outflow_tx_id: int | None
    inflow_tx_id: int | None
    fee_tx_id: int | None
    status: str
    created_at: str


# ---------------------------------------------------------------------------
# 4. Attachments
# ---------------------------------------------------------------------------
class FinanceAttachmentResponse(DashboardModel):
    id: int
    original_name: str
    content_type: str
    size_bytes: int
    download_url: str
    created_at: str


# ---------------------------------------------------------------------------
# 5. Transactions (All, Income, Expense, Achieved, Deleted)
# ---------------------------------------------------------------------------
class FinanceTransactionCreate(DashboardModel):
    title: str = Field(min_length=1, max_length=120)
    type: TransactionTypeLiteral
    category_id: RecordId | None = None
    category: str | None = Field(default=None, max_length=60)
    account_id: RecordId | None = None
    payment_method_id: RecordId | None = None
    amount: FinanceMoney
    currency_code: str | None = Field(default=None, min_length=2, max_length=10)
    exchange_rate: ExchangeRateDec | None = None
    account_exchange_rate: ExchangeRateDec | None = None
    date: dt_date
    transaction_time: str = Field(default="", max_length=5)
    status: TransactionStatusLiteral = "Completed"
    reference_number: str = Field(default="", max_length=100)
    description: str = Field(default="", max_length=5000)
    party: str = Field(default="", max_length=160)
    notes: str = Field(default="", max_length=5000)
    attachment_id: RecordId | None = None
    task_id: RecordId | None = None

    @field_validator("transaction_time")
    @classmethod
    def validate_time(cls, v: str) -> str:
        if v and (len(v) != 5 or v[2] != ":"):
            raise ValueError("Time must be in HH:MM format.")
        if v:
            hh, mm = v.split(":")
            if not (
                hh.isdigit()
                and mm.isdigit()
                and 0 <= int(hh) <= 23
                and 0 <= int(mm) <= 59
            ):
                raise ValueError("Time must be a valid 24-hour HH:MM value.")
        return v

    @model_validator(mode="after")
    def validate_task_expense_rule(self):
        if self.type == "income" and self.task_id is not None:
            raise ValueError("Only expense transactions can be linked to a task.")
        return self


class FinanceTransactionUpdate(DashboardModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    type: TransactionTypeLiteral | None = None
    category_id: RecordId | None = None
    category: str | None = Field(default=None, max_length=60)
    account_id: RecordId | None = None
    payment_method_id: RecordId | None = None
    clear_payment_method: bool = False
    amount: FinanceMoney | None = None
    currency_code: str | None = Field(default=None, min_length=2, max_length=10)
    exchange_rate: ExchangeRateDec | None = None
    account_exchange_rate: ExchangeRateDec | None = None
    date: dt_date | None = None
    transaction_time: str | None = Field(default=None, max_length=5)
    status: TransactionStatusLiteral | None = None
    reference_number: str | None = Field(default=None, max_length=100)
    description: str | None = Field(default=None, max_length=5000)
    party: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=5000)
    attachment_id: RecordId | None = None
    clear_attachment: bool = False
    task_id: RecordId | None = None
    clear_task: bool = False

    @field_validator("transaction_time")
    @classmethod
    def validate_time(cls, v: str | None) -> str | None:
        if v:
            if len(v) != 5 or v[2] != ":":
                raise ValueError("Time must be in HH:MM format.")
            hh, mm = v.split(":")
            if not (
                hh.isdigit()
                and mm.isdigit()
                and 0 <= int(hh) <= 23
                and 0 <= int(mm) <= 59
            ):
                raise ValueError("Time must be a valid 24-hour HH:MM value.")
        return v


class FinanceTransactionStatusPatch(DashboardModel):
    status: TransactionStatusLiteral


class BulkTransactionActionRequest(DashboardModel):
    ids: list[RecordId] = Field(min_length=1, max_length=200)
    action: Literal["archive", "unarchive", "delete", "restore", "permanent_delete"]


class FinanceTransactionResponse(DashboardModel):
    id: int
    title: str
    type: str
    category: str
    category_id: int | None
    category_color: str = "#6366f1"
    account_id: int | None
    account_name: str = ""
    payment_method_id: int | None
    payment_method_name: str = ""
    amount: float
    currency_code: str
    currency_symbol: str = "$"
    account_currency_code: str
    account_amount: float
    exchange_rate: float
    reporting_currency: str
    converted_amount: float
    date: str
    transaction_time: str
    status: str
    reference_number: str
    description: str
    party: str
    notes: str
    attachment: FinanceAttachmentResponse | None = None
    task_id: int | None
    task_title: str = ""
    is_transfer: bool
    transfer_id: int | None
    transfer_direction: str | None
    recurring_tx_id: int | None
    recurring_title: str = ""
    bill_id: int | None
    bill_name: str = ""
    completed_at: str | None
    is_archived: bool
    archived_at: str | None
    bucket: str
    previous_status: str | None
    previous_bucket: str | None
    deleted_at: str | None
    created_at: str
    updated_at: str


class TransactionSummaryCards(DashboardModel):
    reporting_currency: str
    currency_symbol: str
    total_income: float
    total_expenses: float
    net_balance: float
    this_month_income: float
    this_month_expenses: float
    pending_count: int
    pending_amount: float
    completed_count: int
    archived_count: int
    deleted_count: int
    average_income: float = 0.0
    average_expense: float = 0.0
    highest_category: str = "—"
    highest_category_amount: float = 0.0


class TransactionListResponse(DashboardModel):
    items: list[FinanceTransactionResponse]
    total: int
    page: int
    page_size: int
    summary: TransactionSummaryCards
    monthly_series: list[dict[str, Any]] = Field(default_factory=list)
    category_breakdown: list[dict[str, Any]] = Field(default_factory=list)
    account_breakdown: list[dict[str, Any]] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# 6. Budget Management
# ---------------------------------------------------------------------------
class FinanceBudgetCreate(DashboardModel):
    name: str = Field(min_length=1, max_length=120)
    category_id: RecordId
    account_id: RecordId | None = None
    amount: FinanceMoney
    currency_code: str = Field(default="USD", min_length=2, max_length=10)
    period_type: BudgetPeriodLiteral = "Monthly"
    start_date: dt_date
    end_date: dt_date
    alert_threshold: int = Field(default=80, ge=1, le=100)
    notifications_enabled: bool = True
    auto_renew: bool = False
    description: str = Field(default="", max_length=2000)
    status: Literal["Active", "Expired", "Archived"] = "Active"

    @field_validator("currency_code")
    @classmethod
    def normalize_curr(cls, v: str) -> str:
        return v.strip().upper()

    @model_validator(mode="after")
    def validate_dates(self):
        if self.end_date < self.start_date:
            raise ValueError("Budget end date cannot be earlier than start date.")
        return self


class FinanceBudgetUpdate(DashboardModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    category_id: RecordId | None = None
    account_id: RecordId | None = None
    clear_account: bool = False
    amount: FinanceMoney | None = None
    currency_code: str | None = Field(default=None, min_length=2, max_length=10)
    period_type: BudgetPeriodLiteral | None = None
    start_date: dt_date | None = None
    end_date: dt_date | None = None
    alert_threshold: int | None = Field(default=None, ge=1, le=100)
    notifications_enabled: bool | None = None
    auto_renew: bool | None = None
    description: str | None = Field(default=None, max_length=2000)
    status: Literal["Active", "Expired", "Archived"] | None = None


class FinanceBudgetResponse(DashboardModel):
    id: int
    name: str
    category_id: int
    category_name: str
    category_color: str
    account_id: int | None
    account_name: str
    amount: float
    spent_amount: float
    remaining_amount: float
    usage_percent: float
    currency_code: str
    currency_symbol: str
    converted_amount: float
    converted_spent: float
    reporting_currency: str
    period_type: str
    start_date: str
    end_date: str
    alert_threshold: int
    notifications_enabled: bool
    auto_renew: bool
    health_status: str  # Healthy | Near Limit | Exceeded | Expired | Archived
    status: str
    description: str
    matching_transaction_count: int = 0
    created_at: str
    updated_at: str


class BudgetSummaryResponse(DashboardModel):
    reporting_currency: str
    currency_symbol: str
    total_budgeted: float
    total_spent: float
    total_remaining: float
    active_count: int
    near_limit_count: int
    exceeded_count: int
    budgets: list[FinanceBudgetResponse]


# ---------------------------------------------------------------------------
# 7. Recurring Transactions
# ---------------------------------------------------------------------------
class RecurringTransactionCreate(DashboardModel):
    title: str = Field(min_length=1, max_length=120)
    type: TransactionTypeLiteral
    category_id: RecordId
    account_id: RecordId
    payment_method_id: RecordId | None = None
    amount: FinanceMoney
    currency_code: str = Field(default="USD", min_length=2, max_length=10)
    party: str = Field(default="", max_length=160)
    start_date: dt_date
    frequency: RecurringFrequencyLiteral = "Monthly"
    repeat_interval: int = Field(default=1, ge=1, le=365)
    repeat_unit: RepeatUnitLiteral = "months"
    days_of_week: list[int] = Field(default_factory=list)
    day_of_month: int | None = Field(default=None, ge=1, le=31)
    end_type: Literal["never", "on_date", "after_count"] = "never"
    end_date: dt_date | None = None
    max_occurrences: int | None = Field(default=None, ge=1, le=1000)
    auto_complete: bool = False
    reminder_days_before: int = Field(default=0, ge=0, le=90)
    description: str = Field(default="", max_length=5000)
    timezone: str = Field(default="UTC", max_length=64)
    status: Literal["Active", "Paused"] = "Active"

    @field_validator("currency_code")
    @classmethod
    def normalize_curr(cls, v: str) -> str:
        return v.strip().upper()

    @field_validator("days_of_week")
    @classmethod
    def validate_days(cls, v: list[int]) -> list[int]:
        cleaned = sorted(set(v))
        if any(day < 0 or day > 6 for day in cleaned):
            raise ValueError("Days of week must be between 0 (Mon) and 6 (Sun).")
        return cleaned

    @model_validator(mode="after")
    def validate_end_rules(self):
        if self.end_type == "on_date":
            if self.end_date is None:
                raise ValueError("End date is required when end_type is on_date.")
            if self.end_date < self.start_date:
                raise ValueError("End date cannot be earlier than start date.")
        elif self.end_type == "after_count" and not self.max_occurrences:
            raise ValueError(
                "Maximum occurrences is required when end_type is after_count."
            )
        return self


class RecurringTransactionUpdate(DashboardModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    type: TransactionTypeLiteral | None = None
    category_id: RecordId | None = None
    account_id: RecordId | None = None
    payment_method_id: RecordId | None = None
    clear_payment_method: bool = False
    amount: FinanceMoney | None = None
    currency_code: str | None = Field(default=None, min_length=2, max_length=10)
    party: str | None = Field(default=None, max_length=160)
    start_date: dt_date | None = None
    frequency: RecurringFrequencyLiteral | None = None
    repeat_interval: int | None = Field(default=None, ge=1, le=365)
    repeat_unit: RepeatUnitLiteral | None = None
    days_of_week: list[int] | None = None
    day_of_month: int | None = Field(default=None, ge=1, le=31)
    end_type: Literal["never", "on_date", "after_count"] | None = None
    end_date: dt_date | None = None
    max_occurrences: int | None = Field(default=None, ge=1, le=1000)
    auto_complete: bool | None = None
    reminder_days_before: int | None = Field(default=None, ge=0, le=90)
    description: str | None = Field(default=None, max_length=5000)
    timezone: str | None = Field(default=None, max_length=64)
    status: Literal["Active", "Paused", "Completed", "Stopped"] | None = None


class RecurringTransactionResponse(DashboardModel):
    id: int
    title: str
    type: str
    category_id: int | None
    category: str
    account_id: int | None
    account_name: str
    payment_method_id: int | None
    payment_method_name: str
    amount: float
    currency_code: str
    currency_symbol: str
    converted_amount: float
    reporting_currency: str
    party: str
    start_date: str
    frequency: str
    schedule_summary: str
    repeat_interval: int
    repeat_unit: str
    days_of_week: list[int]
    day_of_month: int | None
    end_type: str
    end_date: str | None
    max_occurrences: int | None
    occurrences_generated: int
    next_occurrence_date: str | None
    last_generated_date: str | None
    auto_complete: bool
    reminder_days_before: int
    description: str
    timezone: str
    status: str
    upcoming_dates: list[str] = Field(default_factory=list)
    created_at: str
    updated_at: str


# ---------------------------------------------------------------------------
# 8. Bills & Upcoming Transactions
# ---------------------------------------------------------------------------
class FinanceBillCreate(DashboardModel):
    name: str = Field(min_length=1, max_length=120)
    category_id: RecordId
    payee: str = Field(default="", max_length=160)
    amount: FinanceMoney
    currency_code: str = Field(default="USD", min_length=2, max_length=10)
    expected_account_id: RecordId | None = None
    payment_method_id: RecordId | None = None
    issue_date: dt_date | None = None
    due_date: dt_date
    priority: BillPriorityLiteral = "Medium"
    reference_number: str = Field(default="", max_length=100)
    is_recurring: bool = False
    recurrence_frequency: Literal["Weekly", "Monthly", "Quarterly", "Yearly"] | None = (
        None
    )
    reminder_days_before: int = Field(default=3, ge=0, le=90)
    attachment_id: RecordId | None = None
    description: str = Field(default="", max_length=5000)

    @field_validator("currency_code")
    @classmethod
    def normalize_curr(cls, v: str) -> str:
        return v.strip().upper()

    @model_validator(mode="after")
    def validate_bill(self):
        if self.issue_date and self.due_date < self.issue_date:
            raise ValueError("Due date cannot be earlier than issue date.")
        if self.is_recurring and not self.recurrence_frequency:
            self.recurrence_frequency = "Monthly"
        return self


class FinanceBillUpdate(DashboardModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    category_id: RecordId | None = None
    payee: str | None = Field(default=None, max_length=160)
    amount: FinanceMoney | None = None
    currency_code: str | None = Field(default=None, min_length=2, max_length=10)
    expected_account_id: RecordId | None = None
    clear_expected_account: bool = False
    payment_method_id: RecordId | None = None
    clear_payment_method: bool = False
    issue_date: dt_date | None = None
    due_date: dt_date | None = None
    priority: BillPriorityLiteral | None = None
    reference_number: str | None = Field(default=None, max_length=100)
    is_recurring: bool | None = None
    recurrence_frequency: Literal["Weekly", "Monthly", "Quarterly", "Yearly"] | None = (
        None
    )
    reminder_days_before: int | None = Field(default=None, ge=0, le=90)
    attachment_id: RecordId | None = None
    clear_attachment: bool = False
    description: str | None = Field(default=None, max_length=5000)
    status: BillStatusLiteral | None = None


class BillPayRequest(DashboardModel):
    amount: FinanceMoney
    account_id: RecordId
    payment_method_id: RecordId | None = None
    payment_date: dt_date
    reference_number: str = Field(default="", max_length=100)
    notes: str = Field(default="", max_length=2000)


class BillRescheduleRequest(DashboardModel):
    due_date: dt_date
    reason: str = Field(default="", max_length=500)


class BillPaymentHistoryItem(DashboardModel):
    id: int
    bill_id: int
    transaction_id: int | None
    amount: float
    currency_code: str
    account_id: int
    account_name: str
    payment_method_id: int | None
    payment_method_name: str
    payment_date: str
    reference_number: str
    notes: str
    created_at: str


class FinanceBillResponse(DashboardModel):
    id: int
    name: str
    category_id: int | None
    category: str
    payee: str
    amount: float
    paid_amount: float
    remaining_balance: float
    currency_code: str
    currency_symbol: str
    converted_remaining: float
    reporting_currency: str
    expected_account_id: int | None
    expected_account_name: str
    payment_method_id: int | None
    payment_method_name: str
    issue_date: str | None
    due_date: str
    days_until_due: int
    priority: str
    reference_number: str
    is_recurring: bool
    recurrence_frequency: str | None
    reminder_days_before: int
    reminder_date: str | None
    attachment: FinanceAttachmentResponse | None = None
    description: str
    status: str
    display_status: (
        str  # Overdue | Due Today | Unpaid | Partially Paid | Paid | Cancelled
    )
    paid_at: str | None
    payments: list[BillPaymentHistoryItem] = Field(default_factory=list)
    created_at: str
    updated_at: str


class BillsOverviewResponse(DashboardModel):
    reporting_currency: str
    currency_symbol: str
    overdue_count: int
    overdue_amount: float
    due_today_count: int
    due_today_amount: float
    due_this_week_count: int
    due_this_week_amount: float
    due_this_month_count: int
    due_this_month_amount: float
    paid_this_month_count: int
    paid_this_month_amount: float
    total_upcoming_obligations: float
    bills: list[FinanceBillResponse]
    upcoming_recurring: list[dict[str, Any]] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# 9. Transaction History
# ---------------------------------------------------------------------------
class TransactionActivityResponse(DashboardModel):
    id: int
    record_type: str
    record_id: int | None
    transaction_id: int | None
    display_id: int
    record_title: str
    account_name: str
    category_name: str
    activity_type: str
    description: str
    previous_value: str
    new_value: str
    changed_fields: dict[str, Any]
    performed_by: str
    record_available: bool = False
    record_route: str | None = None
    created_at: str


class TransactionHistoryListResponse(DashboardModel):
    items: list[TransactionActivityResponse]
    total: int
    page: int
    page_size: int
    activity_types: list[str]


# ---------------------------------------------------------------------------
# 10. Financial Analytics & Reports
# ---------------------------------------------------------------------------
class FinancialAnalyticsResponse(DashboardModel):
    reporting_currency: str
    currency_symbol: str
    start_date: str
    end_date: str
    summary: dict[str, Any]
    income_vs_expense: list[dict[str, Any]]
    cash_flow_trend: list[dict[str, Any]]
    expense_by_category: list[dict[str, Any]]
    income_by_category: list[dict[str, Any]]
    account_balances: list[dict[str, Any]]
    budget_vs_actual: list[dict[str, Any]]
    monthly_spending_comparison: list[dict[str, Any]]
    payment_method_usage: list[dict[str, Any]]
    recurring_vs_onetime: list[dict[str, Any]]
    top_expense_categories: list[dict[str, Any]]
    insights: list[dict[str, Any]]


class FinancialReportGenerateRequest(DashboardModel):
    name: str = Field(default="", max_length=140)
    report_type: ReportTypeLiteral
    start_date: dt_date
    end_date: dt_date
    account_id: RecordId | None = None
    category_id: RecordId | None = None
    transaction_type: Literal["all", "income", "expense"] = "all"
    reporting_currency: str | None = Field(default=None, min_length=2, max_length=10)
    include_charts: bool = True
    include_details: bool = True
    include_summary: bool = True
    preferred_format: ReportFormatLiteral = "PDF"
    save_report: bool = False

    @model_validator(mode="after")
    def validate_range(self):
        if self.end_date < self.start_date:
            raise ValueError("Report end date cannot be earlier than start date.")
        return self


class SavedFinancialReportResponse(DashboardModel):
    id: int
    name: str
    report_type: str
    start_date: str
    end_date: str
    account_id: int | None
    category_id: int | None
    transaction_type: str
    reporting_currency: str
    currency_symbol: str
    include_charts: bool
    include_details: bool
    include_summary: bool
    preferred_format: str
    filters_json: dict[str, Any]
    snapshot_json: dict[str, Any]
    generated_at: str
    created_at: str


class FinanceWorkspaceBootstrapResponse(DashboardModel):
    default_currency: CurrencyResponse
    currencies: list[CurrencyResponse]
    categories: list[TransactionCategoryResponse]
    accounts: list[FinanceAccountResponse]
    payment_methods: list[PaymentMethodResponse]
    tasks: list[dict[str, Any]]
