# Implement Finance & Expense Management Module

Implement the following features within the existing Finance & Expense Management module.

Maintain the existing application theme, font sizes, sidebar, page layout, routing system, and backend architecture.

# 1. All Transactions

Location: `frontend/src/pages/Finance-management/all-transactions/`

## 1.1. Index Page

- Page title: **All Transactions**
- Add Transaction button.
- Export Transactions button.
- Search bar to search transactions by name or reference.
- Filter by:
  - Transaction Type (Income or Expense)
  - Category
  - Account
  - Payment Method
  - Currency
  - Status
  - Date Range
  - Amount Range
- Clear Filters button.

## 1.2. Summary Cards

- Total Income
- Total Expenses
- Net Balance
- Total Transactions

## 1.3. Transactions Table

Display the following columns:

- ID
- Transaction Name
- Transaction Type
- Category
- Account
- Payment Method
- Amount
- Currency
- Transaction Date
- Status
- Actions

Actions:

- View
- Edit
- Duplicate
- Archive
- Delete

Include sorting, pagination, and an empty-state message.

## 1.4. Create Page

- Page title: **Add Transaction**

Form fields:

- Transaction Name (required).
- Transaction Type (Income or Expense).
- Category (required).
- Amount (required).
- Currency (required).
- Account (required).
- Payment Method.
- Transaction Date (required).
- Transaction Time (optional).
- Status (Pending, Completed, or Cancelled).
- Reference Number (optional).
- Description (optional).
- Receipt Attachment (optional).
- Linked Task (optional).
- Notes (optional).

Buttons:

- Save Transaction
- Cancel

## 1.5. Update Page

- Page title: **Update Transaction**
- Automatically populate existing transaction details.
- Allow users to update transaction information.
- Recalculate affected account balances and budgets.

Buttons:

- Update Transaction
- Cancel

## 1.6. View Transaction Page

- Page title: **Transaction Details**
- Display complete transaction information.
- Display receipt attachments.
- Display linked task information.
- Display transaction activity history.

Buttons:

- Edit Transaction
- Delete Transaction
- Back

## 1.7. Delete Confirmation

Use SweetAlert2 for the confirmation modal.

- Title: "Are you sure?"
- Message: "Are you sure you want to delete this transaction?"
- Buttons: "Yes, Delete" and "Cancel".
- Move the transaction to Deleted Transactions.
- Recalculate affected account balances and budgets.

## 1.8. Implementation Requirements

- Create separate components:
  - `AllTransactions.tsx`
  - `CreateTransaction.tsx`
  - `UpdateTransaction.tsx`
  - `ViewTransaction.tsx`
  - `TransactionSummary.tsx`
- Implement complete backend CRUD operations.
- Automatically synchronize income and expense records.
- Prevent duplicate transaction submissions.
- Use a single transaction model for income and expenses.


# 2. Transaction Categories

Location: `frontend/src/pages/Finance-management/transaction-categories/`

## 2.1. Index Page

- Page title: **Transaction Categories**
- Add Category button.
- Search bar to search categories by name.
- Filter by transaction type and created date.

Display the following columns:

- ID
- Category Name
- Transaction Type
- Description
- Total Transactions
- Created Date
- Actions

Actions:

- Edit
- Delete

Include pagination and an empty-state message.

## 2.2. Create Page

- Page title: **Add Transaction Category**

Form fields:

- Category Name (required).
- Transaction Type (Income or Expense).
- Description (optional).
- Category Color (optional).
- Category Icon (optional).

Buttons:

- Save Category
- Cancel

## 2.3. Update Page

- Page title: **Update Transaction Category**
- Automatically populate existing category details.

Buttons:

- Update Category
- Cancel

## 2.4. Delete Confirmation

- Use SweetAlert2.
- Prevent deletion if the category is associated with existing transactions, budgets, or recurring transactions.
- Display an appropriate warning.

## 2.5. Implementation Requirements

- Create separate components:
  - `TransactionCategories.tsx`
  - `CreateTransactionCategory.tsx`
  - `UpdateTransactionCategory.tsx`
- Ensure category names are unique per user and transaction type.
- Display only relevant categories when creating income or expense transactions.
- Connect categories with budgets, analytics, and reports.


# 3. Income Management

Location: `frontend/src/pages/Finance-management/income-management/`

## 3.1. Index Page

- Page title: **Income Management**
- Add Income button.
- Search bar.
- Filter by category, account, payment method, currency, status, and date range.

