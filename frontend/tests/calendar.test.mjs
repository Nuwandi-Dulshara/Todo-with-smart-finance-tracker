import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const navSource = await readFile(new URL("../src/navigation.ts", import.meta.url), "utf8");
const { outputText: navJs } = ts.transpileModule(navSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
});
const { navigation, findActiveSection } = await import(
  `data:text/javascript;base64,${Buffer.from(navJs).toString("base64")}`
);

const dashSource = await readFile(new URL("../src/lib/dashboardApi.ts", import.meta.url), "utf8");
const { outputText: dashJs } = ts.transpileModule(dashSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
});
const dashUrl = `data:text/javascript;base64,${Buffer.from(dashJs).toString("base64")}`;

const calSourceRaw = await readFile(new URL("../src/lib/calendarApi.ts", import.meta.url), "utf8");
const calSource = calSourceRaw.replace('"./dashboardApi"', JSON.stringify(dashUrl));
const { outputText: calJs } = ts.transpileModule(calSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
});
const {
  CALENDAR_EVENT_TYPES,
  REMINDER_FREQUENCIES,
  REMINDER_TYPES,
  SCHEDULE_SECTIONS,
  SNOOZE_OPTIONS,
  buildMonthGrid,
  buildWeekDays,
  computeOverlapLanes,
  formatTimeDisplay,
} = await import(
  `data:text/javascript;base64,${Buffer.from(calJs).toString("base64")}`
);

test("Calendar constants match specification requirements", () => {
  assert.equal(CALENDAR_EVENT_TYPES.length, 9);
  assert.equal(SCHEDULE_SECTIONS.length, 6);
  assert.equal(REMINDER_TYPES.length, 7);
  assert.equal(REMINDER_FREQUENCIES.length, 6);
  assert.equal(SNOOZE_OPTIONS.length, 6);
});

test("buildMonthGrid and buildWeekDays generate complete aligned grids", () => {
  const monthCells = buildMonthGrid("2026-11-15", "2026-11-15");
  assert.equal(monthCells.length, 42);
  assert.equal(monthCells.filter((c) => c.isToday).length, 1);
  assert.equal(monthCells.filter((c) => c.inMonth).length, 30);

  const weekDays = buildWeekDays("2026-11-18", "2026-11-18");
  assert.equal(weekDays.length, 7);
  assert.equal(weekDays[0].shortDay, "Sun");
  assert.equal(weekDays[6].shortDay, "Sat");
  assert.equal(weekDays.filter((d) => d.isToday).length, 1);
});

test("computeOverlapLanes separates colliding events and resets lanes across clusters", () => {
  const makeEvent = (uid, startTime, endTime) => ({
    uid,
    id: 1,
    sourceType: "event",
    title: uid,
    eventType: "Personal Events",
    description: "",
    category: "",
    projectId: null,
    projectName: "",
    startDate: "2026-11-30",
    endDate: "2026-11-30",
    startTime,
    endTime,
    allDay: false,
    color: "#8b5cf6",
    priority: "Medium",
    status: "Scheduled",
    isCompleted: false,
    isOverdue: false,
    section: "Today",
    amount: null,
    currencySymbol: "$",
    canDrag: true,
    canReschedule: true,
    canComplete: true,
    canEdit: true,
    canDelete: true,
    viewRoute: "/calendar/calendar/events/1",
    editRoute: "/calendar/calendar/events/1/edit",
  });

  const positioned = computeOverlapLanes([
    makeEvent("A", "09:00", "10:30"),
    makeEvent("B", "09:30", "11:00"),
    makeEvent("C", "14:00", "15:00"),
  ]);

  const evA = positioned.find((x) => x.uid === "A");
  const evB = positioned.find((x) => x.uid === "B");
  const evC = positioned.find((x) => x.uid === "C");

  assert.equal(evA.totalLanes, 2);
  assert.equal(evB.totalLanes, 2);
  assert.notEqual(evA.lane, evB.lane);
  assert.equal(evC.totalLanes, 1);
  assert.equal(evC.lane, 0);
  assert.equal(formatTimeDisplay("14:30"), "2:30 PM");
  assert.equal(formatTimeDisplay(""), "All Day");
});

test("All Calendar & Scheduling pages exist, export default, and use icon-only table actions", async () => {
  const calSection = navigation.find((s) => s.id === "calendar");
  assert.ok(calSection);
  assert.equal(calSection.children.length, 3);

  const requiredFiles = [
    "../src/pages/Calendar-scheduling/calendar/Calendar.tsx",
    "../src/pages/Calendar-scheduling/calendar/CreateEvent.tsx",
    "../src/pages/Calendar-scheduling/calendar/UpdateEvent.tsx",
    "../src/pages/Calendar-scheduling/calendar/ViewEvent.tsx",
    "../src/pages/Calendar-scheduling/today-upcoming/TodayUpcoming.tsx",
    "../src/pages/Calendar-scheduling/today-and-upcoming/TodayAndUpcoming.tsx",
    "../src/pages/Calendar-scheduling/reminders-schedules/RemindersSchedules.tsx",
    "../src/pages/Calendar-scheduling/reminders-schedules/CreateReminder.tsx",
    "../src/pages/Calendar-scheduling/reminders-schedules/UpdateReminder.tsx",
    "../src/pages/Calendar-scheduling/reminders-schedules/ViewReminder.tsx",
    "../src/pages/Calendar-scheduling/reminders-and-schedules/RemindersAndSchedules.tsx",
  ];

  for (const rel of requiredFiles) {
    const fileUrl = new URL(rel, import.meta.url);
    await access(fileUrl);
    const content = await readFile(fileUrl, "utf8");
    assert.ok(
      content.includes("export default") || content.includes("export { default }"),
      `${rel} must have a default export`,
    );
    if (content.includes("at-table")) {
      assert.ok(
        content.includes("at-icon-action"),
        `${rel} table must use icon-only at-icon-action buttons`,
      );
    }
  }

  assert.equal(findActiveSection("/calendar/calendar"), "calendar");
  assert.equal(findActiveSection("/calendar/calendar/events/create"), "calendar");
  assert.equal(findActiveSection("/calendar/calendar/events/9"), "calendar");
  assert.equal(findActiveSection("/calendar/today-and-upcoming"), "calendar");
  assert.equal(findActiveSection("/calendar/today-upcoming"), "calendar");
  assert.equal(findActiveSection("/calendar/reminders-and-schedules"), "calendar");
  assert.equal(findActiveSection("/calendar/reminders-schedules"), "calendar");
  assert.equal(findActiveSection("/calendar/reminders-schedules/4/edit"), "calendar");
});
