// Calls to the backend (backend/src/server.ts).
// Every endpoint takes the same request body, built by buildClaimRequest().

import { officeById } from "./offices";
import { resolveLocation, type ClaimFormValues } from "./validateClaim";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

// The raw form values (for /api/claims/validate) plus the resolved addresses
// (for /api/validate and /api/routes). Each endpoint ignores what it doesn't use.
export interface ClaimRequest {
  name: string;
  homeAddress: string;
  homeAddressPlaceId: string; // set when picked from Google's suggestions
  homeAddressManualEntry: boolean; // entered by hand; flagged for Accounting
  homeAddressManualNote: string;
  homeAddressLat: number | null; // Place Details when home was picked
  homeAddressLng: number | null;
  assignedOffice: string; // office id
  assignedOfficeAddress: string;
  assignedOfficeLat: number | null; // from office list when filled
  assignedOfficeLng: number | null;
  date: string; // "YYYY-MM-DD"
  purpose: string;
  claimedDistance: string;
  odometer: string;
  route: {
    type: string;
    location: string;
    address: string;
    placeId: string;
    manualEntry: boolean;
    manualNote: string;
    lat: number | null;
    lng: number | null;
    verifiedTerminal: boolean;
  }[];
}

function coordsForPoint(
  point: ClaimFormValues["route"][number],
  values: ClaimFormValues,
): { lat: number | null; lng: number | null; verifiedTerminal: boolean } {
  if (point.type === "home") {
    return {
      lat: values.homeAddressLat,
      lng: values.homeAddressLng,
      verifiedTerminal: false,
    };
  }
  if (point.type === "assigned-office") {
    const office = officeById(values.assignedOffice);
    return {
      lat: office?.lat ?? null,
      lng: office?.lng ?? null,
      verifiedTerminal: false,
    };
  }
  if (point.type === "non-assigned-office") {
    const office = officeById(point.location);
    return {
      lat: office?.lat ?? null,
      lng: office?.lng ?? null,
      verifiedTerminal: false,
    };
  }
  return {
    lat: point.lat,
    lng: point.lng,
    verifiedTerminal: point.verifiedTerminal,
  };
}

export function buildClaimRequest(values: ClaimFormValues): ClaimRequest {
  const office = officeById(values.assignedOffice);
  return {
    name: values.name,
    homeAddress: values.homeAddress.trim(),
    homeAddressPlaceId: values.homeAddressPlaceId,
    homeAddressManualEntry: values.homeAddressManualEntry,
    homeAddressManualNote: values.homeAddressManualNote.trim(),
    homeAddressLat: values.homeAddressLat,
    homeAddressLng: values.homeAddressLng,
    assignedOffice: values.assignedOffice,
    assignedOfficeAddress: office?.address ?? "",
    assignedOfficeLat: office?.lat ?? null,
    assignedOfficeLng: office?.lng ?? null,
    date: values.date,
    purpose: values.purpose,
    claimedDistance: values.claimedDistance,
    odometer: values.odometer,
    route: values.route.map((point) => ({
      type: point.type,
      location: point.location,
      address: resolveLocation(point, values),
      placeId: point.placeId,
      manualEntry: point.manualEntry,
      manualNote: point.manualNote.trim(),
      ...coordsForPoint(point, values),
    })),
  };
}

// POST /api/claims/validate
export interface ServerIssue {
  level: "error" | "warning";
  field: string;
  message: string;
}

export interface ClaimCheck {
  valid: boolean;
  errors: ServerIssue[];
  warnings: ServerIssue[];
}

// POST /api/validate
export interface LegReport {
  label: string;
  km: number | null; // reimbursable
  reason: string;
  drivenKm: number | null;
}

export interface AnomalyFlag {
  type: "duplicate" | "possible_duplicate" | "high_mileage" | "manual_address";
  message: string;
}

