// Employee-facing output: POST /api/validate answers with the runClaim report as is,
// so that report must never carry Accounting's anomaly or review flags.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { clearRouteCache } from "../src/engine/googleRoutes";
import { runClaim } from "../src/engine/runClaim";

beforeEach(() => {
  clearRouteCache();
  delete process.env.GOOGLE_MAPS_API_KEY;
  delete process.env.ROUTES_MODE;
});

test("the employee report has the mileage results and no flags", async () => {
  const report = await runClaim({
    route: [
      { type: "home", address: "1 Home St, Vancouver, BC" },
      { type: "assigned-office", address: "2 Office Rd, Burnaby, BC" },
    ],
    homeAddress: "1 Home St, Vancouver, BC",
    assignedOfficeAddress: "2 Office Rd, Burnaby, BC",
    date: "2026-10-15",
    odometer: "900", // would trip the high-mileage flag for Accounting
  });

  assert.ok(Array.isArray(report.legs));
  assert.ok("totalDrivenKm" in report && "totalReimbursableKm" in report);
  assert.equal("flags" in report, false);
});
