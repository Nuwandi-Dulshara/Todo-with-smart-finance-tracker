import { Component, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Menu, Moon, Sun } from "lucide-react";
import { apiRequest, DashboardApiError, type DashboardUser } from "../lib/dashboardApi";
import { navigationPages } from "../navigation";
import { WorkspaceContext } from "./WorkspaceContext";
import Sidebar from "./Sidebar";
import NotificationBell from "../components/NotificationBell";
import "../pages/Dashboard.css";
import "./WorkspaceLayout.css";

const EXACT_PAGE_TITLES: Record<string, string> = {
  "/task-management/all-tasks": "My Tasks",
  "/task-management/all-tasks/create": "Create Task",
  "/task-management/today-upcoming": "Today and Upcoming",
  "/task-management/recurring-tasks/create": "Add Recurring Task",
  "/task-management/time-tracking/create": "Add Time Entry",
  "/task-management/archived-tasks": "Achieved Tasks",
  "/task-management/achieved-tasks": "Achieved Tasks",
  "/finance/currency-management/create": "Add Currency",
  "/finance/transaction-categories/create": "Add Transaction Category",
  "/finance/accounts-payment-methods/accounts/create": "Create Account",
  "/finance/accounts-payment-methods/payment-methods/create": "Add Payment Method",
  "/finance/accounts-payment-methods/transfers/create": "Transfer Funds",
  "/finance/all-transactions/create": "Add Transaction",
  "/finance/income-management/create": "Add Income",
  "/finance/expense-management/create": "Add Expense",
  "/finance/budget-management/create": "Create Budget",
  "/finance/recurring-transactions/create": "Add Recurring Transaction",
  "/finance/bills-upcoming": "Bills & Upcoming Transactions",
  "/finance/bills-upcoming-transactions": "Bills & Upcoming Transactions",
  "/finance/archived-transactions": "Achieved Transactions",
  "/finance/achieved-transactions": "Achieved Transactions",
  "/finance/financial-reports/generate": "Generate Financial Report",
  "/calendar/calendar/events/create": "Add Event",
  "/calendar/today-upcoming": "Today and Upcoming",
  "/calendar/today-and-upcoming": "Today and Upcoming",
  "/calendar/reminders-schedules": "Reminders and Schedules",
  "/calendar/reminders-and-schedules": "Reminders and Schedules",
};

const PATTERN_PAGE_TITLES: Array<[RegExp, string]> = [
  [/^\/task-management\/all-tasks\/[^/]+\/edit$/, "Update Task"],
  [/^\/task-management\/all-tasks\/[^/]+$/, "Task Details"],
  [/\/task-categories\/create$/, "Add Task Category"],
  [/\/task-categories\/[^/]+\/edit$/, "Update Task Category"],
  [/^\/task-management\/recurring-tasks\/[^/]+\/edit$/, "Update Recurring Task"],
  [/^\/task-management\/recurring-tasks\/[^/]+$/, "Recurring Task Details"],
  [/^\/task-management\/time-tracking\/[^/]+\/edit$/, "Update Time Entry"],
  [/^\/task-management\/time-tracking\/[^/]+$/, "Time Entry Details"],
  [/^\/task-management\/(archived-tasks|achieved-tasks)\/[^/]+$/, "Achieved Task Details"],
  [/^\/task-management\/deleted-tasks\/[^/]+$/, "Deleted Task Details"],
  [/^\/task-management\/task-history\/[^/]+$/, "Activity Details"],
  [/^\/finance\/currency-management\/[^/]+\/edit$/, "Update Currency"],
  [/^\/finance\/transaction-categories\/[^/]+\/edit$/, "Update Transaction Category"],
  [/^\/finance\/accounts-payment-methods\/accounts\/[^/]+\/edit$/, "Update Account"],
  [/^\/finance\/accounts-payment-methods\/accounts\/[^/]+$/, "Account Details"],
  [/^\/finance\/accounts-payment-methods\/payment-methods\/[^/]+\/edit$/, "Update Payment Method"],
  [/^\/finance\/all-transactions\/[^/]+\/edit$/, "Update Transaction"],
  [/^\/finance\/all-transactions\/[^/]+$/, "Transaction Details"],
  [/^\/finance\/income-management\/[^/]+\/edit$/, "Update Income"],
  [/^\/finance\/income-management\/[^/]+$/, "Income Details"],
  [/^\/finance\/expense-management\/[^/]+\/edit$/, "Update Expense"],
  [/^\/finance\/expense-management\/[^/]+$/, "Expense Details"],
  [/^\/finance\/budget-management\/[^/]+\/edit$/, "Update Budget"],
  [/^\/finance\/budget-management\/[^/]+$/, "Budget Details"],
  [/^\/finance\/recurring-transactions\/[^/]+\/edit$/, "Update Recurring Transaction"],
  [/^\/finance\/recurring-transactions\/[^/]+$/, "Recurring Transaction Details"],
  [/^\/finance\/(bills-upcoming|bills-upcoming-transactions)\/create$/, "Add Bill"],
  [/^\/finance\/(bills-upcoming|bills-upcoming-transactions)\/[^/]+\/edit$/, "Update Bill"],
  [/^\/finance\/(bills-upcoming|bills-upcoming-transactions)\/[^/]+$/, "Bill Details"],
  [/^\/finance\/(archived-transactions|achieved-transactions)\/[^/]+$/, "Achieved Transaction Details"],
  [/^\/finance\/deleted-transactions\/[^/]+$/, "Deleted Transaction Details"],
  [/^\/finance\/transaction-history\/[^/]+$/, "Transaction Activity Details"],
  [/^\/finance\/financial-reports\/[^/]+$/, "Saved Financial Report"],
  [/^\/calendar\/calendar\/events\/[^/]+\/edit$/, "Update Event"],
  [/^\/calendar\/calendar\/events\/[^/]+$/, "Event Details"],
  [/^\/calendar\/(reminders-schedules|reminders-and-schedules)\/create$/, "Add Reminder"],
  [/^\/calendar\/(reminders-schedules|reminders-and-schedules)\/[^/]+\/edit$/, "Update Reminder"],
  [/^\/calendar\/(reminders-schedules|reminders-and-schedules)\/[^/]+$/, "Reminder Details"],
];

