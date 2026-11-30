import { useSearchParams } from "react-router-dom";
import EventForm from "../../../components/EventForm";
import "../CalendarScheduling.css";

export default function CreateEvent() {
  const [params] = useSearchParams();
  const dateParam = params.get("date") || undefined;
  const timeParam = params.get("time") || undefined;
  const returnTo = params.get("from") || "/calendar/calendar";

  return (
    <EventForm
      mode="create"
      prefillDate={dateParam}
      prefillTime={timeParam}
      returnTo={returnTo}
    />
  );
}

