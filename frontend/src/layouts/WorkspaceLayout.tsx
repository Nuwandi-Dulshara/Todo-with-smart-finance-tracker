import { Component, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Menu, Moon, Sun } from "lucide-react";
import { apiRequest, DashboardApiError, type DashboardUser } from "../lib/dashboardApi";
import { navigationPages } from "../navigation";
import { WorkspaceContext } from "./WorkspaceContext";
import Sidebar from "./Sidebar";
import "../pages/Dashboard.css";
import "./WorkspaceLayout.css";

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
    try { return localStorage.getItem("organix-theme") === "light" ? "light" : "dark"; }
    catch { return "dark"; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("organix-theme", theme); } catch { /* optional storage */ }
  }, [theme]);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<DashboardUser>("/auth/me", { signal: controller.signal }).then(user => {
      if (!controller.signal.aborted) { setSession({ path: pathname, user }); setError(""); }
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      if (reason instanceof DashboardApiError && reason.status === 401) navigate("/login", { replace: true });
      else setError(reason instanceof Error ? reason.message : "Unable to load your account.");
    });
    return () => controller.abort();
  }, [pathname, retry, navigate]);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 850px)");
    const update = () => { closeMobile(); if (media.matches) setCollapsed(false); };
    update(); media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [closeMobile]);
  const cleanPath = pathname.replace(/\/+$/, "");
  const page = navigationPages.find(item => item.route === cleanPath || pathname.startsWith(`${item.route}/`));
  const hasHeader = cleanPath === "/dashboard";
  const pageTitle = cleanPath === "/task-management/all-tasks" ? "My Tasks"
    : cleanPath === "/task-management/all-tasks/create" ? "Create Task"
    : /^\/task-management\/all-tasks\/[^/]+\/edit$/.test(cleanPath) ? "Update Task"
    : /^\/task-management\/all-tasks\/[^/]+$/.test(cleanPath) ? "Task Details"
    : cleanPath.endsWith("/task-categories/create") ? "Add Task Category"
    : /\/task-categories\/[^/]+\/edit$/.test(cleanPath) ? "Update Task Category"
    : cleanPath === "/task-management/today-upcoming" ? "Today and Upcoming"
    : cleanPath === "/task-management/recurring-tasks/create" ? "Add Recurring Task"
    : /^\/task-management\/recurring-tasks\/[^/]+\/edit$/.test(cleanPath) ? "Update Recurring Task"
    : /^\/task-management\/recurring-tasks\/[^/]+$/.test(cleanPath) ? "Recurring Task Details"
    : cleanPath === "/task-management/time-tracking/create" ? "Add Time Entry"
    : /^\/task-management\/time-tracking\/[^/]+\/edit$/.test(cleanPath) ? "Update Time Entry"
    : /^\/task-management\/time-tracking\/[^/]+$/.test(cleanPath) ? "Time Entry Details"
    : cleanPath === "/task-management/archived-tasks" || cleanPath === "/task-management/achieved-tasks" ? "Achieved Tasks"
    : /^\/task-management\/(archived-tasks|achieved-tasks)\/[^/]+$/.test(cleanPath) ? "Achieved Task Details"
    : /^\/task-management\/deleted-tasks\/[^/]+$/.test(cleanPath) ? "Deleted Task Details"
    : /^\/task-management\/task-history\/[^/]+$/.test(cleanPath) ? "Activity Details"
    : cleanPath === "/finance/currency-management/create" ? "Add Currency"
    : /^\/finance\/currency-management\/[^/]+\/edit$/.test(cleanPath) ? "Update Currency"
    : cleanPath === "/finance/transaction-categories/create" ? "Add Transaction Category"
    : /^\/finance\/transaction-categories\/[^/]+\/edit$/.test(cleanPath) ? "Update Transaction Category"
    : cleanPath === "/finance/accounts-payment-methods/accounts/create" ? "Create Account"
    : /^\/finance\/accounts-payment-methods\/accounts\/[^/]+\/edit$/.test(cleanPath) ? "Update Account"
    : /^\/finance\/accounts-payment-methods\/accounts\/[^/]+$/.test(cleanPath) ? "Account Details"
    : cleanPath === "/finance/accounts-payment-methods/payment-methods/create" ? "Add Payment Method"
    : /^\/finance\/accounts-payment-methods\/payment-methods\/[^/]+\/edit$/.test(cleanPath) ? "Update Payment Method"
    : cleanPath === "/finance/accounts-payment-methods/transfers/create" ? "Transfer Funds"
    : cleanPath === "/finance/all-transactions/create" ? "Add Transaction"
    : /^\/finance\/all-transactions\/[^/]+\/edit$/.test(cleanPath) ? "Update Transaction"
    : /^\/finance\/all-transactions\/[^/]+$/.test(cleanPath) ? "Transaction Details"
    : cleanPath === "/finance/income-management/create" ? "Add Income"
    : /^\/finance\/income-management\/[^/]+\/edit$/.test(cleanPath) ? "Update Income"
    : /^\/finance\/income-management\/[^/]+$/.test(cleanPath) ? "Income Details"
    : cleanPath === "/finance/expense-management/create" ? "Add Expense"
    : /^\/finance\/expense-management\/[^/]+\/edit$/.test(cleanPath) ? "Update Expense"
    : /^\/finance\/expense-management\/[^/]+$/.test(cleanPath) ? "Expense Details"
    : cleanPath === "/finance/budget-management/create" ? "Create Budget"
    : /^\/finance\/budget-management\/[^/]+\/edit$/.test(cleanPath) ? "Update Budget"
    : /^\/finance\/budget-management\/[^/]+$/.test(cleanPath) ? "Budget Details"
    : cleanPath === "/finance/recurring-transactions/create" ? "Add Recurring Transaction"
    : /^\/finance\/recurring-transactions\/[^/]+\/edit$/.test(cleanPath) ? "Update Recurring Transaction"
    : /^\/finance\/recurring-transactions\/[^/]+$/.test(cleanPath) ? "Recurring Transaction Details"
    : cleanPath === "/finance/bills-upcoming" || cleanPath === "/finance/bills-upcoming-transactions" ? "Bills & Upcoming Transactions"
    : /^\/finance\/(bills-upcoming|bills-upcoming-transactions)\/create$/.test(cleanPath) ? "Add Bill"
    : /^\/finance\/(bills-upcoming|bills-upcoming-transactions)\/[^/]+\/edit$/.test(cleanPath) ? "Update Bill"
    : /^\/finance\/(bills-upcoming|bills-upcoming-transactions)\/[^/]+$/.test(cleanPath) ? "Bill Details"
    : cleanPath === "/finance/archived-transactions" || cleanPath === "/finance/achieved-transactions" ? "Achieved Transactions"
    : /^\/finance\/(archived-transactions|achieved-transactions)\/[^/]+$/.test(cleanPath) ? "Achieved Transaction Details"
    : /^\/finance\/deleted-transactions\/[^/]+$/.test(cleanPath) ? "Deleted Transaction Details"
    : /^\/finance\/transaction-history\/[^/]+$/.test(cleanPath) ? "Transaction Activity Details"
    : cleanPath === "/finance/financial-reports/generate" ? "Generate Financial Report"
    : /^\/finance\/financial-reports\/[^/]+$/.test(cleanPath) ? "Saved Financial Report"
    : page?.title ?? "Workspace";
  useEffect(() => { document.title = `${pageTitle} | Organix AI`; }, [pageTitle]);
  const ready = session?.path === pathname && !error;
  return <WorkspaceContext.Provider value={{ openNavigation: () => setMobileOpen(true), theme, setTheme }}>
    <div className={`organix-dashboard workspace-layout ${collapsed ? "sidebar-collapsed" : ""}`}>
      {session && <Sidebar user={session.user} collapsed={collapsed} setCollapsed={setCollapsed} mobileOpen={mobileOpen} closeMobile={closeMobile} />}
      <div className="workspace-content" inert={mobileOpen}>
        {(!hasHeader || !ready) && <header className="dash-topbar">
          <div className="dash-topbar-left"><button className="dash-icon-button dash-menu-button" disabled={!session} onClick={() => setMobileOpen(true)} aria-label="Open navigation" aria-controls="workspace-sidebar" aria-expanded={mobileOpen}><Menu size={21} /></button><span className="dash-breadcrumb">Workspace</span></div>
          <button className="dash-icon-button" onClick={() => setTheme(value => value === "dark" ? "light" : "dark")} aria-label="Toggle color theme">{theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}</button>
        </header>}
        {!ready ? <main className="dash-main" aria-busy={!error}><p role={error ? "alert" : "status"}>{error || "Loading your workspace..."}</p>{error && <button className="dash-button" onClick={() => { setError(""); setRetry(value => value + 1); }}>Try again</button>}</main> : hasHeader ? <WorkspaceErrorBoundary resetKey={pathname}><Outlet /></WorkspaceErrorBoundary> : <main className="dash-main workspace-placeholder"><WorkspaceErrorBoundary resetKey={pathname}><Outlet /></WorkspaceErrorBoundary></main>}
      </div>
    </div>
  </WorkspaceContext.Provider>;
}
