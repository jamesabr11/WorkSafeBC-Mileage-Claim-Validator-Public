// Google Places API (New) client: address and place suggestions while typing.
//
// Suggestions only help the employee type; addresses are still checked by the
// Address Validation API (googleAddressValidation.ts) when the claim is
// validated, so a failure here never blocks a claim.
//
// Settings are separate from the other Google APIs (backend/.env):
//   GOOGLE_PLACES_API_KEY  server-side key restricted to Places API (New)
//   PLACES_MODE            "mock" returns sample suggestions for local work.
//                          Ignored when NODE_ENV=production.
//
// Each address field uses a session token. The typing requests in a session
// that ends with a Place Details call are billed as one session, so a picked
// suggestion is followed by selectPlace(), which returns lat/lng (and types)
// for near-home / near-office checks in the rules engine.

const AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete";
const DETAILS_URL = "https://places.googleapis.com/v1/places/";
const REQUEST_TIMEOUT_MS = 5_000;
const MAX_SUGGESTIONS = 5;
const UNAVAILABLE = "Address suggestions aren't available right now.";

// Favour B.C. without excluding the rest of Canada
const BC_BOUNDS = {
  rectangle: {
    low: { latitude: 48.2, longitude: -139.1 },
    high: { latitude: 60.0, longitude: -114.0 },
  },
};

// Up to 5 types are allowed per request
const TERMINAL_TYPES = ["airport", "ferry_terminal", "train_station", "bus_station", "transit_station"];

export type PlaceKind = "address" | "terminal";

export interface PlaceSuggestion {
  placeId: string;
  text: string; // full text to put in the field
  mainText: string; // e.g. the street address or place name
  secondaryText: string; // e.g. the city and province
  precise: boolean; // an exact address or place, not a whole street or area
}

export interface PlaceSuggestions {
  source: "google" | "mock";
  suggestions: PlaceSuggestion[];
  error: string | null; // plain-language reason when suggestions are unavailable
}

interface GooglePrediction {
  placeId?: string;
  text?: { text?: string };
  structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
  types?: string[];
}

// Types that point to one spot. Anything else (a street, neighbourhood, city,
// or postal code) would give a vague distance.
const PRECISE_TYPES = new Set(["street_address", "premise", "subpremise", "establishment", "point_of_interest"]);

interface GoogleAutocompleteResponse {
  suggestions?: { placePrediction?: GooglePrediction }[];
  error?: { message?: string };
}

// Sample coords for mock Place Details (near-home checks in local work)
const MOCK_DETAILS: Record<string, { lat: number; lng: number; types: string[] }> = {
  "mock-jadetree": { lat: 49.2065, lng: -123.1408, types: ["street_address"] },
  "mock-king-george": { lat: 49.1865, lng: -122.8490, types: ["street_address"] },
  "mock-kingsway-street": { lat: 49.2295, lng: -123.0045, types: ["route"] },
  "mock-kingsway": { lat: 49.2298, lng: -123.0052, types: ["street_address"] },
  "mock-yvr": { lat: 49.1967, lng: -123.1815, types: ["airport"] },
  "mock-tsawwassen": { lat: 49.0085, lng: -123.1320, types: ["ferry_terminal"] },
  "mock-horseshoe-bay": { lat: 49.3771, lng: -123.2717, types: ["ferry_terminal"] },
};

const MOCK_PLACES: PlaceSuggestion[] = [
  { placeId: "mock-jadetree", text: "8008 Jadetree Court, Vancouver, BC, Canada", mainText: "8008 Jadetree Court", secondaryText: "Vancouver, BC, Canada", precise: true },
  { placeId: "mock-king-george", text: "10362 King George Boulevard, Surrey, BC, Canada", mainText: "10362 King George Boulevard", secondaryText: "Surrey, BC, Canada", precise: true },
  { placeId: "mock-kingsway-street", text: "Kingsway, Burnaby, BC, Canada", mainText: "Kingsway", secondaryText: "Burnaby, BC, Canada", precise: false },
  { placeId: "mock-kingsway", text: "4211 Kingsway, Burnaby, BC, Canada", mainText: "4211 Kingsway", secondaryText: "Burnaby, BC, Canada", precise: true },
  { placeId: "mock-yvr", text: "Vancouver International Airport, Grant McConachie Way, Richmond, BC, Canada", mainText: "Vancouver International Airport", secondaryText: "Grant McConachie Way, Richmond, BC, Canada", precise: true },
  { placeId: "mock-tsawwassen", text: "Tsawwassen Ferry Terminal, Delta, BC, Canada", mainText: "Tsawwassen Ferry Terminal", secondaryText: "Delta, BC, Canada", precise: true },
  { placeId: "mock-horseshoe-bay", text: "Horseshoe Bay Ferry Terminal, West Vancouver, BC, Canada", mainText: "Horseshoe Bay Ferry Terminal", secondaryText: "West Vancouver, BC, Canada", precise: true },
];

export interface PlaceDetails {
  ok: boolean;
  lat: number | null;
  lng: number | null;
  types: string[];
  // True when Google (or mock) classifies the place as an airport / ferry / transit terminal
  verifiedTerminal: boolean;
}

