// Q1 (technology facing): unit tests for the claimed-distance range check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkClaimedDistance } from "../src/engine/distanceCheck";

const expected = 20; // allowed range is 16 to 24 km

test("an odometer equal to the expected distance passes", () => {
  assert.equal(checkClaimedDistance(20, expected).status, "ok");
});

test("an odometer within 20% on either side passes", () => {
  assert.equal(checkClaimedDistance(16.5, expected).status, "ok");
  assert.equal(checkClaimedDistance(23.5, expected).status, "ok");
});

test("an odometer more than 20% above is flagged with a readable message", () => {
  const r = checkClaimedDistance(25, expected);
  assert.equal(r.status, "outside_range");
  assert.match((r as { message: string }).message, /You entered 25 km/);
});

test("an odometer more than 20% below is flagged", () => {
  assert.equal(checkClaimedDistance(15, expected).status, "outside_range");
});

test("no expected distance means the check cannot run", () => {
  assert.equal(checkClaimedDistance(22, 0).status, "cannot_check");
});

test("the exact 20% limits pass", () => {
  assert.equal(checkClaimedDistance(16, expected).status, "ok");
  assert.equal(checkClaimedDistance(24, expected).status, "ok");
});

test("just past the 20% limits is flagged", () => {
  assert.equal(checkClaimedDistance(15.9, expected).status, "outside_range");
  assert.equal(checkClaimedDistance(24.1, expected).status, "outside_range");
});
