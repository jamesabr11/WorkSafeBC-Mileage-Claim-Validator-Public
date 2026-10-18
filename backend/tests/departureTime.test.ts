import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDeparture } from "../src/engine/departureTime";

// Sunday Oct 18, 2026, 12:35 PM in Vancouver (PDT, UTC-7)
const NOW = new Date("2026-10-18T19:35:00Z");

test("no time means no traffic", () => {
  const d = resolveDeparture({ date: "2026-10-13" }, NOW);
  assert.equal(d.trafficAware, false);
  assert.equal(d.sentToGoogle, null);
});

test("invalid date or time means no traffic", () => {
  assert.equal(resolveDeparture({ date: "2026-10-13", departureTime: "25:00" }, NOW).trafficAware, false);
  assert.equal(resolveDeparture({ date: "2026-02-30", departureTime: "08:00" }, NOW).trafficAware, false);
  assert.equal(resolveDeparture({ date: "13/10/2026", departureTime: "08:00" }, NOW).trafficAware, false);
});

test("past trip moves to the same weekday and local time in a later week", () => {
  // Tuesday Oct 13, 8:00 AM -> Tuesday Oct 20, 8:00 AM PDT
  const d = resolveDeparture({ date: "2026-10-13", departureTime: "08:00" }, NOW);
  assert.equal(d.trafficAware, true);
  assert.equal(d.isProxy, true);
  assert.equal(d.requestedLocal, "2026-10-13T08:00");
  assert.equal(d.sentToGoogleLocal, "2026-10-20T08:00");
  assert.equal(d.sentToGoogle, "2026-10-20T15:00:00.000Z");
  assert.match(d.note, /Tuesday at 08:00/);
});

test("keeps the same local time across the end of daylight saving time", () => {
  // DST ends Nov 1, 2026. Tuesday Oct 27, 8:00 AM PDT -> Tuesday Nov 3, 8:00 AM PST
  const now = new Date("2026-10-31T19:00:00Z");
  const d = resolveDeparture({ date: "2026-10-27", departureTime: "08:00" }, now);
  assert.equal(d.sentToGoogleLocal, "2026-11-03T08:00");
  assert.equal(d.sentToGoogle, "2026-11-03T16:00:00.000Z");
});

test("a time less than a day away is moved a week, to avoid live incidents", () => {
  // Today (Sunday) at 5:00 PM is only hours away
  const d = resolveDeparture({ date: "2026-10-18", departureTime: "17:00" }, NOW);
  assert.equal(d.isProxy, true);
  assert.equal(d.sentToGoogleLocal, "2026-10-25T17:00");
});

test("a time more than a day ahead is used as is", () => {
  const d = resolveDeparture({ date: "2026-10-21", departureTime: "09:30" }, NOW);
  assert.equal(d.isProxy, false);
  assert.equal(d.sentToGoogle, "2026-10-21T16:30:00.000Z");
});
