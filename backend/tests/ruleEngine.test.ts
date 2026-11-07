// Q1 (technology facing): unit tests for calculateLeg edge cases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateLeg } from "../src/engine/ruleEngine";

test("a pair with no rule returns null and says it needs review", () => {
  const r = calculateLeg({ from: "home", to: "home", legKm: 10 }, 20);
  assert.equal(r.km, null);
  assert.match(r.reason, /No rule/);
});

test("home to non-WSBC location without the office distance returns null", () => {
  const r = calculateLeg(
    { from: "home", to: "non_wsbc_location", legKm: 10 },
    20,
  );
  assert.equal(r.km, null);
  assert.match(r.reason, /Missing/);
});

test("incremental excess never goes below zero", () => {
  assert.equal(
    calculateLeg({ from: "home", to: "non_assigned_office", legKm: 5 }, 50).km,
    0,
  );
});

test("results are rounded to 2 decimal places", () => {
  assert.equal(
    calculateLeg(
      { from: "assigned_office", to: "non_assigned_office", legKm: 10.12345 },
      0,
    ).km,
    10.12,
  );
});

test("every result includes a plain-language reason", () => {
  const r = calculateLeg(
    { from: "home", to: "assigned_office", legKm: 12 },
    12,
  );
  assert.ok(r.reason.length > 0);
});
