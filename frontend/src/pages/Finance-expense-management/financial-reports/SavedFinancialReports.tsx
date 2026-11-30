import { Link, useNavigate } from "react-router-dom";
import { Download, Eye, FileSpreadsheet, FileText, Trash2 } from "lucide-react";
import {
  downloadFinanceFile,
  formatDateTime,
  type SavedFinancialReportItem,
} from "../../../lib/financeApi";
import "../Finance.css";

type Props = {
  items?: SavedFinancialReportItem[];
  onDelete?: (item: SavedFinancialReportItem) => void;
};

export default function SavedFinancialReports({ items = [], onDelete }: Props) {
  const navigate = useNavigate();

  if (items.length === 0) {
    return (
      <div className="dash-panel at-load-state">
        <p>No saved financial report snapshots yet. Generate and save a report to view or download anytime.</p>
      </div>
    );
  }

  return (
    <div className="dash-panel" style={{ overflowX: "auto" }}>
      <table className="at-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Report Name</th>
            <th>Report Type</th>
            <th>Date Range</th>
            <th>Currency</th>
            <th>Generated At</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map(rep => (
            <tr key={rep.id}>
              <td className="at-id-cell">{rep.id}</td>
              <td>
                <Link
                  to={`/finance/financial-reports/${rep.id}`}
                  className="at-task-link"
                >
                  {rep.name}
                </Link>
              </td>
              <td>{rep.reportType}</td>
              <td className="at-date-cell">
                {rep.startDate} → {rep.endDate}
              </td>
              <td>{rep.reportingCurrency}</td>
              <td className="at-date-cell">{formatDateTime(rep.generatedAt)}</td>
              <td>
                <div className="at-row-actions">
                  <button
                    type="button"
                    className="dash-button dash-button-outline at-icon-action"
                    title="View Report Snapshot"
                    aria-label={`View ${rep.name}`}
                    onClick={() => navigate(`/finance/financial-reports/${rep.id}`)}
                  >
                    <Eye size={16} />
                  </button>
                  <button
                    type="button"
                    className="dash-button dash-button-outline at-icon-action"
                    title="Download PDF"
                    aria-label={`Download ${rep.name} as PDF`}
                    onClick={() =>
                      downloadFinanceFile(
                        `/reports/${rep.id}/export?format=PDF`,
                        `${rep.name}.pdf`,
                      )
                    }
                  >
                    <FileText size={16} />
                  </button>
                  <button
                    type="button"
                    className="dash-button dash-button-outline at-icon-action"
                    title="Download Excel (.xlsx)"
                    aria-label={`Download ${rep.name} as Excel`}
                    onClick={() =>
                      downloadFinanceFile(
                        `/reports/${rep.id}/export?format=Excel`,
                        `${rep.name}.xlsx`,
                      )
                    }
                  >
                    <FileSpreadsheet size={16} />
                  </button>
                  <button
                    type="button"
                    className="dash-button dash-button-outline at-icon-action"
                    title="Download CSV"
                    aria-label={`Download ${rep.name} as CSV`}
                    onClick={() =>
                      downloadFinanceFile(
                        `/reports/${rep.id}/export?format=CSV`,
                        `${rep.name}.csv`,
                      )
                    }
                  >
                    <Download size={16} />
                  </button>
                  {onDelete && (
                    <button
                      type="button"
                      className="dash-button dash-button-outline at-icon-action at-danger-btn"
                      title="Delete Saved Report"
                      aria-label={`Delete ${rep.name}`}
                      onClick={() => onDelete(rep)}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

