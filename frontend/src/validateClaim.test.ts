import { describe, expect, it } from "vitest";
import {
  endsAtOrigin,
  isReturnStop,
  routePointNames,
  validateClaim,
  type ClaimFormValues,
  type RoutePoint,
} from "./validateClaim";

// Only the odometer matters here; every other field is left blank
const blank: ClaimFormValues = {
  tripType: "one-way",
  name: "",
  homeAddress: "",
  homeAddressPlaceId: "",
  homeAddressManualEntry: false,
  homeAddressManualNote: "",
  homeAddressLat: null,
  homeAddressLng: null,
  assignedOffice: "",
  date: "",
  purpose: "",
  route: [],
  odometer: "",
};
const withOdometer = (odometer: string) => validateClaim({ ...blank, odometer });
const odometerIssues = (odometer: string) =>
  withOdometer(odometer).filter((i) => i.field === "odometer");

describe("odometer distance", () => {
  it("warns above 850 km (same rule as backend validateClaim)", () => {
    expect(odometerIssues("851")).toEqual([
      expect.objectContaining({
        level: "warning",
        message: "This distance is over 850 km. Claims this long may need additional approval.",
      }),
    ]);
  });

  it("does not warn at or below 850 km", () => {
    expect(odometerIssues("850")).toEqual([]);
    expect(odometerIssues("42.5")).toEqual([]);
  });

  it("still errors on zero or missing distance", () => {
    expect(odometerIssues("0")[0]?.level).toBe("error");
    expect(odometerIssues("")[0]?.level).toBe("error");
  });
});

const pt = (type: RoutePoint["type"], location = ""): RoutePoint => ({
  type,
  location,
  placeId: "",
  manualEntry: false,
  manualNote: "",
  lat: null,
  lng: null,
  verifiedTerminal: false,
});

const trip = (tripType: ClaimFormValues["tripType"], route: RoutePoint[]): ClaimFormValues => ({
  ...blank,
  tripType,
  homeAddress: "1 Home St, Vancouver, BC",
  assignedOffice: "surrey",
  route,
});

describe("round trip", () => {
  const routeIssues = (v: ClaimFormValues) => validateClaim(v).filter((i) => i.field === "route");
  const out = [pt("home"), pt("non-assigned-office", "burnaby")];
  const roundTrip = (middle: RoutePoint[]) => trip("round-trip", [...middle, pt("home")]);

  it("treats only the last stop of a round trip as the return stop", () => {
    const v = roundTrip(out);
    expect([0, 1, 2].map((i) => isReturnStop(v, i))).toEqual([false, false, true]);
    expect(isReturnStop(trip("one-way", [...out, pt("home")]), 2)).toBe(false);
  });

  it("names the return stop like the origin in the route preview", () => {
    expect(routePointNames(roundTrip(out))).toEqual(["Home", "Burnaby office", "Home"]);
  });

  it("accepts Home to office and back, and one-way is unaffected", () => {
    expect(validateClaim(roundTrip(out)).filter((i) => i.field.startsWith("route"))).toEqual([]);
    expect(routeIssues(trip("one-way", out))).toEqual([]);
  });

  it("does not repeat the origin's own checks on the return stop", () => {
    // origin has no location type yet: one error for the origin, none for the copy
    const v = trip("round-trip", [pt(""), pt("non-assigned-office", "burnaby"), pt("")]);
    const typeErrors = validateClaim(v).filter((i) => i.field.endsWith(".type"));
    expect(typeErrors.map((i) => i.field)).toEqual(["route.0.type"]);
  });

  it("needs a destination between the origin and the return", () => {
    expect(routeIssues(trip("round-trip", [pt("home"), pt("home")]))).toHaveLength(1);
  });

  it("rejects a stop before the return that is the origin itself", () => {
    const issues = validateClaim(trip("round-trip", [pt("home"), pt("home"), pt("home")]));
    expect(issues.some((i) => i.field === "route.1.type" || i.field === "route.2.type")).toBe(true);
  });

  it("detects a route that already returns to its origin, so no second return is added", () => {
    expect(endsAtOrigin(trip("one-way", [...out, pt("home")]))).toBe(true);
    expect(endsAtOrigin(trip("one-way", out))).toBe(false);
  });

  it("still applies the 850 km warning to the total entered", () => {
    const v = { ...roundTrip(out), odometer: "900" };
    expect(validateClaim(v).some((i) => i.field === "odometer" && i.level === "warning")).toBe(true);
  });
});
