import { describe, expect, it } from "vitest";
import { validateClaim, type ClaimFormValues } from "./validateClaim";

// Only the odometer matters here; every other field is left blank
const blank: ClaimFormValues = {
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
