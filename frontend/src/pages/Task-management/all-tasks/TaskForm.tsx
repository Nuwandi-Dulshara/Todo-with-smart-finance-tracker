import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Plus, Save, Trash2 } from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { CATEGORY_PATH } from "../task-categories/categoryApi";
import {
  nextDraftKey,
  TASKS_PATH,
  taskApi,
  toWritePayload,
  type CategoryOption,
} from "./taskApi";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  validateTaskForm,
  type TaskFormErrors,
  type TaskFormValues,
  type TaskPriority,
  type TaskStatus,
} from "./taskValidation";
import "./AllTasks.css";

type TaskFormProps = {
  mode: "create" | "edit";
  taskId?: number;
  initialValues: TaskFormValues;
  isDuplicateDraft?: boolean;
};

export default function TaskForm({
  mode,
  taskId,
  initialValues,
  isDuplicateDraft = false,
}: TaskFormProps) {
  const navigate = useNavigate();
  const [values, setValues] = useState<TaskFormValues>(initialValues);
  const [errors, setErrors] = useState<TaskFormErrors>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const [catRetry, setCatRetry] = useState(0);
  const [catState, setCatState] = useState<{
    retry: number;
    rows?: CategoryOption[];
    error?: string;
  } | null>(null);
  const categoriesLoading = catState?.retry !== catRetry;
  const categories = catState?.retry === catRetry ? (catState.rows ?? []) : [];
  const categoriesError = catState?.retry === catRetry ? (catState.error ?? "") : "";
  const [subtaskInput, setSubtaskInput] = useState("");
  const [noteInput, setNoteInput] = useState("");

  const submitLock = useRef(false);
  const requestKey = useRef<string | null>(null);
  const mounted = useRef(true);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    taskApi
      .categories(controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return;
        setCatState({ retry: catRetry, rows });
        setValues((current) => {
          if (current.categoryId && rows.some((r) => String(r.id) === current.categoryId)) {
            return current;
          }
          if (!current.categoryId && rows.length > 0) {
            return { ...current, categoryId: String(rows[0].id) };
          }
          return current;
        });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof DashboardApiError && reason.status === 401) {
          navigate("/login", { replace: true });
          return;
        }
        setCatState({
          retry: catRetry,
          error:
            reason instanceof Error
              ? reason.message
              : "Unable to load task categories.",
        });
      });
    return () => controller.abort();
  }, [catRetry, navigate]);

  function clearFieldError(field: keyof TaskFormValues) {
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  }

  function addSubtask() {
    const trimmed = subtaskInput.trim();
    if (!trimmed) return;
    setValues((prev) => ({
      ...prev,
      subtasks: [
        ...prev.subtasks,
        { key: nextDraftKey(), title: trimmed, completed: false },
      ],
    }));
    setSubtaskInput("");
    clearFieldError("subtasks");
  }

  function addNote() {
    const trimmed = noteInput.trim();
    if (!trimmed) return;
    setValues((prev) => ({
      ...prev,
      notes: [...prev.notes, { key: nextDraftKey(), content: trimmed }],
    }));
    setNoteInput("");
    clearFieldError("notes");
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitLock.current) return;

    // Auto-append any typed pending subtask/note so user work isn't lost
    let nextValues = values;
    if (subtaskInput.trim() || noteInput.trim()) {
      nextValues = {
        ...values,
        subtasks: subtaskInput.trim()
          ? [
              ...values.subtasks,
              { key: nextDraftKey(), title: subtaskInput.trim(), completed: false },
            ]
          : values.subtasks,
        notes: noteInput.trim()
          ? [...values.notes, { key: nextDraftKey(), content: noteInput.trim() }]
          : values.notes,
      };
      setValues(nextValues);
      setSubtaskInput("");
      setNoteInput("");
    }

    const validation = validateTaskForm(nextValues);
    setErrors(validation);
    setServerError("");
    if (Object.keys(validation).length > 0) {
      if (validation.title) titleRef.current?.focus();
      return;
    }

    submitLock.current = true;
    setSaving(true);
    try {
      const payload = toWritePayload(nextValues);
      if (mode === "edit" && taskId !== undefined) {
        await taskApi.update(taskId, payload);
      } else {
        requestKey.current ??= crypto.randomUUID();
        await taskApi.create(payload, requestKey.current);
        requestKey.current = null;
      }
      if (mounted.current) {
        navigate(TASKS_PATH, {
          replace: true,
          state: {
            taskNotice:
              mode === "edit"
                ? "Task updated successfully."
                : "Task created successfully.",
          },
        });
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setServerError(
        reason instanceof Error
          ? reason.message
          : "Unable to save the task. Please try again."
      );
    } finally {
      submitLock.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  const heading = mode === "edit" ? "Update Task" : "Create Task";
  const subtitle =
    mode === "edit"
      ? "Update task details, schedule, subtasks, and notes."
      : isDuplicateDraft
        ? "Review and adjust the duplicated task details before saving."
        : "Plan a new task with its category, schedule, subtasks, and notes.";

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>{heading}</h1>
          <p>{subtitle}</p>
        </div>
        <Link className="dash-button dash-button-outline" to={TASKS_PATH}>
          <ArrowLeft size={17} />
          Back to My Tasks
        </Link>
      </div>

      {isDuplicateDraft && (
        <div className="at-notice" role="status">
          <span>
            Duplicated task loaded with status reset to <strong>To Do</strong> and
            subtasks unchecked. Review and click <strong>Save Task</strong> to create it.
          </span>
        </div>
      )}

      <form
        className="at-form dash-panel"
        onSubmit={handleSubmit}
        noValidate
        aria-busy={saving}
      >
        {serverError && (
          <div className="at-alert-error" role="alert">
            {serverError}
          </div>
        )}

        <div className="at-form-grid">
          <div className="at-field at-field-full">
            <label htmlFor="task-title">
              Task Name <span aria-hidden="true">*</span>
            </label>
            <input
              ref={titleRef}
              id="task-title"
              name="title"
              type="text"
              required
              autoFocus
              maxLength={120}
              disabled={saving}
              placeholder="Enter task name"
              value={values.title}
              aria-invalid={!!errors.title}
              aria-describedby={errors.title ? "task-title-error" : undefined}
              onChange={(e) => {
                const v = e.target.value;
                setValues((prev) => ({ ...prev, title: v }));
                clearFieldError("title");
              }}
            />
            {errors.title && (
              <span id="task-title-error" className="at-error" role="alert">
                {errors.title}
              </span>
            )}
          </div>

          <div className="at-field at-field-full">
            <label htmlFor="task-description">
              Description <span className="at-optional">(optional)</span>
            </label>
            <textarea
              id="task-description"
              name="description"
              rows={4}
              disabled={saving}
              placeholder="Describe what needs to be done..."
              value={values.description}
              aria-invalid={!!errors.description}
              aria-describedby={errors.description ? "task-desc-error" : undefined}
              onChange={(e) => {
                const v = e.target.value;
                setValues((prev) => ({ ...prev, description: v }));
                clearFieldError("description");
              }}
            />
            {errors.description && (
              <span id="task-desc-error" className="at-error" role="alert">
                {errors.description}
              </span>
            )}
          </div>

          <div className="at-field">
            <label htmlFor="task-category">
              Category <span aria-hidden="true">*</span>
            </label>
            <select
              id="task-category"
              name="categoryId"
              disabled={saving || categoriesLoading}
              value={values.categoryId}
              aria-invalid={!!errors.categoryId}
              aria-describedby={errors.categoryId ? "task-category-error" : undefined}
              onChange={(e) => {
                const v = e.target.value;
                setValues((prev) => ({ ...prev, categoryId: v }));
                clearFieldError("categoryId");
              }}
            >
              <option value="">
                {categoriesLoading
                  ? "Loading categories..."
                  : categories.length === 0
                    ? "No categories available"
                    : "Select a category"}
              </option>
              {categories.map((cat) => (
                <option key={cat.id} value={String(cat.id)}>
                  {cat.name}
                </option>
              ))}
            </select>
            {errors.categoryId && (
              <span id="task-category-error" className="at-error" role="alert">
                {errors.categoryId}
              </span>
            )}
            {!categoriesLoading && categoriesError && (
              <div className="at-inline-hint">
                <span className="at-error">{categoriesError}</span>{" "}
                <button
                  type="button"
                  className="at-text-button"
                  onClick={() => setCatRetry((v) => v + 1)}
                >
                  Retry
                </button>
              </div>
            )}
            {!categoriesLoading && !categoriesError && categories.length === 0 && (
              <small className="at-inline-hint">
                No task categories exist yet.{" "}
                <Link className="at-inline-link" to={`${CATEGORY_PATH}/create`}>
                  Create a Task Category
                </Link>
              </small>
            )}
          </div>

          <div className="at-field">
            <label htmlFor="task-priority">
              Priority <span aria-hidden="true">*</span>
            </label>
            <select
              id="task-priority"
              name="priority"
              disabled={saving}
              value={values.priority}
              aria-invalid={!!errors.priority}
              onChange={(e) => {
                setValues((prev) => ({
                  ...prev,
                  priority: e.target.value as TaskPriority,
                }));
                clearFieldError("priority");
              }}
            >
              {TASK_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {priority}
                </option>
              ))}
            </select>
            {errors.priority && (
              <span className="at-error" role="alert">
                {errors.priority}
              </span>
            )}
          </div>

          <div className="at-field">
            <label htmlFor="task-status">
              Status <span aria-hidden="true">*</span>
            </label>
            <select
              id="task-status"
              name="status"
              disabled={saving}
              value={values.status}
              aria-invalid={!!errors.status}
              onChange={(e) => {
                setValues((prev) => ({
                  ...prev,
                  status: e.target.value as TaskStatus,
                }));
                clearFieldError("status");
              }}
            >
              {TASK_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
            {errors.status && (
              <span className="at-error" role="alert">
                {errors.status}
              </span>
            )}
          </div>

          <div className="at-field">
            <label htmlFor="task-start-date">
              Start Date <span aria-hidden="true">*</span>
            </label>
            <input
              id="task-start-date"
              name="startDate"
              type="date"
              required
              disabled={saving}
              value={values.startDate}
              aria-invalid={!!errors.startDate}
              aria-describedby={errors.startDate ? "task-start-error" : undefined}
              onChange={(e) => {
                const v = e.target.value;
                setValues((prev) => ({ ...prev, startDate: v }));
                clearFieldError("startDate");
                clearFieldError("dueDate");
              }}
            />
            {errors.startDate && (
              <span id="task-start-error" className="at-error" role="alert">
                {errors.startDate}
              </span>
            )}
          </div>

          <div className="at-field">
            <label htmlFor="task-due-date">
              Due Date <span aria-hidden="true">*</span>
            </label>
            <input
              id="task-due-date"
              name="dueDate"
              type="date"
              required
              min={values.startDate || undefined}
              disabled={saving}
              value={values.dueDate}
              aria-invalid={!!errors.dueDate}
              aria-describedby={errors.dueDate ? "task-due-error" : undefined}
              onChange={(e) => {
                const v = e.target.value;
                setValues((prev) => ({ ...prev, dueDate: v }));
                clearFieldError("dueDate");
              }}
            />
            {errors.dueDate && (
              <span id="task-due-error" className="at-error" role="alert">
                {errors.dueDate}
              </span>
            )}
          </div>

          <div className="at-field">
            <label htmlFor="task-due-time">
              Due Time <span className="at-optional">(optional)</span>
            </label>
            <input
              id="task-due-time"
              name="dueTime"
              type="time"
              disabled={saving}
              value={values.dueTime}
              aria-invalid={!!errors.dueTime}
              onChange={(e) => {
                const v = e.target.value;
                setValues((prev) => ({ ...prev, dueTime: v }));
                clearFieldError("dueTime");
              }}
            />
            {errors.dueTime && (
              <span className="at-error" role="alert">
                {errors.dueTime}
              </span>
            )}
          </div>
        </div>

        <div className="at-sub-section">
          <div className="at-sub-header">
            <h2>
              Subtasks <span className="at-optional">(optional)</span>
            </h2>
            <span className="at-muted">
              {values.subtasks.length}{" "}
              {values.subtasks.length === 1 ? "subtask" : "subtasks"}
            </span>
          </div>

          <div className="at-add-row">
            <input
              type="text"
              maxLength={255}
              disabled={saving}
              placeholder="Add a subtask..."
              aria-label="New subtask title"
              value={subtaskInput}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addSubtask();
                }
              }}
              onChange={(e) => setSubtaskInput(e.target.value)}
            />
            <button
              type="button"
              disabled={saving || !subtaskInput.trim()}
              className="dash-button dash-button-outline"
              onClick={addSubtask}
            >
              <Plus size={16} />
              Add Subtask
            </button>
          </div>

          {errors.subtasks && (
            <p className="at-error" role="alert">
              {errors.subtasks}
            </p>
          )}

          {values.subtasks.length > 0 && (
            <ul className="at-dynamic-list">
              {values.subtasks.map((sub, index) => (
                <li key={sub.key} className="at-dynamic-item">
                  <input
                    type="checkbox"
                    className="at-checkbox"
                    disabled={saving}
                    checked={sub.completed}
                    aria-label={`Mark subtask ${index + 1} completed`}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setValues((prev) => ({
                        ...prev,
                        subtasks: prev.subtasks.map((item) =>
                          item.key === sub.key
                            ? { ...item, completed: checked }
                            : item
                        ),
                      }));
                    }}
                  />
                  <input
                    type="text"
                    maxLength={255}
                    disabled={saving}
                    aria-label={`Subtask ${index + 1} title`}
                    value={sub.title}
                    onChange={(e) => {
                      const text = e.target.value;
                      setValues((prev) => ({
                        ...prev,
                        subtasks: prev.subtasks.map((item) =>
                          item.key === sub.key ? { ...item, title: text } : item
                        ),
                      }));
                      clearFieldError("subtasks");
                    }}
                  />
                  <button
                    type="button"
                    disabled={saving}
                    className="dash-button dash-button-outline at-remove-btn"
                    aria-label={`Remove subtask ${index + 1}`}
                    onClick={() => {
                      setValues((prev) => ({
                        ...prev,
                        subtasks: prev.subtasks.filter((item) => item.key !== sub.key),
                      }));
                      clearFieldError("subtasks");
                    }}
                  >
                    <Trash2 size={15} />
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="at-sub-section">
          <div className="at-sub-header">
            <h2>
              Notes <span className="at-optional">(optional)</span>
            </h2>
            <span className="at-muted">
              {values.notes.length} {values.notes.length === 1 ? "note" : "notes"}
            </span>
          </div>

          <div className="at-add-note">
            <textarea
              rows={3}
              maxLength={5000}
              disabled={saving}
              placeholder="Write a note for this task..."
              aria-label="New note content"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />
            <div>
              <button
                type="button"
                disabled={saving || !noteInput.trim()}
                className="dash-button dash-button-outline"
                onClick={addNote}
              >
                <Plus size={16} />
                Add Note
              </button>
            </div>
          </div>

          {errors.notes && (
            <p className="at-error" role="alert">
              {errors.notes}
            </p>
          )}

          {values.notes.length > 0 && (
            <ul className="at-dynamic-list">
              {values.notes.map((note, index) => (
                <li key={note.key} className="at-note-edit-item">
                  <textarea
                    rows={2}
                    maxLength={5000}
                    disabled={saving}
                    aria-label={`Note ${index + 1}`}
                    value={note.content}
                    onChange={(e) => {
                      const text = e.target.value;
                      setValues((prev) => ({
                        ...prev,
                        notes: prev.notes.map((item) =>
                          item.key === note.key ? { ...item, content: text } : item
                        ),
                      }));
                      clearFieldError("notes");
                    }}
                  />
                  <button
                    type="button"
                    disabled={saving}
                    className="dash-button dash-button-outline at-remove-btn"
                    aria-label={`Remove note ${index + 1}`}
                    onClick={() => {
                      setValues((prev) => ({
                        ...prev,
                        notes: prev.notes.filter((item) => item.key !== note.key),
                      }));
                      clearFieldError("notes");
                    }}
                  >
                    <Trash2 size={15} />
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="at-form-actions">
          <button
            type="button"
            disabled={saving}
            className="dash-button dash-button-outline"
            onClick={() => navigate(TASKS_PATH)}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="dash-button dash-button-primary"
          >
            <Save size={17} />
            {saving
              ? "Saving..."
              : mode === "edit"
                ? "Update Task"
                : "Save Task"}
          </button>
        </div>
      </form>
    </section>
  );
}
