// Q1 and Q2: tests for the Tier 1 anomaly checks (duplicates and high mileage).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAnomalies, type ClaimRecord } from "../src/engine/anomalyChecks";

const HOME = "555 Seymour Street, Vancouver, BC V6B 3H6, Canada";
const SITE = "6951 Westminster Highway, Richmond, BC V7C 1C6, Canada";
const claim = (
  date: string,
  km: number,
  employee = "Test Employee",
  end = SITE,
): ClaimRecord => ({
  employee,
  date,
  claimedKm: km,
  route: [{ address: HOME }, { address: end }],
});
const history: ClaimRecord[] = [
  claim("2026-09-02", 24),
  claim("2026-09-09", 26, "Test Employee", "1055 Canada Pl, Vancouver, BC"),
  claim("2026-09-16", 22, "Test Employee", "4700 Kingsway, Burnaby, BC"),
  claim("2026-09-23", 28),
];
const types = (c: ClaimRecord, h = history) =>
  checkAnomalies(c, h).map((f) => f.type);

test("same employee, date, route and distance is a duplicate", () => {
  assert.deepEqual(types(claim("2026-09-02", 24)), ["duplicate"]);
});

test("a distance within the 5 km margin is still a duplicate", () => {
  assert.deepEqual(types(claim("2026-09-02", 28)), ["duplicate"]); // 4 km apart
});

test("a distance more than 5 km apart is a possible duplicate, not a duplicate", () => {
  assert.deepEqual(types(claim("2026-09-02", 30)), ["possible_duplicate"]); // 6 km apart
});

test("same date, start and end but a different distance is a possible duplicate", () => {
  assert.ok(types(claim("2026-09-02", 40)).includes("possible_duplicate"));
});

test("a different date is not flagged", () => {
  assert.deepEqual(types(claim("2026-09-03", 24)), []);
});

test("a different employee is not flagged", () => {
  assert.deepEqual(types(claim("2026-09-02", 24, "Someone Else")), []);
});

test("employee names match regardless of case and spacing", () => {
  assert.deepEqual(types(claim("2026-09-02", 24, "  test employee ")), [
    "duplicate",
  ]);
});

test("a claim more than 20% above the employee's average is flagged as high mileage", () => {
  assert.deepEqual(types(claim("2026-10-01", 80)), ["high_mileage"]);
});

test("a normal claim is not flagged", () => {
  assert.deepEqual(types(claim("2026-10-01", 30)), []);
});

test("high mileage needs at least 3 past claims", () => {
  assert.deepEqual(types(claim("2026-10-01", 500), history.slice(0, 2)), []);
});

test("flags advise only: they carry a message and no block", () => {
  const flags = checkAnomalies(claim("2026-09-02", 24), history);
  assert.ok(flags[0].message.length > 0);
});

test("a trip on a weekend is flagged", () => {
  assert.deepEqual(types(claim("2026-09-05", 30, "Someone Else")), [
    "weekend_travel",
  ]);
});

test("a trip on a BC statutory holiday is flagged", () => {
  assert.deepEqual(types(claim("2026-12-25", 30, "Someone Else")), [
    "holiday_travel",
  ]);
});
