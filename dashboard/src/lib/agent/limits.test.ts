import { beforeEach, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
const { admit, LIMITS, resetLimits } = await import("./limits");

beforeEach(() => resetLimits());

test("a visitor gets a fixed number of questions an hour", () => {
  const t0 = Date.UTC(2026, 11, 26, 12);
  for (let i = 0; i < LIMITS.perVisitorPerHour; i++) expect(admit("a", t0 + i)).toBeNull();
  expect(admit("a", t0 + 100)).toMatch(/last hour/);
  expect(admit("b", t0 + 100)).toBeNull(); // someone else is unaffected
  expect(admit("a", t0 + 3_600_001)).toBeNull(); // an hour later the oldest has expired
});

test("everyone together gets a daily ceiling, reset the next day", () => {
  const t0 = Date.UTC(2026, 11, 26, 1);
  for (let i = 0; i < LIMITS.perDay; i++) expect(admit(`v${i}`, t0 + i)).toBeNull();
  expect(admit("late", t0 + 1000)).toMatch(/daily quota/);
  expect(admit("late", Date.UTC(2026, 11, 27, 1))).toBeNull();
});
