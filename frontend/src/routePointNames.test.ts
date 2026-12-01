import { describe, expect, it } from "vitest";
import { routePointNames, type RoutePoint } from "./validateClaim";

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

describe("routePointNames", () => {
  it("names each stop as entered on the form", () => {
    expect(
      routePointNames({
        assignedOffice: "surrey",
        route: [
          point("home"),
          point("non-worksafebc", "  10362 King George Blvd, Surrey  "),
          point("non-assigned-office", "burnaby"),
          point("terminal", "Tsawwassen Ferry Terminal"),
          point("assigned-office"),
        ],
      }),
    ).toEqual([
      "Home",
      "10362 King George Blvd, Surrey",
      "Burnaby office",
      "Tsawwassen Ferry Terminal",
      "Surrey office",
    ]);
  });

  it("doesn't repeat 'office' for an office whose name already has it", () => {
    expect(
      routePointNames({ assignedOffice: "richmond", route: [point("assigned-office")] }),
    ).toEqual(["Vancouver - Richmond (Head office)"]);
  });

  it("falls back to a generic name when something is missing", () => {
    expect(
      routePointNames({
        assignedOffice: "",
        route: [point("assigned-office"), point("non-worksafebc", "  "), point("")],
      }),
    ).toEqual(["WorkSafeBC office", "Unnamed stop", "Unnamed stop"]);
  });
});
