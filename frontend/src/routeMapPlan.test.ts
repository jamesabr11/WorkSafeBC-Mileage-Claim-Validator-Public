import { describe, expect, it } from "vitest";
import type { TripLeg, TripRoutes } from "./api";
import { planMap, planSavedRoute } from "./routeMapPlan";

const leg = (from: string, to: string, poly: string | null, error: string | null = null): TripLeg => ({
  label: "",
  from: { address: from },
  to: { address: to },
  departure: { trafficAware: false, note: "" },
  options: [
    { distanceKm: 1, durationMinutes: 1, staticDurationMinutes: 1, trafficDelayMinutes: 0, description: "", encodedPolyline: poly },
    { distanceKm: 2, durationMinutes: 2, staticDurationMinutes: 2, trafficDelayMinutes: 0, description: "", encodedPolyline: "alt" },
  ],
  shortestIndex: 0,
  fastestIndex: 0,
  error,
});

const trip = (legs: TripLeg[]): TripRoutes => ({
  departure: { trafficAware: false, note: "" },
  source: "google",
  legs,
  combinedRoutes: [],
});

describe("planMap", () => {
  it("keeps stop order and draws each leg's default route", () => {
    const plan = planMap(trip([leg("H", "S1", "p1"), leg("S1", "S2", "p2"), leg("S2", "O", "p3")]));
    expect(plan?.paths).toEqual(["p1", "p2", "p3"]);
    expect(plan?.stops).toEqual([
      { label: "A", address: "H" },
      { label: "1", address: "S1" },
      { label: "2", address: "S2" },
      { label: "B", address: "O" },
    ]);
  });

  it("returns null when a polyline is missing (mock mode)", () => {
    expect(planMap(trip([leg("H", "O", null)]))).toBeNull();
  });

  it("returns null when any leg failed or there are no legs", () => {
    expect(planMap(trip([leg("H", "S", "p1"), leg("S", "O", "p2", "boom")]))).toBeNull();
    expect(planMap(trip([]))).toBeNull();
  });
});

describe("planSavedRoute", () => {
  const stop = (location: string, leg_polyline: string | null) => ({ location, leg_polyline });

  it("draws a saved claim the same way, ignoring the last stop's empty line", () => {
    const plan = planSavedRoute([stop("H", "p1"), stop("S1", "p2"), stop("O", null)]);
    expect(plan).toEqual({
      paths: ["p1", "p2"],
      returnFrom: null,
      stops: [
        { label: "A", address: "H" },
        { label: "1", address: "S1" },
        { label: "B", address: "O" },
      ],
    });
  });

  it("returns null when a leg has no saved line (mock mode or an older claim)", () => {
    expect(planSavedRoute([stop("H", "p1"), stop("S", null), stop("O", null)])).toBeNull();
  });

  it("returns null with fewer than two stops", () => {
    expect(planSavedRoute([stop("H", null)])).toBeNull();
    expect(planSavedRoute([])).toBeNull();
  });
});

describe("round trip map", () => {
  it("marks the last leg as the way back and drops the closing marker", () => {
    const plan = planMap(trip([leg("Home", "Office", "p1"), leg("Office", "home ", "p2")]));
    expect(plan?.returnFrom).toBe(1);
    expect(plan?.stops).toEqual([
      { label: "A", address: "Home" },
      { label: "B", address: "Office" },
    ]);
  });

  it("leaves a one-way trip alone, and updates when the return is removed", () => {
    expect(planMap(trip([leg("H", "S1", "p1"), leg("S1", "O", "p2")]))?.returnFrom).toBeNull();
    expect(planMap(trip([leg("H", "O", "p1")]))?.returnFrom).toBeNull();
  });
});
