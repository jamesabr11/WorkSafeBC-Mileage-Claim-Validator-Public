// Q2 (business facing): the sponsor's worked examples from Examples.docx,
// run through the rules engine. Expected values are the sponsor's answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateLeg, type Leg } from "../src/engine/ruleEngine";

const km = (leg: Leg, homeToAssignedKm = 0) =>
  calculateLeg(leg, homeToAssignedKm).km;

test("Example 1: home to assigned office is NIL", () => {
  assert.equal(
    km({ from: "home", to: "assigned_office", legKm: 29.5 }, 29.5),
    0,
  );
});

test("Example 2: home to a closer non-assigned office is NIL", () => {
  assert.equal(
    km({ from: "home", to: "non_assigned_office", legKm: 7.7 }, 29.5),
    0,
  );
});

test("Example 3: home to a farther non-assigned office pays only the extra (64.2 - 29.5)", () => {
  assert.equal(
    km({ from: "home", to: "non_assigned_office", legKm: 64.2 }, 29.5),
    34.7,
  );
});

test("Example 4: home to non-WSBC location, office is closer, pays the lesser (13.2)", () => {
  assert.equal(
    km({
      from: "home",
      to: "non_wsbc_location",
      legKm: 17.3,
      officeToLocationKm: 13.2,
    }),
    13.2,
  );
});

test("Example 5: home to non-WSBC location, home is closer, pays the lesser (3.5)", () => {
  assert.equal(
    km({
      from: "home",
      to: "non_wsbc_location",
      legKm: 3.5,
      officeToLocationKm: 29.4,
    }),
    3.5,
  );
});

test("Example 6: home to a travel terminal pays full mileage", () => {
  assert.equal(km({ from: "home", to: "travel_terminal", legKm: 39.4 }), 39.4);
});

test("Example 7: assigned office to non-assigned office pays full mileage", () => {
  assert.equal(
    km({ from: "assigned_office", to: "non_assigned_office", legKm: 27.4 }),
    27.4,
  );
});

test("Example 8: assigned office to non-WSBC location pays full mileage", () => {
  assert.equal(
    km({ from: "assigned_office", to: "non_wsbc_location", legKm: 13.2 }),
    13.2,
  );
});

test("Example 9: non-WSBC location to non-WSBC location pays full mileage", () => {
  assert.equal(
    km({ from: "non_wsbc_location", to: "non_wsbc_location", legKm: 16.1 }),
    16.1,
  );
});

test("Example 10: four-leg day, 147.7 km driven, 117.1 km reimbursable", () => {
  const home = 19.5;
  const legs: Leg[] = [
    {
      from: "home",
      to: "non_wsbc_location",
      legKm: 21.2,
      officeToLocationKm: 10.1,
    },
    { from: "non_wsbc_location", to: "non_assigned_office", legKm: 52.9 },
    { from: "non_assigned_office", to: "non_assigned_office", legKm: 52.9 },
    { from: "non_assigned_office", to: "home", legKm: 20.7 },
  ];
  const driven = legs.reduce((s, l) => s + l.legKm, 0);
  const reimbursable = legs.reduce(
    (s, l) => s + (calculateLeg(l, home).km ?? 0),
    0,
  );
  assert.equal(Math.round(driven * 10) / 10, 147.7);
  assert.equal(Math.round(reimbursable * 10) / 10, 117.1);
});
