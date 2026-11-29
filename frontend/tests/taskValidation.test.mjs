import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../src/pages/Task-management/all-tasks/taskValidation.ts", import.meta.url),
  "utf8"
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext },
});
const {
  isTaskOverdue,
  parseRecordId,
  subtaskProgress,
  validateDateRange,
  validateTaskForm,
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

const validForm = {
  title: "Prepare Q4 Roadmap",
  description: "Outline milestones",
  categoryId: "1",
  priority: "High",
  status: "To Do",
  startDate: "2026-11-20",
  dueDate: "2026-11-25",
  dueTime: "14:30",
  subtasks: [{ key: "s1", title: "Draft slides", completed: false }],
  notes: [{ key: "n1", content: "Include budget targets" }],
};

test("task form accepts valid input and rejects missing or out-of-order dates", () => {
  assert.deepEqual(validateTaskForm(validForm), {});
  assert.ok(validateTaskForm({ ...validForm, title: "   " }).title);
  assert.ok(validateTaskForm({ ...validForm, categoryId: "" }).categoryId);
  assert.ok(
    validateTaskForm({
      ...validForm,
      startDate: "2026-11-26",
      dueDate: "2026-11-25",
    }).dueDate
  );
  assert.ok(
    validateTaskForm({
      ...validForm,
      subtasks: [{ key: "s1", title: "  ", completed: false }],
    }).subtasks
  );
  assert.ok(
    validateTaskForm({
      ...validForm,
      notes: [{ key: "n1", content: "  " }],
    }).notes
  );
});

test("overdue detection respects completion status, date, and optional due time", () => {
  const now = new Date("2026-11-30T10:30:00");
  assert.equal(
    isTaskOverdue({ dueDate: "2026-11-29", dueTime: "", status: "To Do" }, now),
    true
  );
  assert.equal(
    isTaskOverdue(
      { dueDate: "2026-11-29", dueTime: "", status: "Completed" },
      now
    ),
    false
  );
  assert.equal(
    isTaskOverdue(
      { dueDate: "2026-11-29", dueTime: "", status: "Cancelled" },
      now
    ),
    false
  );
  assert.equal(
    isTaskOverdue(
      { dueDate: "2026-11-30", dueTime: "09:00", status: "In Progress" },
      now
    ),
    true
  );
  assert.equal(
    isTaskOverdue(
      { dueDate: "2026-11-30", dueTime: "16:00", status: "In Progress" },
      now
    ),
    false
  );
});

test("subtask progress and date range validation compute expected results", () => {
  assert.deepEqual(subtaskProgress([]), { completed: 0, total: 0, percent: 0 });
  assert.deepEqual(
    subtaskProgress([{ completed: true }, { completed: false }, { completed: true }]),
    { completed: 2, total: 3, percent: 67 }
  );
  assert.equal(validateDateRange("2026-11-01", "2026-11-30"), "");
  assert.ok(validateDateRange("2026-11-30", "2026-11-01"));
  assert.equal(parseRecordId("42"), 42);
  assert.equal(parseRecordId("0"), null);
});

