import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { CATEGORY_PATH, categoryApi, type TaskCategory } from "./categoryApi";
import { parseRecordId } from "./categoryValidation";
import TaskCategoryForm from "./TaskCategoryForm";

export default function UpdateTaskCategory() {
  const { categoryId: rawId = "" } = useParams();
  const categoryId = parseRecordId(rawId);
  const navigate = useNavigate();
  const [result, setResult] = useState<{ key: string; category?: TaskCategory; error?: string; missing?: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  const key = `${rawId}:${retry}`;
  useEffect(() => {
    if (categoryId === null) return;
    const controller = new AbortController();
    categoryApi.get(categoryId, controller.signal).then(category => {
      if (!controller.signal.aborted) setResult({ key, category });
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if (reason instanceof DashboardApiError && reason.status === 401) { navigate("/login", { replace: true }); return; }
      setResult({ key, error: reason instanceof Error ? reason.message : "Unable to load category.", missing: reason instanceof DashboardApiError && [404, 422].includes(reason.status) });
    });
    return () => controller.abort();
  }, [categoryId, key, navigate]);

  const current = categoryId === null ? { key, error: "Task category not found.", missing: true } : result?.key === key ? result : null;
  if (categoryId !== null && current?.category) return <TaskCategoryForm key={categoryId} categoryId={categoryId} initialValues={current.category} />;
  return <section className="task-categories"><h1>Update Task Category</h1>
    {current?.error ? <div className="tc-load-state"><p role="alert" className="tc-error">{current.error}</p><div className="tc-form-actions"><Link className="dash-button dash-button-outline" to={CATEGORY_PATH}>Back to categories</Link>{!current.missing && <button className="dash-button dash-button-primary" onClick={() => setRetry(value => value + 1)}>Try again</button>}</div></div> : <p role="status" aria-busy="true">Loading category...</p>}
  </section>;
}
