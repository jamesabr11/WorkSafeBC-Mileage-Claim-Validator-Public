// Accounting's claim-list rules, kept apart from the React page so they can be tested.

import type { ClaimSummary, StoredFlag } from "./api";

export const FLAG_LABELS: Record<string, string> = {
  duplicate: "Duplicate claim",
  possible_duplicate: "Possible duplicate",
  high_mileage: "High mileage",
  weekend_travel: "Weekend travel",
  holiday_travel: "Statutory holiday",
  manual_address: "Address entered by hand",
  distance_check: "Distance check",
};

export const DISTANCE_CHECK_LABELS: Record<string, string> = {
  ok: "Matches the calculated distance",
  outside_range: "Outside the expected range",
  cannot_check: "Could not be checked",
};

// Everything that made a claim "Flagged": its stored flags, plus a failed distance
// check, which flags the claim (see savePassingClaim in backend/src/db.ts) but
// isn't stored in the flags column.
export function reviewReasons(claim: ClaimSummary): StoredFlag[] {
  if (claim.distance_check_status === "ok") return claim.flags;
  const label =
    DISTANCE_CHECK_LABELS[claim.distance_check_status] ?? claim.distance_check_status;
  return [
    {
      type: "distance_check",
      message: claim.distance_check_message
        ? `${label}. ${claim.distance_check_message}`
        : `${label}.`,
    },
    ...claim.flags,
  ];
}

export interface ClaimFilters {
  flaggedOnly: boolean;
  search: string;
  startDate: string; // "YYYY-MM-DD" or ""
  endDate: string;
  anomalyType: string; // a FLAG_LABELS key or ""
}

// What "Clear filters" goes back to: the page's opening view
export const DEFAULT_FILTERS: ClaimFilters = {
  flaggedOnly: true,
  search: "",
  startDate: "",
  endDate: "",
  anomalyType: "",
};

export const isDateRangeInvalid = ({ startDate, endDate }: ClaimFilters) =>
  startDate !== "" && endDate !== "" && startDate > endDate;

// All filters combine. While the date range is backwards the dates are not
// applied (the page shows an error), rather than silently emptying the list.
// travel_date is "YYYY-MM-DD" from the API, so plain string comparison is correct.
export function filterClaims(claims: ClaimSummary[], f: ClaimFilters): ClaimSummary[] {
  const term = f.search.trim().toLowerCase();
  const isId = /^\d+$/.test(term);
  const useDates = !isDateRangeInvalid(f);

  return claims.filter((c) => {
    if (f.flaggedOnly && c.status !== "Flagged") return false;
    if (term) {
      // A number is a claim ID and must match exactly ("1" is not claim 10)
      const byName = (c.employee_name ?? "").toLowerCase().includes(term);
      if (!(byName || (isId && c.claim_id === Number(term)))) return false;
    }
    if (useDates && f.startDate && c.travel_date < f.startDate) return false;
    if (useDates && f.endDate && c.travel_date > f.endDate) return false;
    if (f.anomalyType && !reviewReasons(c).some((r) => r.type === f.anomalyType)) return false;
    return true;
  });
}
