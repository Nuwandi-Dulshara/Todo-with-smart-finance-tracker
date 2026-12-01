import React, { type ComponentType } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import App from "./App";
import { LoginPage, RegisterPage } from "./pages/AuthPages";
import CreateTaskCategory from "./pages/Task-management/task-categories/CreateTaskCategory";
import UpdateTaskCategory from "./pages/Task-management/task-categories/UpdateTaskCategory";
import CreateTask from "./pages/Task-management/all-tasks/CreateTask";
import ViewTask from "./pages/Task-management/all-tasks/ViewTask";
import UpdateTask from "./pages/Task-management/all-tasks/UpdateTask";
import TodayUpcoming from "./pages/Task-management/today-upcoming/TodayUpcoming";
import CreateRecurringTask from "./pages/Task-management/recurring-tasks/CreateRecurringTask";
import UpdateRecurringTask from "./pages/Task-management/recurring-tasks/UpdateRecurringTask";
import ViewRecurringTask from "./pages/Task-management/recurring-tasks/ViewRecurringTask";
import CreateTimeEntry from "./pages/Task-management/time-tracking/CreateTimeEntry";
import UpdateTimeEntry from "./pages/Task-management/time-tracking/UpdateTimeEntry";
import ViewTimeEntry from "./pages/Task-management/time-tracking/ViewTimeEntry";
import AchievedTasks from "./pages/Task-management/achieved-tasks/AchievedTasks";
import ViewAchievedTask from "./pages/Task-management/achieved-tasks/ViewAchievedTask";
import ViewDeletedTask from "./pages/Task-management/deleted-tasks/ViewDeletedTask";
import ViewActivityDetails from "./pages/Task-management/task-history/ViewActivityDetails";

// Finance & Expense Management Sub-Routes
import CreateCurrency from "./pages/Finance-expense-management/currency-management/CreateCurrency";
import UpdateCurrency from "./pages/Finance-expense-management/currency-management/UpdateCurrency";
import CreateTransactionCategory from "./pages/Finance-expense-management/transaction-categories/CreateTransactionCategory";
import UpdateTransactionCategory from "./pages/Finance-expense-management/transaction-categories/UpdateTransactionCategory";
import CreateAccount from "./pages/Finance-expense-management/accounts-payment-methods/CreateAccount";
import UpdateAccount from "./pages/Finance-expense-management/accounts-payment-methods/UpdateAccount";
import ViewAccount from "./pages/Finance-expense-management/accounts-payment-methods/ViewAccount";
import CreatePaymentMethod from "./pages/Finance-expense-management/accounts-payment-methods/CreatePaymentMethod";
import UpdatePaymentMethod from "./pages/Finance-expense-management/accounts-payment-methods/UpdatePaymentMethod";
import CreateAccountTransfer from "./pages/Finance-expense-management/accounts-payment-methods/CreateAccountTransfer";
import CreateTransaction from "./pages/Finance-expense-management/all-transactions/CreateTransaction";
import UpdateTransaction from "./pages/Finance-expense-management/all-transactions/UpdateTransaction";
import ViewTransaction from "./pages/Finance-expense-management/all-transactions/ViewTransaction";
import CreateIncome from "./pages/Finance-expense-management/income-management/CreateIncome";
import UpdateIncome from "./pages/Finance-expense-management/income-management/UpdateIncome";
import ViewIncome from "./pages/Finance-expense-management/income-management/ViewIncome";
import CreateExpense from "./pages/Finance-expense-management/expense-management/CreateExpense";
import UpdateExpense from "./pages/Finance-expense-management/expense-management/UpdateExpense";
import ViewExpense from "./pages/Finance-expense-management/expense-management/ViewExpense";
import CreateBudget from "./pages/Finance-expense-management/budget-management/CreateBudget";
import UpdateBudget from "./pages/Finance-expense-management/budget-management/UpdateBudget";
import ViewBudget from "./pages/Finance-expense-management/budget-management/ViewBudget";
import CreateRecurringTransaction from "./pages/Finance-expense-management/recurring-transactions/CreateRecurringTransaction";
import UpdateRecurringTransaction from "./pages/Finance-expense-management/recurring-transactions/UpdateRecurringTransaction";
import ViewRecurringTransaction from "./pages/Finance-expense-management/recurring-transactions/ViewRecurringTransaction";
import BillsUpcoming from "./pages/Finance-expense-management/bills-upcoming-transactions/BillsUpcomingTransactions";
import CreateBill from "./pages/Finance-expense-management/bills-upcoming-transactions/CreateBill";
import UpdateBill from "./pages/Finance-expense-management/bills-upcoming-transactions/UpdateBill";
import ViewBill from "./pages/Finance-expense-management/bills-upcoming-transactions/ViewBill";
import AchievedTransactions from "./pages/Finance-expense-management/archived-transactions/ArchivedTransactions";
import ViewAchievedTransaction from "./pages/Finance-expense-management/archived-transactions/ViewAchievedTransaction";
import ViewDeletedTransaction from "./pages/Finance-expense-management/deleted-transactions/ViewDeletedTransaction";
import ViewTransactionActivity from "./pages/Finance-expense-management/transaction-history/ViewTransactionActivity";
import GenerateFinancialReport from "./pages/Finance-expense-management/financial-reports/GenerateFinancialReport";
import ViewFinancialReport from "./pages/Finance-expense-management/financial-reports/ViewFinancialReport";

