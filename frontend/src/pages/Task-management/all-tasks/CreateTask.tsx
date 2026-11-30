import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { DashboardApiError } from "../../../lib/dashboardApi";
import {
  buildDuplicateDraft,
  emptyTaskFormValues,
  TASKS_PATH,
  taskApi,
} from "./taskApi";
import {
  parseRecordId,
  TASK_STATUSES,
  type TaskFormValues,
  type TaskStatus,
} from "./taskValidation";
import TaskForm from "./TaskForm";
import "./AllTasks.css";

type LocationDuplicateState = {
  duplicateFrom?: TaskFormValues;
  defaultStatus?: TaskStatus;
} | null;

export default function CreateTask() {
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const navState = location.state as LocationDuplicateState;
  const stateDraft = navState?.duplicateFrom;
  const defaultStatus: TaskStatus =
    navState?.defaultStatus && TASK_STATUSES.includes(navState.defaultStatus)
      ? navState.defaultStatus
      : "To Do";
  const queryDupRaw = params.get("duplicate") ?? "";
  const queryDupId = queryDupRaw ? parseRecordId(queryDupRaw) : null;
  const [retry, setRetry] = useState(0);
  const fetchKey = `${queryDupRaw}:${retry}`;
  const [fetched, setFetched] = useState<{
    key: string;
    draft?: TaskFormValues;
    error?: string;
    missing?: boolean;
  } | null>(null);

  useEffect(() => {
    if (stateDraft || queryDupId === null) return;
    const controller = new AbortController();
    taskApi
      .get(queryDupId, controller.signal)
      .then((task) => {
        if (!controller.signal.aborted) {
          setFetched({ key: fetchKey, draft: buildDuplicateDraft(task) });
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof DashboardApiError && reason.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setFetched({
          key: fetchKey,
          error:
            reason instanceof Error
              ? reason.message
              : "Unable to load task to duplicate.",
          missing:
            reason instanceof DashboardApiError &&
            [404, 422].includes(reason.status),
        });
      });
    return () => controller.abort();
  }, [fetchKey, navigate, queryDupId, stateDraft]);

  if (stateDraft) {
    return <TaskForm mode="create" initialValues={stateDraft} isDuplicateDraft />;
  }

  if (queryDupRaw) {
    const current =
      queryDupId === null
        ? { key: fetchKey, error: "Task to duplicate was not found.", missing: true }
        : fetched?.key === fetchKey
          ? fetched
          : null;
    if (current?.draft) {
      return (
        <TaskForm
          key={fetchKey}
          mode="create"
          initialValues={current.draft}
          isDuplicateDraft
        />
      );
    }
    return (
      <section className="all-tasks-section">
        <div className="at-heading">
          <div>
            <h1>Create Task</h1>
          </div>
        </div>
        <div className="dash-panel at-load-state">
          {current?.error ? (
            <>
              <p role="alert" className="at-error">
                {current.error}
              </p>
              <div className="at-form-actions">
                <Link className="dash-button dash-button-outline" to={TASKS_PATH}>
                  Back to My Tasks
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
              Loading task to duplicate...
            </p>
          )}
        </div>
      </section>
    );
  }

  return <TaskForm mode="create" initialValues={emptyTaskFormValues("", defaultStatus)} />;
}

