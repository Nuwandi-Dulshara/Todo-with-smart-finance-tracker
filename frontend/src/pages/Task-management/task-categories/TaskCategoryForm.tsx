import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Save } from "lucide-react";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { CATEGORY_PATH, categoryApi } from "./categoryApi";
import { validateCategory, type CategoryErrors, type CategoryValues } from "./categoryValidation";
import "./TaskCategories.css";

export default function TaskCategoryForm({ categoryId, initialValues }: { categoryId?: number; initialValues: CategoryValues }) {
  const navigate = useNavigate();
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<CategoryErrors>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    const validation = validateCategory(values);
    setErrors(validation); setError("");
    if (Object.keys(validation).length) {
      if (validation.name) nameInput.current?.focus();
      return;
    }
    lock.current = true; setSaving(true);
    try {
      const payload = { name: values.name.trim(), description: values.description.trim() };
      if (categoryId) await categoryApi.update(categoryId, payload);
      else await categoryApi.create(payload);
      if (mounted.current) navigate(CATEGORY_PATH, { replace: true, state: { categoryNotice: categoryId ? "Category updated successfully." : "Category created successfully." } });
    } catch (reason) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) { navigate("/login", { replace: true }); return; }
      const message = reason instanceof Error ? reason.message : "Unable to save the category. Please try again.";
      if (reason instanceof DashboardApiError && reason.status === 409) { setErrors({ name: message }); nameInput.current?.focus(); }
      else setError(message);
    } finally {
      lock.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return <section className="task-categories">
    <div className="tc-heading"><div><h1>{categoryId ? "Update Task Category" : "Add Task Category"}</h1><p>Organize your tasks with a category that fits your work.</p></div></div>
    <form className="tc-form dash-panel" onSubmit={submit} noValidate aria-busy={saving}>
      {error && <p className="tc-error" role="alert">{error}</p>}
      <div className="tc-field">
        <label htmlFor="category-name">Category Name <span aria-hidden="true">*</span></label>
        <input ref={nameInput} id="category-name" name="name" required autoFocus autoComplete="off" disabled={saving} value={values.name} aria-invalid={!!errors.name} aria-describedby={errors.name ? "category-name-error" : "category-name-hint"} onChange={event => { setValues(value => ({ ...value, name: event.target.value })); setErrors(value => ({ ...value, name: undefined })); }} />
        {errors.name ? <span id="category-name-error" className="tc-error" role="alert">{errors.name}</span> : <small id="category-name-hint">Up to 60 characters. Names must be unique in your account.</small>}
      </div>
      <div className="tc-field">
        <label htmlFor="category-description">Description <span className="tc-optional">(optional)</span></label>
        <textarea id="category-description" name="description" rows={5} disabled={saving} value={values.description} aria-invalid={!!errors.description} aria-describedby={errors.description ? "category-description-error" : "category-description-hint"} onChange={event => { setValues(value => ({ ...value, description: event.target.value })); setErrors(value => ({ ...value, description: undefined })); }} />
        {errors.description ? <span id="category-description-error" className="tc-error" role="alert">{errors.description}</span> : <small id="category-description-hint">Up to 2,000 characters.</small>}
      </div>
      <div className="tc-form-actions">
        <button type="button" disabled={saving} className="dash-button dash-button-outline" onClick={() => navigate(CATEGORY_PATH)}><ArrowLeft size={17} />Cancel</button>
        <button type="submit" disabled={saving} className="dash-button dash-button-primary"><Save size={17} />{saving ? "Saving..." : categoryId ? "Update Category" : "Save Category"}</button>
      </div>
    </form>
  </section>;
}
