import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import "../Finance.css";

type Props = {
  data?: Array<{
    budget: string;
    category: string;
    budgeted: number;
    actual: number;
    usagePercent: number;
    status: string;
  }>;
  currency?: string;
};

export default function BudgetComparisonChart({ data = [], currency = "USD" }: Props) {
  return (
    <div className="dash-panel fin-chart-card">
      <h3>Budget vs Actual Spending ({currency})</h3>
      {data.length === 0 ? (
        <p style={{ color: "var(--text-secondary)" }}>No active budgets to compare.</p>
      ) : (
        <div className="fin-chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis dataKey="budget" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar dataKey="budgeted" name="Budget Limit" fill="#6366f1" radius={[6, 6, 0, 0]} />
              <Bar dataKey="actual" name="Actual Spent" fill="#f59e0b" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

