import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Archive,
  ArrowUpDown,
  Copy,
  Eye,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Swal from "sweetalert2";
import {
  financeRequest,
  formatMoney,
  type FinanceBootstrap,
  type FinanceTransactionItem,
  type TransactionListResponse,
  type TransactionSummaryCards,
} from "../lib/financeApi";
import "../pages/Finance-expense-management/Finance.css";

const CHART_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#8b5cf6"];

type Props = {
  fixedType?: "income" | "expense";
  pageTitle: string;
  pageSubtitle: string;
  createRoute: string;
  createLabel: string;
  detailRoutePrefix: string;
  renderSummary: (summary: TransactionSummaryCards) => ReactNode;
  showCharts?: boolean;
};

export default function FinanceTransactionsWorkspace({
  fixedType,
  pageTitle,
  pageSubtitle,
  createRoute,
  createLabel,
  detailRoutePrefix,
  renderSummary,
  showCharts = false,
}: Props) {
  const navigate = useNavigate();
  const location = useLocation();

  const [boot, setBoot] = useState<FinanceBootstrap | null>(null);
  const [data, setData] = useState<TransactionListResponse | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<string>(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [reloadKey, setReloadKey] = useState(0);

  // Filters & sorting
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>(fixedType ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [currencyFilter, setCurrencyFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortBy, setSortBy] = useState<"date" | "amount" | "id" | "title">("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  useEffect(() => {
    const ctrl = new AbortController();
    financeRequest<FinanceBootstrap>("/bootstrap", { signal: ctrl.signal })
      .then(setBoot)
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams();
    params.set("bucket", "active");
    params.set("page", String(page));
    params.set("pageSize", "20");
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir);
    if (fixedType) {
      params.set("type", fixedType);
      params.set("includeTransfers", "false");
    } else if (typeFilter) {
      params.set("type", typeFilter);
    }
    if (categoryId) params.set("categoryId", categoryId);
    if (accountId) params.set("accountId", accountId);
    if (statusFilter) params.set("status", statusFilter);
    if (currencyFilter) params.set("currencyCode", currencyFilter);
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
    if (search.trim()) params.set("search", search.trim());

    financeRequest<TransactionListResponse>(`/transactions?${params.toString()}`, {
      signal: ctrl.signal,
    })
      .then(res => {
        setData(res);
        setSelectedIds([]);
        setError("");
      })
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load transactions.");
        }
      });
    return () => ctrl.abort();
  }, [
    fixedType,
    typeFilter,
    categoryId,
    accountId,
    statusFilter,
    currencyFilter,
    startDate,
    endDate,
    search,
    sortBy,
    sortDir,
    page,
    reloadKey,
  ]);

  function toggleSort(col: "date" | "amount" | "id" | "title") {
    if (sortBy === col) {
      setSortDir(d => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("desc");
    }
    setPage(1);
  }

  function clearFilters() {
    setSearch("");
    if (!fixedType) setTypeFilter("");
    setCategoryId("");
    setAccountId("");
    setStatusFilter("");
    setCurrencyFilter("");
    setStartDate("");
    setEndDate("");
    setPage(1);
  }

  async function handleDuplicate(tx: FinanceTransactionItem) {
    try {
      const dup = await financeRequest<FinanceTransactionItem>(
        `/transactions/${tx.id}/duplicate`,
        { method: "POST" },
      );
      setNotice(`Duplicated as Transaction #${dup.id}.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to duplicate transaction.");
    }
  }

  async function handleArchive(tx: FinanceTransactionItem) {
    try {
      await financeRequest(`/transactions/${tx.id}/archive`, { method: "POST" });
      setNotice(`Transaction #${tx.id} archived to Achieved Transactions.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to archive transaction.");
    }
  }

  async function handleDelete(tx: FinanceTransactionItem) {
    const res = await Swal.fire({
      title: `Delete "${tx.title}"?`,
      text: "Moves to Deleted Transactions and reverses balance/budget impact.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete",
    });
    if (!res.isConfirmed) return;
    try {
      await financeRequest(`/transactions/${tx.id}`, { method: "DELETE" });
      setNotice(`Transaction "${tx.title}" moved to Deleted Transactions.`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete transaction.");
    }
  }

  async function handleBulk(action: "archive" | "delete") {
    if (selectedIds.length === 0) return;
    if (action === "delete") {
      const res = await Swal.fire({
        title: `Delete ${selectedIds.length} transaction(s)?`,
        icon: "warning",
        showCancelButton: true,
        confirmButtonText: "Move to Trash",
      });
      if (!res.isConfirmed) return;
    }
    try {
      const out = await financeRequest<{ processedCount: number }>("/transactions/bulk", {
        method: "POST",
        body: { ids: selectedIds, action },
      });
      setNotice(`Processed ${out.processedCount} transaction(s).`);
      setReloadKey(k => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk operation failed.");
    }
  }

  const categoriesForFilter = (boot?.categories ?? []).filter(c =>
    fixedType ? c.transactionType === fixedType : typeFilter ? c.transactionType === typeFilter : true,
  );
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="finance-section">
      <div className="at-heading">
        <div>
          <h1>{pageTitle}</h1>
          <p>{pageSubtitle}</p>
        </div>
        <Link to={createRoute} className="dash-button dash-button-primary">
          <Plus size={16} /> {createLabel}
        </Link>
      </div>

      {notice && (
        <div className="at-notice" role="status">
          <span>{notice}</span>
          <button type="button" className="dash-button dash-button-outline" onClick={() => setNotice("")}>
            Dismiss
          </button>
        </div>
      )}
      {error && <div className="at-alert-error" role="alert">{error}</div>}

      {data && renderSummary(data.summary)}

      {showCharts && data && (data.monthlySeries.length > 0 || data.categoryBreakdown.length > 0) && (
        <div className="fin-grid-2">
          <div className="dash-panel fin-chart-card">
            <h3>Monthly Trend ({data.summary.reportingCurrency})</h3>
            <div className="fin-chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="month" />
                  <YAxis />
                  <Tooltip />
                  <Bar
                    dataKey={fixedType === "income" ? "income" : "expense"}
                    fill={fixedType === "income" ? "#10b981" : "#fb7185"}
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="dash-panel fin-chart-card">
            <h3>Category Breakdown ({data.summary.reportingCurrency})</h3>
            <div className="fin-chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.categoryBreakdown}
                    dataKey="amount"
                    nameKey="category"
                    outerRadius={95}
                    label={({ name }) => String(name ?? "")}
                  >
                    {data.categoryBreakdown.map((entry, i) => (
                      <Cell key={entry.category} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      <div className="dash-panel at-filters">
        <div className="at-field at-search-field">
          <label htmlFor="ftx-search">Search</label>
          <input
            id="ftx-search"
            type="search"
            placeholder="Title, payee/source, reference, description..."
            value={search}
            onChange={e => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>

        {!fixedType && (
          <div className="at-field">
            <label htmlFor="ftx-type">Type</label>
            <select
              id="ftx-type"
              value={typeFilter}
              onChange={e => {
                setTypeFilter(e.target.value);
                setCategoryId("");
                setPage(1);
              }}
            >
              <option value="">All Types</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
            </select>
          </div>
        )}

        <div className="at-field">
          <label htmlFor="ftx-cat">Category</label>
          <select
            id="ftx-cat"
            value={categoryId}
            onChange={e => {
              setCategoryId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Categories</option>
            {categoriesForFilter.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="ftx-acc">Account</label>
          <select
            id="ftx-acc"
            value={accountId}
            onChange={e => {
              setAccountId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Accounts</option>
            {(boot?.accounts ?? []).map(a => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="ftx-status">Status</label>
          <select
            id="ftx-status"
            value={statusFilter}
            onChange={e => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            <option value="Completed">Completed</option>
            <option value="Pending">Pending</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="ftx-start">From Date</label>
          <input
            id="ftx-start"
            type="date"
            value={startDate}
            onChange={e => {
              setStartDate(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <div className="at-field">
          <label htmlFor="ftx-end">To Date</label>
          <input
            id="ftx-end"
            type="date"
            value={endDate}
            onChange={e => {
              setEndDate(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <button type="button" className="dash-button dash-button-outline" onClick={clearFilters}>
          Clear Filters
        </button>
      </div>

      {selectedIds.length > 0 && (
        <div className="fin-bulk-bar">
          <strong>{selectedIds.length} transaction(s) selected</strong>
          <div className="fin-header-actions">
            <button
              type="button"
              className="dash-button dash-button-outline"
              onClick={() => handleBulk("archive")}
            >
              <Archive size={15} /> Archive Completed
            </button>
            <button
              type="button"
              className="dash-button dash-button-outline at-danger-btn"
              onClick={() => handleBulk("delete")}
            >
              <Trash2 size={15} /> Delete Selected
            </button>
          </div>
        </div>
      )}

      <div className="dash-panel" style={{ overflowX: "auto" }}>
        {!data ? (
          <div className="at-load-state"><p>Loading transactions...</p></div>
        ) : data.items.length === 0 ? (
          <div className="at-load-state">
            <p>No active transactions match your current filters.</p>
          </div>
        ) : (
          <>
            <table className="at-table">
              <thead>
                <tr>
                  <th style={{ width: "38px" }}>
                    <input
                      type="checkbox"
                      aria-label="Select all visible transactions"
                      checked={
                        data.items.length > 0 &&
                        selectedIds.length === data.items.length
                      }
                      onChange={e =>
                        setSelectedIds(
                          e.target.checked ? data.items.map(i => i.id) : [],
                        )
                      }
                    />
                  </th>
                  <th>
                    <button
                      type="button"
                      className={`at-sort-btn ${sortBy === "id" ? "is-active" : ""}`}
                      onClick={() => toggleSort("id")}
                    >
                      ID <ArrowUpDown size={13} />
                    </button>
                  </th>
                  <th>
                    <button
                      type="button"
                      className={`at-sort-btn ${sortBy === "title" ? "is-active" : ""}`}
                      onClick={() => toggleSort("title")}
                    >
                      Title <ArrowUpDown size={13} />
                    </button>
                  </th>
                  {!fixedType && <th>Type</th>}
                  <th>Category</th>
                  <th>Account</th>
                  <th>
                    <button
                      type="button"
                      className={`at-sort-btn ${sortBy === "amount" ? "is-active" : ""}`}
                      onClick={() => toggleSort("amount")}
                    >
                      Amount <ArrowUpDown size={13} />
                    </button>
                  </th>
                  <th>
                    <button
                      type="button"
                      className={`at-sort-btn ${sortBy === "date" ? "is-active" : ""}`}
                      onClick={() => toggleSort("date")}
                    >
                      Date <ArrowUpDown size={13} />
                    </button>
                  </th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map(tx => (
                  <tr key={tx.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select transaction ${tx.id}`}
                        checked={selectedIds.includes(tx.id)}
                        onChange={e =>
                          setSelectedIds(prev =>
                            e.target.checked
                              ? [...prev, tx.id]
                              : prev.filter(x => x !== tx.id),
                          )
                        }
                      />
                    </td>
                    <td className="at-id-cell">{tx.id}</td>
                    <td className="at-title-cell">
                      <div className="at-title-wrap">
                        <Link
                          to={`${detailRoutePrefix}/${tx.id}`}
                          className="at-task-link"
                        >
                          {tx.title}
                        </Link>
                        {tx.attachment && (
                          <span title="Receipt attached">
                            <Paperclip size={13} />
                          </span>
                        )}
                        {tx.isTransfer && (
                          <span className="at-badge at-priority-low">Transfer</span>
                        )}
                      </div>
                      {tx.party && <p className="at-desc-snippet">{tx.party}</p>}
                    </td>
                    {!fixedType && (
                      <td>
                        <span
                          className={`at-badge ${
                            tx.isTransfer
                              ? "at-priority-low"
                              : tx.type === "income"
                                ? "at-status-completed"
                                : "at-priority-urgent"
                          }`}
                        >
                          {tx.isTransfer
                            ? tx.transferDirection === "in"
                              ? "Transfer In"
                              : "Transfer Out"
                            : tx.type === "income"
                              ? "Income"
                              : "Expense"}
                        </span>
                      </td>
                    )}
                    <td>
                      <div className="at-title-wrap">
                        <span
                          className="fin-color-swatch"
                          style={{ backgroundColor: tx.categoryColor }}
                        />
                        <span>{tx.category}</span>
                      </div>
                    </td>
                    <td>{tx.accountName}</td>
                    <td
                      className={
                        tx.type === "income"
                          ? "fin-amount-income"
                          : "fin-amount-expense"
                      }
                    >
                      {tx.type === "income" ? "+" : "-"}
                      {formatMoney(tx.amount, tx.currencySymbol)} {tx.currencyCode}
                    </td>
                    <td className="at-date-cell">{tx.date}</td>
                    <td>
                      <span
                        className={`at-badge ${
                          tx.status === "Completed"
                            ? "at-status-completed"
                            : tx.status === "Pending"
                              ? "at-status-on-hold"
                              : "at-status-cancelled"
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                    <td>
                      <div className="at-row-actions">
                        <button
                          type="button"
                          className="dash-button dash-button-outline at-icon-action"
                          title="View Details"
                          aria-label={`View ${tx.title}`}
                          onClick={() => navigate(`${detailRoutePrefix}/${tx.id}`)}
                        >
                          <Eye size={16} />
                        </button>
                        {!tx.isTransfer && (
                          <>
                            <button
                              type="button"
                              className="dash-button dash-button-outline at-icon-action"
                              title="Edit Transaction"
                              aria-label={`Edit ${tx.title}`}
                              onClick={() =>
                                navigate(`${detailRoutePrefix}/${tx.id}/edit`)
                              }
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              type="button"
                              className="dash-button dash-button-outline at-icon-action"
                              title="Duplicate Transaction"
                              aria-label={`Duplicate ${tx.title}`}
                              onClick={() => handleDuplicate(tx)}
                            >
                              <Copy size={16} />
                            </button>
                            {tx.status === "Completed" && (
                              <button
                                type="button"
                                className="dash-button dash-button-outline at-icon-action"
                                title="Archive Transaction"
                                aria-label={`Archive ${tx.title}`}
                                onClick={() => handleArchive(tx)}
                              >
                                <Archive size={16} />
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          className="dash-button dash-button-outline at-icon-action at-danger-btn"
                          title="Delete Transaction"
                          aria-label={`Delete ${tx.title}`}
                          onClick={() => handleDelete(tx)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {totalPages > 1 && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "14px 18px",
                }}
              >
                <span style={{ fontSize: "13.5px", color: "var(--text-secondary)" }}>
                  Page {data.page} of {totalPages} ({data.total} total)
                </span>
                <div className="at-page-buttons">
                  <button
                    type="button"
                    className="dash-button dash-button-outline"
                    disabled={page <= 1}
                    onClick={() => setPage(p => p - 1)}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="dash-button dash-button-outline"
                    disabled={page >= totalPages}
                    onClick={() => setPage(p => p + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

