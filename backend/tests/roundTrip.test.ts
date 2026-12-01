// A round trip reaches the backend as an ordinary route that ends where it began
// (Home -> Non-assigned office -> Home), so the existing rules apply leg by leg.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { clearRouteCache } from "../src/engine/googleRoutes";
import { runClaim } from "../src/engine/runClaim";
import { validateClaim } from "../src/validation/validateClaim";
import type { Claim } from "../src/validation/claimSchema";

beforeEach(() => {
  clearRouteCache();
  delete process.env.GOOGLE_MAPS_API_KEY;
  delete process.env.ROUTES_MODE;
});

const home = "1 Home St, Vancouver, BC";
const office = "2 Assigned Rd, Surrey, BC";
const other = "3 Other Ave, Burnaby, BC";

test("round trip has an outbound and a return leg, totalled together", async () => {
  const report = await runClaim({
    route: [
      { type: "home", address: home },
      { type: "non-assigned-office", address: other },
      { type: "home", address: home },
    ],
    homeAddress: home,
    assignedOfficeAddress: office,
    date: "2026-10-15",
    odometer: "60",
  });

  assert.equal(report.legs.length, 2);
  assert.match(report.legs[1].reason, /./);
  assert.equal(report.legs[1].reason.includes("No rule"), false); // non-assigned office -> home has a rule
  assert.equal(
    report.totalDrivenKm,
    Math.round(report.legs.reduce((s, l) => s + (l.drivenKm ?? 0), 0) * 100) / 100,
  );
  assert.equal(report.legs.every((l) => l.km !== null), true);
});

test("validateClaim accepts a route that returns home and keeps the 850 km warning on the total", () => {
  const claim: Claim = {
    name: "Alex Kim",
    homeAddress: home,
    homeAddressPlaceId: "p",
    assignedOffice: "surrey",
    date: "2026-10-15",
    purpose: "Meeting",
    route: [
      { type: "home", location: "" },
      { type: "non-assigned-office", location: "burnaby" },
      { type: "home", location: "" },
    ],
    odometer: "900",
  };
  const result = validateClaim(claim);
  assert.equal(result.errors.length, 0);
  assert.equal(result.warnings.some((w) => w.field === "odometer"), true);
});