export interface ClaimReport {
  legs: LegReport[];
  totalDrivenKm: number | null;
  totalReimbursableKm: number | null;
  distanceCheck: {
    status: "ok" | "outside_range" | "cannot_check";
    message?: string;
  };
  flags?: AnomalyFlag[]; // added
}

// POST /api/routes
export interface RouteOption {
  distanceKm: number;
  durationMinutes: number;
  staticDurationMinutes: number;
  trafficDelayMinutes: number;
  description: string;
  encodedPolyline: string | null; // null in mock mode
}

export interface TripLeg {
  label: string;
  from: { address: string };
  to: { address: string };
  departure: { trafficAware: boolean; note: string };
  options: RouteOption[];
  shortestIndex: number | null;
  fastestIndex: number | null;
  error: string | null;
}

export interface TripRoutes {
  departure: { trafficAware: boolean; note: string };
  source: "google" | "mock";
  legs: TripLeg[];
  combinedRoutes: {
    legChoices: number[];
    distanceKm: number;
    durationMinutes: number;
  }[];
}

// POST /api/addresses/validate
export interface AddressResult {
  input: string;
  verdict: "ACCEPT" | "CONFIRM" | "FIX" | null; // null when the address wasn't checked
  standardizedAddress: string | null;
  reasons: string[];
  error: string | null;
}

export interface AddressCheck {
  source: "google" | "mock";
  results: AddressResult[]; // same order as the addresses sent
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "Couldn't reach the validation server. Check that the backend is running.",
    );
  }
  const data = await res.json().catch(() => null);
  // /api/claims/validate answers 400 with a normal ClaimCheck body
  if (!res.ok && !(path === "/api/claims/validate" && data)) {
    throw new Error(
      data?.error ?? `The validation server returned an error (${res.status}).`,
    );
  }
  return data as T;
}

// POST /api/places/autocomplete
export type PlaceKind = "address" | "terminal";

export interface PlaceSuggestion {
  placeId: string;
  text: string;
  mainText: string;
  secondaryText: string;
  precise: boolean; // an exact address or place, not a whole street or area
}

export interface PlaceSuggestions {
  source: "google" | "mock";
  suggestions: PlaceSuggestion[];
  error: string | null;
}

// Suggestions are optional, so any failure just means no suggestions
export async function suggestPlaces(
  input: string,
  kind: PlaceKind,
  sessionToken: string,
  signal: AbortSignal,
): Promise<PlaceSuggestions | null> {
  try {
    const res = await fetch(`${API_URL}/api/places/autocomplete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input, kind, sessionToken }),
      signal,
    });
    return res.ok ? ((await res.json()) as PlaceSuggestions) : null;
  } catch {
    return null;
  }
}

// POST /api/places/select: ends the session and returns lat/lng (+ terminal types)
export interface PlaceDetails {
  ok: boolean;
  lat: number | null;
  lng: number | null;
  types: string[];
  verifiedTerminal: boolean;
}

const emptyPlaceDetails = (): PlaceDetails => ({
  ok: false,
  lat: null,
  lng: null,
  types: [],
  verifiedTerminal: false,
});

export async function selectPlace(
  placeId: string,
  sessionToken: string,
): Promise<PlaceDetails> {
  try {
    const res = await fetch(`${API_URL}/api/places/select`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ placeId, sessionToken }),
    });
    if (!res.ok) return emptyPlaceDetails();
    return (await res.json()) as PlaceDetails;
  } catch {
    return emptyPlaceDetails();
  }
}

export type PickedPlace = PlaceSuggestion & {
  lat: number | null;
  lng: number | null;
  verifiedTerminal: boolean;
};

export const checkAddresses = (addresses: string[]) =>
  post<AddressCheck>("/api/addresses/validate", { addresses });
export const checkClaim = (body: ClaimRequest) => post<ClaimCheck>("/api/claims/validate", body);
export const runRules = (body: ClaimRequest) => post<ClaimReport>("/api/validate", body);
export const getRoutes = (body: ClaimRequest) => post<TripRoutes>("/api/routes", body);
