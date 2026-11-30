import "../Finance.css";

const DAYS = [
  { id: 0, label: "Mon" },
  { id: 1, label: "Tue" },
  { id: 2, label: "Wed" },
  { id: 3, label: "Thu" },
  { id: 4, label: "Fri" },
  { id: 5, label: "Sat" },
  { id: 6, label: "Sun" },
];

type Props = {
  frequency?: string;
  setFrequency?: (v: string) => void;
  repeatInterval?: string;
  setRepeatInterval?: (v: string) => void;
  repeatUnit?: string;
  setRepeatUnit?: (v: string) => void;
  daysOfWeek?: number[];
  setDaysOfWeek?: (v: number[]) => void;
  dayOfMonth?: string;
  setDayOfMonth?: (v: string) => void;
  endType?: "never" | "on_date" | "after_count";
  setEndType?: (v: "never" | "on_date" | "after_count") => void;
  endDate?: string;
  setEndDate?: (v: string) => void;
  maxOccurrences?: string;
  setMaxOccurrences?: (v: string) => void;
  autoComplete?: boolean;
  setAutoComplete?: (v: boolean) => void;
};

export default function TransactionRecurrenceSettings({
  frequency = "Monthly",
  setFrequency,
  repeatInterval = "1",
  setRepeatInterval,
  repeatUnit = "months",
  setRepeatUnit,
  daysOfWeek = [],
  setDaysOfWeek,
  dayOfMonth = "",
  setDayOfMonth,
  endType = "never",
  setEndType,
  endDate = "",
  setEndDate,
  maxOccurrences = "",
  setMaxOccurrences,
  autoComplete = false,
  setAutoComplete,
}: Props) {
  function toggleDay(dayId: number) {
    if (!setDaysOfWeek) return;
    if (daysOfWeek.includes(dayId)) {
      setDaysOfWeek(daysOfWeek.filter(d => d !== dayId));
    } else {
      setDaysOfWeek([...daysOfWeek, dayId].sort((a, b) => a - b));
    }
  }

  return (
    <div style={{ marginTop: "14px" }}>
      <h3 style={{ margin: "0 0 12px", fontSize: "15.5px" }}>Recurrence Schedule</h3>
      <div className="fin-form-grid">
        <div className="at-field">
          <label htmlFor="rec-freq">Frequency *</label>
          <select
            id="rec-freq"
            value={frequency}
            onChange={e => setFrequency?.(e.target.value)}
          >
            {["Daily", "Weekly", "Monthly", "Quarterly", "Yearly", "Custom"].map(f => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="rec-int">Repeat Interval *</label>
          <input
            id="rec-int"
            type="number"
            min="1"
            max="365"
            value={repeatInterval}
            onChange={e => setRepeatInterval?.(e.target.value)}
          />
        </div>

        {frequency === "Custom" && (
          <div className="at-field">
            <label htmlFor="rec-unit">Repeat Unit *</label>
            <select
              id="rec-unit"
              value={repeatUnit}
              onChange={e => setRepeatUnit?.(e.target.value)}
            >
              <option value="days">Days</option>
              <option value="weeks">Weeks</option>
              <option value="months">Months</option>
              <option value="years">Years</option>
            </select>
          </div>
        )}

        {(frequency === "Monthly" || frequency === "Quarterly") && (
          <div className="at-field">
            <label htmlFor="rec-dom">Day of Month (1–31, clamps to month-end)</label>
            <input
              id="rec-dom"
              type="number"
              min="1"
              max="31"
              placeholder="e.g. 1 or 31"
              value={dayOfMonth}
              onChange={e => setDayOfMonth?.(e.target.value)}
            />
          </div>
        )}

        <div className="at-field">
          <label htmlFor="rec-end-type">End Condition</label>
          <select
            id="rec-end-type"
            value={endType}
            onChange={e =>
              setEndType?.(e.target.value as "never" | "on_date" | "after_count")
            }
          >
            <option value="never">Never (Ongoing)</option>
            <option value="on_date">End on Specific Date</option>
            <option value="after_count">End After Occurrences</option>
          </select>
        </div>

        {endType === "on_date" && (
          <div className="at-field">
            <label htmlFor="rec-end-date">End Date *</label>
            <input
              id="rec-end-date"
              type="date"
              value={endDate}
              onChange={e => setEndDate?.(e.target.value)}
              required
            />
          </div>
        )}

        {endType === "after_count" && (
          <div className="at-field">
            <label htmlFor="rec-max">Max Occurrences *</label>
            <input
              id="rec-max"
              type="number"
              min="1"
              max="1000"
              value={maxOccurrences}
              onChange={e => setMaxOccurrences?.(e.target.value)}
              required
            />
          </div>
        )}
      </div>

      {frequency === "Weekly" && (
        <div className="at-field" style={{ marginBottom: "16px" }}>
          <label>Days of Week</label>
          <div className="fin-day-pills">
            {DAYS.map(d => (
              <button
                key={d.id}
                type="button"
                className={`fin-day-pill ${daysOfWeek.includes(d.id) ? "is-selected" : ""}`}
                onClick={() => toggleDay(d.id)}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", cursor: "pointer" }}>
        <input
          type="checkbox"
          checked={autoComplete}
          onChange={e => setAutoComplete?.(e.target.checked)}
        />
        <span>
          Auto-complete generated transactions (defaults to Pending when unchecked so balances only update upon confirmation)
        </span>
      </label>
    </div>
  );
}

