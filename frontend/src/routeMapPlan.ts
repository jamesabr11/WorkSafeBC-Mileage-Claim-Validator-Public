import type { TripRoutes } from "./api";

export interface MapStop {
  label: string; // marker text: A, 1, 2 … B
  address: string;
}

export interface MapPlan {
  paths: string[]; // one encoded polyline per leg, in trip order
  stops: MapStop[]; // paths.length + 1 entries, in trip order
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
  const last = addresses.length - 1;
  const stops = addresses.map((address, i) => ({
    label: i === 0 ? "A" : i === last ? "B" : String(i),
    address,
  }));
  return { paths, stops };
}
