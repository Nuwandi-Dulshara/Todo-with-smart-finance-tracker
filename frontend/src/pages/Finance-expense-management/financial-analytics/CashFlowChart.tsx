import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import "../Finance.css";

type Props = {
  data?: Array<{
    date: string;
    income: number;
    expense: number;
    netCashFlow: number;
    cumulativeCashFlow: number;
  }>;
  currency?: string;
};

export default function CashFlowChart({ data = [], currency = "USD" }: Props) {
  return (
    <div className="dash-panel fin-chart-card">
      <h3>Cumulative Cash Flow Trend ({currency})</h3>
      {data.length === 0 ? (
        <p style={{ color: "var(--text-secondary)" }}>No cash flow trend data available.</p>
      ) : (
        <div className="fin-chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis dataKey="date" />
              <YAxis />
              <Tooltip />
              <Area
                type="monotone"
                dataKey="cumulativeCashFlow"
                name="Cumulative Net"
                stroke="#6366f1"
                fill="rgba(99, 102, 241, 0.22)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

