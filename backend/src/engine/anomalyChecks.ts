// Tier 1 anomaly checks: simple rules that flag a claim for a reviewer.
// A flag never rejects a claim, it only advises (per the sponsor's story).
// All the numbers below are team placeholders, not confirmed by the sponsor.

export const DUPLICATE_KM_MARGIN = 1; // same trip if distances are within this many km
export const HIGH_MILEAGE_MULTIPLIER = 2; // flag if more than 2x the employee's average
export const MIN_HISTORY_FOR_HIGH_MILEAGE = 3; // need at least this many past claims

export interface ClaimRecord {
  employee: string; // name as typed on the form
  date: string; // YYYY-MM-DD
  route: { address: string }[]; // stops in order
  claimedKm: number;
}

export interface Flag {
  type: "duplicate" | "possible_duplicate" | "high_mileage";
  message: string;
}

const clean = (s: string) => s.trim().toLowerCase();
const addresses = (c: ClaimRecord) => c.route.map((p) => clean(p.address));

export function checkAnomalies(
  claim: ClaimRecord,
  history: ClaimRecord[],
): Flag[] {
  const flags: Flag[] = [];
  const mine = history.filter(
    (h) => clean(h.employee) === clean(claim.employee),
  );

  // Duplicates: same employee and date, same start and end.
  const claimAddrs = addresses(claim);
  for (const past of mine) {
    if (past.date !== claim.date) continue;
    const pastAddrs = addresses(past);
    const sameEnds =
      claimAddrs[0] === pastAddrs[0] &&
      claimAddrs[claimAddrs.length - 1] === pastAddrs[pastAddrs.length - 1];
    if (!sameEnds) continue;

    const sameRoute = claimAddrs.join("|") === pastAddrs.join("|");
    const sameKm =
      Math.abs(claim.claimedKm - past.claimedKm) <= DUPLICATE_KM_MARGIN;
    if (sameRoute && sameKm) {
      flags.push({
        type: "duplicate",
        message: `This looks like a duplicate of an earlier claim on ${past.date} (same route, ${past.claimedKm} km).`,
      });
    } else {
      flags.push({
        type: "possible_duplicate",
        message: `Another claim on ${past.date} has the same start and end (${past.claimedKm} km). Check this isn't the same trip.`,
      });
    }
  }

  // High mileage: much more than this employee's usual claim.
  if (mine.length >= MIN_HISTORY_FOR_HIGH_MILEAGE) {
    const average = mine.reduce((sum, h) => sum + h.claimedKm, 0) / mine.length;
    if (claim.claimedKm > average * HIGH_MILEAGE_MULTIPLIER) {
      flags.push({
        type: "high_mileage",
        message: `${claim.claimedKm} km is more than ${HIGH_MILEAGE_MULTIPLIER}x this employee's usual claim (average ${average.toFixed(1)} km).`,
      });
    }
  }

  return flags;
}
