import { calculateLeg, LegResult } from "./ruleEngine";
import { checkClaimedDistance, DistanceCheckResult } from "./distanceCheck";
import { getRouteKms } from "./routeStub";
import type { Location } from "./tripTypeRules";
import { legDepartureInput } from "./tripRoutes"; // [stop-times] added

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
  departureTime?: string; // [stop-times] added: "HH:mm" the employee left this point
}

export interface ClaimInput {
  route: ClaimPoint[];
  homeAddress: string;
  assignedOfficeAddress: string;
  claimedDistance: string; // total for the whole trip, as typed
  date?: string; // [google-routes] added: "YYYY-MM-DD", for traffic estimates
  departureTime?: string; // [google-routes] added: "HH:mm", used when a point has no departureTime
  odometer?: string; // distance driven, as typed
}

export interface LegReport {
  label: string; // "Origin to Stop 1"
  km: number | null;
  reason: string;
  drivenKm: number | null; // Google's distance for this leg
}

export interface ClaimReport {
  legs: LegReport[];
  totalDrivenKm: number | null;
  totalReimbursableKm: number | null;
  distanceCheck: DistanceCheckResult;
}

const round = (n: number) => Math.round(n * 100) / 100;

// [google-routes] was: export function runClaim(input: ClaimInput): ClaimReport {
export async function runClaim(input: ClaimInput): Promise<ClaimReport> {
  const { route, homeAddress, assignedOfficeAddress } = input;
  const departure = { date: input.date, departureTime: input.departureTime }; // [google-routes] added
  // [stop-times] added: the trip starts when the employee left the origin
  const tripStart = route[0]
    ? legDepartureInput(route[0], departure)
    : departure;
  // [google-routes] was: getRouteKms(homeAddress, assignedOfficeAddress)[0];
  // [stop-times] was: getRouteKms(homeAddress, assignedOfficeAddress, departure)
  const homeToAssigned = (
    await getRouteKms(homeAddress, assignedOfficeAddress, tripStart)
  )[0];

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
    const legDeparture = legDepartureInput(a, departure); // [stop-times] added: when the employee left point a
    // [google-routes] was: getRouteKms(a.address, b.address);
    // [stop-times] was: getRouteKms(a.address, b.address, departure)
    const routes = await getRouteKms(a.address, b.address, legDeparture);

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

    shortest.push(Math.min(...routes));
    longest.push(Math.max(...routes));

    // The form has one claimed total, so each leg uses Google's first (default) route.
    const legKm = routes[0];
    // [google-routes] was: getRouteKms(assignedOfficeAddress, b.address)[0];
    // [stop-times] was: getRouteKms(assignedOfficeAddress, b.address, departure)
    const officeToLocationKm = (
      await getRouteKms(assignedOfficeAddress, b.address, legDeparture)
    )[0];
    const result: LegResult = calculateLeg(
      { from, to, legKm, officeToLocationKm },
      homeToAssigned,
    );
    legs.push({ label, km: result.km, reason: result.reason, drivenKm: legKm });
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
      : checkClaimedDistance(driven, [
          round(shortest.reduce((s, n) => s + n, 0)),
          round(longest.reduce((s, n) => s + n, 0)),
        ]);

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
