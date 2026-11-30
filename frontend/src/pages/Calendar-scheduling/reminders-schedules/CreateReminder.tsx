import ReminderForm from "../../../components/ReminderForm";
import "../CalendarScheduling.css";

export default function CreateReminder() {
  return (
    <ReminderForm
      mode="create"
      returnTo="/calendar/reminders-and-schedules"
    />
  );
}

