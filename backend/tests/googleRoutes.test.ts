import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { clearRouteCache, getRouteOptions, toRouteOption } from "../src/engine/googleRoutes";
import { getRouteKms } from "../src/engine/routeStub";

const realFetch = globalThis.fetch;

interface Captured {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function stubFetch(status: number, payload: unknown): Captured[] {
  const calls: Captured[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)),
    });
    return new Response(JSON.stringify(payload), { status });
  }) as typeof fetch;
  return calls;
}

// Shaped like a real computeRoutes response for home to the Surrey office
const SAMPLE = {
  routes: [
    {
      distanceMeters: 29512,
      duration: "1980s",
      staticDuration: "1500s",
      description: "BC-1 E",
      routeLabels: ["DEFAULT_ROUTE"],
      polyline: { encodedPolyline: "abc" },
    },
    {
      distanceMeters: 31240,
      duration: "2100s",
      staticDuration: "1740s",
      description: "BC-91 E",
      routeLabels: ["DEFAULT_ROUTE_ALTERNATE"],
    },
  ],
};

beforeEach(() => {
  clearRouteCache();
  delete process.env.GOOGLE_MAPS_API_KEY;
  delete process.env.ROUTES_MODE;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("converts Google's route into km and minutes", () => {
  const o = toRouteOption(SAMPLE.routes[0]);
  assert.equal(o.distanceKm, 29.51);
  assert.equal(o.durationMinutes, 33);
  assert.equal(o.staticDurationMinutes, 25);
  assert.equal(o.trafficDelayMinutes, 8);
  assert.equal(o.description, "BC-1 E");
  assert.deepEqual(o.labels, ["DEFAULT_ROUTE"]);
  assert.equal(o.encodedPolyline, "abc");
});

test("without a key it uses mock mode with the original stub's 19 / 20 / 21 km", async () => {
  const calls = stubFetch(200, SAMPLE);
  const lookup = await getRouteOptions("Home", "Office");
  assert.equal(lookup.source, "mock");
  assert.deepEqual(await getRouteKms("Home", "Office"), [19, 20, 21]);
  assert.equal(calls.length, 0);
});

test("sends a traffic-aware request with the moved departure time", async () => {
  process.env.GOOGLE_MAPS_API_KEY = "test-key";
  const calls = stubFetch(200, SAMPLE);

  const lookup = await getRouteOptions(
    "8008 Jadetree Ct, Vancouver, BC",
    "5500 152 St, Surrey, BC",
    { date: "2026-10-13", departureTime: "08:00" },
  );

  assert.equal(lookup.source, "google");
  assert.equal(lookup.error, null);
  assert.deepEqual(lookup.options.map((o) => o.distanceKm), [29.51, 31.24]);

  assert.equal(calls.length, 1);
  const { headers, body } = calls[0];
  assert.equal(headers["X-Goog-Api-Key"], "test-key");
  assert.match(headers["X-Goog-FieldMask"], /routes\.distanceMeters/);
  assert.equal(body.routingPreference, "TRAFFIC_AWARE");
  assert.equal(body.computeAlternativeRoutes, true);
  assert.equal(body.departureTime, lookup.departure.sentToGoogle);
  assert.ok(new Date(String(body.departureTime)).getTime() > Date.now());
});

test("without a departure time it asks Google to ignore traffic", async () => {
  process.env.GOOGLE_MAPS_API_KEY = "test-key";
  const calls = stubFetch(200, SAMPLE);
  await getRouteOptions("A", "B", { date: "2026-10-13" });
  assert.equal(calls[0].body.routingPreference, "TRAFFIC_UNAWARE");
  assert.equal(calls[0].body.departureTime, undefined);
});

test("identical requests share one Google call", async () => {
  process.env.GOOGLE_MAPS_API_KEY = "test-key";
  const calls = stubFetch(200, SAMPLE);
  await Promise.all([getRouteOptions("A", "B"), getRouteOptions("a", "b "), getRouteKms("A", "B")]);
  assert.equal(calls.length, 1);
});

test("a Google error returns no options and a reason, and isn't cached", async () => {
  process.env.GOOGLE_MAPS_API_KEY = "test-key";
  const calls = stubFetch(403, { error: { message: "Routes API has not been used in project" } });

  const lookup = await getRouteOptions("A", "B");
  assert.deepEqual(lookup.options, []);
  assert.match(String(lookup.error), /Routes API has not been used/);
  assert.deepEqual(await getRouteKms("A", "B"), []);
  assert.equal(calls.length, 2);
});

test("no route found returns a plain-language reason", async () => {
  process.env.GOOGLE_MAPS_API_KEY = "test-key";
  stubFetch(200, {});
  const lookup = await getRouteOptions("Nowhere", "Somewhere");
  assert.deepEqual(lookup.options, []);
  assert.match(String(lookup.error), /couldn't find a driving route/);
});