// Calendar & Scheduling Sub-Routes
import CreateEvent from "./pages/Calendar-scheduling/calendar/CreateEvent";
import UpdateEvent from "./pages/Calendar-scheduling/calendar/UpdateEvent";
import ViewEvent from "./pages/Calendar-scheduling/calendar/ViewEvent";
import CalendarTodayUpcoming from "./pages/Calendar-scheduling/today-upcoming/TodayUpcoming";
import RemindersSchedules from "./pages/Calendar-scheduling/reminders-schedules/RemindersSchedules";
import CreateReminder from "./pages/Calendar-scheduling/reminders-schedules/CreateReminder";
import UpdateReminder from "./pages/Calendar-scheduling/reminders-schedules/UpdateReminder";
import ViewReminder from "./pages/Calendar-scheduling/reminders-schedules/ViewReminder";

import WorkspaceLayout from "./layouts/WorkspaceLayout";
import { navigationPages } from "./navigation";
import "./index.css";

const modules = import.meta.glob<{ default: ComponentType }>("./pages/**/*.tsx", { eager: true });
const pages = navigationPages;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={<WorkspaceLayout />}>
          {pages.map(page => {
            const Page = modules[`./pages/${page.module}.tsx`].default;
            return <Route key={page.route} path={page.route} element={<Page />} />;
          })}
          {/* Task Management */}
          <Route path="/task-management/task-categories/create" element={<CreateTaskCategory />} />
          <Route path="/task-management/task-categories/:categoryId/edit" element={<UpdateTaskCategory />} />
          <Route path="/task-management/all-tasks/create" element={<CreateTask />} />
          <Route path="/task-management/all-tasks/:taskId" element={<ViewTask />} />
          <Route path="/task-management/all-tasks/:taskId/edit" element={<UpdateTask />} />
          <Route path="/task-management/today-upcoming" element={<TodayUpcoming />} />
          <Route path="/task-management/recurring-tasks/create" element={<CreateRecurringTask />} />
          <Route path="/task-management/recurring-tasks/:recurringId" element={<ViewRecurringTask />} />
          <Route path="/task-management/recurring-tasks/:recurringId/edit" element={<UpdateRecurringTask />} />
          <Route path="/task-management/time-tracking/create" element={<CreateTimeEntry />} />
          <Route path="/task-management/time-tracking/:entryId" element={<ViewTimeEntry />} />
          <Route path="/task-management/time-tracking/:entryId/edit" element={<UpdateTimeEntry />} />
          <Route path="/task-management/achieved-tasks" element={<AchievedTasks />} />
          <Route path="/task-management/achieved-tasks/:taskId" element={<ViewAchievedTask />} />
          <Route path="/task-management/archived-tasks/:taskId" element={<ViewAchievedTask />} />
          <Route path="/task-management/deleted-tasks/:taskId" element={<ViewDeletedTask />} />
          <Route path="/task-management/task-history/:activityId" element={<ViewActivityDetails />} />
          <Route path="/tasks" element={<Navigate to="/task-management/all-tasks" replace />} />

          {/* Finance & Expense Management */}
          <Route path="/finance/currency-management/create" element={<CreateCurrency />} />
          <Route path="/finance/currency-management/:currencyId/edit" element={<UpdateCurrency />} />
          <Route path="/finance/transaction-categories/create" element={<CreateTransactionCategory />} />
          <Route path="/finance/transaction-categories/:categoryId/edit" element={<UpdateTransactionCategory />} />
          <Route path="/finance/accounts-payment-methods/accounts/create" element={<CreateAccount />} />
          <Route path="/finance/accounts-payment-methods/accounts/:accountId" element={<ViewAccount />} />
          <Route path="/finance/accounts-payment-methods/accounts/:accountId/edit" element={<UpdateAccount />} />
          <Route path="/finance/accounts-payment-methods/payment-methods/create" element={<CreatePaymentMethod />} />
          <Route path="/finance/accounts-payment-methods/payment-methods/:methodId/edit" element={<UpdatePaymentMethod />} />
          <Route path="/finance/accounts-payment-methods/transfers/create" element={<CreateAccountTransfer />} />
          <Route path="/finance/all-transactions/create" element={<CreateTransaction />} />
          <Route path="/finance/all-transactions/:txId" element={<ViewTransaction />} />
          <Route path="/finance/all-transactions/:txId/edit" element={<UpdateTransaction />} />
          <Route path="/finance/income-management/create" element={<CreateIncome />} />
          <Route path="/finance/income-management/:txId" element={<ViewIncome />} />
          <Route path="/finance/income-management/:txId/edit" element={<UpdateIncome />} />
          <Route path="/finance/expense-management/create" element={<CreateExpense />} />
          <Route path="/finance/expense-management/:txId" element={<ViewExpense />} />
          <Route path="/finance/expense-management/:txId/edit" element={<UpdateExpense />} />
          <Route path="/finance/budget-management/create" element={<CreateBudget />} />
          <Route path="/finance/budget-management/:budgetId" element={<ViewBudget />} />
          <Route path="/finance/budget-management/:budgetId/edit" element={<UpdateBudget />} />
          <Route path="/finance/recurring-transactions/create" element={<CreateRecurringTransaction />} />
          <Route path="/finance/recurring-transactions/:recurringId" element={<ViewRecurringTransaction />} />
          <Route path="/finance/recurring-transactions/:recurringId/edit" element={<UpdateRecurringTransaction />} />
          <Route path="/finance/bills-upcoming" element={<BillsUpcoming />} />
          <Route path="/finance/bills-upcoming/create" element={<CreateBill />} />
          <Route path="/finance/bills-upcoming/:billId" element={<ViewBill />} />
          <Route path="/finance/bills-upcoming/:billId/edit" element={<UpdateBill />} />
          <Route path="/finance/bills-upcoming-transactions/create" element={<CreateBill />} />
          <Route path="/finance/bills-upcoming-transactions/:billId" element={<ViewBill />} />
          <Route path="/finance/bills-upcoming-transactions/:billId/edit" element={<UpdateBill />} />
          <Route path="/finance/achieved-transactions" element={<AchievedTransactions />} />
          <Route path="/finance/achieved-transactions/:txId" element={<ViewAchievedTransaction />} />
          <Route path="/finance/archived-transactions/:txId" element={<ViewAchievedTransaction />} />
          <Route path="/finance/deleted-transactions/:txId" element={<ViewDeletedTransaction />} />
          <Route path="/finance/transaction-history/:activityId" element={<ViewTransactionActivity />} />
          <Route path="/finance/financial-reports/generate" element={<GenerateFinancialReport />} />
          <Route path="/finance/financial-reports/:reportId" element={<ViewFinancialReport />} />
          <Route path="/finance" element={<Navigate to="/finance/all-transactions" replace />} />

          {/* Calendar & Scheduling */}
          <Route path="/calendar/calendar/events/create" element={<CreateEvent />} />
          <Route path="/calendar/calendar/events/:eventId" element={<ViewEvent />} />
          <Route path="/calendar/calendar/events/:eventId/edit" element={<UpdateEvent />} />
          <Route path="/calendar/today-upcoming" element={<CalendarTodayUpcoming />} />
          <Route path="/calendar/reminders-schedules" element={<RemindersSchedules />} />
          <Route path="/calendar/reminders-schedules/create" element={<CreateReminder />} />
          <Route path="/calendar/reminders-schedules/:reminderId" element={<ViewReminder />} />
          <Route path="/calendar/reminders-schedules/:reminderId/edit" element={<UpdateReminder />} />
          <Route path="/calendar/reminders-and-schedules/create" element={<CreateReminder />} />
          <Route path="/calendar/reminders-and-schedules/:reminderId" element={<ViewReminder />} />
          <Route path="/calendar/reminders-and-schedules/:reminderId/edit" element={<UpdateReminder />} />
          <Route path="/calendar" element={<Navigate to="/calendar/calendar" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
