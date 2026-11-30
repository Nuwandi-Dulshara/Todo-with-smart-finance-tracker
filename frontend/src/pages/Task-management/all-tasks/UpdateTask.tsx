import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { TASKS_PATH, taskApi, taskToFormValues, type TaskItem } from "./taskApi";
import { parseRecordId } from "./taskValidation";
import TaskForm from "./TaskForm";
import "./AllTasks.css";

export default function UpdateTask() {
  const { taskId: rawId = "" } = useParams();
  const taskId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [retry, setRetry] = useState(0);
  const key = `${rawId}:${retry}`;
  const [result, setResult] = useState<{
    key: string;
    task?: TaskItem;
    error?: string;
    missing?: boolean;
  } | null>(null);

  useEffect(() => {
    if (taskId === null) return;
    const controller = new AbortController();
    taskApi
      .get(taskId, controller.signal)
      .then((task) => {
        if (!controller.signal.aborted) setResult({ key, task });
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
            reason instanceof Error ? reason.message : "Unable to load task.",
          missing:
            reason instanceof DashboardApiError &&
            [404, 422].includes(reason.status),
        });
      });
    return () => controller.abort();
  }, [key, navigate, taskId]);

  const current =
    taskId === null
      ? { key, error: "Task not found.", missing: true }
      : result?.key === key
        ? result
        : null;

  if (taskId !== null && current?.task) {
    return (
      <TaskForm
        key={taskId}
        mode="edit"
        taskId={taskId}
        initialValues={taskToFormValues(current.task)}
      />
    );
  }

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>Update Task</h1>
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
            Loading task...
          </p>
        )}
      </div>
    </section>
  );
}

