// On-demand lat/lng for WorkSafeBC offices used on a claim.
//
// Only the offices that appear on the claim (assigned office and any
// non-assigned office stops) are resolved — never the full office list.
//
// Persistence:
//   1. Use coords already on the claim / hardcoded on the office list
//   2. Read lat/lng from the offices table when the DB is available
//   3. Otherwise call Places Text Search, then store the result in the DB
//
// If the DB is down or not configured, fall back to a plain API lookup with
// no caching (so a claim still gets coords when possible). Failures return
// null and never block a claim.
//
// Uses Places API (New) Text Search with GOOGLE_PLACES_API_KEY.
// PLACES_MODE=mock returns sample coords without calling Google.

import { officeById, type Office } from "../validation/offices";
import { placesMode } from "./googlePlaces";

const SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
const REQUEST_TIMEOUT_MS = 5_000;

export interface OfficeCoord {
  lat: number;
  lng: number;
}

// Rough stand-ins for local mock work (not surveyed pin-perfect).
const MOCK_OFFICE_COORDS: Record<string, OfficeCoord> = {
  abbotsford: { lat: 49.0504, lng: -122.3045 },
  burnaby: { lat: 49.2488, lng: -122.9805 },
  "port-moody": { lat: 49.2781, lng: -122.8320 },
  surrey: { lat: 49.1570, lng: -122.7800 },
  richmond: { lat: 49.1710, lng: -123.1380 },
  courtenay: { lat: 49.6870, lng: -124.9940 },
  nanaimo: { lat: 49.1330, lng: -123.9350 },
  victoria: { lat: 48.4680, lng: -123.3760 },
  kamloops: { lat: 50.6740, lng: -120.3270 },
  kelowna: { lat: 49.8880, lng: -119.4960 },
  nelson: { lat: 49.4930, lng: -117.2950 },
  "fort-st-john": { lat: 56.2520, lng: -120.8460 },
  "prince-george": { lat: 53.9170, lng: -122.7490 },
  terrace: { lat: 54.5180, lng: -128.6030 },
};

type DbAccess = {
  configured: () => boolean;
  get: (officeId: string) => Promise<OfficeCoord | null>;
  save: (officeId: string, coord: OfficeCoord) => Promise<void>;
};

const unavailableDb: DbAccess = {
  configured: () => false,
  get: async () => null,
  save: async () => {},
};

let testDbAccess: DbAccess | null = null;
let liveDbAccess: DbAccess | null = null;

/** Test helper only — pass null to restore the real (lazy) DB helpers. */
export function setOfficeGeocodeDbAccessForTests(access: DbAccess | null): void {
  testDbAccess = access;
}

async function getDbAccess(): Promise<DbAccess> {
  if (testDbAccess) return testDbAccess;
  if (liveDbAccess) return liveDbAccess;
  try {
    const db = await import("../db");
    liveDbAccess = {
      configured: db.dbConfigured,
      get: db.getOfficeCoords,
      save: db.saveOfficeCoords,
    };
  } catch (err) {
    console.error(
      `Office geocode: DB module unavailable, using on-demand only: ${(err as Error).message}`,
    );
    liveDbAccess = unavailableDb;
  }
  return liveDbAccess;
}

function staticCoord(office: Office): OfficeCoord | null {
  if (
    typeof office.lat === "number" &&
    typeof office.lng === "number" &&
    Number.isFinite(office.lat) &&
    Number.isFinite(office.lng)
  ) {
    return { lat: office.lat, lng: office.lng };
  }
  return null;
}

async function lookupAddress(address: string): Promise<OfficeCoord | null> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) {
    console.error("Office geocode: GOOGLE_PLACES_API_KEY isn't set");
    return null;
  }

  let res: Response;
  try {
    res = await fetch(SEARCH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.location",
      },
      body: JSON.stringify({
        textQuery: address,
        regionCode: "CA",
        maxResultCount: 1,
        languageCode: "en-CA",
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`Office geocode: couldn't reach Google: ${(err as Error).message}`);
    return null;
  }

  const data = (await res.json().catch(() => ({}))) as {
    places?: { location?: { latitude?: number; longitude?: number } }[];
    error?: { message?: string };
  };
  if (!res.ok) {
    console.error(
      `Office geocode: HTTP ${res.status}: ${data.error?.message ?? "no details"}`,
    );
    return null;
  }

  const loc = data.places?.[0]?.location;
  const lat = loc?.latitude;
  const lng = loc?.longitude;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  return { lat, lng };
}

async function readDbCoords(officeId: string): Promise<{
  available: boolean;
  coord: OfficeCoord | null;
}> {
  const db = await getDbAccess();
  if (!db.configured()) return { available: false, coord: null };
  try {
    const coord = await db.get(officeId);
    return { available: true, coord };
  } catch (err) {
    console.error(
      `Office geocode: DB read failed, using on-demand lookup: ${(err as Error).message}`,
    );
    return { available: false, coord: null };
  }
}

