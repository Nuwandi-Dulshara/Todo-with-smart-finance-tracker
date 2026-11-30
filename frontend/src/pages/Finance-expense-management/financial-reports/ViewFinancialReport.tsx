import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download, FileSpreadsheet, FileText } from "lucide-react";
import {
  downloadFinanceFile,
  financeRequest,
  parsePositiveRecordId,
  type SavedFinancialReportItem,
} from "../../../lib/financeApi";
import FinancialReportPreview from "./FinancialReportPreview";
import "../Finance.css";

export default function ViewFinancialReport() {
  const { reportId } = useParams();
  const id = parsePositiveRecordId(reportId);
  const [report, setReport] = useState<SavedFinancialReportItem | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    financeRequest<SavedFinancialReportItem>(`/reports/${id}`, {
      signal: ctrl.signal,
    })
      .then(setReport)
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load report.");
        }
      });
    return () => ctrl.abort();
  }, [id]);

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>{report ? `${report.name} (#${report.id})` : "Saved Report"}</h1>
          <p>Preserved historical financial report snapshot.</p>
        </div>
        <div className="fin-header-actions">
          {report && (
            <>
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={() =>
                  downloadFinanceFile(
                    `/reports/${report.id}/export?format=PDF`,
                    `${report.name}.pdf`,
                  )
                }
              >
                <FileText size={16} /> PDF
              </button>
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={() =>
                  downloadFinanceFile(
                    `/reports/${report.id}/export?format=Excel`,
                    `${report.name}.xlsx`,
                  )
                }
              >
                <FileSpreadsheet size={16} /> Excel
              </button>
              <button
                type="button"
                className="dash-button dash-button-outline"
                onClick={() =>
                  downloadFinanceFile(
                    `/reports/${report.id}/export?format=CSV`,
                    `${report.name}.csv`,
                  )
                }
              >
                <Download size={16} /> CSV
              </button>
            </>
          )}
          <Link to="/finance/financial-reports" className="dash-button dash-button-outline">
            <ArrowLeft size={16} /> Back to Reports
          </Link>
        </div>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {!report && !error ? (
        <div className="dash-panel at-load-state"><p>Loading report snapshot...</p></div>
      ) : report ? (
        <FinancialReportPreview title={report.name} snapshot={report.snapshotJson} />
      ) : null}
    </section>
  );
}

