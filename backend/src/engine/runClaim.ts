import { calculateLeg, LegResult } from "./ruleEngine";
import { checkClaimedDistance, DistanceCheckResult } from "./distanceCheck";
import { getRoutes, getRouteKms } from "./routeStub";
import type { Location } from "./tripTypeRules";

// What the form's location types map to in the rules table.
const TYPE_MAP: Record<string, Location> = {
  home: "home",
  "assigned-office": "assigned_office",
  "non-assigned-office": "non_assigned_office",
  "non-worksafebc": "non_wsbc_location",
  terminal: "travel_terminal",
};

export interface ClaimPoint {
  type: string; // form value, e.g. "non-worksafebc"
  address: string; // already turned into text (resolveLocation in the form)
  // [places] lat/lng handoff: set when the stop was picked from Google (or
  // copied from home / assigned office). Null when unknown / manual entry.
  // Austin: use for near-home (2+3) and near-office terminal checks.
  lat?: number | null;
  lng?: number | null;
  verifiedTerminal?: boolean; // Place types include airport / ferry / transit
}

export interface ClaimInput {
  route: ClaimPoint[];
  homeAddress: string;
  homeLat?: number | null;
  homeLng?: number | null;
  assignedOfficeAddress: string;
  assignedOfficeLat?: number | null;
  assignedOfficeLng?: number | null;
  date?: string; // [google-routes] added: "YYYY-MM-DD", kept for the claim
  odometer?: string; // distance driven, as typed; this is the claim
}

export interface LegReport {
  label: string; // "Origin to Stop 1"
  km: number | null;
  reason: string;
  drivenKm: number | null; // Google's distance for this leg
  ferryKm?: number; // ferry crossing on this leg, not reimbursed
}

export interface ClaimReport {
  legs: LegReport[];
  totalDrivenKm: number | null;
  totalReimbursableKm: number | null;
  distanceCheck: DistanceCheckResult;
}

const round = (n: number) => Math.round(n * 100) / 100;
const avg = (nums: number[]) => nums.reduce((s, n) => s + n, 0) / nums.length;
// [google-routes] was: export function runClaim(input: ClaimInput): ClaimReport {
export async function runClaim(input: ClaimInput): Promise<ClaimReport> {
  const { route, homeAddress, assignedOfficeAddress } = input;
  const tripDate = { date: input.date }; // [google-routes] date only; no departure times
  // [google-routes] was: getRouteKms(homeAddress, assignedOfficeAddress)[0];
  const homeRoutes = await getRouteKms(
    homeAddress,
    assignedOfficeAddress,
    tripDate,
  );
  const homeToAssigned =
    homeRoutes.length > 0 ? round(avg(homeRoutes)) : homeRoutes[0];

  const legs: LegReport[] = [];
  const shortest: number[] = [];
  const longest: number[] = [];
  let allHaveRoutes = true;

  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const label = `${i === 0 ? "Origin" : `Stop ${i}`} to Stop ${i + 1}`;
    const from = TYPE_MAP[a.type];
    const to = TYPE_MAP[b.type];
    // [google-routes] was: getRouteKms(a.address, b.address);
    const routes = await getRoutes(a.address, b.address, tripDate);

    if (!from || !to || routes.length === 0 || homeToAssigned === undefined) {
      allHaveRoutes = false;
      legs.push({
        label,
        km: null,
        reason: "Could not get a distance for this leg. Needs review.",
        drivenKm: null,
      });
      continue;
    }

    // Each leg uses the average of the routes Google returned.
    const legKm = round(avg(routes.map((r) => r.drivenKm)));
    const ferryKm = routes[0].ferryKm;
    // [google-routes] was: getRouteKms(assignedOfficeAddress, b.address)[0];
    const locationAddress = to === "home" ? a.address : b.address;
    const officeRoutes = await getRouteKms(
      assignedOfficeAddress,
      locationAddress,
      tripDate,
    );
    const officeToLocationKm =
      officeRoutes.length > 0 ? round(avg(officeRoutes)) : officeRoutes[0];
    const result: LegResult = calculateLeg(
      { from, to, legKm, officeToLocationKm },
      homeToAssigned,
    );
    const ferryNote =
      ferryKm > 0
        ? ` This route includes a ferry crossing of about ${ferryKm.toFixed(1)} km, which is not counted because only distance driven is reimbursed.`
        : "";
    legs.push({
      label,
      km: result.km,
      reason: result.reason + ferryNote,
      drivenKm: legKm,
      ...(ferryKm > 0 ? { ferryKm } : {}),
    });
  }

  const driven = Number(input.odometer ?? "");
  const distanceCheck: DistanceCheckResult =
    !allHaveRoutes ||
    legs.length === 0 ||
    !Number.isFinite(driven) ||
    (input.odometer ?? "").trim() === ""
      ? {
          status: "cannot_check",
          message: "Could not check the odometer distance against routes.",
        }
      : checkClaimedDistance(
          driven,
          round(legs.reduce((s, l) => s + (l.drivenKm ?? 0), 0)),
        );

  const done = legs.length > 0 && legs.every((l) => l.km !== null);
  return {
    legs,
    totalDrivenKm:
      allHaveRoutes && legs.length > 0
        ? round(legs.reduce((s, l) => s + (l.drivenKm ?? 0), 0))
        : null,
    totalReimbursableKm: done
      ? round(legs.reduce((s, l) => s + (l.km ?? 0), 0))
      : null,
    distanceCheck,
  };
}