## 3.2. Summary Cards

- Total Income
- Income Today
- Income This Month
- Income This Year

## 3.3. Income Table

Display the following columns:

- ID
- Income Name
- Income Category
- Income Source
- Account
- Amount
- Currency
- Received Date
- Status
- Actions

Actions:

- View
- Edit
- Duplicate
- Archive
- Delete

## 3.4. Create Page

- Page title: **Add Income**

Form fields:

- Income Name (required).
- Income Category (required).
- Income Source (optional).
- Amount (required).
- Currency.
- Receiving Account.
- Payment Method.
- Received Date.
- Status.
- Description (optional).
- Reference Number (optional).
- Attachment (optional).
- Notes (optional).

Buttons:

- Save Income
- Cancel

## 3.5. Update Page

- Page title: **Update Income**
- Automatically populate existing income details.

Buttons:

- Update Income
- Cancel

## 3.6. Income Analytics

- Income by category.
- Income by source.
- Monthly income trends.
- Income by account.
- Income growth comparison.

## 3.7. Implementation Requirements

- Create separate components:
  - `IncomeManagement.tsx`
  - `CreateIncome.tsx`
  - `UpdateIncome.tsx`
  - `ViewIncome.tsx`
  - `IncomeSummary.tsx`
- Automatically update account balances for completed income.
- Synchronize income records with All Transactions.
- Reuse the existing transaction model and API.
- Do not create duplicate income records.


# 4. Expense Management

Location: `frontend/src/pages/Finance-management/expense-management/`

## 4.1. Index Page

- Page title: **Expense Management**
- Add Expense button.
- Search bar.
- Filter by category, account, payment method, currency, status, and date range.

## 4.2. Summary Cards

- Total Expenses
- Expenses Today
- Expenses This Month
- Expenses This Year

## 4.3. Expense Table

Display the following columns:

- ID
- Expense Name
- Expense Category
- Merchant or Payee
- Account
- Payment Method
- Amount
- Currency
- Expense Date
- Status
- Actions

Actions:

- View
- Edit
- Duplicate
- Archive
- Delete

## 4.4. Create Page

- Page title: **Add Expense**

Form fields:

- Expense Name (required).
- Expense Category (required).
- Merchant or Payee (optional).
- Amount (required).
- Currency.
- Payment Account.
- Payment Method.
- Expense Date.
- Status.
- Description (optional).
- Receipt Attachment (optional).
- Linked Task (optional).
- Notes (optional).

Buttons:

- Save Expense
- Cancel

## 4.5. Update Page

- Page title: **Update Expense**
- Automatically populate existing expense details.

Buttons:

- Update Expense
- Cancel

## 4.6. Expense Analytics

- Expenses by category.
- Expenses by merchant.
- Daily and monthly spending trends.
- Expenses by payment method.
- Highest spending categories.
- Budget versus actual spending.

## 4.7. Implementation Requirements

- Create separate components:
  - `ExpenseManagement.tsx`
  - `CreateExpense.tsx`
  - `UpdateExpense.tsx`
  - `ViewExpense.tsx`
  - `ExpenseSummary.tsx`
- Automatically deduct completed expenses from account balances.
- Automatically update applicable budget usage.
- Synchronize expense records with All Transactions.
- Support multiple expenses linked to a task.
- Reuse the existing transaction model and API.


# 5. Budget Management

Location: `frontend/src/pages/Finance-management/budget-management/`

## 5.1. Index Page

- Page title: **Budget Management**
- Add Budget button.
- Search bar.
- Filter by category, budget period, account, and status.

## 5.2. Summary Cards

- Total Budget
- Total Spent
- Remaining Budget
- Exceeded Budgets

## 5.3. Budget Table

Display the following columns:

- ID
- Budget Name
- Category
- Budget Period
- Budget Amount
- Spent Amount
- Remaining Amount
- Usage Percentage
- Progress Bar
- Status
- Actions

Actions:

- View
- Edit
- Duplicate
- Delete

## 5.4. Create Page

- Page title: **Add Budget**

Form fields:

- Budget Name (required).
- Expense Category.
- Account (optional).
- Budget Amount (required).
- Currency.
- Budget Period:
  - Weekly
  - Monthly
  - Quarterly
  - Yearly
  - Custom
- Start Date.
- End Date.
- Alert Threshold Percentage.
- Enable Budget Notifications.
- Automatically Renew Budget.
- Description (optional).

