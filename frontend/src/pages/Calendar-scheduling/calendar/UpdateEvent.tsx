import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import EventForm from "../../../components/EventForm";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  calendarRequest,
  type CalendarEventItem,
} from "../../../lib/calendarApi";
import "../CalendarScheduling.css";

export default function UpdateEvent() {
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();
  const [event, setEvent] = useState<CalendarEventItem | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    calendarRequest<CalendarEventItem>(`/events/${eventId}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setEvent(data);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DashboardApiError && err.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setError(
          err instanceof Error ? err.message : "Unable to load event details.",
        );
      });
    return () => controller.abort();
  }, [eventId, navigate]);

  if (error) {
    return (
      <section className="cal-page all-tasks-section">
        <div className="at-alert-error" role="alert">
          {error}
        </div>
        <button
          type="button"
          className="dash-button dash-button-outline"
          onClick={() => navigate("/calendar/calendar")}
        >
          Back to Calendar
        </button>
      </section>
    );
  }

  if (!event) {
    return (
      <section className="cal-page all-tasks-section" aria-busy="true">
        <p>Loading event details...</p>
      </section>
    );
  }

  return (
    <EventForm
      mode="edit"
      initialEvent={event}
      returnTo={`/calendar/calendar/events/${event.id}`}
    />
  );
}

