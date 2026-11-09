// Q1: the rule table must cover every meaningful from/to pair, so no leg is silently left unreimbursed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TRIP_RULES, type Location } from "../src/engine/tripTypeRules";
import { calculateLeg } from "../src/engine/ruleEngine";

const TYPES: Location[] = [
  "home",
  "assigned_office",
  "non_assigned_office",
  "non_wsbc_location",
  "travel_terminal",
];

test("every pair of location types has exactly one rule (except home to home and assigned to assigned)", () => {
  const skipped = new Set(["home|home", "assigned_office|assigned_office"]);
  for (const from of TYPES) {
    for (const to of TYPES) {
      if (skipped.has(`${from}|${to}`)) continue;
      const matches = TRIP_RULES.filter((r) => r.from === from && r.to === to);
      assert.equal(
        matches.length,
        1,
        `${from} to ${to} should have exactly one rule`,
      );
    }
  }
});

test("rule ids are unique", () => {
  const ids = TRIP_RULES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("no covered pair comes back as 'needs review'", () => {
  for (const r of TRIP_RULES) {
    const result = calculateLeg(
      { from: r.from, to: r.to, legKm: 10, officeToLocationKm: 8 },
      5,
    );
    assert.notEqual(result.km, null, `${r.from} to ${r.to}`);
  }
});

test("assigned office to home is the regular commute: NIL", () => {
  assert.equal(
    calculateLeg({ from: "assigned_office", to: "home", legKm: 19.5 }, 19.5).km,
    0,
  );
});

test("terminal to terminal (the flight or ferry itself) is not reimbursed by distance", () => {
  const r = calculateLeg(
    { from: "travel_terminal", to: "travel_terminal", legKm: 1200 },
    20,
  );
  assert.equal(r.km, 0);
  assert.match(r.reason, /ticket/i);
});

test("driving to or from a terminal pays full mileage", () => {
  assert.equal(
    calculateLeg({ from: "travel_terminal", to: "home", legKm: 39.4 }, 20).km,
    39.4,
  );
  assert.equal(
    calculateLeg(
      { from: "assigned_office", to: "travel_terminal", legKm: 30 },
      20,
    ).km,
    30,
  );
});

test("non-WSBC location to home pays the lesser of the two distances", () => {
  assert.equal(
    calculateLeg(
      {
        from: "non_wsbc_location",
        to: "home",
        legKm: 17.3,
        officeToLocationKm: 13.2,
      },
      20,
    ).km,
    13.2,
  );
});

test("returning to the assigned office from elsewhere pays full mileage", () => {
  assert.equal(
    calculateLeg(
      { from: "non_assigned_office", to: "assigned_office", legKm: 27.4 },
      20,
    ).km,
    27.4,
  );
  assert.equal(
    calculateLeg(
      { from: "non_wsbc_location", to: "assigned_office", legKm: 13.2 },
      20,
    ).km,
    13.2,
  );
});
