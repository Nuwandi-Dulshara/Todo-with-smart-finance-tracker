import { useSearchParams } from "react-router-dom";
import ReminderForm from "../../../components/ReminderForm";
import "../CalendarScheduling.css";

export default function CreateReminder() {
  const [params] = useSearchParams();
  return (
    <ReminderForm
      mode="create"
      linkedProjectId={Number(params.get("project")) || undefined}
      linkedTaskId={Number(params.get("task")) || undefined}
      returnTo="/calendar/reminders-and-schedules"
    />
  );
}