Buttons:

- Save Budget
- Cancel

## 5.5. Update Page

- Page title: **Update Budget**
- Automatically populate existing budget details.

Buttons:

- Update Budget
- Cancel

## 5.6. Budget Details Page

Display:

- Allocated budget.
- Actual spending.
- Remaining budget.
- Budget usage percentage.
- Budget progress bar.
- Related expense transactions.
- Spending trends.
- Budget alerts.

## 5.7. Budget Alerts

- Notify users when spending reaches the configured threshold.
- Notify users when spending reaches 100%.
- Highlight exceeded budgets.
- Prevent duplicate notifications for the same threshold.

## 5.8. Implementation Requirements

- Create separate components:
  - `BudgetManagement.tsx`
  - `CreateBudget.tsx`
  - `UpdateBudget.tsx`
  - `ViewBudget.tsx`
  - `BudgetProgress.tsx`
  - `BudgetSummary.tsx`
- Automatically calculate budget usage from completed expenses.
- Recalculate budgets when expenses are updated, deleted, or restored.
- Exclude pending and cancelled expenses from actual spending.
- Implement automatic budget renewal.
- Prevent accidental duplicate or overlapping budgets.
- Preserve historical budget records.


# 6. Account and Payment Methods

Location: `frontend/src/pages/Finance-management/accounts-payment-methods/`

## 6.1. Index Page

- Page title: **Accounts and Payment Methods**

Tabs:

- Accounts
- Payment Methods
- Account Transfers

## 6.2. Accounts Section

- Add Account button.
- Search bar.
- Filter by account type, currency, and status.

Display the following columns:

- ID
- Account Name
- Account Type
- Currency
- Opening Balance
- Current Balance
- Status
- Actions

Actions:

- View
- Edit
- Transfer Funds
- Deactivate
- Delete

## 6.3. Create Account Page

- Page title: **Add Account**

Form fields:

- Account Name (required).
- Account Type:
  - Cash
  - Bank Account
  - Credit Card
  - Digital Wallet
  - Savings Account
  - Other
- Currency.
- Opening Balance.
- Financial Institution (optional).
- Account Color (optional).
- Description (optional).
- Status.

Buttons:

- Save Account
- Cancel

Do not request or store banking passwords, PINs, or CVV numbers.

## 6.4. Update Account Page

- Page title: **Update Account**
- Automatically populate existing account details.
- Use adjustment transactions for balance corrections instead of directly overwriting calculated balances.

Buttons:

- Update Account
- Cancel

## 6.5. Payment Methods Section

- Add Payment Method button.
- Search bar.
- Filter by payment method type and status.

Display the following columns:

- ID
- Payment Method Name
- Payment Method Type
- Linked Account
- Status
- Created Date
- Actions

## 6.6. Create Payment Method Page

Form fields:

- Payment Method Name.
- Payment Method Type:
  - Cash
  - Debit Card
  - Credit Card
  - Bank Transfer
  - Mobile Payment
  - Digital Wallet
  - Other
- Linked Account (optional).
- Description (optional).
- Status.

Buttons:

- Save Payment Method
- Cancel

## 6.7. Account Transfer Page

- Page title: **Transfer Funds**

Form fields:

- From Account.
- To Account.
- Transfer Amount.
- Exchange Rate (for different currencies).
- Transfer Fee (optional).
- Transfer Date.
- Description (optional).

Buttons:

- Transfer Funds
- Cancel

## 6.8. Implementation Requirements

- Create separate components:
  - `AccountsPaymentMethods.tsx`
  - `CreateAccount.tsx`
  - `UpdateAccount.tsx`
  - `ViewAccount.tsx`
  - `PaymentMethods.tsx`
  - `CreatePaymentMethod.tsx`
  - `UpdatePaymentMethod.tsx`
  - `AccountTransfers.tsx`
  - `CreateAccountTransfer.tsx`
- Automatically calculate account balances.
- Record transfers as linked debit and credit entries.
- Do not count account transfers as income or expenses.
- Record transfer fees separately as expenses.
- Prevent transfers to the same account.
- Validate available balances where applicable.
- Prevent deletion of accounts and payment methods associated with existing records.
- Use database transactions for balance updates and transfers.


# 7. Recurring Transactions

Location: `frontend/src/pages/Finance-management/recurring-transactions/`

## 7.1. Index Page

- Page title: **Recurring Transactions**
- Add Recurring Transaction button.
- Search bar.
- Filter by transaction type, category, frequency, account, and status.

