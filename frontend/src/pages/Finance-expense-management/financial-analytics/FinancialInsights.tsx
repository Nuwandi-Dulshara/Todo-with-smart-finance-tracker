import "../Finance.css";

type Props = {
  items?: Array<{ key: string; title: string; value: string; severity: string }>;
};

export default function FinancialInsights({ items = [] }: Props) {
  return (
    <div className="dash-panel" style={{ padding: "20px" }}>
      <h3 style={{ margin: "0 0 14px", fontSize: "16px" }}>
        Intelligent Financial Insights
      </h3>
      <div className="fin-insight-list">
        {items.map(ins => (
          <div
            key={ins.key}
            className={`fin-insight-item is-${ins.severity}`}
          >
            <div style={{ fontSize: "12.5px", color: "var(--text-muted)", fontWeight: 600 }}>
              {ins.title}
            </div>
            <div style={{ marginTop: "4px", fontWeight: 700, fontSize: "14.5px" }}>
              {ins.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

