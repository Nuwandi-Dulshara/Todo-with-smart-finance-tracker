import { useCallback, useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Menu, Moon, Sun } from "lucide-react";
import { apiRequest, DashboardApiError, type DashboardUser } from "../lib/dashboardApi";
import { navigationPages } from "../navigation";
import { WorkspaceContext } from "./WorkspaceContext";
import Sidebar from "./Sidebar";
import "../pages/Dashboard.css";
import "./WorkspaceLayout.css";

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
        {!ready ? <main className="dash-main" aria-busy={!error}><p role={error ? "alert" : "status"}>{error || "Loading your workspace..."}</p>{error && <button className="dash-button" onClick={() => { setError(""); setRetry(value => value + 1); }}>Try again</button>}</main> : hasHeader ? <Outlet /> : <main className="dash-main workspace-placeholder"><Outlet /></main>}
      </div>
    </div>
  </WorkspaceContext.Provider>;
}
