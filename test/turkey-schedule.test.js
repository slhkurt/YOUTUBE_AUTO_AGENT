import test from "node:test";
import assert from "node:assert/strict";
import { buildTurkeySchedule } from "../lib/turkey-schedule.js";

test("long-form schedule is 19:00 in Istanbul", () => {
  const schedule = buildTurkeySchedule("2026-12-09", new Date("2026-12-08T18:00:00.000Z"));
  assert.equal(schedule.timeZone, "Europe/Istanbul");
  assert.equal(schedule.long, "2026-12-09T16:00:00.000Z");
});

test("four Shorts are spaced at 12:00, 15:00, 18:00 and 21:00 Istanbul time", () => {
  const schedule = buildTurkeySchedule("2026-12-09", new Date("2026-12-08T18:00:00.000Z"));
  assert.deepEqual(schedule.shorts, [
    "2026-12-09T09:00:00.000Z",
    "2026-12-09T12:00:00.000Z",
    "2026-12-09T15:00:00.000Z",
    "2026-12-09T18:00:00.000Z"
  ]);
});

test("missed slots move forward and remain in chronological order", () => {
  const schedule = buildTurkeySchedule("2026-12-09", new Date("2026-12-09T14:30:00.000Z"));
  assert.deepEqual(schedule.shorts, [
    "2026-12-10T09:00:00.000Z",
    "2026-12-10T12:00:00.000Z",
    "2026-12-10T15:00:00.000Z",
    "2026-12-10T18:00:00.000Z"
  ]);
  assert.ok(Date.parse(schedule.long) > Date.parse("2026-12-09T14:30:00.000Z"));
});

test("missed 19:00 long-form slot moves to the next day at 19:00, never to 23:00", () => {
  const schedule = buildTurkeySchedule("2026-12-09", new Date("2026-12-09T18:30:00.000Z"));
  assert.equal(schedule.long, "2026-12-10T16:00:00.000Z");
});

test("late Shorts cycle moves to the next available day", () => {
  const schedule = buildTurkeySchedule("2026-12-09", new Date("2026-12-09T18:30:00.000Z"));
  assert.deepEqual(schedule.shorts, [
    "2026-12-10T09:00:00.000Z",
    "2026-12-10T12:00:00.000Z",
    "2026-12-10T15:00:00.000Z",
    "2026-12-10T18:00:00.000Z"
  ]);
});