Display the following columns:

- ID
- Transaction Name
- Transaction Type
- Category
- Account
- Amount
- Currency
- Frequency
- Next Occurrence
- Status
- Actions

Actions:

- View
- Edit
- Pause
- Resume
- Delete

## 7.2. Create Page

- Page title: **Add Recurring Transaction**

Form fields:

- Transaction Name.
- Transaction Type (Income or Expense).
- Category.
- Account.
- Payment Method.
- Amount.
- Currency.
- Start Date.
- Recurrence Frequency:
  - Daily
  - Weekly
  - Monthly
  - Quarterly
  - Yearly
  - Custom
- Repeat Interval.
- Repeat On.
- End Date (optional).
- Maximum Occurrences (optional).
- Automatically Mark as Completed.
- Reminder Settings.
- Description (optional).

Buttons:

- Save Recurring Transaction
- Cancel

## 7.3. Update Page

- Page title: **Update Recurring Transaction**
- Automatically populate existing details.
- Display the updated recurrence schedule.
- Apply changes to future occurrences without modifying completed transactions.

## 7.4. Pause and Resume

- Allow users to pause and resume recurring transactions.
- Prevent generation while paused.
- Recalculate the next occurrence when resumed.
- Prevent duplicate occurrence generation.

## 7.5. Implementation Requirements

- Create separate components:
  - `RecurringTransactions.tsx`
  - `CreateRecurringTransaction.tsx`
  - `UpdateRecurringTransaction.tsx`
  - `ViewRecurringTransaction.tsx`
  - `TransactionRecurrenceSettings.tsx`
- Implement backend recurrence scheduling.
- Generate transactions automatically based on recurrence rules.
- Preserve previously generated transactions.
- Default generated transactions to Pending unless automatic completion is enabled.
- Ensure recurrence generation works when the frontend is closed.
- Handle timezones, leap years, and monthly date boundaries.
- Prevent duplicate transactions using database constraints.


# 8. Bills and Upcoming Transactions

Location: `frontend/src/pages/Finance-management/bills-upcoming/`

## 8.1. Index Page

- Page title: **Bills and Upcoming Transactions**
- Add Bill button.
- Search bar.
- Filter by category, account, due date, priority, and status.

## 8.2. Summary Cards

- Total Outstanding Bills
- Due Today
- Upcoming Payments
- Overdue Payments
- Paid This Month

## 8.3. Transaction Sections

- Overdue
- Due Today
- Tomorrow
- Next 7 Days
- Later
- Paid

## 8.4. Bills Table

Display the following columns:

- ID
- Bill Name
- Category
- Payee
- Amount
- Paid Amount
- Outstanding Amount
- Currency
- Due Date
- Status
- Actions

Actions:

- View
- Edit
- Pay Bill
- Reschedule
- Delete

## 8.5. Create Bill Page

- Page title: **Add Bill**

Form fields:

- Bill Name.
- Category.
- Payee.
- Amount.
- Currency.
- Expected Payment Account.
- Issue Date.
- Due Date.
- Priority.
- Bill Reference Number.
- Recurring Bill Settings (optional).
- Reminder Date.
- Bill Attachment (optional).
- Description (optional).

Buttons:

- Save Bill
- Cancel

## 8.6. Update Bill Page

- Page title: **Update Bill**
- Automatically populate existing bill information.

Buttons:

- Update Bill
- Cancel

## 8.7. Bill Payment Modal

Form fields:

- Bill Name (read-only).
- Outstanding Amount.
- Payment Amount.
- Payment Account.
- Payment Method.
- Payment Date.
- Payment Reference.
- Notes.

Buttons:

- Confirm Payment
- Cancel

## 8.8. Reminder Functionality

- Notify users before the bill due date.
- Notify users when bills become overdue.
- Stop payment reminders when bills are fully paid.
- Allow configurable reminder intervals.

## 8.9. Implementation Requirements

- Create separate components:
  - `BillsUpcoming.tsx`
  - `CreateBill.tsx`
  - `UpdateBill.tsx`
  - `ViewBill.tsx`
  - `BillPaymentModal.tsx`
  - `RescheduleBillModal.tsx`
- Support partial and full payments.
- Automatically calculate outstanding amounts.
- Automatically create linked expense transactions when payments are recorded.
- Prevent duplicate payments.
- Do not count unpaid bills as completed expenses.
- Display upcoming recurring transactions.
- Synchronize bills with the existing calendar and notification system.


