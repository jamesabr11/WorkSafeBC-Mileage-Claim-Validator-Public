import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDeparture } from "../src/engine/departureTime";

test("trip date alone stays traffic-unaware", () => {
  const d = resolveDeparture({ date: "2026-10-13" });
  assert.equal(d.trafficAware, false);
  assert.equal(d.sentToGoogle, null);
  assert.equal(d.isProxy, false);
  assert.match(d.note, /don't account for traffic/i);
  assert.match(d.note, /2026-10-13/);
});

test("missing date stays traffic-unaware", () => {
  const d = resolveDeparture({});
  assert.equal(d.trafficAware, false);
  assert.equal(d.sentToGoogle, null);
  assert.match(d.note, /don't account for traffic/i);
});

test("invalid date is noted and stays traffic-unaware", () => {
  const d = resolveDeparture({ date: "2026-02-30" });
  assert.equal(d.trafficAware, false);
  assert.match(d.note, /isn't a valid calendar date/);
});
