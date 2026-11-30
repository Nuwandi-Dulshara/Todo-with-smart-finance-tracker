type NavigationPage = { title: string; route: string; module: string };
type NavigationSection = { id: string; title: string; icon: string; route?: string; module?: string; children?: NavigationPage[] };

export const navigation: NavigationSection[] = [
  {
    "id": "dashboard",
    "title": "Dashboard",
    "icon": "LayoutDashboard",
    "route": "/dashboard",
    "module": "Dashboard/Dashboard"
  },
  {
    "id": "tasks",
    "title": "Task Management",
    "icon": "ListTodo",
    "children": [
      {
        "title": "All Tasks",
        "route": "/task-management/all-tasks",
        "module": "Task-management/all-tasks/AllTasks"
      },
      {
        "title": "Task Categories",
        "route": "/task-management/task-categories",
        "module": "Task-management/task-categories/TaskCategories"
      },
      {
        "title": "Kanban Board",
        "route": "/task-management/kanban-board",
        "module": "Task-management/kanban-board/KanbanBoard"
      },
      {
        "title": "Today and Upcoming",
        "route": "/task-management/today-and-upcoming",
        "module": "Task-management/today-and-upcoming/TodayAndUpcoming"
      },
      {
        "title": "Recurring Tasks",
        "route": "/task-management/recurring-tasks",
        "module": "Task-management/recurring-tasks/RecurringTasks"
      },
      {
        "title": "Time Tracking",
        "route": "/task-management/time-tracking",
        "module": "Task-management/time-tracking/TimeTracking"
      },
      {
        "title": "Archived Tasks",
        "route": "/task-management/archived-tasks",
        "module": "Task-management/archived-tasks/ArchivedTasks"
      },
      {
        "title": "Deleted Tasks",
        "route": "/task-management/deleted-tasks",
        "module": "Task-management/deleted-tasks/DeletedTasks"
      },
      {
        "title": "Task History",
        "route": "/task-management/task-history",
        "module": "Task-management/task-history/TaskHistory"
      }
    ]
  },
  {
    "id": "finance",
    "title": "Finance & Expense Management",
    "icon": "Wallet",
    "children": [
      {
        "title": "All Transactions",
        "route": "/finance/all-transactions",
        "module": "Finance-expense-management/all-transactions/AllTransactions"
      },
      {
        "title": "Transaction Categories",
        "route": "/finance/transaction-categories",
        "module": "Finance-expense-management/transaction-categories/TransactionCategories"
      },
      {
        "title": "Income Management",
        "route": "/finance/income-management",
        "module": "Finance-expense-management/income-management/IncomeManagement"
      },
      {
        "title": "Expense Management",
        "route": "/finance/expense-management",
        "module": "Finance-expense-management/expense-management/ExpenseManagement"
      },
      {
        "title": "Budget Management",
        "route": "/finance/budget-management",
        "module": "Finance-expense-management/budget-management/BudgetManagement"
      },
      {
        "title": "Accounts and Payment Methods",
        "route": "/finance/accounts-payment-methods",
        "module": "Finance-expense-management/accounts-payment-methods/AccountsPaymentMethods"
      },
      {
        "title": "Recurring Transactions",
        "route": "/finance/recurring-transactions",
        "module": "Finance-expense-management/recurring-transactions/RecurringTransactions"
      },
      {
        "title": "Bills and Upcoming Transactions",
        "route": "/finance/bills-upcoming-transactions",
        "module": "Finance-expense-management/bills-upcoming-transactions/BillsUpcomingTransactions"
      },
      {
        "title": "Currency Management",
        "route": "/finance/currency-management",
        "module": "Finance-expense-management/currency-management/CurrencyManagement"
      },
      {
        "title": "Financial Analytics",
        "route": "/finance/financial-analytics",
        "module": "Finance-expense-management/financial-analytics/FinancialAnalytics"
      },
      {
        "title": "Transaction History",
        "route": "/finance/transaction-history",
        "module": "Finance-expense-management/transaction-history/TransactionHistory"
      },
      {
        "title": "Deleted Transactions",
        "route": "/finance/deleted-transactions",
        "module": "Finance-expense-management/deleted-transactions/DeletedTransactions"
      },
      {
        "title": "Archived Transactions",
        "route": "/finance/archived-transactions",
        "module": "Finance-expense-management/archived-transactions/ArchivedTransactions"
      },
      {
        "title": "Financial Reports",
        "route": "/finance/financial-reports",
        "module": "Finance-expense-management/financial-reports/FinancialReports"
      }
    ]
  },
  {
    "id": "calendar",
    "title": "Calendar & Scheduling",
    "icon": "CalendarDays",
    "children": [
      {
        "title": "Calendar",
        "route": "/calendar/calendar",
        "module": "Calendar-scheduling/calendar/Calendar"
      },
      {
        "title": "Today and Upcoming",
        "route": "/calendar/today-and-upcoming",
        "module": "Calendar-scheduling/today-and-upcoming/TodayAndUpcoming"
      },
      {
        "title": "Reminders and Schedules",
        "route": "/calendar/reminders-and-schedules",
        "module": "Calendar-scheduling/reminders-and-schedules/RemindersAndSchedules"
      }
    ]
  },
  {
    "id": "ai",
    "title": "AI & Smart Automation",
    "icon": "Sparkles",
    "children": [
      {
        "title": "AI Assistant",
        "route": "/ai/ai-assistant",
        "module": "AI-smart-automation/ai-assistant/AIAssistant"
      },
      {
        "title": "Smart Scanner and Automation",
        "route": "/ai/smart-scanner-automation",
        "module": "AI-smart-automation/smart-scanner-automation/SmartScannerAutomation"
      },
      {
        "title": "Insights and Recommendations",
        "route": "/ai/insights-recommendations",
        "module": "AI-smart-automation/insights-recommendations/InsightsRecommendations"
      }
    ]
  },
  {
    "id": "integration",
    "title": "Task & Expense Integration",
    "icon": "Link2",
    "children": [
      {
        "title": "Linked Tasks and Expenses",
        "route": "/task-expense-integration/linked-tasks-expenses",
        "module": "Task-expense-integration/linked-tasks-expenses/LinkedTasksExpenses"
      },
      {
        "title": "Task Budget and Cost Tracking",
        "route": "/task-expense-integration/task-budget-cost-tracking",
        "module": "Task-expense-integration/task-budget-cost-tracking/TaskBudgetCostTracking"
      },
      {
        "title": "Project Financial Insights",
        "route": "/task-expense-integration/project-financial-insights",
        "module": "Task-expense-integration/project-financial-insights/ProjectFinancialInsights"
      }
    ]
  },
  {
    "id": "savings",
    "title": "Savings, Lending & Shared Finance",
    "icon": "PiggyBank",
    "children": [
      {
        "title": "Savings Goals",
        "route": "/savings-lending-shared-finance/savings-goals",
        "module": "Savings-lending-shared-finance/savings-goals/SavingsGoals"
      },
      {
        "title": "Lending and Borrowing",
        "route": "/savings-lending-shared-finance/lending-borrowing",
        "module": "Savings-lending-shared-finance/lending-borrowing/LendingBorrowing"
      },
      {
        "title": "Split and Shared Expenses",
        "route": "/savings-lending-shared-finance/split-shared-expenses",
        "module": "Savings-lending-shared-finance/split-shared-expenses/SplitSharedExpenses"
      }
    ]
  },
  {
    "id": "focus",
    "title": "Focus, Habits & Gamification",
    "icon": "Timer",
    "children": [
      {
        "title": "Focus Timer",
        "route": "/focus-habits-gamification/focus-timer",
        "module": "Focus-habits-gamification/focus-timer/FocusTimer"
      },
      {
        "title": "Habits and Streaks",
        "route": "/focus-habits-gamification/habits-streaks",
        "module": "Focus-habits-gamification/habits-streaks/HabitsStreaks"
      },
      {
        "title": "Rewards and Achievements",
        "route": "/focus-habits-gamification/rewards-achievements",
        "module": "Focus-habits-gamification/rewards-achievements/RewardsAchievements"
      }
    ]
  },
  {
    "id": "notifications",
    "title": "Notifications & Reminders",
    "icon": "Bell",
    "children": [
      {
        "title": "Notification Center",
        "route": "/notifications/notification-center",
        "module": "Notifications-reminders/notification-center/NotificationCenter"
      },
      {
        "title": "Reminder Settings",
        "route": "/notifications/reminder-settings",
        "module": "Notifications-reminders/reminder-settings/ReminderSettings"
      }
    ]
  },
  {
    "id": "reports",
    "title": "Reports & Analytics",
    "icon": "ChartNoAxesCombined",
    "children": [
      {
        "title": "Productivity Reports",
        "route": "/reports/productivity-reports",
        "module": "Reports-analytics/productivity-reports/ProductivityReports"
      },
      {
        "title": "Financial Reports",
        "route": "/reports/financial-reports",
        "module": "Reports-analytics/financial-reports/FinancialReports"
      },
      {
        "title": "Custom Reports and Exports",
        "route": "/reports/custom-reports-exports",
        "module": "Reports-analytics/custom-reports-exports/CustomReportsExports"
      }
    ]
  },
  {
    "id": "account",
    "title": "User Account",
    "icon": "UserRound",
    "children": [
      {
        "title": "My Account",
        "route": "/account/my-account",
        "module": "User-account/my-account/MyAccount"
      },
      {
        "title": "Security and Privacy",
        "route": "/account/security-privacy",
        "module": "User-account/security-privacy/SecurityPrivacy"
      },
      {
        "title": "Appearance and Preferences",
        "route": "/account/appearance-preferences",
        "module": "User-account/appearance-preferences/AppearancePreferences"
      }
    ]
  },
  {
    "id": "additional",
    "title": "Additional Features",
    "icon": "Shapes",
    "children": [
      {
        "title": "Smart Planning and Productivity",
        "route": "/additional-features/smart-planning-productivity",
        "module": "Additional-features/smart-planning-productivity/SmartPlanningProductivity"
      },
      {
        "title": "Advanced Financial Tools",
        "route": "/additional-features/advanced-financial-tools",
        "module": "Additional-features/advanced-financial-tools/AdvancedFinancialTools"
      },
      {
        "title": "Smart Challenges and Utilities",
        "route": "/additional-features/smart-challenges-utilities",
        "module": "Additional-features/smart-challenges-utilities/SmartChallengesUtilities"
      }
    ]
  }
];

export function findActiveSection(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "");
  if (
    path === "/task-management/achieved-tasks" ||
    path.startsWith("/task-management/achieved-tasks/") ||
    path === "/task-management/today-upcoming" ||
    path.startsWith("/task-management/today-upcoming/")
  ) {
    return "tasks";
  }
  if (
    path === "/finance/achieved-transactions" ||
    path.startsWith("/finance/achieved-transactions/") ||
    path === "/finance/bills-upcoming" ||
    path.startsWith("/finance/bills-upcoming/")
  ) {
    return "finance";
  }
  if (
    path === "/calendar/today-upcoming" ||
    path.startsWith("/calendar/today-upcoming/") ||
    path === "/calendar/reminders-schedules" ||
    path.startsWith("/calendar/reminders-schedules/")
  ) {
    return "calendar";
  }
  return navigation.find(section => section.children?.some(page => page.route === path || path.startsWith(`${page.route}/`)))?.id ?? null;
}

export const navigationPages: NavigationPage[] = navigation.flatMap(section => section.children ?? [{ title: section.title, route: section.route!, module: section.module! }]);
