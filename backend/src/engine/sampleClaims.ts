// Made-up past claims so the anomaly checks have something to compare against.
// Synthetic only: no real WorkSafeBC or employee data. Replace with a database query later.
import type { ClaimRecord } from "./anomalyChecks";

export const SAMPLE_HISTORY: ClaimRecord[] = [
  {
    employee: "Test Employee",
    date: "2026-09-02",
    claimedKm: 24,
    route: [{ address: "1 Test Home St" }, { address: "Abbotsford office" }],
  },
  {
    employee: "Test Employee",
    date: "2026-09-09",
    claimedKm: 26,
    route: [{ address: "1 Test Home St" }, { address: "Port Moody office" }],
  },
  {
    employee: "Test Employee",
    date: "2026-09-16",
    claimedKm: 22,
    route: [{ address: "1 Test Home St" }, { address: "Home Depot" }],
  },
  {
    employee: "Test Employee",
    date: "2026-09-23",
    claimedKm: 28,
    route: [{ address: "1 Test Home St" }, { address: "Abbotsford office" }],
  },
];
