import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  addressValidationMode,
  toAddressResult,
  validateAddresses,
} from "../src/engine/googleAddressValidation";
import { clearRouteCache, getRouteOptions, routesMode } from "../src/engine/googleRoutes";
import { addressValidationSchema } from "../src/validation/claimSchema";

const realFetch = globalThis.fetch;
const realConsoleError = console.error;

interface Captured {
  url: string;
  headers: Record<string, string>;
  body: { address: { regionCode: string; addressLines: string[] } };
}

function stubFetch(reply: (address: string) => { status: number; payload: unknown }): Captured[] {
  const calls: Captured[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, headers: init.headers as Record<string, string>, body });
    const { status, payload } = reply(body.address.addressLines[0]);
    return new Response(JSON.stringify(payload), { status });
  }) as typeof fetch;
  return calls;
}

// Shaped like a real validateAddress result for a complete Canadian address
const CLEAN = {
  verdict: { validationGranularity: "PREMISE", addressComplete: true, possibleNextAction: "ACCEPT" },
  address: { formattedAddress: "6951 Westminster Hwy, Richmond, BC V7C 1C6, Canada" },
};

const withoutAction = (verdict: object, address: object = {}) => ({
  verdict: { validationGranularity: "PREMISE", addressComplete: true, ...verdict },
  address,
});

beforeEach(() => {
  process.env.GOOGLE_ADDRESS_VALIDATION_API_KEY = "address-test-key";
  process.env.GOOGLE_MAPS_API_KEY = "routes-test-key";
  delete process.env.ADDRESS_VALIDATION_MODE;
  delete process.env.ROUTES_MODE;
  delete process.env.NODE_ENV;
  console.error = () => {};
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
});

test("possibleNextAction decides the verdict when Google sends it", () => {
  const verdictFor = (possibleNextAction: string) =>
    toAddressResult("x", { verdict: { ...CLEAN.verdict, possibleNextAction } }).verdict;
  assert.equal(verdictFor("ACCEPT"), "ACCEPT");
  assert.equal(verdictFor("CONFIRM"), "CONFIRM");
  assert.equal(verdictFor("CONFIRM_ADD_SUBPREMISES"), "CONFIRM");
  assert.equal(verdictFor("FIX"), "FIX");
});

test("ACCEPT from Google becomes CONFIRM when Google changed or couldn't confirm parts", () => {
  for (const flag of [
    "hasInferredComponents",
    "hasReplacedComponents",
    "hasSpellCorrectedComponents",
    "hasUnconfirmedComponents",
  ]) {
    const verdict = { ...CLEAN.verdict, [flag]: true };
    assert.equal(toAddressResult("x", { verdict }).verdict, "CONFIRM", flag);
  }
});

test("without possibleNextAction, a clean premise or sub-premise match is ACCEPT", () => {
  assert.equal(toAddressResult("x", withoutAction({})).verdict, "ACCEPT");
  assert.equal(toAddressResult("x", withoutAction({ validationGranularity: "SUB_PREMISE" })).verdict, "ACCEPT");
});

test("an unspecified possibleNextAction uses the same fallback, so BLOCK isn't accepted", () => {
  const verdict = { validationGranularity: "BLOCK", possibleNextAction: "POSSIBLE_NEXT_ACTION_UNSPECIFIED" };
  assert.equal(toAddressResult("x", withoutAction(verdict)).verdict, "CONFIRM");
});

test("without possibleNextAction, corrected or uncertain addresses are CONFIRM", () => {
  for (const verdict of [
    { hasInferredComponents: true },
    { hasReplacedComponents: true },
    { hasSpellCorrectedComponents: true },
    { hasUnconfirmedComponents: true },
    { validationGranularity: "BLOCK" },
    { validationGranularity: "ROUTE" },
    { validationGranularity: "PREMISE_PROXIMITY" },
    { validationGranularity: "SOME_FUTURE_LEVEL" },
    { addressComplete: false },
  ]) {
    assert.equal(toAddressResult("x", withoutAction(verdict)).verdict, "CONFIRM", JSON.stringify(verdict));
  }
  assert.equal(
    toAddressResult("x", withoutAction({ addressComplete: false }, { missingComponentTypes: ["subpremise"] })).verdict,
    "CONFIRM",
  );
});

test("without possibleNextAction, incomplete or suspicious addresses are FIX", () => {
  const cases = [
    withoutAction({ validationGranularity: "OTHER" }),
    withoutAction({ validationGranularity: undefined }),
    withoutAction({ addressComplete: false }, { missingComponentTypes: ["postal_code", "subpremise"] }),
    withoutAction({ addressComplete: false }, { unresolvedTokens: ["asdf"] }),
    withoutAction({}, { addressComponents: [{ confirmationLevel: "UNCONFIRMED_AND_SUSPICIOUS" }] }),
  ];
  for (const result of cases) {
    assert.equal(toAddressResult("x", result).verdict, "FIX", JSON.stringify(result));
  }
});

test("flags and reasons identify incomplete, corrected, and uncertain addresses", () => {
  const result = toAddressResult("123 Main", {
    verdict: {
      validationGranularity: "ROUTE",
      hasInferredComponents: true,
      hasUnconfirmedComponents: true,
      possibleNextAction: "FIX",
    },
    address: {
      formattedAddress: "123 Main St, Vancouver, BC, Canada",
      missingComponentTypes: ["street_number", "postal_code"],
      unresolvedTokens: ["zzz"],
    },
  });
  assert.equal(result.incomplete, true);
  assert.equal(result.corrected, true);
  assert.equal(result.uncertain, true);
  assert.equal(result.standardizedAddress, "123 Main St, Vancouver, BC, Canada");
  assert.match(result.reasons.join(" "), /Missing: street number, postal code\./);
  assert.match(result.reasons.join(" "), /Not recognized: zzz\./);
});

