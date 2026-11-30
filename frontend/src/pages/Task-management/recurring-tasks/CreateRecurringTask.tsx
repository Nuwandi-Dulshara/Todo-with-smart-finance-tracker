import RecurringTaskForm from "./RecurringTaskForm";
import { emptyRecurringFormValues } from "./recurringApi";

export default function CreateRecurringTask() {
  return <RecurringTaskForm mode="create" initialValues={emptyRecurringFormValues()} />;
}

