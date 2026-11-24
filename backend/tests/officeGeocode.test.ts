import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  fillClaimOfficeCoords,
  resolveOfficeCoords,
  setOfficeGeocodeDbAccessForTests,
} from "../src/engine/officeGeocode";

const realFetch = globalThis.fetch;
const realConsoleError = console.error;

const noDb = {
  configured: () => false,
  get: async () => null,
  save: async () => {},
};

interface Captured {
  url: string;
  body: Record<string, unknown> | null;
}

function stubFetch(status: number, payload: unknown): Captured[] {
  const calls: Captured[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({
      url: String(url),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    return new Response(JSON.stringify(payload), { status });
  }) as typeof fetch;
  return calls;
}

beforeEach(() => {
  setOfficeGeocodeDbAccessForTests(noDb);
  delete process.env.PLACES_MODE;
  delete process.env.NODE_ENV;
  process.env.GOOGLE_PLACES_API_KEY = "places-key";
  console.error = () => {};
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
  setOfficeGeocodeDbAccessForTests(null);
});

test("mock mode returns sample coords without calling Google", async () => {
  process.env.PLACES_MODE = "mock";
  const calls = stubFetch(200, {});
  const coords = await resolveOfficeCoords("surrey");
  assert.deepEqual(coords, { lat: 49.157, lng: -122.78 });
  assert.equal(calls.length, 0);
});

test("reads coords from the DB when present and skips Google", async () => {
  const saved: { id: string; lat: number; lng: number }[] = [];
  setOfficeGeocodeDbAccessForTests({
    configured: () => true,
    get: async () => ({ lat: 49.25, lng: -122.98 }),
    save: async (id, coord) => {
      saved.push({ id, ...coord });
    },
  });
  const calls = stubFetch(200, {
    places: [{ location: { latitude: 0, longitude: 0 } }],
  });
  const coords = await resolveOfficeCoords("burnaby");
  assert.deepEqual(coords, { lat: 49.25, lng: -122.98 });
  assert.equal(calls.length, 0);
  assert.equal(saved.length, 0);
});

test("looks up Google once then stores coords in the DB", async () => {
  const saved: { id: string; lat: number; lng: number }[] = [];
  setOfficeGeocodeDbAccessForTests({
    configured: () => true,
    get: async () => null,
    save: async (id, coord) => {
      saved.push({ id, ...coord });
    },
  });
  const calls = stubFetch(200, {
    places: [{ location: { latitude: 49.25, longitude: -122.98 } }],
  });
  const coords = await resolveOfficeCoords("burnaby");
  assert.deepEqual(coords, { lat: 49.25, lng: -122.98 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://places.googleapis.com/v1/places:searchText");
  assert.deepEqual(saved, [{ id: "burnaby", lat: 49.25, lng: -122.98 }]);
});

test("when the DB is down, uses on-demand Google with no cache", async () => {
  setOfficeGeocodeDbAccessForTests({
    configured: () => true,
    get: async () => {
      throw new Error("connection refused");
    },
    save: async () => {
      throw new Error("connection refused");
    },
  });
  const calls = stubFetch(200, {
    places: [{ location: { latitude: 49.1, longitude: -122.7 } }],
  });
  const first = await resolveOfficeCoords("surrey");
  const second = await resolveOfficeCoords("surrey");
  assert.deepEqual(first, { lat: 49.1, lng: -122.7 });
  assert.deepEqual(second, first);
  // No memory cache: each resolve hits Google while DB is unavailable
  assert.equal(calls.length, 2);
});

test("a failed Google lookup returns null and does not break the claim path", async () => {
  stubFetch(403, { error: { message: "denied" } });
  assert.equal(await resolveOfficeCoords("kelowna"), null);
});

test("fillClaimOfficeCoords only resolves offices on the claim", async () => {
  process.env.PLACES_MODE = "mock";
  const filled = await fillClaimOfficeCoords({
    assignedOffice: "richmond",
    assignedOfficeLat: null,
    assignedOfficeLng: null,
    route: [
      { type: "home", location: "", address: "Home" },
      {
        type: "non-assigned-office",
        location: "burnaby",
        address: "Burnaby office",
      },
    ],
  });

  assert.ok(filled.assignedOfficeLat !== null && filled.assignedOfficeLng !== null);
  assert.equal(filled.route[1].lat, 49.2488);
  assert.equal(filled.route[1].lng, -122.9805);
});

test("keeps client-supplied office coords and skips Google and DB", async () => {
  let dbReads = 0;
  setOfficeGeocodeDbAccessForTests({
    configured: () => true,
    get: async () => {
      dbReads += 1;
      return null;
    },
    save: async () => {},
  });
  const calls = stubFetch(200, {
    places: [{ location: { latitude: 0, longitude: 0 } }],
  });
  const filled = await fillClaimOfficeCoords({
    assignedOffice: "surrey",
    assignedOfficeLat: 49.1,
    assignedOfficeLng: -122.7,
    route: [{ type: "assigned-office", location: "", lat: 49.1, lng: -122.7 }],
  });
  assert.equal(filled.assignedOfficeLat, 49.1);
  assert.equal(filled.assignedOfficeLng, -122.7);
  assert.equal(calls.length, 0);
  assert.equal(dbReads, 0);
});
