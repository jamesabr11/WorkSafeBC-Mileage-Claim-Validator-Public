// Returns up to 3 route lengths in km for a trip (Google's default route
// first), or an empty list if Google fails.
// [google-routes] was a fake stand-in ("Swap this out when the Routes code is
// ready"). Now calls the real Google Routes code in googleRoutes.ts; with no
// API key it still returns the same 19 / 20 / 21 km as before.
// [google-routes] Now async (Google calls take time). Optional trip date is
// kept for the claim note; routes stay traffic-unaware without departure times.
import { getRouteOptions } from "./googleRoutes"; // [google-routes] added
import type { DepartureInput } from "./departureTime"; // [google-routes] added

// [google-routes] was: const FAKE_KM = 20;
// [google-routes] was: export function getRouteKms(_origin: string, _destination: string): number[] {
const round = (n: number) => Math.round(n * 100) / 100;
export interface RouteKm {
  drivenKm: number; // Google's distance minus any ferry crossing
  ferryKm: number; // 0 when the route has no ferry
}

// Up to 3 route options for a trip, Google's default route first, or an empty list if Google fails.
export async function getRoutes(
  origin: string,
  destination: string,
  departure: DepartureInput = {},
): Promise<RouteKm[]> {
  const lookup = await getRouteOptions(origin, destination, departure);
  return lookup.options.map((o) => ({
    drivenKm: round(Math.max(0, o.distanceKm - o.ferryKm)),
    ferryKm: round(o.ferryKm),
  }));
}
export async function getRouteKms(
  origin: string,
  destination: string,
  departure: DepartureInput = {}, // [google-routes] added
): Promise<number[]> {
  // [google-routes] was: return [FAKE_KM - 1, FAKE_KM, FAKE_KM + 1];
  return (await getRoutes(origin, destination, departure)).map(
    (r) => r.drivenKm,
  );
}
