import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Download, FileSpreadsheet, FileText } from "lucide-react";
import {
  REPORT_TYPE_OPTIONS,
  downloadFinanceFile,
  financeRequest,
  todayIso,
  type FinanceBootstrap,
  type ReportSnapshot,
} from "../../../lib/financeApi";
import FinancialReportPreview from "./FinancialReportPreview";
import "../Finance.css";

export default function GenerateFinancialReport() {
  const navigate = useNavigate();
  const yearStart = `${new Date().getFullYear()}-01-01`;
  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);

  const [name, setName] = useState("");
  const [reportType, setReportType] = useState<string>(REPORT_TYPE_OPTIONS[2]);
  const [startDate, setStartDate] = useState(yearStart);
  const [endDate, setEndDate] = useState(todayIso());
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [transactionType, setTransactionType] = useState<"all" | "income" | "expense">("all");
  const [reportingCurrency, setReportingCurrency] = useState("USD");
  const [preferredFormat, setPreferredFormat] = useState<"PDF" | "Excel" | "CSV">("PDF");
  const [includeSummary, setIncludeSummary] = useState(true);
  const [includeCharts, setIncludeCharts] = useState(true);
  const [includeDetails, setIncludeDetails] = useState(true);
  const [saveReport, setSaveReport] = useState(true);

  const [preview, setPreview] = useState<{
    name: string;
    snapshot: ReportSnapshot;
    savedReportId: number | null;
  } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal })
      .then(b => {
        setBoot(b);
        setReportingCurrency(b.defaultCurrency.code);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  function buildBody(saveFlag: boolean) {
    return {
      name: name.trim(),
      reportType,
      startDate,
      endDate,
      accountId: accountId ? Number(accountId) : null,
      categoryId: categoryId ? Number(categoryId) : null,
      transactionType,
      reportingCurrency,
      includeCharts,
      includeDetails,
      includeSummary,
      preferredFormat,
      saveReport: saveFlag,
    };
  }

  async function handleGenerate(e: FormEvent) {
    e.preventDefault();
    if (endDate < startDate) {
      setError("End date cannot be earlier than start date.");
      return;
    }
    setGenerating(true);
    setError("");
    try {
      const res = await financeRequest<{
        savedReportId: number | null;
        name: string;
        snapshot: ReportSnapshot;
      }>("/reports/generate", {
        method: "POST",
        body: buildBody(saveReport),
      });
      if (saveReport && res.savedReportId) {
        navigate(`/finance/financial-reports/${res.savedReportId}`);
        return;
      }
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to generate report.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleDirectDownload(fmt: "PDF" | "Excel" | "CSV") {
    setError("");
    try {
      const ext = fmt === "Excel" ? "xlsx" : fmt.toLowerCase();
      await downloadFinanceFile(
        `/reports/export?format=${fmt}`,
        `financial_report.${ext}`,
        { method: "POST", body: buildBody(false) },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    }
  }

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>Generate Financial Report</h1>
          <p>Build custom financial statements across 15 report templates and export to PDF, Excel (.xlsx), or CSV.</p>
        </div>
        <Link to="/finance/financial-reports" className="dash-button dash-button-outline">
          <ArrowLeft size={16} /> Back to Reports
        </Link>
      </div>

      {error && <div className="at-alert-error" role="alert">{error}</div>}

      <form className="dash-panel fin-form-card" style={{ marginBottom: "24px" }} onSubmit={handleGenerate}>
        <div className="fin-form-grid">
          <div className="at-field">
            <label htmlFor="rp-name">Report Title (optional)</label>
            <input
              id="rp-name"
              type="text"
              maxLength={140}
              placeholder="e.g. Q4 Executive Cash Flow"
              value={name}
              onChange={e => setName(e.target.value)}
            />
          </div>
          <div className="at-field">
            <label htmlFor="rp-type">Report Type *</label>
            <select
              id="rp-type"
              value={reportType}
              onChange={e => setReportType(e.target.value)}
            >
              {REPORT_TYPE_OPTIONS.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rp-start">Start Date *</label>
            <input
              id="rp-start"
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="rp-end">End Date *</label>
            <input
              id="rp-end"
              type="date"
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              required
            />
          </div>
          <div className="at-field">
            <label htmlFor="rp-acc">Account Filter</label>
            <select
              id="rp-acc"
              value={accountId}
              onChange={e => setAccountId(e.target.value)}
            >
              <option value="">All Accounts</option>
              {(boot?.accounts ?? []).map(a => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rp-cat">Category Filter</label>
            <select
              id="rp-cat"
              value={categoryId}
              onChange={e => setCategoryId(e.target.value)}
            >
              <option value="">All Categories</option>
              {(boot?.categories ?? []).map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rp-tx-type">Transaction Direction</label>
            <select
              id="rp-tx-type"
              value={transactionType}
              onChange={e =>
                setTransactionType(e.target.value as "all" | "income" | "expense")
              }
            >
              <option value="all">Both Income & Expense</option>
              <option value="income">Income Only</option>
              <option value="expense">Expense Only</option>
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rp-curr">Reporting Currency</label>
            <select
              id="rp-curr"
              value={reportingCurrency}
              onChange={e => setReportingCurrency(e.target.value)}
            >
              {(boot?.currencies ?? []).map(c => (
                <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
              ))}
            </select>
          </div>
          <div className="at-field">
            <label htmlFor="rp-fmt">Preferred Export Format</label>
            <select
              id="rp-fmt"
              value={preferredFormat}
              onChange={e =>
                setPreferredFormat(e.target.value as "PDF" | "Excel" | "CSV")
              }
            >
              <option value="PDF">PDF Document (.pdf)</option>
              <option value="Excel">Excel Workbook (.xlsx)</option>
              <option value="CSV">CSV Spreadsheet (.csv)</option>
            </select>
          </div>
        </div>

        <div style={{ display: "flex", gap: "20px", flexWrap: "wrap", marginTop: "6px" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              checked={includeSummary}
              onChange={e => setIncludeSummary(e.target.checked)}
            />
            <span>Include Executive Summary</span>
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              checked={includeCharts}
              onChange={e => setIncludeCharts(e.target.checked)}
            />
            <span>Include Charts</span>
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              checked={includeDetails}
              onChange={e => setIncludeDetails(e.target.checked)}
            />
            <span>Include Detailed Rows</span>
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              checked={saveReport}
              onChange={e => setSaveReport(e.target.checked)}
            />
            <span>Save Historical Snapshot</span>
          </label>
        </div>

        <div className="fin-form-actions">
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => handleDirectDownload("PDF")}
          >
            <FileText size={16} /> Export PDF
          </button>
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => handleDirectDownload("Excel")}
          >
            <FileSpreadsheet size={16} /> Export Excel
          </button>
          <button
            type="button"
            className="dash-button dash-button-outline"
            onClick={() => handleDirectDownload("CSV")}
          >
            <Download size={16} /> Export CSV
          </button>
          <button type="submit" className="dash-button dash-button-primary" disabled={generating}>
            {generating
              ? "Generating..."
              : saveReport
                ? "Generate & Save Report"
                : "Preview Report"}
          </button>
        </div>
      </form>

      {preview && (
        <FinancialReportPreview title={preview.name} snapshot={preview.snapshot} />
      )}
    </section>
  );
}

