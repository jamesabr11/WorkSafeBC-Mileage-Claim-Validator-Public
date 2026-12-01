// Google Routes API client: up to 3 driving routes between two addresses.
//
// Settings (backend/.env):
//   GOOGLE_MAPS_API_KEY  server-side key restricted to the Routes API
//   ROUTES_MODE          "google" or "mock". Defaults to "google" when a key
//                        is set, otherwise "mock" (no key, no cost)

import {
  resolveDeparture,
  type Departure,
  type DepartureInput,
} from "./departureTime";

const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_CACHE_ENTRIES = 500;

// Google only returns the fields listed here, and bills by them.
const FIELD_MASK = [
  "routes.distanceMeters",
  "routes.duration",
  "routes.staticDuration",
  "routes.description",
  "routes.routeLabels",
  "routes.warnings",
  "routes.polyline.encodedPolyline",
  "routes.legs.steps.distanceMeters",
  "routes.legs.steps.navigationInstruction.maneuver",
].join(",");

export interface RouteOption {
  distanceKm: number;
  distanceMeters: number;
  ferryKm: number; // part of distanceKm that is a ferry crossing (0 if none)
  durationMinutes: number; // with traffic when trafficAware, otherwise same as static
  staticDurationMinutes: number; // without traffic
  trafficDelayMinutes: number;
  description: string; // e.g. "BC-1 E"
  labels: string[]; // e.g. ["DEFAULT_ROUTE"] or ["DEFAULT_ROUTE_ALTERNATE"]
  warnings: string[];
  encodedPolyline: string | null; // for drawing the route on a map
}

export interface RouteLookup {
  origin: string;
  destination: string;
  options: RouteOption[]; // Google's order: the default route first. Empty on failure
  departure: Departure;
  source: "google" | "mock";
  error: string | null; // plain-language reason when options is empty
}

interface GoogleRoute {
  distanceMeters?: number;
  duration?: string; // "1234s"
  staticDuration?: string;
  description?: string;
  routeLabels?: string[];
  warnings?: string[];
  polyline?: { encodedPolyline?: string };
  legs?: {
    steps?: {
      distanceMeters?: number;
      navigationInstruction?: { maneuver?: string };
    }[];
  }[];
}

interface GoogleResponse {
  routes?: GoogleRoute[];
  error?: { message?: string; status?: string };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const secondsOf = (d: string | undefined) => (d ? parseFloat(d) : 0);
// Steps where the vehicle is carried instead of driven
const FERRY_MANEUVERS = new Set(["FERRY", "FERRY_TRAIN"]);

function ferryMetersOf(route: GoogleRoute): number {
  let meters = 0;
  for (const leg of route.legs ?? []) {
    for (const step of leg.steps ?? []) {
      if (FERRY_MANEUVERS.has(step.navigationInstruction?.maneuver ?? ""))
        meters += step.distanceMeters ?? 0;
    }
  }
  return meters;
}

export function routesMode(): "google" | "mock" {
  const mode = process.env.ROUTES_MODE?.trim().toLowerCase();
  if (mode === "mock" || mode === "google") return mode;
  return process.env.GOOGLE_MAPS_API_KEY ? "google" : "mock";
}

export function toRouteOption(route: GoogleRoute): RouteOption {
  const meters = route.distanceMeters ?? 0;
  const withTraffic = secondsOf(route.duration);
  const withoutTraffic = secondsOf(route.staticDuration) || withTraffic;
  return {
    distanceKm: round2(meters / 1000),
    distanceMeters: meters,
    ferryKm: round2(ferryMetersOf(route) / 1000),
    durationMinutes: round2(withTraffic / 60),
    staticDurationMinutes: round2(withoutTraffic / 60),
    trafficDelayMinutes: round2(Math.max(0, withTraffic - withoutTraffic) / 60),
    description: route.description ?? "",
    labels: route.routeLabels ?? [],
    warnings: route.warnings ?? [],
    encodedPolyline: route.polyline?.encodedPolyline ?? null,
  };
}

// Same 19 / 20 / 21 km the original stub returned, so the rules engine
// behaves the same without a key.
function mockOptions(departure: Departure): RouteOption[] {
  return [19, 20, 21].map((km, i) =>
    toRouteOption({
      distanceMeters: km * 1000,
      duration: `${km * (departure.trafficAware ? 72 : 60)}s`,
      staticDuration: `${km * 60}s`,
      description: `Mock route ${i + 1}`,
      routeLabels: [i === 0 ? "DEFAULT_ROUTE" : "DEFAULT_ROUTE_ALTERNATE"],
    }),
  );
}

async function callGoogle(
  origin: string,
  destination: string,
  departure: Departure,
): Promise<{ options: RouteOption[]; error: string | null }> {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) {
    return {
      options: [],
      error: "The Google Maps API key isn't set on the server.",
    };
  }

  const body: Record<string, unknown> = {
    origin: { address: origin },
    destination: { address: destination },
    travelMode: "DRIVE",
    routingPreference: departure.trafficAware
      ? "TRAFFIC_AWARE"
      : "TRAFFIC_UNAWARE",
    computeAlternativeRoutes: true,
    languageCode: "en-CA",
    regionCode: "ca",
    units: "METRIC",
  };
  if (departure.trafficAware && departure.sentToGoogle) {
    body.departureTime = departure.sentToGoogle;
  }

  let res: Response;
  try {
    res = await fetch(ROUTES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": FIELD_MASK,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    return {
      options: [],
      error: `Couldn't reach Google Routes: ${(err as Error).message}`,
    };
  }

  const data = (await res.json().catch(() => ({}))) as GoogleResponse;
  if (!res.ok) {
    const detail = data.error?.message ?? `HTTP ${res.status}`;
    return { options: [], error: `Google Routes returned an error: ${detail}` };
  }
  if (!data.routes || data.routes.length === 0) {
    return {
      options: [],
      error: `Google couldn't find a driving route from "${origin}" to "${destination}". Check both addresses.`,
    };
  }
  return { options: data.routes.map(toRouteOption), error: null };
}

// The rules engine asks for the same pairs several times per claim
// (e.g. home to assigned office), so identical requests share one call.
const cache = new Map<string, Promise<RouteLookup>>();

export function clearRouteCache(): void {
  cache.clear();
}

export function getRouteOptions(
  origin: string,
  destination: string,
  departureInput: DepartureInput = {},
): Promise<RouteLookup> {
  const departure = resolveDeparture(departureInput);
  const source = routesMode();
  const from = origin.trim();
  const to = destination.trim();
  const key = [
    source,
    from.toLowerCase(),
    to.toLowerCase(),
    departure.sentToGoogle ?? "no-traffic",
  ].join("|");

  const cached = cache.get(key);
  if (cached) return cached;

  const lookup = (async (): Promise<RouteLookup> => {
    const base = { origin: from, destination: to, departure, source };
    if (!from || !to) {
      return {
        ...base,
        options: [],
        error: "Both a start and an end address are needed.",
      };
    }
    if (source === "mock") {
      return { ...base, options: mockOptions(departure), error: null };
    }
    const { options, error } = await callGoogle(from, to, departure);
    return { ...base, options, error };
  })();

  if (cache.size >= MAX_CACHE_ENTRIES) {
    cache.delete(cache.keys().next().value as string);
  }
  cache.set(key, lookup);
  lookup.then((r) => {
    if (r.error) cache.delete(key); // let the next request retry
  });
  return lookup;
}
