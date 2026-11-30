import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import ReminderForm from "../../../components/ReminderForm";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  calendarRequest,
  type ScheduleReminderItem,
} from "../../../lib/calendarApi";
import "../CalendarScheduling.css";

export default function UpdateReminder() {
  const { reminderId } = useParams<{ reminderId: string }>();
  const navigate = useNavigate();
  const [reminder, setReminder] = useState<ScheduleReminderItem | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    calendarRequest<ScheduleReminderItem>(`/reminders/${reminderId}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setReminder(data);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DashboardApiError && err.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setError(
          err instanceof Error ? err.message : "Unable to load reminder.",
        );
      });
    return () => controller.abort();
  }, [reminderId, navigate]);

  if (error) {
    return (
      <section className="cal-page all-tasks-section">
        <div className="at-alert-error" role="alert">
          {error}
        </div>
        <button
          type="button"
          className="dash-button dash-button-outline"
          onClick={() => navigate("/calendar/reminders-and-schedules")}
        >
          Back to Reminders
        </button>
      </section>
    );
  }

  if (!reminder) {
    return (
      <section className="cal-page all-tasks-section" aria-busy="true">
        <p>Loading reminder...</p>
      </section>
    );
  }

  return (
    <ReminderForm
      mode="edit"
      initialReminder={reminder}
      returnTo={`/calendar/reminders-and-schedules/${reminder.id}`}
    />
  );
}

