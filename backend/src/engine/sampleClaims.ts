// Made-up past claims so the anomaly checks have something to compare against.
// Synthetic only: no real employee data. The addresses are public places, so the
// Google Routes API can find them when testing with a real key.
// Replace with a database query later.
import type { ClaimRecord } from "./anomalyChecks";

const HOME = "555 Seymour St, Vancouver, BC"; // BCIT Downtown Campus, stands in for a home address
const OFFICE = "6951 Westminster Hwy, Richmond, BC"; // WorkSafeBC head office

export const SAMPLE_HISTORY: ClaimRecord[] = [
  {
    employee: "Test Employee",
    date: "2026-09-02",
    claimedKm: 24,
    route: [{ address: HOME }, { address: OFFICE }],
  },
  {
    employee: "Test Employee",
    date: "2026-09-09",
    claimedKm: 26,
    route: [{ address: HOME }, { address: "1055 Canada Pl, Vancouver, BC" }],
  },
  {
    employee: "Test Employee",
    date: "2026-09-16",
    claimedKm: 22,
    route: [{ address: HOME }, { address: "4700 Kingsway, Burnaby, BC" }],
  },
  {
    employee: "Test Employee",
    date: "2026-09-23",
    claimedKm: 28,
    route: [{ address: HOME }, { address: OFFICE }],
  },
];
