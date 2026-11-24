import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { combineLegs, getTripRoutes } from "../src/engine/tripRoutes";
import { clearRouteCache, toRouteOption } from "../src/engine/googleRoutes";
import { runClaim } from "../src/engine/runClaim";

const option = (km: number, minutes: number) =>
  toRouteOption({ distanceMeters: km * 1000, duration: `${minutes * 60}s` });

beforeEach(() => {
  clearRouteCache();
  delete process.env.GOOGLE_MAPS_API_KEY;
  delete process.env.ROUTES_MODE;
});

test("combines per-leg options into the 3 fastest full trips", () => {
  const routes = combineLegs([
    [option(10, 15), option(9, 20)],
    [option(30, 30), option(25, 32), option(40, 45)],
  ]);
  assert.deepEqual(
    routes.map((r) => [r.legChoices, r.distanceKm, r.durationMinutes]),
    [
      [[0, 0], 40, 45],
      [[0, 1], 35, 47],
      [[1, 0], 39, 50],
    ],
  );
});

test("no combined routes when a leg has no options", () => {
  assert.deepEqual(combineLegs([[option(10, 15)], []]), []);
});

test("trip with a stop returns each leg and combined routes (mock mode)", async () => {
  const trip = await getTripRoutes(
    [
      { type: "home", address: "Home" },
      { type: "non-worksafebc", address: "Client site" },
      { type: "non-assigned-office", address: "Burnaby office" },
    ],
    { date: "2026-10-13" },
  );
  assert.equal(trip.source, "mock");
  assert.deepEqual(
    trip.legs.map((l) => l.label),
    ["Origin to Stop 1", "Stop 1 to Stop 2"],
  );
  assert.equal(trip.legs[0].shortestIndex, 0);
  assert.equal(trip.combinedRoutes.length, 3);
  assert.equal(trip.totalShortestKm, 38);
  assert.equal(trip.totalLongestKm, 42);
  assert.equal(trip.departure.trafficAware, false);
  assert.match(trip.departure.note, /2026-10-13/);
});

test("every leg stays traffic-unaware when only the trip date is provided", async () => {
  const trip = await getTripRoutes(
    [
      { type: "home", address: "Home" },
      { type: "non-worksafebc", address: "Client site" },
      { type: "non-assigned-office", address: "Burnaby office" },
      { type: "home", address: "Home" },
    ],
    { date: "2026-10-13" },
  );
  assert.equal(trip.legs.length, 3);
  for (const leg of trip.legs) {
    assert.equal(leg.departure.trafficAware, false);
    assert.equal(leg.departure.sentToGoogle, null);
  }
});

test("rules engine gives the same results as with the original stub (mock mode)", async () => {
  const report = await runClaim({
    route: [
      { type: "home", address: "Home" },
      { type: "non-worksafebc", address: "Client site" },
    ],
    homeAddress: "Home",
    assignedOfficeAddress: "Surrey office",
    claimedDistance: "19",
    odometer: "20",
  });
  assert.equal(report.legs[0].drivenKm, 20);
  assert.equal(report.legs[0].km, 19);
  assert.equal(report.totalDrivenKm, 20);
  assert.deepEqual(report.distanceCheck, { status: "ok" });
});
