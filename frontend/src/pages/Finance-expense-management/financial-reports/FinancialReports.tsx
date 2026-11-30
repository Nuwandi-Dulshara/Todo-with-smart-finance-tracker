import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import Swal from "sweetalert2";
import {
  financeRequest,
  type SavedFinancialReportItem,
} from "../../../lib/financeApi";
import SavedFinancialReports from "./SavedFinancialReports";
import "../Finance.css";

export default function FinancialReports() {
  const [reports, setReports] = useState<SavedFinancialReportItem[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<SavedFinancialReportItem[]>("/reports", { signal: ctrl.signal })
      .then(res => {
        setReports(res);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load reports.");
        }
      });
    return () => ctrl.abort();
  }, [reloadKey]);

  async function handleDelete(item: SavedFinancialReportItem) {
    const res = await Swal.fire({
      title: `Delete report "${item.name}"?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete Report",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/reports/${item.id}`, { method: "DELETE" });
      setNotice(`Report "${item.name}" deleted.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete report.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Financial Reports</h1>
          <p>Generate, save, view, and export structured PDF, Excel (.xlsx), and CSV financial statements.</p>
        </div>
        <Link
          to="/finance/financial-reports/generate"
          className="dash-button dash-button-primary"
        >
          <Plus size={16} /> Generate Report
        </Link>
      </div>

      {notice && <div className="at-notice" role="status">{notice}</div>}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!reports ? (
        <div className="dash-panel at-load-state"><p>Loading saved reports...</p></div>
      ) : (
        <SavedFinancialReports items={reports} onDelete={handleDelete} />
      )}
    </section>
  );
}