# 9. Currency Management

Location: `frontend/src/pages/Finance-management/currency-management/`

## 9.1. Index Page

- Page title: **Currency Management**
- Add Currency button.
- Update Exchange Rates button.
- Search bar.
- Filter by currency status.

## 9.2. Currency Table

Display the following columns:

- ID
- Currency Name
- Currency Code
- Currency Symbol
- Exchange Rate
- Default Currency
- Last Updated
- Status
- Actions

Actions:

- Edit
- Set as Default
- Activate
- Deactivate
- Delete

## 9.3. Create Page

- Page title: **Add Currency**

Form fields:

- Currency Name.
- Currency Code.
- Currency Symbol.
- Exchange Rate.
- Decimal Precision.
- Status.

Buttons:

- Save Currency
- Cancel

## 9.4. Update Page

- Page title: **Update Currency**
- Automatically populate existing currency details.

Buttons:

- Update Currency
- Cancel

## 9.5. Exchange Rate Management

- Support manually configured exchange rates.
- Support automatic exchange rate updates using a configured API provider.
- Display the exchange rate source.
- Display the last successful update date.
- Maintain exchange rate history.
- Display an error when exchange rate updates fail.
- Preserve the last valid exchange rate.

## 9.6. Implementation Requirements

- Create separate components:
  - `CurrencyManagement.tsx`
  - `CreateCurrency.tsx`
  - `UpdateCurrency.tsx`
  - `ExchangeRateHistory.tsx`
- Allow users to select their default reporting currency.
- Support multiple currencies across accounts and transactions.
- Store original transaction amounts and currencies.
- Store exchange rates used when recording transactions.
- Preserve historical transaction conversion values.
- Convert financial summaries into the reporting currency.
- Never directly combine amounts from different currencies.
- Prevent deletion of currencies associated with financial records.
- Use appropriate decimal precision for monetary calculations.
- Do not use hardcoded exchange rates.


# 10. Financial Analytics

Location: `frontend/src/pages/Finance-management/financial-analytics/`

## 10.1. Index Page

- Page title: **Financial Analytics**
- Date Range selector.
- Account filter.
- Category filter.
- Currency selector.
- Transaction Type filter.
- Export Analytics button.

## 10.2. Summary Cards

- Total Income
- Total Expenses
- Net Cash Flow
- Total Account Balance
- Average Monthly Expenses
- Savings Rate
- Budget Usage
- Outstanding Bills

## 10.3. Charts

Display the following charts:

- Income versus Expenses.
- Monthly Cash Flow.
- Expense Breakdown by Category.
- Income Breakdown by Source.
- Budget versus Actual Spending.
- Account Balance Distribution.
- Spending by Payment Method.
- Daily Spending Trends.
- Monthly Financial Trends.
- Yearly Financial Comparison.

## 10.4. Financial Insights

Display:

- Highest spending category.
- Highest individual expense.
- Average daily spending.
- Month-over-month expense changes.
- Month-over-month income changes.
- Budget overspending.
- Recurring expense contribution.
- Unusual spending patterns.
- Estimated upcoming financial commitments.

## 10.5. Implementation Requirements

- Create separate components:
  - `FinancialAnalytics.tsx`
  - `FinancialSummary.tsx`
  - `IncomeExpenseChart.tsx`
  - `CashFlowChart.tsx`
  - `ExpenseCategoryChart.tsx`
  - `BudgetComparisonChart.tsx`
  - `FinancialInsights.tsx`
- Reuse the existing chart library.
- Calculate all statistics from actual database records.
- Update charts according to selected filters.
- Convert multi-currency amounts correctly.
- Exclude pending, cancelled, and deleted transactions from realized financial metrics.
- Prevent internal account transfers from inflating income or expense totals.
- Display meaningful empty states when insufficient data exists.


# 11. Transaction History

Location: `frontend/src/pages/Finance-management/transaction-history/`

## 11.1. Index Page

- Page title: **Transaction History**
- Search bar.
- Filter by transaction, activity type, account, category, and date range.

## 11.2. Activity Types

Automatically record:

