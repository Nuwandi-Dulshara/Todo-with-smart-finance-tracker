import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck, ExternalLink, Trash2 } from "lucide-react";
import {
  calendarRequest,
  subscribeCalendarChanged,
  type CalendarNotificationItem,
  type NotificationListResponse,
} from "../lib/calendarApi";
import "../pages/Calendar-scheduling/CalendarScheduling.css";

export default function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<NotificationListResponse | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = subscribeCalendarChanged(() => setReloadKey((k) => k + 1));
    const timer = window.setInterval(() => setReloadKey((k) => k + 1), 45_000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    calendarRequest<NotificationListResponse>("/notifications", {
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) setData(res);
      })
      .catch(() => {
        /* non-blocking background indicator */
      });
    return () => controller.abort();
  }, [reloadKey, open]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  async function handleReadAll() {
    try {
      await calendarRequest("/notifications/read-all", { method: "POST" });
      setReloadKey((k) => k + 1);
    } catch {
      /* ignore */
    }
  }

  async function handleOpenNotification(n: CalendarNotificationItem) {
    if (!n.isRead) {
      try {
        await calendarRequest(`/notifications/${n.id}/read`, { method: "POST" });
      } catch {
        /* ignore */
      }
    }
    setOpen(false);
    if (n.targetRoute) {
      navigate(n.targetRoute);
    } else {
      navigate("/calendar/reminders-and-schedules");
    }
  }

  async function handleDismiss(id: number) {
    try {
      await calendarRequest(`/notifications/${id}`, { method: "DELETE" });
      setReloadKey((k) => k + 1);
    } catch {
      /* ignore */
    }
  }

  const unread = data?.unreadCount || 0;
  const items = data?.items || [];

  return (
    <div className="cal-notif-wrapper" ref={wrapperRef}>
      <button
        type="button"
        className="dash-icon-button"
        aria-label="In-app notifications"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Bell size={19} />
        {unread > 0 && (
          <span className="cal-notif-badge">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          className="cal-notif-popover"
          role="dialog"
          aria-label="Workspace notifications"
        >
          <div className="cal-notif-head">
            <strong style={{ fontSize: 14 }}>
              Notifications {unread > 0 ? `(${unread} new)` : ""}
            </strong>
            <div style={{ display: "flex", gap: 6 }}>
              {unread > 0 && (
                <button
                  type="button"
                  className="at-icon-action"
                  title="Mark all as read"
                  aria-label="Mark all notifications as read"
                  onClick={handleReadAll}
                >
                  <CheckCheck size={15} />
                </button>
              )}
              <button
                type="button"
                className="dash-text-button"
                style={{ fontSize: 12 }}
                onClick={() => {
                  setOpen(false);
                  navigate("/calendar/reminders-and-schedules");
                }}
              >
                All Reminders
              </button>
            </div>
          </div>

          {items.length === 0 ? (
            <p
              style={{
                padding: 18,
                margin: 0,
                fontSize: 13,
                color: "var(--text-secondary)",
                textAlign: "center",
              }}
            >
              You&apos;re all caught up! No active alerts.
            </p>
          ) : (
            items.slice(0, 12).map((n) => (
              <div
                key={n.id}
                className={`cal-notif-item ${!n.isRead ? "unread" : ""}`}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.8 }}>
                    {n.notificationType}
                  </span>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      type="button"
                      className="at-icon-action"
                      style={{ width: 26, height: 26 }}
                      title="Open"
                      aria-label={`Open ${n.title}`}
                      onClick={() => handleOpenNotification(n)}
                    >
                      <ExternalLink size={13} />
                    </button>
                    <button
                      type="button"
                      className="at-icon-action danger"
                      style={{ width: 26, height: 26 }}
                      title="Dismiss"
                      aria-label={`Dismiss ${n.title}`}
                      onClick={() => handleDismiss(n.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                <strong style={{ fontSize: 13 }}>{n.title}</strong>
                <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  {n.message}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

