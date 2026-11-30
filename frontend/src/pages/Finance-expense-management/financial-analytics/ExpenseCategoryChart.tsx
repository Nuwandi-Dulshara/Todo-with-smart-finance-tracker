import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import "../Finance.css";

const COLORS = ["#fb7185", "#f59e0b", "#6366f1", "#10b981", "#06b6d4", "#ec4899", "#8b5cf6"];

type Props = {
  title?: string;
  data?: Array<{ category: string; amount: number; sharePercent: number }>;
};

export default function ExpenseCategoryChart({
  title = "Expense Breakdown by Category",
  data = [],
}: Props) {
  return (
    <div className="dash-panel fin-chart-card">
      <h3>{title}</h3>
      {data.length === 0 ? (
        <p style={{ color: "var(--text-secondary)" }}>No category totals in selected period.</p>
      ) : (
        <div className="fin-chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                dataKey="amount"
                nameKey="category"
                outerRadius={95}
                label={({ name }) => String(name ?? "")}
              >
                {data.map((entry, idx) => (
                  <Cell key={entry.category} fill={COLORS[idx % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

