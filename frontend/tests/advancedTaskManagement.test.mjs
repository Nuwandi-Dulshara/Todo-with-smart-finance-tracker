import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const navSource = await readFile(
  new URL("../src/navigation.ts", import.meta.url),
  "utf8"
);
const { findActiveSection } = await import(
  `data:text/javascript;base64,${Buffer.from(
    ts.transpileModule(navSource, {
      compilerOptions: { module: ts.ModuleKind.ESNext },
    }).outputText
  ).toString("base64")}`
);

test("all Task Management sub-routes resolve to the tasks sidebar section", () => {
  const routes = [
    "/task-management/kanban-board",
    "/task-management/today-and-upcoming",
    "/task-management/today-upcoming",
    "/task-management/recurring-tasks",
    "/task-management/recurring-tasks/create",
    "/task-management/recurring-tasks/3",
    "/task-management/recurring-tasks/3/edit",
    "/task-management/time-tracking",
    "/task-management/time-tracking/create",
    "/task-management/time-tracking/5",
    "/task-management/time-tracking/5/edit",
    "/task-management/archived-tasks",
    "/task-management/archived-tasks/2",
    "/task-management/achieved-tasks",
    "/task-management/achieved-tasks/2",
    "/task-management/deleted-tasks",
    "/task-management/deleted-tasks/4",
    "/task-management/task-history",
    "/task-management/task-history/9",
  ];
  for (const route of routes) {
    assert.equal(findActiveSection(route), "tasks", `Failed route: ${route}`);
  }
});

