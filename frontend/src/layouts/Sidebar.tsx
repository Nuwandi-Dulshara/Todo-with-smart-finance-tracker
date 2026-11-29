import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { LayoutDashboard, ListTodo, Wallet, CalendarDays, Sparkles, Link2, PiggyBank, Timer, Bell, ChartNoAxesCombined, UserRound, Shapes, ChevronDown, PanelLeftClose, PanelLeftOpen, X, MoreHorizontal, type LucideIcon } from "lucide-react";
import { findActiveSection, navigation } from "../navigation";
import type { DashboardUser } from "../lib/dashboardApi";

const icons: Record<string, LucideIcon> = { LayoutDashboard, ListTodo, Wallet, CalendarDays, Sparkles, Link2, PiggyBank, Timer, Bell, ChartNoAxesCombined, UserRound, Shapes };

export default function Sidebar({ user, collapsed, setCollapsed, mobileOpen, closeMobile }: {
  user: DashboardUser; collapsed: boolean; setCollapsed: (value: boolean) => void;
  mobileOpen: boolean; closeMobile: () => void;
}) {
  const { pathname } = useLocation();
  const [expanded, setExpanded] = useState<string | null>(() => findActiveSection(pathname));
  const [lastPath, setLastPath] = useState(pathname);
  // Synchronize only on navigation, so users can still close the active group.
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setExpanded(findActiveSection(pathname));
  }
  const sidebar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sidebar.current?.querySelector<HTMLButtonElement>(".workspace-mobile-close")?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") closeMobile();
      if (event.key !== "Tab") return;
      const focusable = Array.from(sidebar.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []).filter(el => el.getClientRects().length && !el.closest('[inert]'));
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [mobileOpen, closeMobile]);

  return <>
    {mobileOpen && <button className="workspace-overlay" aria-label="Close navigation" onClick={closeMobile} />}
    <aside ref={sidebar} id="workspace-sidebar" className={`dash-sidebar workspace-sidebar ${collapsed ? "is-collapsed" : ""} ${mobileOpen ? "is-open" : ""}`} aria-label="Workspace navigation" role={mobileOpen ? "dialog" : undefined} aria-modal={mobileOpen || undefined}>
      <div className="dash-sidebar-top">
        <Link to="/" className="dash-brand" aria-label="Organix AI home">
          <span className="dash-brand-symbol" aria-hidden="true"><i /><i /><i /><i /></span>
          <strong>Organix<span>AI</span></strong>
        </Link>
        <button type="button" className="dash-icon-button workspace-mobile-close" onClick={closeMobile} aria-label="Close menu"><X size={20} /></button>
      </div>
      <button type="button" className="workspace-collapse dash-nav-link" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
        {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}<span>Collapse sidebar</span>
      </button>
      <nav className="dash-navigation" aria-label="Main navigation">
        {navigation.map(section => {
          const Icon = icons[section.icon];
          const open = expanded === section.id && !collapsed;
          if (!section.children) return <NavLink key={section.id} to={section.route!} end title={section.title} onClick={closeMobile} className={({ isActive }) => `dash-nav-link ${isActive ? "active" : ""}`}><Icon size={20} /><span>{section.title}</span></NavLink>;
          return <div key={section.id}>
            <button type="button" title={section.title} className={`dash-nav-link workspace-section ${findActiveSection(pathname) === section.id ? "active-parent" : ""}`} aria-expanded={open} aria-controls={`submenu-${section.id}`} onClick={() => {
              if (collapsed) setCollapsed(false);
              setExpanded(open ? null : section.id);
            }}><Icon size={20} /><span>{section.title}</span><ChevronDown size={16} className={`workspace-chevron ${open ? "rotated" : ""}`} /></button>
            <div id={`submenu-${section.id}`} className={`workspace-submenu ${open ? "expanded" : ""}`} inert={!open}>
              <div>{section.children.map(page => <NavLink key={page.route} to={page.route} end={page.route !== "/task-management/task-categories"} onClick={closeMobile} className={({ isActive }) => `workspace-submenu-link ${isActive ? "active" : ""}`}>{page.title}</NavLink>)}</div>
            </div>
          </div>;
        })}
      </nav>
      <div className="dash-sidebar-bottom">
        <Link to="/account/my-account" className="dash-profile" onClick={closeMobile} title={user.full_name}>
          <div className="dash-profile-avatar">{user.full_name.split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase()}</div>
          <div className="dash-profile-copy"><strong>{user.full_name}</strong><small>{user.email}</small></div>
          <MoreHorizontal size={18} />
        </Link>
      </div>
    </aside>
  </>;
}
