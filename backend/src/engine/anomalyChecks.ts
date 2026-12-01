// Tier 1 anomaly checks: simple rules that flag a claim for a reviewer.
// A flag never rejects a claim, it only advises (per the sponsor's story).
// All the numbers below are team placeholders, not confirmed by the sponsor.
import Holidays from "date-holidays";
import {
  checkNearbyStops,
  type NearbyFlag,
  type OfficeGeo,
} from "./nearbyChecks";
export const DUPLICATE_KM_MARGIN = 5; // same trip if distances are within this many km
export const HIGH_MILEAGE_MULTIPLIER = 1.2; // flag if more than 20% above the employee's average
export const MIN_HISTORY_FOR_HIGH_MILEAGE = 3; // need at least this many past claims

export interface ClaimRecord {
  employee: string; // name as typed on the form
  date: string; // YYYY-MM-DD
  route: {
    address: string;
    // Geo handoff from Places / office geocode for nearby checks
    type?: string;
    lat?: unknown;
    lng?: unknown;
    verifiedTerminal?: boolean;
  }[]; // stops in order
  claimedKm: number;
  home?: { lat?: unknown; lng?: unknown }; // only on the claim being checked
  // Filled on demand for offices on this claim (DB or Places lookup)
  offices?: OfficeGeo[];
}

const bc = new Holidays("CA", "BC");

// True for BC statutory holidays. Sept 30 is listed by the package as an
// "observance", but BC treats it as a statutory holiday, so it's counted here.
function isBcHoliday(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return false;
  const found = bc.isHoliday(new Date(y, m - 1, d, 12));
  return (
    Array.isArray(found) &&
    found.some(
      (h) => h.type === "public" || h.name.includes("Truth and Reconciliation"),
    )
  );
}
export interface Flag {
  type:
    | "duplicate"
    | "possible_duplicate"
    | "high_mileage"
    | "weekend_travel"
    | "holiday_travel"
    | NearbyFlag["type"]
    | "unverified_terminal";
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

  // High mileage: more than 20% above this employee’s usual claim.
  if (mine.length >= MIN_HISTORY_FOR_HIGH_MILEAGE) {
    const average = mine.reduce((sum, h) => sum + h.claimedKm, 0) / mine.length;
    if (claim.claimedKm > average * HIGH_MILEAGE_MULTIPLIER) {
      flags.push({
        type: "high_mileage",
        message: `${claim.claimedKm} km is more than ${Math.round((HIGH_MILEAGE_MULTIPLIER - 1) * 100)}% above this employee's usual claim (average ${average.toFixed(1)} km).`,
      });
    }
  }
  const day = new Date(`${claim.date}T12:00:00Z`).getUTCDay(); // 0 = Sunday, 6 = Saturday
  if (isBcHoliday(claim.date)) {
    flags.push({
      type: "holiday_travel",
      message: "This trip is on a BC statutory holiday.",
    });
  } else if (day === 0 || day === 6) {
    flags.push({
      type: "weekend_travel",
      message: "This trip is on a weekend.",
    });
  }
  flags.push(
    ...checkNearbyStops(
      claim.route.map((p) => ({ type: p.type ?? "", lat: p.lat, lng: p.lng })),
      claim.home ?? {},
      claim.offices ?? [],
    ),
  );
  claim.route.forEach((p, i) => {
    if (p.type === "terminal" && p.verifiedTerminal !== true) {
      flags.push({
        type: "unverified_terminal",
        message: `Stop ${i + 1} is a travel terminal that was not picked from the airport, ferry or station list. Check that it is a real terminal.`,
      });
    }
  });
  return flags;
}
