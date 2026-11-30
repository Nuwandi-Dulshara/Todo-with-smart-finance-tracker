export type CategoryValues = { name: string; description: string };
export type CategoryErrors = Partial<Record<keyof CategoryValues, string>>;

const MAX_RECORD_ID = 2_147_483_647;

/** Route IDs are positive integers; anything else is treated as not found. */
export function parseRecordId(value: string): number | null {
  if (!/^[1-9]\d{0,9}$/.test(value)) return null;
  const id = Number(value);
  return id <= MAX_RECORD_ID ? id : null;
}

export function validateCategory(values: CategoryValues): CategoryErrors {
  const errors: CategoryErrors = {};
  if (!values.name.trim()) errors.name = "Category name is required.";
  else if (Array.from(values.name.trim()).length > 60) errors.name = "Use 60 characters or fewer.";
  if (Array.from(values.description.trim()).length > 2000) errors.description = "Use 2,000 characters or fewer.";
  return errors;
}

export function validateCategoryDates(from: string, to: string): string {
  for (const value of [from, to]) {
    if (!value) continue;
    const date = new Date(`${value}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      return "Enter a valid created date.";
    }
  }
  return from && to && from > to ? "The start date must be on or before the end date." : "";
}
