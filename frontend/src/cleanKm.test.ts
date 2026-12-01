import { describe, expect, it } from "vitest";
import { cleanKm } from "./cleanKm";

describe("cleanKm", () => {
  it("keeps plain distances", () => {
    expect(cleanKm("42")).toBe("42");
    expect(cleanKm("42.5")).toBe("42.5");
    expect(cleanKm("")).toBe("");
  });

  it("allows a trailing point while typing", () => {
    expect(cleanKm("42.")).toBe("42.");
  });

  it("drops letters, commas, spaces and minus signs", () => {
    expect(cleanKm("1,234 km")).toBe("1234");
    expect(cleanKm("-15")).toBe("15");
    expect(cleanKm("abc")).toBe("");
  });

  it("keeps one decimal point and one decimal place", () => {
    expect(cleanKm("12.3.4")).toBe("12.3");
    expect(cleanKm("12.345")).toBe("12.3");
  });
});
