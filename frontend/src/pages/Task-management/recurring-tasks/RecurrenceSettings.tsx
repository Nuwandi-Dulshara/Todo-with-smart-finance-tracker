import { useEffect, useState } from "react";
import { CalendarRange } from "lucide-react";
import { formatDisplayDate } from "../all-tasks/taskApi";
import { isValidIsoDate } from "../all-tasks/taskValidation";
import {
  RECURRENCE_TYPES,
  recurringApi,
  WEEKDAY_LABELS,
  type EndType,
  type RecurrenceType,
  type RecurringFormValues,
  type RepeatUnit,
} from "./recurringApi";

type RecurrenceSettingsProps = {
  values: RecurringFormValues;
  disabled?: boolean;
  error?: string;
  onChange: (updater: (prev: RecurringFormValues) => RecurringFormValues) => void;
};

export default function RecurrenceSettings({
  values,
  disabled = false,
  error,
  onChange,
}: RecurrenceSettingsProps) {
  const [previewDates, setPreviewDates] = useState<string[]>([]);

  const effectiveUnit: RepeatUnit =
    values.recurrenceType === "Daily"
      ? "days"
      : values.recurrenceType === "Weekly"
        ? "weeks"
        : values.recurrenceType === "Monthly"
          ? "months"
          : values.recurrenceType === "Yearly"
            ? "years"
            : values.repeatUnit;

  const showWeekdays = effectiveUnit === "weeks";
  const showDayOfMonth = effectiveUnit === "months";

  useEffect(() => {
    if (!isValidIsoDate(values.startDate)) return;
    if (values.endType === "on_date" && !isValidIsoDate(values.endDate)) return;
    if (
      values.endType === "after_count" &&
      (!values.maxOccurrences || Number(values.maxOccurrences) < 1)
    ) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      recurringApi
        .preview(
          {
            startDate: values.startDate,
            recurrenceType: values.recurrenceType,
            repeatInterval: Math.max(1, Number(values.repeatInterval) || 1),
            repeatUnit: effectiveUnit,
            daysOfWeek: showWeekdays ? values.daysOfWeek : [],
            dayOfMonth: showDayOfMonth ? Number(values.dayOfMonth) || 1 : null,
            endType: values.endType,
            endDate: values.endType === "on_date" ? values.endDate : null,
            maxOccurrences:
              values.endType === "after_count"
                ? Number(values.maxOccurrences) || 1
                : null,
          },
          controller.signal
        )
        .then((res) => {
          if (!controller.signal.aborted) setPreviewDates(res.occurrences);
        })
        .catch(() => {
          if (!controller.signal.aborted) setPreviewDates([]);
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    effectiveUnit,
    showDayOfMonth,
    showWeekdays,
    values.dayOfMonth,
    values.daysOfWeek,
    values.endDate,
    values.endType,
    values.maxOccurrences,
    values.recurrenceType,
    values.repeatInterval,
  values.startDate,
  ]);

  function toggleWeekday(day: number) {
    onChange((prev) => {
      const exists = prev.daysOfWeek.includes(day);
      const next = exists
        ? prev.daysOfWeek.filter((d) => d !== day)
        : [...prev.daysOfWeek, day].sort((a, b) => a - b);
      return { ...prev, daysOfWeek: next };
    });
  }

  return (
    <div className="at-sub-section rec-settings">
      <div className="at-sub-header">
        <h2>Recurrence Schedule</h2>
      </div>

      {error && (
        <p className="at-error" role="alert">
          {error}
        </p>
      )}

      <div className="at-form-grid">
        <div className="at-field">
          <label htmlFor="rec-type">Recurrence Type</label>
          <select
            id="rec-type"
            disabled={disabled}
            value={values.recurrenceType}
            onChange={(e) => {
              const t = e.target.value as RecurrenceType;
              const unit: RepeatUnit =
                t === "Daily"
                  ? "days"
                  : t === "Weekly"
                    ? "weeks"
                    : t === "Monthly"
                      ? "months"
                      : t === "Yearly"
                        ? "years"
                        : values.repeatUnit;
              onChange((prev) => ({
                ...prev,
                recurrenceType: t,
                repeatUnit: unit,
              }));
            }}
          >
            {RECURRENCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="at-field">
          <label htmlFor="rec-interval">Repeat Every</label>
          <div className="rec-interval-row">
            <input
              id="rec-interval"
              type="number"
              min={1}
              max={365}
              disabled={disabled}
              value={values.repeatInterval}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  repeatInterval: Math.max(1, Number(e.target.value) || 1),
                }))
              }
            />
            {values.recurrenceType === "Custom" ? (
              <select
                aria-label="Repeat unit"
                disabled={disabled}
                value={values.repeatUnit}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    repeatUnit: e.target.value as RepeatUnit,
                  }))
                }
              >
                <option value="days">days</option>
                <option value="weeks">weeks</option>
                <option value="months">months</option>
                <option value="years">years</option>
              </select>
            ) : (
              <span className="rec-unit-pill">{effectiveUnit}</span>
            )}
          </div>
        </div>

        <div className="at-field">
          <label htmlFor="rec-end-type">End Recurrence</label>
          <select
            id="rec-end-type"
            disabled={disabled}
            value={values.endType}
            onChange={(e) =>
              onChange((prev) => ({
                ...prev,
                endType: e.target.value as EndType,
              }))
            }
          >
            <option value="never">Never</option>
            <option value="on_date">On a specific date</option>
            <option value="after_count">After a number of occurrences</option>
          </select>
        </div>

        {showWeekdays && (
          <div className="at-field at-field-full">
            <label>Repeat On (Days of the Week)</label>
            <div className="rec-weekday-row" role="group" aria-label="Days of the week">
              {WEEKDAY_LABELS.map((day) => {
                const active = values.daysOfWeek.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    className={`rec-day-chip ${active ? "is-selected" : ""}`}
                    onClick={() => toggleWeekday(day.value)}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {showDayOfMonth && (
          <div className="at-field">
            <label htmlFor="rec-dom">Repeat On Day of Month</label>
            <select
              id="rec-dom"
              disabled={disabled}
              value={values.dayOfMonth}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, dayOfMonth: e.target.value }))
              }
            >
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={String(d)}>
                  Day {d}
                </option>
              ))}
            </select>
            <small className="at-muted">
              Short months automatically adjust to the last valid day.
            </small>
          </div>
        )}

        {values.endType === "on_date" && (
          <div className="at-field">
            <label htmlFor="rec-end-date">
              End Date <span aria-hidden="true">*</span>
            </label>
            <input
              id="rec-end-date"
              type="date"
              min={values.startDate || undefined}
              disabled={disabled}
              value={values.endDate}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, endDate: e.target.value }))
              }
            />
          </div>
        )}

        {values.endType === "after_count" && (
          <div className="at-field">
            <label htmlFor="rec-max-occ">
              Number of Occurrences <span aria-hidden="true">*</span>
            </label>
            <input
              id="rec-max-occ"
              type="number"
              min={1}
              max={10000}
              disabled={disabled}
              value={values.maxOccurrences}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, maxOccurrences: e.target.value }))
              }
            />
          </div>
        )}
      </div>

      <div className="rec-preview-box">
        <div className="rec-preview-title">
          <CalendarRange size={16} />
          <strong>Schedule Preview</strong>
          {previewDates[0] && (
            <span className="at-muted">
              Next occurrence: {formatDisplayDate(previewDates[0])}
            </span>
          )}
        </div>
        {previewDates.length > 0 ? (
          <div className="rec-preview-chips">
            {previewDates.map((d, idx) => (
              <span key={d} className="at-badge at-status-in-progress">
                #{idx + 1} · {formatDisplayDate(d)}
              </span>
            ))}
          </div>
        ) : (
          <p className="at-muted">
            Select valid schedule dates to preview upcoming occurrences.
          </p>
        )}
      </div>
    </div>
  );
}

