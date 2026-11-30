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
  data?: Array<{ period: string; income: number; expense: number; net: number }>;
  currency?: string;
};

export default function IncomeExpenseChart({ data = [], currency = "USD" }: Props) {
  return (
    <div className="dash-panel fin-chart-card">
      <h3>Income vs Expense ({currency})</h3>
      {data.length === 0 ? (
        <p style={{ color: "var(--text-secondary)" }}>No transactions in selected period.</p>
      ) : (
        <div className="fin-chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis dataKey="period" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar dataKey="income" name="Income" fill="#10b981" radius={[6, 6, 0, 0]} />
              <Bar dataKey="expense" name="Expenses" fill="#fb7185" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

