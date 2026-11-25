import type { TripRoutes } from "./api";

export interface MapStop {
  label: string; // marker text: A, 1, 2 … B
  address: string;
}

export interface MapPlan {
  paths: string[]; // one encoded polyline per leg, in trip order
  stops: MapStop[]; // paths.length + 1 entries, in trip order (one fewer when the trip returns)
  returnFrom: number | null; // index of the first path of the way back, null on a one-way trip
}

// What to draw: each leg's default route (options[0]), the one the claim is
// billed on. Null when any leg is missing a polyline (error or mock mode).
export function planMap(routes: TripRoutes): MapPlan | null {
  const { legs } = routes;
  if (legs.length === 0) return null;
  const paths: string[] = [];
  for (const leg of legs) {
    const line = leg.error ? null : leg.options[0]?.encodedPolyline;
    if (!line) return null;
    paths.push(line);
  }
  const addresses = [legs[0].from.address, ...legs.map((l) => l.to.address)];
  return buildPlan(paths, addresses);
}

// A trip that ends where it began (a round trip) draws its last leg as the way
// back and drops the closing marker, which would sit on top of A.
function buildPlan(paths: string[], addresses: string[]): MapPlan {
  const norm = (a: string) => a.trim().toLowerCase();
  const returns = paths.length >= 2 && norm(addresses[0]) === norm(addresses[addresses.length - 1]);
  return {
    paths,
    stops: labelStops(returns ? addresses.slice(0, -1) : addresses),
    returnFrom: returns ? paths.length - 1 : null,
  };
}

function labelStops(addresses: string[]): MapStop[] {
  const last = addresses.length - 1;
  return addresses.map((address, i) => ({
    label: i === 0 ? "A" : i === last ? "B" : String(i),
    address,
  }));
}

// The same plan for a saved claim (Review claims page): each stop holds the
// route line to the next stop, saved when the claim was submitted. Null when
// any leg has no saved line (mock mode, or a claim saved before lines were kept).
export function planSavedRoute(
  stops: { location: string; leg_polyline: string | null }[],
): MapPlan | null {
  if (stops.length < 2) return null;
  const paths: string[] = [];
  for (const stop of stops.slice(0, -1)) {
    if (!stop.leg_polyline) return null;
    paths.push(stop.leg_polyline);
  }
  return buildPlan(paths, stops.map((s) => s.location));
}
