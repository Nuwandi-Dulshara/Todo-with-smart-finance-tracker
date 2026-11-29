import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Pencil, Plus, Search, Tags, Trash2, X } from "lucide-react";
import Swal from "sweetalert2";
import { DashboardApiError } from "../../../lib/dashboardApi";
import { CATEGORY_PATH, categoryAlertTheme, categoryApi, type CategoryList, type TaskCategory } from "./categoryApi";
import { validateCategoryDates } from "./categoryValidation";
import "./TaskCategories.css";

export default function TaskCategories() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const search = params.get("search") ?? "";
  const from = params.get("created_from") ?? "";
  const to = params.get("created_to") ?? "";
  const requestedPage = Number(params.get("page") || 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedSize = Number(params.get("page_size") || 10);
  const pageSize = [10, 25, 50].includes(requestedSize) ? requestedSize : 10;
  const dateError = validateCategoryDates(from, to);
  const query = new URLSearchParams({ search: search.trim(), created_from: from, created_to: to, page: String(page), page_size: String(pageSize) });
  if (!from) query.delete("created_from");
  if (!to) query.delete("created_to");
  const queryString = query.toString();
  const [revision, setRevision] = useState(0);
  const key = `${queryString}:${revision}`;
  const [result, setResult] = useState<{ key: string; data?: CategoryList; error?: string } | null>(null);
  const [notice, setNotice] = useState<string>(() => typeof location.state?.categoryNotice === "string" ? location.state.categoryNotice : "");
  const [deleting, setDeleting] = useState<number | null>(null);
  const deleteLock = useRef(false);
  const mounted = useRef(true);
  const data = result?.key === key ? result.data : undefined;
  const error = result?.key === key ? result.error : undefined;
  const loading = !dateError && !data && !error;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : page;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (location.state?.categoryNotice) navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location.pathname, location.search, location.state, navigate]);
  useEffect(() => {
    if (dateError) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      categoryApi.list(queryString, controller.signal).then(value => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil(value.total / pageSize));
        if (page > lastPage) {
          setParams(current => { const next = new URLSearchParams(current); next.set("page", String(lastPage)); return next; }, { replace: true });
          return;
        }
        setResult({ key, data: value });
      }).catch(reason => {
        if (controller.signal.aborted) return;
        if (reason instanceof DashboardApiError && reason.status === 401) { navigate("/login", { replace: true }); return; }
        setResult({ key, error: reason instanceof Error ? reason.message : "Unable to load categories." });
      });
    }, 250);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [dateError, key, navigate, page, pageSize, queryString, setParams]);

  function filter(name: string, value: string) {
    setParams(current => {
      const next = new URLSearchParams(current);
      if (value) next.set(name, value); else next.delete(name);
      next.set("page", "1"); return next;
    }, { replace: true });
  }
  function changePage(value: number) {
    setParams(current => { const next = new URLSearchParams(current); next.set("page", String(value)); return next; });
  }
  async function remove(category: TaskCategory) {
    if (deleteLock.current) return;
    deleteLock.current = true;
    try {
      const confirmation = await Swal.fire({ ...categoryAlertTheme, title: "Are you sure?", text: "Are you sure you want to delete this category? This action cannot be undone.", icon: "warning", showCancelButton: true, confirmButtonText: "Yes, Delete", cancelButtonText: "Cancel", focusCancel: true });
      if (!confirmation.isConfirmed || !mounted.current) return;
      setDeleting(category.id);
      await categoryApi.remove(category.id);
      if (!mounted.current) return;
      setNotice("Category deleted successfully.");
      setRevision(value => value + 1);
    } catch (reason) {
      if (!mounted.current) return;
      if (reason instanceof DashboardApiError && reason.status === 401) { navigate("/login", { replace: true }); return; }
      const inUse = reason instanceof DashboardApiError && reason.status === 409;
      await Swal.fire({ ...categoryAlertTheme, icon: inUse ? "warning" : "error", title: inUse ? "Category is in use" : "Unable to delete category", text: reason instanceof Error ? reason.message : "Please try again." });
    } finally {
      deleteLock.current = false;
      if (mounted.current) setDeleting(null);
    }
  }

  return <section className="task-categories">
    <div className="tc-heading"><div><h1>Task Categories</h1><p>Manage the categories you use to organize your tasks.</p></div><Link className="dash-button dash-button-primary" to={`${CATEGORY_PATH}/create`}><Plus size={18} />Add Category</Link></div>
    {notice && <div className="tc-notice" role="status"><span>{notice}</span><button className="dash-icon-button" onClick={() => setNotice("")} aria-label="Dismiss notification"><X size={18} /></button></div>}
    <div className="tc-filters dash-panel">
      <div className="tc-field tc-search"><label htmlFor="category-search">Search categories</label><div className="tc-search-input"><Search size={18} aria-hidden="true" /><input id="category-search" type="search" placeholder="Search by category name" value={search} maxLength={60} onChange={event => filter("search", event.target.value)} /></div></div>
      <div className="tc-field"><label htmlFor="category-from">Created from (UTC)</label><input id="category-from" type="date" value={from} aria-invalid={!!dateError} aria-describedby={dateError ? "category-date-error" : undefined} onChange={event => filter("created_from", event.target.value)} /></div>
      <div className="tc-field"><label htmlFor="category-to">Created to (UTC)</label><input id="category-to" type="date" value={to} aria-invalid={!!dateError} aria-describedby={dateError ? "category-date-error" : undefined} onChange={event => filter("created_to", event.target.value)} /></div>
      <button type="button" className="dash-button dash-button-outline" disabled={!search && !from && !to} onClick={() => setParams({ page_size: String(pageSize) }, { replace: true })}>Clear filters</button>
      {dateError && <p id="category-date-error" className="tc-error tc-filter-error" role="alert">{dateError}</p>}
    </div>
    <div className="tc-table-panel dash-panel" aria-busy={loading || !!deleting}>
      <div className="tc-table-scroll"><table className="tc-table"><caption className="tc-sr-only">Your task categories</caption><thead><tr><th scope="col">ID</th><th scope="col">Category Name</th><th scope="col">Description</th><th scope="col">Created Date</th><th scope="col">Actions</th></tr></thead><tbody>
        {data && !dateError && data.items.map(category => <tr key={category.id}><td className="tc-id">{category.id}</td><th scope="row">{category.name}</th><td className="tc-description">{category.description || <span className="tc-muted">No description</span>}</td><td className="tc-date"><time dateTime={category.createdAt}>{new Date(category.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })}</time></td><td><div className="tc-row-actions"><Link className="dash-button dash-button-outline tc-icon-action" to={`${CATEGORY_PATH}/${category.id}/edit`} title="Edit category" aria-label={`Edit ${category.name}`}><Pencil size={16} /></Link><button type="button" className="dash-button dash-button-outline tc-icon-action tc-danger-btn" disabled={!!deleting} onClick={() => void remove(category)} title="Delete category" aria-label={`Delete ${category.name}`}><Trash2 size={16} /></button></div></td></tr>)}
        {(loading || error || dateError || data?.items.length === 0) && <tr><td colSpan={5}><div className="tc-load-state">{loading ? <p role="status">Loading categories...</p> : error ? <><p role="alert" className="tc-error">{error}</p><button className="dash-button dash-button-outline" onClick={() => setRevision(value => value + 1)}>Try again</button></> : dateError ? <p>Correct the date filter to view categories.</p> : <><Tags size={28} /><strong>{search || from || to ? "No matching categories" : "No task categories yet"}</strong><p>{search || from || to ? "Try another name or created date range." : "Add a category to start organizing your tasks."}</p></>}</div></td></tr>}
      </tbody></table></div>
      <div className="tc-pagination"><label>Rows per page <select aria-label="Rows per page" value={pageSize} onChange={event => filter("page_size", event.target.value)}>{[10, 25, 50].map(size => <option key={size} value={size}>{size}</option>)}</select></label><span>{data ? `${data.total} ${data.total === 1 ? "category" : "categories"} · Page ${page} of ${totalPages}` : ""}</span><div className="tc-page-buttons"><button className="dash-button dash-button-outline" disabled={loading || !!error || !!dateError || page <= 1} onClick={() => changePage(page - 1)} aria-label="Previous page"><ChevronLeft size={18} /></button><button className="dash-button dash-button-outline" disabled={loading || !!error || !!dateError || page >= totalPages} onClick={() => changePage(page + 1)} aria-label="Next page"><ChevronRight size={18} /></button></div></div>
    </div>
  </section>;
}
