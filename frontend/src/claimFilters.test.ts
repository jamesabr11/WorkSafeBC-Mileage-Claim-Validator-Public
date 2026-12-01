import { describe, expect, it } from "vitest";
import type { ClaimSummary } from "./api";
import {
  DEFAULT_FILTERS,
  filterClaims,
  isDateRangeInvalid,
  reviewReasons,
  type ClaimFilters,
} from "./claimFilters";

const claim = (over: Partial<ClaimSummary>): ClaimSummary => ({
  claim_id: 1,
  employee_name: "Alex Kim",
  travel_date: "2026-10-15",
  business_purpose: "Meeting",
  odometer_distance_km: "40",
  total_driven_km: "40",
  reimbursable_distance_km: "40",
  reimbursement_rate: "0.68",
  reimbursement_amount: "27.20",
  distance_check_status: "ok",
  distance_check_message: null,
  flags: [],
  status: "Approved",
  created_at: "2026-10-16T00:00:00Z",
  ...over,
});

const claims = [
  claim({ claim_id: 1, employee_name: "Alex Kim", travel_date: "2026-10-01" }),
  claim({
    claim_id: 10,
    employee_name: "Sam Lee",
    travel_date: "2026-10-10",
    status: "Flagged",
    flags: [{ type: "high_mileage", message: "High" }],
  }),
  claim({
    claim_id: 21,
    employee_name: "Pat Roe",
    travel_date: "2026-10-20",
    status: "Flagged",
    distance_check_status: "outside_range",
    flags: [{ type: "weekend_travel", message: "Weekend" }],
  }),
];

const ids = (f: Partial<ClaimFilters>) =>
  filterClaims(claims, { ...DEFAULT_FILTERS, flaggedOnly: false, ...f }).map((c) => c.claim_id);

describe("filterClaims", () => {
  it("opens on flagged claims only", () => {
    expect(filterClaims(claims, DEFAULT_FILTERS).map((c) => c.claim_id)).toEqual([10, 21]);
  });

  it("searches employee names, ignoring case", () => {
    expect(ids({ search: "sam" })).toEqual([10]);
  });

  it("matches a numeric search to the exact claim ID", () => {
    expect(ids({ search: "1" })).toEqual([1]); // not 10 or 21
    expect(ids({ search: "21" })).toEqual([21]);
    expect(ids({ search: "999" })).toEqual([]);
  });

  it("filters by travel date range, inclusive", () => {
    expect(ids({ startDate: "2026-10-10", endDate: "2026-10-20" })).toEqual([10, 21]);
    expect(ids({ startDate: "2026-10-11" })).toEqual([21]);
    expect(ids({ endDate: "2026-10-01" })).toEqual([1]);
  });

  it("does not apply a backwards date range", () => {
    const f = { startDate: "2026-10-20", endDate: "2026-10-01" };
    expect(isDateRangeInvalid({ ...DEFAULT_FILTERS, ...f })).toBe(true);
    expect(ids(f)).toEqual([1, 10, 21]);
  });

  it("filters by anomaly type, including the distance check", () => {
    expect(ids({ anomalyType: "high_mileage" })).toEqual([10]);
    expect(ids({ anomalyType: "weekend_travel" })).toEqual([21]);
    expect(ids({ anomalyType: "distance_check" })).toEqual([21]);
  });

  it("combines filters", () => {
    expect(ids({ anomalyType: "weekend_travel", search: "pat", startDate: "2026-10-15" })).toEqual([21]);
    expect(ids({ anomalyType: "weekend_travel", search: "sam" })).toEqual([]);
  });
});

describe("reviewReasons", () => {
  it("keeps every stored flag for Accounting and adds a failed distance check", () => {
    expect(reviewReasons(claims[1]).map((r) => r.type)).toEqual(["high_mileage"]);
    expect(reviewReasons(claims[2]).map((r) => r.type)).toEqual(["distance_check", "weekend_travel"]);
  });
});
