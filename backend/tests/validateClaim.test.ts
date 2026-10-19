import { describe, it, expect } from "vitest";
import { validateClaim } from "../src/validation/validateClaim";
import { Claim } from "../src/validation/claimSchema";

const validClaim: Claim = {
  name: "John Doe",
  homeAddress: "123 Main St, Vancouver, BC",
  assignedOffice: "burnaby",
  date: "2026-10-15",
  departureTime: "08:00",
  purpose: "Client meeting",
  route: [
    { type: "home", location: "" },
    { type: "assigned-office", location: "" },
  ],
  claimedDistance: "42.5",
};

describe("validateClaim", () => {
  it("flags missing departure time", () => {
    for (const departureTime of [undefined, "", "  "]) {
      const result = validateClaim({ ...validClaim, departureTime });
      expect(result.errors).toContainEqual(
        expect.objectContaining({ level: "error", field: "departureTime" })
      );
    }
  });

  it("flags departure time that isn't 24-hour HH:mm", () => {
    for (const departureTime of ["8:00", "08:00:00", "25:00", "5:30 PM"]) {
      const result = validateClaim({ ...validClaim, departureTime });
      expect(result.errors).toContainEqual(
        expect.objectContaining({ level: "error", field: "departureTime" })
      );
    }
  });

  it("accepts 24-hour departure times", () => {
    for (const departureTime of ["00:00", "08:30", "17:45", "23:59"]) {
      const result = validateClaim({ ...validClaim, departureTime });
      expect(result.errors.filter((e) => e.field === "departureTime")).toHaveLength(0);
    }
  });

  it("accepts a valid claim", () => {
    const result = validateClaim(validClaim);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("flags missing business purpose", () => {
    const result = validateClaim({ ...validClaim, purpose: "" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "purpose",
      })
    );
  });

  it("flags missing date", () => {
    const result = validateClaim({ ...validClaim, date: "" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "date",
      })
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
      })
    );
  });

  it("flags empty distance", () => {
    const result = validateClaim({ ...validClaim, claimedDistance: "" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "claimedDistance",
      })
    );
  });

  it("flags whitespace-only distance", () => {
    const result = validateClaim({ ...validClaim, claimedDistance: "   " });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "claimedDistance",
      })
    );
  });

  it("flags non-numeric distance", () => {
    const result = validateClaim({ ...validClaim, claimedDistance: "abc" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "claimedDistance",
      })
    );
  });

  it("flags zero distance", () => {
    const result = validateClaim({ ...validClaim, claimedDistance: "0" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "claimedDistance",
      })
    );
  });

  it("flags negative distance", () => {
    const result = validateClaim({ ...validClaim, claimedDistance: "-10" });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "claimedDistance",
      })
    );
  });

  it("flags NaN distance", () => {
    const result = validateClaim({ ...validClaim, claimedDistance: NaN });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "claimedDistance",
      })
    );
  });

  it("flags Infinity distance", () => {
    const result = validateClaim({ ...validClaim, claimedDistance: Infinity });
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        level: "error",
        field: "claimedDistance",
      })
    );
  });

  it("accepts numeric string distance", () => {
    const result = validateClaim({ ...validClaim, claimedDistance: "25.5" });
    expect(result.errors.filter((e) => e.field === "claimedDistance")).toHaveLength(0);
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
      })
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
      })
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
      })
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
      })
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
      })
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
      })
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
      })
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
      })
    );
  });

  it("warns on distance over 850 km", () => {
    const result = validateClaim({ ...validClaim, claimedDistance: "900" });
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        level: "warning",
        field: "claimedDistance",
      })
    );
    expect(result.errors.filter((e) => e.field === "claimedDistance")).toHaveLength(0);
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