- Transaction Created
- Transaction Updated
- Transaction Duplicated
- Transaction Completed
- Transaction Cancelled
- Transaction Deleted
- Transaction Restored
- Transaction Permanently Deleted
- Transaction Archived
- Transaction Unarchived
- Amount Changed
- Category Changed
- Account Changed
- Payment Method Changed
- Currency Changed
- Budget Created
- Budget Updated
- Budget Deleted
- Account Created
- Account Updated
- Account Transfer Completed
- Recurring Transaction Generated
- Recurring Transaction Paused
- Recurring Transaction Resumed
- Bill Payment Recorded
- Exchange Rate Updated

## 11.3. History Table

Display the following columns:

- ID
- Record ID
- Record Name
- Activity Type
- Description
- Previous Value
- New Value
- Performed By
- Activity Date and Time
- Actions

Actions:

- View Details

Display the most recent activities first.

## 11.4. Activity Details Page

- Page title: **Activity Details**

Display:

- Activity ID.
- Related Record.
- Activity Type.
- Description.
- Changed Fields.
- Previous Values.
- New Values.
- Performed By.
- Activity Date and Time.

## 11.5. Implementation Requirements

- Create separate components:
  - `TransactionHistory.tsx`
  - `ViewTransactionActivity.tsx`
  - `TransactionActivityTimeline.tsx`
- Automatically record financial activities through the backend.
- Maintain accurate timestamps and user ownership.
- Record system-generated activities as System.
- Make activity records read-only.
- Do not expose sensitive financial credentials.
- Preserve minimal audit records after permanent deletion.
- Record history and financial changes within the same database transaction.


# 12. Deleted Transactions

Location: `frontend/src/pages/Finance-management/deleted-transactions/`

## 12.1. Index Page

- Page title: **Deleted Transactions**
- Search bar.
- Empty Trash button.
- Filter by transaction type, category, account, and deleted date.

## 12.2. Summary Cards

- Total Deleted Transactions
- Deleted Income Transactions
- Deleted Expense Transactions

## 12.3. Deleted Transactions Table

Display the following columns:

- ID
- Transaction Name
- Transaction Type
- Category
- Account
- Amount
- Currency
- Original Transaction Date
- Deleted Date
- Actions

Actions:

- View
- Restore
- Permanently Delete

## 12.4. View Deleted Transaction Page

- Page title: **Deleted Transaction Details**
- Display complete transaction details in read-only mode.
- Display deletion date and previous status.

Buttons:

- Restore Transaction
- Permanently Delete
- Back

## 12.5. Restore Transaction

Use SweetAlert2 for confirmation.

- Restore the original transaction record.
- Restore the previous transaction status.
- Restore the previous archive state.
- Recalculate affected account balances and budgets.
- Restore linked financial relationships.
- Display a success notification.

## 12.6. Permanently Delete Transaction

Use SweetAlert2 for confirmation.

- Title: "Permanently Delete Transaction?"
- Message: "This action cannot be undone."
- Buttons: "Yes, Permanently Delete" and "Cancel".
- Remove the transaction and exclusively owned dependent records.
- Preserve unrelated account, task, and financial records.
- Do not apply balance adjustments twice.

## 12.7. Bulk Actions

- Select multiple transactions.
- Select All.
- Restore Selected.
- Permanently Delete Selected.
- Empty Trash.

## 12.8. Implementation Requirements

- Create separate components:
  - `DeletedTransactions.tsx`
  - `ViewDeletedTransaction.tsx`
- Implement soft deletion for normal transaction deletion.
- Exclude deleted transactions from active financial calculations.
- Preserve transaction relationships during soft deletion.
- Prevent deleted transactions from being edited.
- Require linked transfer entries to be deleted or restored together.
- Handle linked bill payments and outstanding balances correctly.
- Use database transactions for deletion and restoration operations.
- Do not permanently delete transactions automatically.


# 13. Achieved Transactions

Location: `frontend/src/pages/Finance-management/achieved-transactions/`

This feature manages completed and archived financial transactions.

## 13.1. Index Page

- Page title: **Achieved Transactions**
- Search bar.
- Filter by transaction type, category, account, completion date, and archive status.

## 13.2. Summary Cards

- Total Achieved Transactions
- Completed Income
- Completed Expenses
- Archived Transactions

## 13.3. Transaction Tabs

- All Achieved Transactions
- Completed Transactions
- Archived Transactions

## 13.4. Transactions Table

Display the following columns:

- ID
- Transaction Name
- Transaction Type
- Category
- Account
- Amount
- Currency
- Transaction Date
- Completion Date
- Archive Status
- Actions

Actions:

- View
- Archive
- Unarchive
- Delete

## 13.5. View Achieved Transaction Page

