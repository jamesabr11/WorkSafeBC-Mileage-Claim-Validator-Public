import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { selectPlace, suggestPlaces, toSuggestion } from "../src/engine/googlePlaces";
import { placeSelectionSchema, placeSuggestionSchema } from "../src/validation/claimSchema";

const realFetch = globalThis.fetch;
const realConsoleError = console.error;

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}

function stubFetch(status: number, payload: unknown): Captured[] {
  const calls: Captured[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit) => {
    calls.push({
      url: String(url),
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : null,
    });
    return new Response(JSON.stringify(payload), { status });
  }) as typeof fetch;
  return calls;
}

// Shaped like a real Places API (New) autocomplete response
const SAMPLE = {
  suggestions: [
    {
      placePrediction: {
        placeId: "ChIJ-abc",
        text: { text: "8008 Jadetree Court, Vancouver, BC, Canada" },
        structuredFormat: {
          mainText: { text: "8008 Jadetree Court" },
          secondaryText: { text: "Vancouver, BC, Canada" },
        },
        types: ["street_address", "geocode"],
      },
    },
    { queryPrediction: { text: { text: "jadetree" } } },
  ],
};

beforeEach(() => {
  delete process.env.PLACES_MODE;
  delete process.env.NODE_ENV;
  process.env.GOOGLE_PLACES_API_KEY = "places-key";
  console.error = () => {};
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
});

test("converts a Google prediction into a suggestion", () => {
  assert.deepEqual(toSuggestion(SAMPLE.suggestions[0].placePrediction!), {
    placeId: "ChIJ-abc",
    text: "8008 Jadetree Court, Vancouver, BC, Canada",
    mainText: "8008 Jadetree Court",
    secondaryText: "Vancouver, BC, Canada",
    precise: true,
  });
  assert.equal(toSuggestion({ text: { text: "no id" } }), null);
});

test("exact addresses and places are precise; streets and areas aren't", () => {
  const withTypes = (types: string[]) =>
    toSuggestion({ placeId: "id", text: { text: "x" }, types })!.precise;
  assert.equal(withTypes(["street_address", "geocode"]), true);
  assert.equal(withTypes(["premise"]), true);
  assert.equal(withTypes(["establishment", "point_of_interest", "store"]), true);
  assert.equal(withTypes(["airport", "establishment"]), true);
  assert.equal(withTypes(["route", "geocode"]), false);
  assert.equal(withTypes(["locality", "political", "geocode"]), false);
  assert.equal(withTypes(["postal_code"]), false);
  assert.equal(withTypes([]), true); // no types: don't block the employee
});

test("asks Google for Canadian suggestions near B.C. with the session token", async () => {
  const calls = stubFetch(200, SAMPLE);
  const result = await suggestPlaces("8008 jade", "address", "token-1");

  assert.equal(result.source, "google");
  assert.equal(result.error, null);
  assert.deepEqual(result.suggestions.map((s) => s.placeId), ["ChIJ-abc"]);

  assert.equal(calls.length, 1);
  const { url, method, headers, body } = calls[0];
  assert.equal(url, "https://places.googleapis.com/v1/places:autocomplete");
  assert.equal(method, "POST");
  assert.equal(headers["X-Goog-Api-Key"], "places-key");
  assert.match(headers["X-Goog-FieldMask"], /placePrediction\.placeId/);
  assert.match(headers["X-Goog-FieldMask"], /placePrediction\.types/);
  assert.equal(body?.input, "8008 jade");
  assert.equal(body?.sessionToken, "token-1");
  assert.deepEqual(body?.includedRegionCodes, ["ca"]);
  assert.ok(body?.locationBias);
  assert.equal(body?.includedPrimaryTypes, undefined);
});

test("terminal searches are limited to travel terminal types", async () => {
  const calls = stubFetch(200, { suggestions: [] });
  await suggestPlaces("tsawwassen", "terminal");
  assert.deepEqual(calls[0].body?.includedPrimaryTypes, [
    "airport",
    "ferry_terminal",
    "train_station",
    "bus_station",
    "transit_station",
  ]);
});