test("a clean address has no flags or reasons", () => {
  const result = toAddressResult("x", CLEAN);
  assert.deepEqual(
    [result.incomplete, result.corrected, result.uncertain, result.reasons],
    [false, false, false, []],
  );
});

test("sends one request per address, in Canada by default, with the key in a header", async () => {
  const calls = stubFetch(() => ({ status: 200, payload: { result: CLEAN } }));
  const check = await validateAddresses(["1 A St", "2 B St"]);

  assert.equal(check.source, "google");
  assert.deepEqual(check.results.map((r) => r.input), ["1 A St", "2 B St"]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://addressvalidation.googleapis.com/v1:validateAddress");
  assert.equal(calls[0].headers["X-Goog-Api-Key"], "address-test-key");
  assert.ok(!calls[0].url.includes("test-key"));
  assert.deepEqual(calls[0].body, { address: { regionCode: "CA", addressLines: ["1 A St"] } });
});

test("Routes keeps using GOOGLE_MAPS_API_KEY, not the Address Validation key", async () => {
  clearRouteCache();
  let keyUsed: string | undefined;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    keyUsed = (init.headers as Record<string, string>)["X-Goog-Api-Key"];
    return new Response(JSON.stringify({ routes: [{ distanceMeters: 1000, duration: "60s" }] }), { status: 200 });
  }) as typeof fetch;

  await getRouteOptions("1 A St", "2 B St", {});
  assert.equal(keyUsed, "routes-test-key");
});

test("one failed address doesn't affect the others, and Google's details stay private", async () => {
  stubFetch((address) =>
    address === "bad"
      ? { status: 403, payload: { error: { message: "API not enabled in project 12345" } } }
      : { status: 200, payload: { result: CLEAN } },
  );
  const [good, bad] = (await validateAddresses(["good", "bad"])).results;

  assert.equal(good.verdict, "ACCEPT");
  assert.equal(bad.verdict, null);
  assert.match(String(bad.error), /couldn't check this address/);
  assert.ok(!String(bad.error).includes("12345"));
});

test("a network failure or a response with no verdict returns an error, not a verdict", async () => {
  globalThis.fetch = (async () => {
    throw new Error("timed out");
  }) as typeof fetch;
  assert.equal((await validateAddresses(["a"])).results[0].verdict, null);

  stubFetch(() => ({ status: 200, payload: {} }));
  const [result] = (await validateAddresses(["a"])).results;
  assert.equal(result.verdict, null);
  assert.ok(result.error);
});

test("a missing key returns a safe error and doesn't fall back to the Routes key", async () => {
  delete process.env.GOOGLE_ADDRESS_VALIDATION_API_KEY;
  const calls = stubFetch(() => ({ status: 200, payload: { result: CLEAN } }));

  const check = await validateAddresses(["a"]);
  const [result] = check.results;
  assert.equal(check.source, "google"); // "mock" would let the claim continue
  assert.equal(result.verdict, null);
  assert.match(String(result.error), /isn't set up/);
  assert.ok(!JSON.stringify(check).includes("routes-test-key"));
  assert.equal(calls.length, 0);
});

test("mock mode gives no verdict rather than a false ACCEPT, and doesn't call Google", async () => {
  process.env.ADDRESS_VALIDATION_MODE = "mock";
  const calls = stubFetch(() => ({ status: 200, payload: { result: CLEAN } }));

  const check = await validateAddresses(["a"]);
  assert.equal(check.source, "mock");
  assert.equal(check.results[0].verdict, null);
  assert.equal(check.results[0].error, null);
  assert.equal(calls.length, 0);
});

test("each service's mock mode is independent of the other", () => {
  process.env.ROUTES_MODE = "mock";
  assert.equal(routesMode(), "mock");
  assert.equal(addressValidationMode(), "google");

  process.env.ROUTES_MODE = "google";
  process.env.ADDRESS_VALIDATION_MODE = "mock";
  assert.equal(routesMode(), "google");
  assert.equal(addressValidationMode(), "mock");
});

test("Routes mock mode doesn't stop addresses being checked with Google", async () => {
  process.env.ROUTES_MODE = "mock";
  const calls = stubFetch(() => ({ status: 200, payload: { result: CLEAN } }));

  const check = await validateAddresses(["a"]);
  assert.equal(check.source, "google");
  assert.equal(check.results[0].verdict, "ACCEPT");
  assert.equal(calls.length, 1);
});

test("mock mode only turns on when asked for, and never in production", () => {
  delete process.env.GOOGLE_ADDRESS_VALIDATION_API_KEY;
  delete process.env.GOOGLE_MAPS_API_KEY;
  assert.equal(routesMode(), "mock"); // Routes falls back to mock with no key
  assert.equal(addressValidationMode(), "google"); // addresses don't

  process.env.ADDRESS_VALIDATION_MODE = "typo";
  assert.equal(addressValidationMode(), "google");

  process.env.ADDRESS_VALIDATION_MODE = "mock";
  process.env.NODE_ENV = "production";
  assert.equal(addressValidationMode(), "google");
});

test("the request schema defaults to Canada and rejects bad input", () => {
  const parsed = addressValidationSchema.parse({ addresses: [" 1 A St "] });
  assert.deepEqual(parsed, { addresses: ["1 A St"], regionCode: "CA" });

  for (const body of [
    {},
    { addresses: [] },
    { addresses: ["  "] },
    { addresses: "1 A St" },
    { addresses: ["x".repeat(279)] },
    { addresses: Array(11).fill("1 A St") },
    { addresses: ["1 A St"], regionCode: "canada" },
  ]) {
    assert.equal(addressValidationSchema.safeParse(body).success, false, JSON.stringify(body));
  }
});