- Page title: **Achieved Transaction Details**

Display:

- Transaction information.
- Completion date.
- Account information.
- Payment method.
- Receipt attachments.
- Linked tasks.
- Transaction activity history.

## 13.6. Archive and Unarchive

- Allow users to archive completed transactions.
- Remove archived transactions from active transaction views.
- Allow users to unarchive transactions.
- Preserve transaction completion status.
- Preserve account balance contributions.
- Include archived transactions in historical financial reports.
- Include archived expenses in applicable budget calculations.

## 13.7. Bulk Actions

- Select multiple transactions.
- Bulk Archive.
- Bulk Unarchive.
- Bulk Delete.
- Display SweetAlert2 confirmation before performing actions.

## 13.8. Implementation Requirements

- Create separate components:
  - `AchievedTransactions.tsx`
  - `ViewAchievedTransaction.tsx`
  - `AchievedTransactionSummary.tsx`
- Store completion and archive timestamps separately.
- Automatically display completed transactions.
- Do not create duplicate transaction records.
- Treat archiving as a visibility change, not a financial adjustment.
- Preserve all historical financial calculations.


# 14. Financial Reports

Location: `frontend/src/pages/Finance-management/financial-reports/`

## 14.1. Index Page

- Page title: **Financial Reports**
- Generate Report button.
- Search bar.
- Filter by report type, date range, and created date.

## 14.2. Report Types

- Income Report
- Expense Report
- Income and Expense Summary
- Cash Flow Report
- Budget Performance Report
- Account Balance Report
- Category-wise Transaction Report
- Payment Method Report
- Recurring Transactions Report
- Bills and Outstanding Payments Report
- Monthly Financial Report
- Quarterly Financial Report
- Annual Financial Report
- Task-related Expense Report
- Custom Financial Report

## 14.3. Generate Report Page

- Page title: **Generate Financial Report**

Form fields:

- Report Name.
- Report Type.
- Start Date.
- End Date.
- Account.
- Transaction Category.
- Transaction Type.
- Reporting Currency.
- Include Charts.
- Include Transaction Details.
- Include Summary.
- Export Format:
  - PDF
  - Excel
  - CSV

Buttons:

- Generate Report
- Cancel

## 14.4. Report Preview Page

Display:

- Report title.
- Reporting period.
- Financial summary.
- Relevant charts.
- Detailed transaction tables.
- Financial calculations.
- Applied filters.
- Reporting currency.
- Report generation date.

Buttons:

- Download PDF
- Download Excel
- Download CSV
- Print Report
- Save Report
- Back

## 14.5. Saved Reports Table

Display the following columns:

- ID
- Report Name
- Report Type
- Reporting Period
- Currency
- Generated Date
- File Format
- Actions

Actions:

- View
- Download
- Regenerate
- Delete

## 14.6. Implementation Requirements

- Create separate components:
  - `FinancialReports.tsx`
  - `GenerateFinancialReport.tsx`
  - `ViewFinancialReport.tsx`
  - `FinancialReportPreview.tsx`
  - `SavedFinancialReports.tsx`
- Generate reports using actual database records.
- Implement working PDF, Excel, and CSV exports.
- Maintain professional report formatting.
- Preserve saved report snapshots.
- Generate new snapshots when reports are regenerated.
- Ensure calculations match Financial Analytics.
- Include completed archived transactions in historical reports.
- Exclude deleted transactions from newly generated reports.
- Validate ownership before viewing or downloading reports.


# 15. Common Implementation Requirements

Apply the following requirements to all fourteen features.

## 15.1. Frontend Requirements

- Use the existing React and TypeScript architecture.
- Follow the existing folder and component structure.
- Maintain the existing application theme.
- Maintain consistent and readable font sizes.
- Maintain the existing sidebar, header, and layout.
- Reuse existing UI components.
- Use SweetAlert2 for confirmation modals and notifications.
- Implement loading, empty, and error states.
- Implement search, filtering, sorting, and pagination.
- Prevent duplicate form submissions.
- Display meaningful validation errors.
- Ensure responsive layouts.
- Connect all pages with the existing routing system.
- Do not create unnecessary UI elements.

## 15.2. Backend Requirements

