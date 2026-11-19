// Route options for a whole trip: origin, any stops, final destination.
//
// Google won't return alternative routes when stops are included in one
// request, so each leg is requested separately (in parallel) and the legs are
// then combined into up to 3 full-trip routes.
//
// Only the trip date is used (for the claim / results note). Departure times
// are not collected, so every leg is traffic-unaware.

import { getRouteOptions, routesMode, type RouteLookup, type RouteOption } from "./googleRoutes";
import { resolveDeparture, type Departure, type DepartureInput } from "./departureTime";

export const MAX_COMBINED_ROUTES = 3;

export interface TripPoint {
  type: string; // form location type, e.g. "home", "non-worksafebc"
  address: string; // already resolved to text by the form
}

export interface TripLeg {
  label: string; // "Origin to Stop 1"
  from: TripPoint;
  to: TripPoint;
  departure: Departure; // the departure time used for this leg
  options: RouteOption[]; // Google's order: default route first
  shortestIndex: number | null; // index into options
  fastestIndex: number | null;
  error: string | null;
}

export interface CombinedRoute {
  legChoices: number[]; // option index used for each leg
  distanceKm: number;
  durationMinutes: number;
  staticDurationMinutes: number;
}

export interface TripRoutes {
  departure: Departure; // the first leg's departure (the trip start)
  source: "google" | "mock";
  legs: TripLeg[];
  combinedRoutes: CombinedRoute[]; // fastest first; empty if any leg failed
  totalShortestKm: number | null; // every leg on its shortest option
  totalLongestKm: number | null; // every leg on its longest option
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const legLabel = (i: number) => `${i === 0 ? "Origin" : `Stop ${i}`} to Stop ${i + 1}`;

function indexOfBest(options: RouteOption[], by: (o: RouteOption) => number): number | null {
  if (options.length === 0) return null;
  let best = 0;
  options.forEach((o, i) => {
    if (by(o) < by(options[best])) best = i;
  });
  return best;
}

// Keeps the K fastest partial trips after each leg. Totals are sums, so this
// gives exactly the K fastest full trips without trying every combination.
export function combineLegs(
  legOptions: RouteOption[][],
  limit: number = MAX_COMBINED_ROUTES,
): CombinedRoute[] {
  if (legOptions.length === 0 || legOptions.some((o) => o.length === 0)) return [];

  let partial: CombinedRoute[] = [
    { legChoices: [], distanceKm: 0, durationMinutes: 0, staticDurationMinutes: 0 },
  ];
  for (const options of legOptions) {
    const next: CombinedRoute[] = [];
    for (const p of partial) {
      options.forEach((o, i) =>
        next.push({
          legChoices: [...p.legChoices, i],
          distanceKm: p.distanceKm + o.distanceKm,
          durationMinutes: p.durationMinutes + o.durationMinutes,
          staticDurationMinutes: p.staticDurationMinutes + o.staticDurationMinutes,
        }),
      );
    }
    next.sort((a, b) => a.durationMinutes - b.durationMinutes || a.distanceKm - b.distanceKm);
    partial = next.slice(0, limit);
  }
  return partial.map((r) => ({
    ...r,
    distanceKm: round2(r.distanceKm),
    durationMinutes: round2(r.durationMinutes),
    staticDurationMinutes: round2(r.staticDurationMinutes),
  }));
}

export async function getTripRoutes(
  points: TripPoint[],
  departureInput: DepartureInput = {},
): Promise<TripRoutes> {
  const tripDate = { date: departureInput.date };
  const pairs = points.slice(0, -1).map((from, i) => ({ from, to: points[i + 1], i }));
  const lookups: RouteLookup[] = await Promise.all(
    pairs.map(({ from, to }) => getRouteOptions(from.address, to.address, tripDate)),
  );

  const legs: TripLeg[] = pairs.map(({ from, to, i }) => {
    const { options, error, departure } = lookups[i];
    return {
      label: legLabel(i),
      from,
      to,
      departure,
      options,
      shortestIndex: indexOfBest(options, (o) => o.distanceMeters),
      fastestIndex: indexOfBest(options, (o) => o.durationMinutes),
      error,
    };
  });

  const allOk = legs.length > 0 && legs.every((l) => l.options.length > 0);
  const sumBy = (pick: (kms: number[]) => number) =>
    allOk ? round2(legs.reduce((s, l) => s + pick(l.options.map((o) => o.distanceKm)), 0)) : null;

  return {
    departure: lookups[0]?.departure ?? resolveDeparture(tripDate),
    source: lookups[0]?.source ?? routesMode(),
    legs,
    combinedRoutes: combineLegs(legs.map((l) => l.options)),
    totalShortestKm: sumBy((kms) => Math.min(...kms)),
    totalLongestKm: sumBy((kms) => Math.max(...kms)),
  };
}
