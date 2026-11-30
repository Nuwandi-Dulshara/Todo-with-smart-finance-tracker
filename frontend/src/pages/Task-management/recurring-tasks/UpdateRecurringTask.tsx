import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { parseRecordId } from "../all-tasks/taskValidation";
import RecurringTaskForm from "./RecurringTaskForm";
import {
  RECURRING_PATH,
  recurringApi,
  recurringToFormValues,
  type RecurringTaskItem,
} from "./recurringApi";
import "../all-tasks/AllTasks.css";

export default function UpdateRecurringTask() {
  const { recurringId: rawId = "" } = useParams();
  const recurringId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [retry, setRetry] = useState(0);
  const key = `${rawId}:${retry}`;
  const [result, setResult] = useState<{
    key: string;
    item?: RecurringTaskItem;
    error?: string;
    missing?: boolean;
  } | null>(null);

  useEffect(() => {
    if (recurringId === null) return;
    const controller = new AbortController();
    recurringApi
      .get(recurringId, controller.signal)
      .then((item) => {
        if (!controller.signal.aborted) setResult({ key, item });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof DashboardApiError && reason.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setResult({
          key,
          error:
            reason instanceof Error
              ? reason.message
              : "Unable to load recurring task.",
          missing:
            reason instanceof DashboardApiError &&
            [404, 422].includes(reason.status),
        });
      });
    return () => controller.abort();
  }, [key, navigate, recurringId]);

  const current =
    recurringId === null
      ? { key, error: "Recurring task not found.", missing: true }
      : result?.key === key
        ? result
        : null;

  if (recurringId !== null && current?.item) {
    return (
      <RecurringTaskForm
        key={recurringId}
        mode="edit"
        recurringId={recurringId}
        initialValues={recurringToFormValues(current.item)}
      />
    );
  }

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Update Recurring Task</h1>
        </div>
      </div>
      <div className="dash-panel at-load-state">
        {current?.error ? (
          <>
            <p role="alert" className="at-error">
              {current.error}
            </p>
            <div className="at-form-actions">
              <Link className="dash-button dash-button-outline" to={RECURRING_PATH}>
                Back to Recurring Tasks
              </Link>
              {!current.missing && (
                <button
                  type="button"
                  className="dash-button dash-button-primary"
                  onClick={() => setRetry((v) => v + 1)}
                >
                  Try again
                </button>
              )}
            </div>
          </>
        ) : (
          <p role="status" aria-busy="true">
            Loading recurring task...
          </p>
        )}
      </div>
    </section>
  );
}