function resolvePageTitle(cleanPath: string, fallback?: string): string {
  if (cleanPath in EXACT_PAGE_TITLES) return EXACT_PAGE_TITLES[cleanPath];
  for (const [pattern, title] of PATTERN_PAGE_TITLES) {
    if (pattern.test(cleanPath)) return title;
  }
  return fallback ?? "Workspace";
}

class WorkspaceErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Workspace render error:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div role="alert" style={{ padding: "24px" }}>
          <h2>Unable to display this page</h2>
          <p>{this.state.error.message}</p>
          <button
            type="button"
            className="dash-button dash-button-primary"
            onClick={() => window.location.reload()}
          >
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function WorkspaceLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [session, setSession] = useState<{ path: string; user: DashboardUser } | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobile = useCallback(() => setMobileOpen(false), []);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      return localStorage.getItem("organix-theme") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("organix-theme", theme);
    } catch {
      /* optional storage */
    }
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<DashboardUser>("/auth/me", { signal: controller.signal })
      .then((user) => {
        if (!controller.signal.aborted) {
          setSession({ path: pathname, user });
          setError("");
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof DashboardApiError && reason.status === 401) {
          navigate("/login", { replace: true });
        } else {
          setError(reason instanceof Error ? reason.message : "Unable to load your account.");
        }
      });
    return () => controller.abort();
  }, [pathname, retry, navigate]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 850px)");
    const update = () => {
      closeMobile();
      if (media.matches) setCollapsed(false);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [closeMobile]);

  const cleanPath = pathname.replace(/\/+$/, "");
  const page = navigationPages.find(
    (item) => item.route === cleanPath || pathname.startsWith(`${item.route}/`),
  );
  const hasHeader = cleanPath === "/dashboard";
  const pageTitle = resolvePageTitle(cleanPath, page?.title);

  useEffect(() => {
    document.title = `${pageTitle} | Organix AI`;
  }, [pageTitle]);

  const ready = session?.path === pathname && !error;

  return (
    <WorkspaceContext.Provider value={{ openNavigation: () => setMobileOpen(true), theme, setTheme }}>
      <div className={`organix-dashboard workspace-layout ${collapsed ? "sidebar-collapsed" : ""}`}>
        {session && (
          <Sidebar
            user={session.user}
            collapsed={collapsed}
            setCollapsed={setCollapsed}
            mobileOpen={mobileOpen}
            closeMobile={closeMobile}
          />
        )}
        <div className="workspace-content" inert={mobileOpen}>
          {(!hasHeader || !ready) && (
            <header className="dash-topbar">
              <div className="dash-topbar-left">
                <button
                  className="dash-icon-button dash-menu-button"
                  disabled={!session}
                  onClick={() => setMobileOpen(true)}
                  aria-label="Open navigation"
                  aria-controls="workspace-sidebar"
                  aria-expanded={mobileOpen}
                >
                  <Menu size={21} />
                </button>
                <span className="dash-breadcrumb">Workspace</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {session && <NotificationBell />}
                <button
                  className="dash-icon-button"
                  onClick={() => setTheme((value) => (value === "dark" ? "light" : "dark"))}
                  aria-label="Toggle color theme"
                >
                  {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
                </button>
              </div>
            </header>
          )}
          {!ready ? (
            <main className="dash-main" aria-busy={!error}>
              <p role={error ? "alert" : "status"}>{error || "Loading your workspace..."}</p>
              {error && (
                <button
                  className="dash-button"
                  onClick={() => {
                    setError("");
                    setRetry((value) => value + 1);
                  }}
                >
                  Try again
                </button>
              )}
            </main>
          ) : hasHeader ? (
            <WorkspaceErrorBoundary resetKey={pathname}>
              <Outlet />
            </WorkspaceErrorBoundary>
          ) : (
            <main className="dash-main workspace-placeholder">
              <WorkspaceErrorBoundary resetKey={pathname}>
                <Outlet />
              </WorkspaceErrorBoundary>
            </main>
          )}
        </div>
      </div>
    </WorkspaceContext.Provider>
  );
}