test("uses only the Places key, never another Google key", async () => {
  delete process.env.GOOGLE_PLACES_API_KEY;
  process.env.GOOGLE_MAPS_API_KEY = "routes-key";
  const calls = stubFetch(200, SAMPLE);
  const result = await suggestPlaces("8008 jade");
  assert.equal(calls.length, 0);
  assert.deepEqual(result.suggestions, []);
  assert.equal(result.error, "Address suggestions aren't available right now.");
  delete process.env.GOOGLE_MAPS_API_KEY;
});

test("a Google error returns no suggestions and a plain reason", async () => {
  stubFetch(403, { error: { message: "API key not valid for project 123" } });
  const result = await suggestPlaces("8008 jade");
  assert.deepEqual(result.suggestions, []);
  assert.equal(result.error, "Address suggestions aren't available right now.");
});

test("mock mode returns matching sample suggestions without calling Google", async () => {
  process.env.PLACES_MODE = "mock";
  const calls = stubFetch(200, SAMPLE);

  const addresses = await suggestPlaces("king george");
  assert.equal(addresses.source, "mock");
  assert.deepEqual(addresses.suggestions.map((s) => s.mainText), ["10362 King George Boulevard"]);

  const terminals = await suggestPlaces("ferry", "terminal");
  assert.ok(terminals.suggestions.length > 0);
  assert.ok(terminals.suggestions.every((s) => /terminal|airport/i.test(s.text)));
  assert.equal(calls.length, 0);
});

test("mock mode is ignored in production", async () => {
  process.env.PLACES_MODE = "mock";
  process.env.NODE_ENV = "production";
  const calls = stubFetch(200, SAMPLE);
  const result = await suggestPlaces("8008 jade");
  assert.equal(result.source, "google");
  assert.equal(calls.length, 1);
});

test("selecting a suggestion returns lat/lng and types, with the session token", async () => {
  const calls = stubFetch(200, {
    id: "ChIJ-abc",
    location: { latitude: 49.2, longitude: -123.1 },
    types: ["street_address"],
  });
  const details = await selectPlace("ChIJ-abc", "token-1");
  assert.equal(details.ok, true);
  assert.equal(details.lat, 49.2);
  assert.equal(details.lng, -123.1);
  assert.equal(details.verifiedTerminal, false);
  assert.deepEqual(details.types, ["street_address"]);

  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, "https://places.googleapis.com/v1/places/ChIJ-abc");
  assert.equal(url.searchParams.get("sessionToken"), "token-1");
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].headers["X-Goog-FieldMask"], "id,location,types");
});

test("a travel terminal place is marked verifiedTerminal", async () => {
  stubFetch(200, {
    id: "ChIJ-yvr",
    location: { latitude: 49.19, longitude: -123.18 },
    types: ["airport", "point_of_interest"],
  });
  const details = await selectPlace("ChIJ-yvr", "token-1");
  assert.equal(details.ok, true);
  assert.equal(details.verifiedTerminal, true);
});

test("a failed selection returns ok: false instead of throwing", async () => {
  stubFetch(404, { error: { message: "not found" } });
  const details = await selectPlace("ChIJ-missing", "token-1");
  assert.equal(details.ok, false);
  assert.equal(details.lat, null);
  assert.equal(details.lng, null);
  assert.equal(details.verifiedTerminal, false);
});

test("mock mode returns sample lat/lng for known place IDs", async () => {
  process.env.PLACES_MODE = "mock";
  const details = await selectPlace("mock-yvr");
  assert.equal(details.ok, true);
  assert.equal(details.verifiedTerminal, true);
  assert.ok(details.lat !== null && details.lng !== null);
});

test("request checks reject short input and odd tokens", () => {
  assert.equal(placeSuggestionSchema.safeParse({ input: "ab" }).success, false);
  assert.equal(placeSuggestionSchema.safeParse({ input: "8008 jade", sessionToken: "bad token!" }).success, false);
  assert.equal(placeSuggestionSchema.safeParse({ input: "8008 jade", kind: "office" }).success, false);
  const ok = placeSuggestionSchema.safeParse({ input: " 8008 jade " });
  assert.ok(ok.success && ok.data.input === "8008 jade" && ok.data.kind === "address");
  assert.equal(placeSelectionSchema.safeParse({ placeId: "../etc" }).success, false);
  assert.equal(placeSelectionSchema.safeParse({ placeId: "ChIJ-abc", sessionToken: crypto.randomUUID() }).success, true);
});
