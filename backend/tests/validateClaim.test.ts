import { describe, it, expect } from "vitest";
import { validateClaim } from "../src/validation/validateClaim";
import { Claim } from "../src/validation/claimSchema";

const validClaim: Claim = {
  name: "John Doe",
  homeAddress: "123 Main St, Vancouver, BC",
  homeAddressPlaceId: "ChIJ-home",
  assignedOffice: "burnaby",
  date: "2026-10-15",
  purpose: "Client meeting",
  route: [
    { type: "home", location: "", departureTime: "08:00" },
    { type: "assigned-office", location: "" },
  ],
  odometer: "42.5",
};

const withOriginTime = (departureTime: string | undefined): Claim => ({
  ...validClaim,
  route: [{ ...validClaim.route[0], departureTime }, validClaim.route[1]],
});

const departureErrors = (claim: Claim) =>
  validateClaim(claim).errors.filter((e) => e.field.endsWith("departureTime"));

describe("validateClaim", () => {
  it("flags a missing origin departure time", () => {
    for (const departureTime of [undefined, "", "  "]) {
      expect(departureErrors(withOriginTime(departureTime))).toContainEqual(
        expect.objectContaining({
          level: "error",
          field: "route.0.departureTime",
          message: "Origin: Please enter the departure time.",
        }),
      );
    }
  });

  it("flags departure time that isn't 24-hour HH:mm", () => {
    for (const departureTime of ["8:00", "08:00:00", "25:00", "5:30 PM"]) {
      expect(departureErrors(withOriginTime(departureTime))).toContainEqual(
        expect.objectContaining({
          level: "error",
          field: "route.0.departureTime",
        }),
      );
    }
  });

  it("accepts 24-hour departure times", () => {
    for (const departureTime of ["00:00", "08:30", "17:45", "23:59"]) {
      expect(departureErrors(withOriginTime(departureTime))).toHaveLength(0);
    }
  });

  it("needs a departure time for every stop except the final destination", () => {
    const claim: Claim = {
      ...validClaim,
      route: [
        { type: "home", location: "", departureTime: "08:00" },
        {
          type: "non-worksafebc",
          location: "10362 King George Blvd, Surrey, BC",
        },
        { type: "assigned-office", location: "" },
      ],
    };
    expect(departureErrors(claim)).toEqual([
      expect.objectContaining({
        field: "route.1.departureTime",
        message: "Stop 1: Please enter the departure time.",
      }),
    ]);

    claim.route[1].departureTime = "10:30";
    expect(departureErrors(claim)).toHaveLength(0);
  });

  it("rejects a stop departure time that isn't later than the previous one", () => {
    const claim = (stopTime: string): Claim => ({
      ...validClaim,
      route: [
        { type: "home", location: "", departureTime: "08:00" },
        {
          type: "non-worksafebc",
          location: "10362 King George Blvd, Surrey, BC",
          departureTime: stopTime,
        },
        { type: "assigned-office", location: "" },
      ],
    });

    for (const stopTime of ["07:30", "08:00"]) {
      expect(departureErrors(claim(stopTime))).toEqual([
        expect.objectContaining({
          level: "error",
          field: "route.1.departureTime",
          message:
            "Stop 1: The departure time must be later than the departure time from Origin (08:00).",
        }),
      ]);
    }
    expect(departureErrors(claim("08:01"))).toHaveLength(0);
  });

  it("still accepts a claim-level departure time for the origin", () => {
    const claim: Claim = {
      ...withOriginTime(undefined),
      departureTime: "08:00",
    };
    expect(departureErrors(claim)).toHaveLength(0);
  });

  it("accepts a valid claim", () => {
    const result = validateClaim(validClaim);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  describe("typed addresses must be picked or entered by hand with a note", () => {
    const sourceErrors = (claim: Claim) =>
      validateClaim(claim).errors.filter(
        (e) =>
          e.field === "homeAddress" ||
          e.field.endsWith("location") ||
          e.field.endsWith("ManualNote") ||
          e.field.endsWith("manualNote"),
      );

    const withStop = (stop: Partial<Claim["route"][number]>): Claim => ({
      ...validClaim,
      route: [
        validClaim.route[0],
        {
          type: "non-worksafebc",
          location: "10362 King George Blvd, Surrey, BC",
          departureTime: "10:00",
          ...stop,
        },
        { type: "assigned-office", location: "" },
      ],
    });

    it("rejects a home address that wasn't picked or entered by hand", () => {
      expect(
        sourceErrors({ ...validClaim, homeAddressPlaceId: undefined }),
      ).toEqual([
        expect.objectContaining({
          field: "homeAddress",
          message:
            'Home address: Please choose this address from the suggestions, or tick "I can\'t find this address" and describe the location.',
        }),
      ]);
    });

    it("rejects a stop address that wasn't picked or entered by hand", () => {
      expect(sourceErrors(withStop({}))).toEqual([
        expect.objectContaining({ field: "route.1.location" }),
      ]);
      const terminal = withStop({ type: "terminal", location: "Tsawwassen" });
      expect(sourceErrors(terminal)).toEqual([
        expect.objectContaining({ field: "route.1.location" }),
      ]);
    });

    it("accepts a picked address", () => {
      expect(sourceErrors(withStop({ placeId: "ChIJ-stop" }))).toHaveLength(0);
    });

    it("needs a note for an address entered by hand", () => {
      expect(
        sourceErrors(withStop({ manualEntry: true, manualNote: "  " })),
      ).toEqual([
        expect.objectContaining({
          field: "route.1.manualNote",
          message:
            "Stop 1: Please describe where this is so Accounting can check it.",
        }),
      ]);
      expect(
        sourceErrors({
          ...validClaim,
          homeAddressPlaceId: undefined,
          homeAddressManualEntry: true,
        }),
      ).toEqual([expect.objectContaining({ field: "homeAddressManualNote" })]);
      expect(
        sourceErrors(
          withStop({ manualEntry: true, manualNote: "Logging block 4, km 23" }),
        ),
      ).toHaveLength(0);
    });

    it("doesn't apply to WorkSafeBC offices or empty addresses", () => {
      expect(
        sourceErrors({
          ...validClaim,
          homeAddress: "",
          homeAddressPlaceId: undefined,
        }),
      ).toHaveLength(0);
    });
  });

  it("flags missing business purpose", () => {
    const result = validateClaim({ ...validClaim, purpose: "" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "purpose",
      }),
    );
  });

  it("flags missing date", () => {
    const result = validateClaim({ ...validClaim, date: "" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "date",
      }),
    );
  });

  it("flags future date", () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const futureDate = tomorrow.toISOString().split("T")[0];

    const result = validateClaim({ ...validClaim, date: futureDate });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "date",
      }),
    );
  });

  it("flags empty distance", () => {
    const result = validateClaim({ ...validClaim, odometer: "" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "odometer",
      }),
    );
  });

  it("flags whitespace-only distance", () => {
    const result = validateClaim({ ...validClaim, odometer: "   " });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "odometer",
      }),
    );
  });

  it("flags non-numeric distance", () => {
    const result = validateClaim({ ...validClaim, odometer: "abc" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "odometer",
      }),
    );
  });

  it("flags zero distance", () => {
    const result = validateClaim({ ...validClaim, odometer: "0" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "odometer",
      }),
    );
  });

  it("flags negative distance", () => {
    const result = validateClaim({ ...validClaim, odometer: "-10" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "odometer",
      }),
    );
  });

  it("flags NaN distance", () => {
    const result = validateClaim({ ...validClaim, odometer: NaN });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "odometer",
      }),
    );
  });

  it("flags Infinity distance", () => {
    const result = validateClaim({ ...validClaim, odometer: Infinity });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "odometer",
      }),
    );
  });

  it("accepts numeric string distance", () => {
    const result = validateClaim({ ...validClaim, odometer: "25.5" });
    expect(result.errors.filter((e) => e.field === "odometer")).toHaveLength(0);
  });

  it("flags routes with fewer than 2 points", () => {
    const result = validateClaim({
      ...validClaim,
      route: [{ type: "home", location: "" }],
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "route",
      }),
    );
  });

  it("flags routes with empty location type", () => {
    const result = validateClaim({
      ...validClaim,
      route: [
        { type: "home", location: "" },
        { type: "", location: "" },
      ],
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "route.1.type",
      }),
    );
  });

  it("flags missing non-assigned-office selection", () => {
    const result = validateClaim({
      ...validClaim,
      route: [
        { type: "home", location: "" },
        { type: "non-assigned-office", location: "" },
      ],
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "route.1.location",
      }),
    );
  });

  it("flags non-assigned-office matching assigned office", () => {
    const result = validateClaim({
      ...validClaim,
      route: [
        { type: "home", location: "" },
        { type: "non-assigned-office", location: "burnaby" },
      ],
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "route.1.location",
        message: expect.stringContaining("assigned office"),
      }),
    );
  });

  it("flags missing non-worksafebc location", () => {
    const result = validateClaim({
      ...validClaim,
      route: [
        { type: "home", location: "" },
        { type: "non-worksafebc", location: "" },
      ],
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "route.1.location",
      }),
    );
  });

  it("flags missing terminal location", () => {
    const result = validateClaim({
      ...validClaim,
      route: [
        { type: "home", location: "" },
        { type: "terminal", location: "" },
      ],
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "route.1.location",
      }),
    );
  });

  it("flags consecutive duplicate locations", () => {
    const result = validateClaim({
      ...validClaim,
      route: [
        { type: "home", location: "" },
        { type: "home", location: "" },
      ],
    });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "route.1.type",
        message: expect.stringContaining("same location"),
      }),
    );
  });

  it("flags routes exceeding 9 points", () => {
    const route = Array.from({ length: 10 }, (_, i) => ({
      type: i % 2 === 0 ? ("home" as const) : ("terminal" as const),
      location: i % 2 === 0 ? "" : `Location ${i}`,
    }));

    const result = validateClaim({ ...validClaim, route });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "route",
      }),
    );
  });

  it("warns on distance over 850 km", () => {
    const result = validateClaim({ ...validClaim, odometer: "900" });
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        level: "warning",
        field: "odometer",
      }),
    );
    expect(result.errors.filter((e) => e.field === "odometer")).toHaveLength(0);
  });

  it("warns on missing optional employee information", () => {
    const result = validateClaim({
      ...validClaim,
      name: "",
      homeAddress: "",
      assignedOffice: "",
    });
    expect(result.warnings.length).toBeGreaterThanOrEqual(3);
  });
});
