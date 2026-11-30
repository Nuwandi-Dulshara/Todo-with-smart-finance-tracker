import { useState, type FormEvent } from "react";
import { CheckCircle2, FolderKanban, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  CALENDAR_PRIORITIES,
  calendarRequest,
  formatShortDate,
  type CalendarPriority,
  type WorkspaceProjectItem,
} from "../lib/calendarApi";

type ProjectsManagerModalProps = {
  projects: WorkspaceProjectItem[];
  onClose: () => void;
  onUpdated: (projects: WorkspaceProjectItem[], notice?: string) => void;
};

const PROJECT_COLORS = [
  "#ec4899",
  "#8b5cf6",
  "#3b82f6",
  "#06b6d4",
  "#10b981",
  "#f59e0b",
  "#ef4444",
];

export default function ProjectsManagerModal({
  projects,
  onClose,
  onUpdated,
}: ProjectsManagerModalProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [priority, setPriority] = useState<CalendarPriority>("Medium");
  const [color, setColor] = useState("#ec4899");
  const [status, setStatus] = useState<WorkspaceProjectItem["status"]>("Active");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function resetForm() {
    setEditingId(null);
    setName("");
    setDescription("");
    setTargetDate("");
    setPriority("Medium");
    setColor("#ec4899");
    setStatus("Active");
    setError("");
  }

  function startEdit(p: WorkspaceProjectItem) {
    setEditingId(p.id);
    setName(p.name);
    setDescription(p.description || "");
    setTargetDate(p.targetDate || "");
    setPriority(p.priority);
    setColor(p.color || "#ec4899");
    setStatus(p.status);
    setError("");
  }

  async function refreshList(notice?: string) {
    const fresh = await calendarRequest<WorkspaceProjectItem[]>("/projects");
    onUpdated(fresh, notice);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Project name is required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (editingId !== null) {
        await calendarRequest(`/projects/${editingId}`, {
          method: "PATCH",
          body: {
            name: name.trim(),
            description: description.trim(),
            color,
            priority,
            status,
            targetDate: targetDate || null,
            clearTargetDate: !targetDate,
          },
        });
        await refreshList(`Updated project "${name.trim()}".`);
      } else {
        await calendarRequest("/projects", {
          method: "POST",
          body: {
            name: name.trim(),
            description: description.trim(),
            color,
            priority,
            status,
            targetDate: targetDate || null,
          },
        });
        await refreshList(`Created project "${name.trim()}".`);
      }
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save project.");
    } finally {
      setSaving(false);
    }
  }

  async function handleComplete(p: WorkspaceProjectItem) {
    setSaving(true);
    try {
      await calendarRequest(`/projects/${p.id}`, {
        method: "PATCH",
        body: { status: "Completed" },
      });
      await refreshList(`Marked project "${p.name}" as completed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to complete project.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(p: WorkspaceProjectItem) {
    setSaving(true);
    try {
      await calendarRequest(`/projects/${p.id}`, { method: "DELETE" });
      if (editingId === p.id) resetForm();
      await refreshList(`Deleted project "${p.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete project.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="cal-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="projects-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="cal-modal-card" style={{ maxWidth: 680 }}>
        <div className="cal-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <FolderKanban size={19} />
            <h2 id="projects-modal-title">Manage Projects & Deadlines</h2>
          </div>
          <button
            type="button"
            className="at-icon-action"
            onClick={onClose}
            aria-label="Close projects dialog"
          >
            <X size={17} />
          </button>
        </div>

        {error && (
          <div className="at-alert-error" role="alert" style={{ marginBottom: 0 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="at-form-grid">
            <div className="at-field">
              <label htmlFor="proj-name">Project Name *</label>
              <input
                id="proj-name"
                type="text"
                placeholder="e.g. Website Relaunch"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="at-field">
              <label htmlFor="proj-deadline">Target Deadline</label>
              <input
                id="proj-deadline"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
              />
            </div>
            <div className="at-field">
              <label htmlFor="proj-priority">Priority</label>
              <select
                id="proj-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as CalendarPriority)}
              >
                {CALENDAR_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div className="at-field">
              <label htmlFor="proj-status">Status</label>
              <select
                id="proj-status"
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as WorkspaceProjectItem["status"])
                }
              >
                <option value="Active">Active</option>
                <option value="On Hold">On Hold</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          <div className="at-field">
            <label htmlFor="proj-desc">Description</label>
            <input
              id="proj-desc"
              type="text"
              placeholder="Optional milestone summary"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div className="cal-swatches" aria-label="Project color">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`cal-swatch-btn ${color === c ? "selected" : ""}`}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                  aria-label={`Select color ${c}`}
                />
              ))}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {editingId !== null && (
                <button
                  type="button"
                  className="dash-button dash-button-outline"
                  onClick={resetForm}
                  disabled={saving}
                >
                  Cancel Edit
                </button>
              )}
              <button
                type="submit"
                className="dash-button dash-button-primary"
                disabled={saving}
              >
                <Plus size={16} />
                {editingId !== null ? "Update Project" : "Add Project"}
              </button>
            </div>
          </div>
        </form>

        <div className="at-table-wrap" style={{ maxHeight: 240, overflowY: "auto" }}>
          {projects.length === 0 ? (
            <p style={{ padding: 16, margin: 0, color: "var(--text-secondary)", fontSize: 13 }}>
              No projects created yet. Create a project above to track project deadlines and link events or reminders.
            </p>
          ) : (
            <table className="at-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Project</th>
                  <th>Deadline</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id}>
                    <td>#{p.id}</td>
                    <td>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <span className="cal-dot" style={{ background: p.color }} />
                        <strong>{p.name}</strong>
                      </span>
                    </td>
                    <td>{p.targetDate ? formatShortDate(p.targetDate) : "—"}</td>
                    <td>{p.priority}</td>
                    <td>{p.status}</td>
                    <td>
                      <div className="at-row-actions">
                        <button
                          type="button"
                          className="at-icon-action"
                          title="Edit project"
                          aria-label={`Edit ${p.name}`}
                          onClick={() => startEdit(p)}
                        >
                          <Pencil size={15} />
                        </button>
                        {p.status !== "Completed" && (
                          <button
                            type="button"
                            className="at-icon-action"
                            title="Mark completed"
                            aria-label={`Mark ${p.name} completed`}
                            onClick={() => handleComplete(p)}
                          >
                            <CheckCircle2 size={15} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="at-icon-action danger"
                          title="Delete project"
                          aria-label={`Delete ${p.name}`}
                          onClick={() => handleDelete(p)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

