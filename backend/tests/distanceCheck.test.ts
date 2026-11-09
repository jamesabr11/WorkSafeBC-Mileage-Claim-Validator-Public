// Q1 (technology facing): unit tests for the claimed-distance range check.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkClaimedDistance,
  TOLERANCE_KM,
} from "../src/engine/distanceCheck";

const routes = [21.2, 23.0, 24.5];

test("a claim inside the route range passes", () => {
  assert.equal(checkClaimedDistance(22, routes).status, "ok");
});

test("a claim just inside the tolerance on either side passes", () => {
  assert.equal(checkClaimedDistance(21.2 - TOLERANCE_KM, routes).status, "ok");
  assert.equal(checkClaimedDistance(24.5 + TOLERANCE_KM, routes).status, "ok");
});

test("a claim outside the range plus tolerance is flagged with a readable message", () => {
  const r = checkClaimedDistance(30, routes);
  assert.equal(r.status, "outside_range");
  assert.match((r as { message: string }).message, /You entered 30 km/);
});

test("a claim far below the range is flagged", () => {
  assert.equal(checkClaimedDistance(15, routes).status, "outside_range");
});

test("no routes means the check cannot run", () => {
  assert.equal(checkClaimedDistance(22, []).status, "cannot_check");
});

test("a custom tolerance is respected", () => {
  assert.equal(checkClaimedDistance(26, routes, 0).status, "outside_range");
  assert.equal(checkClaimedDistance(26, routes, 2).status, "ok");
});
