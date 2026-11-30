import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Plus, Save, Trash2 } from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { CATEGORY_PATH } from "../task-categories/categoryApi";
import {
  nextDraftKey,
  taskApi,
  userTimezone,
  type CategoryOption,
} from "../all-tasks/taskApi";
import {
  isValidIsoDate,
  parseRecordId,
  TASK_PRIORITIES,
  type TaskPriority,
} from "../all-tasks/taskValidation";
import RecurrenceSettings from "./RecurrenceSettings";
import {
  RECURRING_PATH,
  recurringApi,
  type RecurringFormValues,
} from "./recurringApi";
import "../all-tasks/AllTasks.css";
import "./RecurringTasks.css";

type RecurringFormProps = {
  mode: "create" | "edit";
  recurringId?: number;
  initialValues: RecurringFormValues;
};

export default function RecurringTaskForm({
  mode,
  recurringId,
  initialValues,
}: RecurringFormProps) {
  const navigate = useNavigate();
  const [values, setValues] = useState<RecurringFormValues>(initialValues);
  const [fieldError, setFieldError] = useState("");
  const [recurrenceError, setRecurrenceError] = useState("");
  const [saving, setSaving] = useState(false);
  const [subtaskInput, setSubtaskInput] = useState("");
  const [noteInput, setNoteInput] = useState("");

  const [catState, setCatState] = useState<{
    rows?: CategoryOption[];
    error?: string;
  } | null>(null);
  const categories = catState?.rows ?? [];
  const categoriesLoading = catState === null;

  const lock = useRef(false);
  const mounted = useRef(true);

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
        setCatState({ rows });
        setValues((prev) => {
          if (prev.categoryId && rows.some((r) => String(r.id) === prev.categoryId)) {
            return prev;
          }
          if (!prev.categoryId && rows.length > 0) {
            return { ...prev, categoryId: String(rows[0].id) };
          }
          return prev;
        });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setCatState({
          error:
            reason instanceof Error
              ? reason.message
              : "Unable to load categories.",
        });
      });
    return () => controller.abort();
  }, []);

  function addSubtask() {
    if (!subtaskInput.trim()) return;
    setValues((prev) => ({
      ...prev,
      subtasks: [
        ...prev.subtasks,
        { key: nextDraftKey(), title: subtaskInput.trim(), completed: false },
      ],
    }));
    setSubtaskInput("");
  }

  function addNote() {
    if (!noteInput.trim()) return;
    setValues((prev) => ({
      ...prev,
      notes: [
        ...prev.notes,
        { key: nextDraftKey(), content: noteInput.trim() },
      ],
    }));
    setNoteInput("");
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    setFieldError("");
    setRecurrenceError("");

    if (!values.title.trim()) {
      setFieldError("Task name is required.");
      return;
    }
    if (parseRecordId(values.categoryId) === null) {
      setFieldError("Please select a category.");
      return;
    }
    if (!values.startDate || !isValidIsoDate(values.startDate)) {
      setFieldError("Enter a valid start date.");
      return;
    }
    if (values.dueTime && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(values.dueTime)) {
      setFieldError("Enter a valid due time in HH:MM format.");
      return;
    }
    if (
      (values.recurrenceType === "Weekly" ||
        (values.recurrenceType === "Custom" && values.repeatUnit === "weeks")) &&
      values.daysOfWeek.length === 0
    ) {
      setRecurrenceError("Select at least one day of the week.");
      return;
    }
    if (values.endType === "on_date") {
      if (!values.endDate || !isValidIsoDate(values.endDate)) {
        setRecurrenceError("Select a valid end date.");
        return;
      }
      if (values.endDate < values.startDate) {
        setRecurrenceError("End date cannot be earlier than start date.");
        return;
      }
    }
    if (
      values.endType === "after_count" &&
      (!values.maxOccurrences || Number(values.maxOccurrences) < 1)
    ) {
      setRecurrenceError("Enter a valid number of occurrences (at least 1).");
      return;
    }

    const effectiveUnit =
      values.recurrenceType === "Daily"
        ? "days"
        : values.recurrenceType === "Weekly"
          ? "weeks"
          : values.recurrenceType === "Monthly"
            ? "months"
            : values.recurrenceType === "Yearly"
              ? "years"
              : values.repeatUnit;

    const payload: Record<string, unknown> = {
      title: values.title.trim(),
      description: values.description.trim(),
      categoryId: Number(values.categoryId),
      priority: values.priority,
      startDate: values.startDate,
      dueTime: values.dueTime || "",
      recurrenceType: values.recurrenceType,
      repeatInterval: Math.max(1, Number(values.repeatInterval) || 1),
      repeatUnit: effectiveUnit,
      daysOfWeek: effectiveUnit === "weeks" ? values.daysOfWeek : [],
      dayOfMonth:
        effectiveUnit === "months" ? Number(values.dayOfMonth) || 1 : null,
      endType: values.endType,
      endDate: values.endType === "on_date" ? values.endDate : null,
      maxOccurrences:
        values.endType === "after_count" ? Number(values.maxOccurrences) : null,
      subtasks: values.subtasks
        .filter((s) => s.title.trim())
        .map((s) => ({ title: s.title.trim(), completed: false })),
      notes: values.notes
        .filter((n) => n.content.trim())
        .map((n) => ({ content: n.content.trim() })),
      timezone: userTimezone(),
      ...(mode === "edit" ? { applyScope: values.applyScope } : {}),
    };

    lock.current = true;
    setSaving(true);
    try {
      if (mode === "edit" && recurringId !== undefined) {
        await recurringApi.update(recurringId, payload);
      } else {
        await recurringApi.create(payload);
      }
      if (mounted.current) {
        navigate(RECURRING_PATH, {
          replace: true,
          state: {
            recurringNotice:
              mode === "edit"
                ? "Recurring task updated successfully."
                : "Recurring task created successfully.",
          },
        });
      }
    } catch (reason: unknown) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setFieldError(
        reason instanceof Error
          ? reason.message
          : "Unable to save recurring task."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <section className="all-tasks-section">
      <div className="at-heading">
        <div>
          <h1>{mode === "edit" ? "Update Recurring Task" : "Add Recurring Task"}</h1>
          <p>
            Configure automatic task generation rules, schedule preview, subtasks, and notes.
          </p>
        </div>
        <Link className="dash-button dash-button-outline" to={RECURRING_PATH}>
          <ArrowLeft size={17} />
          Back to Recurring Tasks
        </Link>
      </div>

      <form
        className="at-form dash-panel"
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        aria-busy={saving}
      >
        {fieldError && (
          <div className="at-alert-error" role="alert">
            {fieldError}
          </div>
        )}

        <div className="at-form-grid">
          <div className="at-field at-field-full">
            <label htmlFor="rec-title">
              Task Name <span aria-hidden="true">*</span>
            </label>
            <input
              id="rec-title"
              type="text"
              required
              maxLength={120}
              disabled={saving}
              placeholder="e.g., Weekly Financial Reconciliation"
              value={values.title}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, title: e.target.value }))
              }
            />
          </div>

          <div className="at-field at-field-full">
            <label htmlFor="rec-desc">
              Description <span className="at-optional">(optional)</span>
            </label>
            <textarea
              id="rec-desc"
              rows={3}
              disabled={saving}
              value={values.description}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, description: e.target.value }))
              }
            />
          </div>

          <div className="at-field">
            <label htmlFor="rec-category">
              Category <span aria-hidden="true">*</span>
            </label>
            <select
              id="rec-category"
              disabled={saving || categoriesLoading}
              value={values.categoryId}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, categoryId: e.target.value }))
              }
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
            {!categoriesLoading && categories.length === 0 && (
              <small className="at-inline-hint">
                <Link className="at-inline-link" to={`${CATEGORY_PATH}/create`}>
                  Create a Task Category
                </Link>
              </small>
            )}
          </div>

          <div className="at-field">
            <label htmlFor="rec-priority">Priority</label>
            <select
              id="rec-priority"
              disabled={saving}
              value={values.priority}
              onChange={(e) =>
                setValues((prev) => ({
                  ...prev,
                  priority: e.target.value as TaskPriority,
                }))
              }
            >
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="at-field">
            <label htmlFor="rec-start">
              Start Date <span aria-hidden="true">*</span>
            </label>
            <input
              id="rec-start"
              type="date"
              required
              disabled={saving}
              value={values.startDate}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, startDate: e.target.value }))
              }
            />
          </div>

          <div className="at-field">
            <label htmlFor="rec-time">
              Due Time <span className="at-optional">(optional)</span>
            </label>
            <input
              id="rec-time"
              type="time"
              disabled={saving}
              value={values.dueTime}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, dueTime: e.target.value }))
              }
            />
          </div>
        </div>

        <RecurrenceSettings
          values={values}
          disabled={saving}
          error={recurrenceError}
          onChange={(updater) => {
            setRecurrenceError("");
            setValues(updater);
          }}
        />

        {mode === "edit" && (
          <div className="at-sub-section">
            <div className="at-sub-header">
              <h2>Apply Changes To</h2>
            </div>
            <div className="rec-scope-options">
              <label className="rec-radio-card">
                <input
                  type="radio"
                  name="applyScope"
                  checked={values.applyScope === "this_and_future"}
                  onChange={() =>
                    setValues((prev) => ({
                      ...prev,
                      applyScope: "this_and_future",
                    }))
                  }
                />
                <div>
                  <strong>Selected occurrence and future occurrences</strong>
                  <small className="at-muted">
                    Updates recurrence schedule and open tasks while preserving completed occurrences.
                  </small>
                </div>
              </label>
              <label className="rec-radio-card">
                <input
                  type="radio"
                  name="applyScope"
                  checked={values.applyScope === "selected_only"}
                  onChange={() =>
                    setValues((prev) => ({
                      ...prev,
                      applyScope: "selected_only",
                    }))
                  }
                />
                <div>
                  <strong>Selected occurrence only</strong>
                  <small className="at-muted">
                    Updates only the current open occurrence without changing future recurrence rules.
                  </small>
                </div>
              </label>
            </div>
          </div>
        )}

        <div className="at-sub-section">
          <div className="at-sub-header">
            <h2>
              Subtasks <span className="at-optional">(optional)</span>
            </h2>
          </div>
          <div className="at-add-row">
            <input
              type="text"
              placeholder="Add a template subtask..."
              disabled={saving}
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
          {values.subtasks.length > 0 && (
            <ul className="at-dynamic-list">
              {values.subtasks.map((sub, idx) => (
                <li key={sub.key} className="at-dynamic-item">
                  <input
                    type="text"
                    aria-label={`Subtask ${idx + 1}`}
                    value={sub.title}
                    onChange={(e) => {
                      const t = e.target.value;
                      setValues((prev) => ({
                        ...prev,
                        subtasks: prev.subtasks.map((s) =>
                          s.key === sub.key ? { ...s, title: t } : s
                        ),
                      }));
                    }}
                  />
                  <button
                    type="button"
                    className="dash-button dash-button-outline at-remove-btn"
                    onClick={() =>
                      setValues((prev) => ({
                        ...prev,
                        subtasks: prev.subtasks.filter((s) => s.key !== sub.key),
                      }))
                    }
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
          </div>
          <div className="at-add-note">
            <textarea
              rows={2}
              placeholder="Add a template note..."
              disabled={saving}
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
          {values.notes.length > 0 && (
            <ul className="at-dynamic-list">
              {values.notes.map((note, idx) => (
                <li key={note.key} className="at-note-edit-item">
                  <textarea
                    rows={2}
                    aria-label={`Note ${idx + 1}`}
                    value={note.content}
                    onChange={(e) => {
                      const c = e.target.value;
                      setValues((prev) => ({
                        ...prev,
                        notes: prev.notes.map((n) =>
                          n.key === note.key ? { ...n, content: c } : n
                        ),
                      }));
                    }}
                  />
                  <button
                    type="button"
                    className="dash-button dash-button-outline at-remove-btn"
                    onClick={() =>
                      setValues((prev) => ({
                        ...prev,
                        notes: prev.notes.filter((n) => n.key !== note.key),
                      }))
                    }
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
            onClick={() => navigate(RECURRING_PATH)}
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
                ? "Update Recurring Task"
                : "Save Recurring Task"}
          </button>
        </div>
      </form>
    </section>
  );
}

