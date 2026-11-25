import { describe, expect, it } from "vitest";
import { buildClaimRequest } from "./api";
import type { ClaimFormValues, RoutePoint } from "./validateClaim";

const point = (type: RoutePoint["type"], location = ""): RoutePoint => ({
  type,
  location,
  placeId: "",
  manualEntry: false,
  manualNote: "",
  lat: null,
  lng: null,
  verifiedTerminal: false,
});

const form = (tripType: ClaimFormValues["tripType"]): ClaimFormValues => ({
  tripType,
  name: "Alex Kim",
  homeAddress: "1 Home St, Vancouver, BC",
  homeAddressPlaceId: "",
  homeAddressManualEntry: false,
  homeAddressManualNote: "",
  homeAddressLat: 49.1,
  homeAddressLng: -123.1,
  assignedOffice: "surrey",
  date: "2026-10-15",
  purpose: "Meeting",
  route: [point("home"), point("non-assigned-office", "burnaby")],
  odometer: "60",
});

describe("buildClaimRequest", () => {
  it("sends the route as it is in the form, one way", () => {
    expect(buildClaimRequest(form("one-way")).route.map((p) => p.type)).toEqual([
      "home",
      "non-assigned-office",
    ]);
  });

  it("sends a round trip's return stop like any other stop, with the origin's address and coordinates", () => {
    const f = form("round-trip");
    f.route = [...f.route, point("home")];
    const { route, odometer } = buildClaimRequest(f);
    expect(route.map((p) => p.type)).toEqual(["home", "non-assigned-office", "home"]);
    expect(route[2].address).toBe(route[0].address);
    expect(route[2].lat).toBe(49.1);
    expect(odometer).toBe("60"); // the total entered, not doubled
  });
});