const emptyDetails = (): PlaceDetails => ({
  ok: false,
  lat: null,
  lng: null,
  types: [],
  verifiedTerminal: false,
});

const TERMINAL_TYPE_SET = new Set(TERMINAL_TYPES);

export function isVerifiedTerminal(types: string[]): boolean {
  return types.some((type) => TERMINAL_TYPE_SET.has(type));
}

function detailsFrom(lat: number | null, lng: number | null, types: string[]): PlaceDetails {
  return {
    ok: lat !== null && lng !== null,
    lat,
    lng,
    types,
    verifiedTerminal: isVerifiedTerminal(types),
  };
}

export function placesMode(): "google" | "mock" {
  const mode = process.env.PLACES_MODE?.trim().toLowerCase();
  return mode === "mock" && process.env.NODE_ENV !== "production" ? "mock" : "google";
}

export function toSuggestion(prediction: GooglePrediction): PlaceSuggestion | null {
  const placeId = prediction.placeId;
  const text = prediction.text?.text;
  if (!placeId || !text) return null;
  const types = prediction.types ?? [];
  return {
    placeId,
    text,
    mainText: prediction.structuredFormat?.mainText?.text ?? text,
    secondaryText: prediction.structuredFormat?.secondaryText?.text ?? "",
    // Without types, trust the pick rather than block the employee
    precise: types.length === 0 || types.some((type) => PRECISE_TYPES.has(type)),
  };
}

function mockSuggestions(input: string, kind: PlaceKind): PlaceSuggestion[] {
  const words = input.toLowerCase().split(/\s+/).filter(Boolean);
  return MOCK_PLACES.filter((place) => {
    const text = place.text.toLowerCase();
    const isTerminal = /airport|terminal/.test(text);
    return (kind === "terminal" ? isTerminal : true) && words.every((w) => text.includes(w));
  }).slice(0, MAX_SUGGESTIONS);
}

// Never throws: suggestions are optional, so failures return an empty list.
// Google's error details stay in the server log, since they can name the project.
export async function suggestPlaces(
  input: string,
  kind: PlaceKind = "address",
  sessionToken?: string,
): Promise<PlaceSuggestions> {
  const source = placesMode();
  if (source === "mock") {
    return { source, suggestions: mockSuggestions(input, kind), error: null };
  }

  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) {
    console.error("Places: GOOGLE_PLACES_API_KEY isn't set");
    return { source, suggestions: [], error: UNAVAILABLE };
  }

  const body: Record<string, unknown> = {
    input,
    includedRegionCodes: ["ca"],
    locationBias: BC_BOUNDS,
    languageCode: "en-CA",
  };
  if (kind === "terminal") body.includedPrimaryTypes = TERMINAL_TYPES;
  if (sessionToken) body.sessionToken = sessionToken;

  let res: Response;
  try {
    res = await fetch(AUTOCOMPLETE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask":
          "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.types",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`Places: couldn't reach Google: ${(err as Error).message}`);
    return { source, suggestions: [], error: UNAVAILABLE };
  }

  const data = (await res.json().catch(() => ({}))) as GoogleAutocompleteResponse;
  if (!res.ok) {
    console.error(`Places: HTTP ${res.status}: ${data.error?.message ?? "no details"}`);
    return { source, suggestions: [], error: UNAVAILABLE };
  }

  const suggestions = (data.suggestions ?? [])
    .map((s) => (s.placePrediction ? toSuggestion(s.placePrediction) : null))
    .filter((s): s is PlaceSuggestion => s !== null)
    .slice(0, MAX_SUGGESTIONS);
  return { source, suggestions, error: null };
}

interface GooglePlaceDetails {
  id?: string;
  types?: string[];
  location?: { latitude?: number; longitude?: number };
  error?: { message?: string };
}

// Ends the typing session for a picked suggestion and returns lat/lng + types.
// Failures return ok: false with null coords (never throw), so the form can
// still accept the address; near-home checks simply skip stops without coords.
export async function selectPlace(
  placeId: string,
  sessionToken?: string,
): Promise<PlaceDetails> {
  if (placesMode() === "mock") {
    const mock = MOCK_DETAILS[placeId];
    if (!mock) return emptyDetails();
    return detailsFrom(mock.lat, mock.lng, mock.types);
  }

  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) {
    console.error("Places: GOOGLE_PLACES_API_KEY isn't set");
    return emptyDetails();
  }

  const url = new URL(DETAILS_URL + encodeURIComponent(placeId));
  if (sessionToken) url.searchParams.set("sessionToken", sessionToken);

  try {
    const res = await fetch(url, {
      headers: {
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "id,location,types",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => ({}))) as GooglePlaceDetails;
    if (!res.ok) {
      console.error(`Places: details HTTP ${res.status}: ${data.error?.message ?? "no details"}`);
      return emptyDetails();
    }
    const lat = data.location?.latitude;
    const lng = data.location?.longitude;
    return detailsFrom(
      typeof lat === "number" ? lat : null,
      typeof lng === "number" ? lng : null,
      data.types ?? [],
    );
  } catch (err) {
    console.error(`Places: couldn't reach Google: ${(err as Error).message}`);
    return emptyDetails();
  }
}