async function writeDbCoords(officeId: string, coord: OfficeCoord): Promise<void> {
  const db = await getDbAccess();
  if (!db.configured()) return;
  try {
    await db.save(officeId, coord);
  } catch (err) {
    console.error(
      `Office geocode: DB write failed (coords still used for this claim): ${(err as Error).message}`,
    );
  }
}

async function lookupFresh(officeId: string, address: string): Promise<OfficeCoord | null> {
  if (placesMode() === "mock") return MOCK_OFFICE_COORDS[officeId] ?? null;
  return lookupAddress(address);
}

/**
 * Resolve one office. Prefers DB storage; falls back to a one-shot API call
 * with no memory cache when the DB is unavailable. Never throws.
 */
export async function resolveOfficeCoords(
  officeId: string,
): Promise<OfficeCoord | null> {
  const id = officeId.trim();
  if (!id) return null;

  const office = officeById(id);
  if (!office) return null;

  const fromList = staticCoord(office);
  if (fromList) return fromList;

  const fromDb = await readDbCoords(id);
  if (fromDb.available && fromDb.coord) return fromDb.coord;

  const found = await lookupFresh(id, office.address);
  if (found && fromDb.available) {
    // Only persist when the DB is reachable (so the next claim can skip Google)
    await writeDbCoords(id, found);
  }
  return found;
}

export interface ClaimOfficeFields {
  assignedOffice?: unknown;
  assignedOfficeLat?: unknown;
  assignedOfficeLng?: unknown;
  route?: unknown;
}

function asFinite(n: unknown): number | null {
  if (n === undefined || n === null || n === "") return null;
  const v = Number(n);
  return Number.isFinite(v) ? v : null;
}

function hasCoords(lat: unknown, lng: unknown): boolean {
  return asFinite(lat) !== null && asFinite(lng) !== null;
}

/** Office ids on this claim that still need a lookup. */
function officeIdsNeedingLookup(claim: ClaimOfficeFields): string[] {
  const ids = new Set<string>();
  const assigned = String(claim.assignedOffice ?? "").trim();
  if (assigned && !hasCoords(claim.assignedOfficeLat, claim.assignedOfficeLng)) {
    ids.add(assigned);
  }

  const route = Array.isArray(claim.route) ? claim.route : [];
  for (const point of route) {
    const p = point as {
      type?: unknown;
      location?: unknown;
      lat?: unknown;
      lng?: unknown;
    };
    if (hasCoords(p.lat, p.lng)) continue;
    const type = String(p?.type ?? "");
    if (type === "assigned-office" && assigned) ids.add(assigned);
    if (type === "non-assigned-office") {
      const loc = String(p?.location ?? "").trim();
      if (loc) ids.add(loc);
    }
  }
  return [...ids];
}

/**
 * Fill missing office lat/lng on the claim using DB + on-demand lookups.
 * Does not geocode the full office catalog — only ids present on this claim
 * that are still missing coords. Preserves coords already sent by the client.
 */
export async function fillClaimOfficeCoords<T extends ClaimOfficeFields>(
  claim: T,
): Promise<
  T & {
    assignedOfficeLat: number | null;
    assignedOfficeLng: number | null;
    route: Record<string, unknown>[];
  }
> {
  const ids = officeIdsNeedingLookup(claim);
  const resolved = new Map<string, OfficeCoord | null>();
  await Promise.all(
    ids.map(async (id) => {
      resolved.set(id, await resolveOfficeCoords(id));
    }),
  );

  const assignedId = String(claim.assignedOffice ?? "").trim();
  const assignedCoord = assignedId ? resolved.get(assignedId) ?? null : null;
  const assignedOfficeLat =
    asFinite(claim.assignedOfficeLat) ?? assignedCoord?.lat ?? null;
  const assignedOfficeLng =
    asFinite(claim.assignedOfficeLng) ?? assignedCoord?.lng ?? null;

  const routeIn = Array.isArray(claim.route) ? claim.route : [];
  const route = routeIn.map((point) => {
    const p = { ...(point as Record<string, unknown>) };
    const type = String(p.type ?? "");
    if (hasCoords(p.lat, p.lng)) return p;

    let officeId = "";
    if (type === "assigned-office") officeId = assignedId;
    else if (type === "non-assigned-office")
      officeId = String(p.location ?? "").trim();
    else return p;

    const coord = officeId ? resolved.get(officeId) ?? null : null;
    if (!coord) return p;
    return { ...p, lat: coord.lat, lng: coord.lng };
  });

  return {
    ...claim,
    assignedOfficeLat,
    assignedOfficeLng,
    route,
  };
}