- Use the existing backend framework and architecture.
- Implement complete backend APIs and database integration.
- Reuse existing database models where possible.
- Maintain a single source of truth for transactions.
- Implement database migrations without losing existing data.
- Implement frontend and backend validation.
- Ensure users can only access their own financial records.
- Validate user ownership for every API operation.
- Implement database transactions for financial operations.
- Implement database indexes and constraints.
- Implement server-side filtering, sorting, and pagination.
- Secure uploaded receipt and bill attachments.
- Validate uploaded file types and sizes.
- Handle all exceptions correctly.

## 15.3. Financial Calculation Requirements

- Use Decimal or equivalent exact monetary arithmetic.
- Do not use floating-point arithmetic for financial calculations.
- Validate amounts and exchange rates.
- Apply appropriate currency rounding rules.
- Calculate balances using opening balances and completed financial movements.
- Calculate net cash flow as total income minus total expenses.
- Do not count internal transfers as income or expenses.
- Do not count pending or cancelled transactions as realized financial movements.
- Prevent duplicate account balance updates.
- Reverse and reapply financial effects correctly when transactions are updated.
- Recalculate affected balances after deletion or restoration.
- Preserve completed financial contributions when transactions are archived.
- Ensure multi-currency calculations use valid exchange rates.
- Never silently assume missing exchange rates.

## 15.4. ID Requirements

- Use simple auto-incrementing integer IDs for new entities.
- Display IDs such as 1, 2, 3, 4, and 5.
- Do not display long UUID values.
- Preserve existing primary keys and relationships.
- If existing entities use UUIDs, implement separate numeric display IDs.

## 15.5. Data Synchronization

Ensure financial information remains consistent across:

- All Transactions
- Transaction Categories
- Income Management
- Expense Management
- Budget Management
- Accounts and Payment Methods
- Recurring Transactions
- Bills and Upcoming Transactions
- Currency Management
- Financial Analytics
- Transaction History
- Deleted Transactions
- Achieved Transactions
- Financial Reports
- Dashboard
- Calendar
- Task Management

Any financial change must be reflected across all affected features.

## 15.6. Security Requirements

- Validate authentication and authorization.
- Prevent cross-user financial data access.
- Secure financial attachments.
- Do not expose sensitive financial information in logs.
- Do not store banking passwords, card PINs, or CVV numbers.
- Store external API credentials in environment variables.
- Validate all financial operations on the backend.
- Prevent duplicate payment and transaction requests.
- Maintain accurate financial audit records.

## 15.7. Testing Requirements

Test the following functionalities:

- Transaction CRUD operations.
- Transaction category validation.
- Income and expense calculations.
- Account balance calculations.
- Account transfers.
- Budget creation and usage calculations.
- Budget alerts.
- Recurring transaction generation.
- Recurrence pause and resume.
- Duplicate recurrence prevention.
- Bill payments.
- Partial bill payments.
- Outstanding balance calculations.
- Bill reminders.
- Multi-currency conversions.
- Exchange rate updates.
- Financial analytics calculations.
- Transaction history generation.
- Transaction soft deletion.
- Transaction restoration.
- Permanent deletion.
- Transaction archiving and unarchiving.
- PDF, Excel, and CSV exports.
- Search and filtering.
- Pagination.
- Authentication and authorization.
- Cross-user data access prevention.
- Frontend and backend integration.

# 16. Implementation Order

Implement features in the following dependency order:

1. Review the existing finance architecture and database.
2. Prepare shared financial models, services, and audit infrastructure.
3. Currency Management.
4. Transaction Categories.
5. Accounts and Payment Methods.
6. All Transactions.
7. Income Management.
8. Expense Management.
9. Budget Management.
10. Recurring Transactions.
11. Bills and Upcoming Transactions.
12. Achieved Transactions.
13. Deleted Transactions.
14. Transaction History interface.
15. Financial Analytics.
16. Financial Reports.
17. Dashboard, Calendar, and Task Management integration.
18. Complete integration testing and error fixing.

Complete and test each feature before proceeding to the next.

# 17. Final Requirements

- Review the existing codebase before implementation.
- Do not recreate existing working functionalities.
- Do not use dummy data.
- Do not use hardcoded financial statistics.
- Do not create duplicate database models or API endpoints.
- Do not leave incomplete or placeholder functionalities.
- Do not modify unrelated features or pages.
- Do not remove existing working functionalities.
- Ensure all financial calculations are accurate.
- Ensure all fourteen features are properly integrated.
- Fix all errors introduced during implementation.
- Run frontend build and TypeScript checks.
- Run backend tests and database migration checks.
- Ensure the complete Finance & Expense Management module works correctly without errors.
