import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";
const source = await readFile(new URL("../src/pages/Task-management/task-categories/categoryValidation.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { parseRecordId, validateCategory, validateCategoryDates } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
test("category form rejects blank names and excessive lengths without discarding inputs", () => {
  assert.ok(validateCategory({ name: "   ", description: "" }).name);
  assert.ok(validateCategory({ name: "a".repeat(61), description: "" }).name);
  assert.ok(validateCategory({ name: "Work", description: "x".repeat(2001) }).description);
  assert.deepEqual(validateCategory({ name: " Work ", description: "" }), {});
  assert.deepEqual(validateCategory({ name: "\u{1F4C1}".repeat(60), description: "Details" }), {});
});
test("date filters allow inclusive boundaries and reject inverted or malformed dates", () => {
  assert.equal(validateCategoryDates("2026-01-01", "2026-01-01"), "");
  assert.equal(validateCategoryDates("", "2026-12-31"), "");
  assert.ok(validateCategoryDates("2026-02-01", "2026-01-01"));
  assert.ok(validateCategoryDates("2026-02-30", ""));
  assert.ok(validateCategoryDates("bad", ""));
});

test("category routes accept only positive integer record IDs", () => {
  assert.equal(parseRecordId("1"), 1);
  assert.equal(parseRecordId("2147483647"), 2147483647);
  for (const value of ["0", "-1", "01", "1.5", "abc", "2147483648", "09ae283c-800b-442a-ac21-258d5652a72e", ""]) assert.equal(parseRecordId(value), null);
});
