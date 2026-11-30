import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";
const source = await readFile(new URL("../src/navigation.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { navigation, findActiveSection } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
test("all specified sections and pages have unique routes and real modules", async () => {
  assert.equal(navigation.length, 12);
  const pages = navigation.flatMap(s => s.children ?? [s]);
  assert.equal(pages.length, 50);
  assert.equal(new Set(pages.map(p => p.route)).size, 50);
  for (const page of pages) await access(new URL(`../src/pages/${page.module}.tsx`, import.meta.url));
});
test("duplicate page names resolve to their own parent, including refresh URLs", () => {
  assert.equal(findActiveSection("/task-management/today-and-upcoming"), "tasks");
  assert.equal(findActiveSection("/calendar/today-and-upcoming/"), "calendar");
  assert.equal(findActiveSection("/finance/financial-reports"), "finance");
  assert.equal(findActiveSection("/reports/financial-reports"), "reports");
  assert.equal(findActiveSection("/dashboard"), null);
  assert.equal(findActiveSection("/unknown"), null);
});

test("category create and edit routes retain their sidebar section", () => {
  assert.equal(findActiveSection("/task-management/task-categories/create"), "tasks");
  assert.equal(findActiveSection("/task-management/task-categories/abc/edit"), "tasks");
  assert.equal(findActiveSection("/task-management/task-categories-other"), null);
  assert.equal(findActiveSection("/task-management/all-tasks/create"), "tasks");
  assert.equal(findActiveSection("/task-management/all-tasks/1"), "tasks");
  assert.equal(findActiveSection("/task-management/all-tasks/1/edit"), "tasks");
});
