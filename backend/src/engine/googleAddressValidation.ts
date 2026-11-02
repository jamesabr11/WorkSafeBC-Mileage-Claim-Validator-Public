// Google Address Validation API client: ACCEPT / CONFIRM / FIX for an address.
//
// Settings are separate from Google Routes (backend/.env):
//   GOOGLE_ADDRESS_VALIDATION_API_KEY  server-side key restricted to this API
//   ADDRESS_VALIDATION_MODE            "mock" turns checks off for local work
//
// A missing key is an error, never mock mode, so a forgotten setting can't let
// unverified addresses through. Mock mode returns no verdict rather than a
// made-up ACCEPT, and is ignored when NODE_ENV=production.

const VALIDATE_URL = "https://addressvalidation.googleapis.com/v1:validateAddress";
const REQUEST_TIMEOUT_MS = 10_000;
const CHECK_FAILED = "Google couldn't check this address right now. Please try again.";

export type AddressVerdict = "ACCEPT" | "CONFIRM" | "FIX";

export interface AddressResult {
  input: string;
  verdict: AddressVerdict | null; // null when the address wasn't checked
  standardizedAddress: string | null;
  incomplete: boolean; // parts are missing or couldn't be read
  corrected: boolean; // Google added, replaced, or respelled parts
  uncertain: boolean; // parts couldn't be confirmed
  reasons: string[]; // plain-language, for the review screen
  error: string | null; // plain-language reason when verdict is null
}

export interface AddressCheck {
  source: "google" | "mock";
  results: AddressResult[]; // same order as the addresses sent
}

interface GoogleComponent {
  confirmationLevel?: string;
}

interface GoogleResult {
  verdict?: {
    validationGranularity?: string;
    addressComplete?: boolean;
    hasUnconfirmedComponents?: boolean;
    hasInferredComponents?: boolean;
    hasReplacedComponents?: boolean;
    hasSpellCorrectedComponents?: boolean;
    possibleNextAction?: string;
  };
  address?: {
    formattedAddress?: string;
    addressComponents?: GoogleComponent[];
    missingComponentTypes?: string[];
    unresolvedTokens?: string[];
  };
}

interface GoogleResponse {
  result?: GoogleResult;
  error?: { message?: string; status?: string };
}

const NEXT_ACTIONS: Record<string, AddressVerdict> = {
  ACCEPT: "ACCEPT",
  CONFIRM: "CONFIRM",
  CONFIRM_ADD_SUBPREMISES: "CONFIRM",
  FIX: "FIX",
};

const label = (componentType: string) => componentType.replace(/_/g, " ");

export function addressValidationMode(): "google" | "mock" {
  const mode = process.env.ADDRESS_VALIDATION_MODE?.trim().toLowerCase();
  return mode === "mock" && process.env.NODE_ENV !== "production" ? "mock" : "google";
}

// Google changed the address or couldn't confirm part of it
const needsReview = (verdict: NonNullable<GoogleResult["verdict"]>) =>
  Boolean(
    verdict.hasUnconfirmedComponents ||
      verdict.hasInferredComponents ||
      verdict.hasReplacedComponents ||
      verdict.hasSpellCorrectedComponents,
  );

// Google's published logic. possibleNextAction is a Preview field, so this
// works from the other fields when it's absent. Google can send ACCEPT for an
// address it corrected, so the employee still reviews those.
function chooseVerdict(result: GoogleResult): AddressVerdict {
  const verdict = result.verdict ?? {};
  const address = result.address ?? {};
  const action = NEXT_ACTIONS[verdict.possibleNextAction ?? ""];
  if (action === "ACCEPT" && needsReview(verdict)) return "CONFIRM";
  if (action) return action;

  const granularity = verdict.validationGranularity;
  const missing = address.missingComponentTypes ?? [];
  if (
    !granularity ||
    granularity === "OTHER" ||
    granularity === "GRANULARITY_UNSPECIFIED" ||
    missing.some((type) => type !== "subpremise") ||
    (address.unresolvedTokens ?? []).length > 0 ||
    address.addressComponents?.some((c) => c.confirmationLevel === "UNCONFIRMED_AND_SUSPICIOUS")
  ) {
    return "FIX";
  }
  if (
    !verdict.addressComplete ||
    needsReview(verdict) ||
    (granularity !== "PREMISE" && granularity !== "SUB_PREMISE") // BLOCK, ROUTE, and anything newer
  ) {
    return "CONFIRM";
  }
  return "ACCEPT";
}

export function toAddressResult(input: string, result: GoogleResult): AddressResult {
  const verdict = result.verdict ?? {};
  const address = result.address ?? {};
  const missing = address.missingComponentTypes ?? [];
  const unresolved = address.unresolvedTokens ?? [];
  const corrected = Boolean(
    verdict.hasInferredComponents || verdict.hasReplacedComponents || verdict.hasSpellCorrectedComponents,
  );
  const uncertain = Boolean(verdict.hasUnconfirmedComponents);

  const reasons: string[] = [];
  if (missing.length > 0) reasons.push(`Missing: ${missing.map(label).join(", ")}.`);
  if (unresolved.length > 0) reasons.push(`Not recognized: ${unresolved.join(", ")}.`);
  if (corrected) reasons.push("Google added or corrected parts of this address.");
  if (uncertain) reasons.push("Google couldn't confirm every part of this address.");

  return {
    input,
    verdict: chooseVerdict(result),
    standardizedAddress: address.formattedAddress ?? null,
    incomplete: !verdict.addressComplete || missing.length > 0 || unresolved.length > 0,
    corrected,
    uncertain,
    reasons,
    error: null,
  };
}

const notChecked = (input: string, error: string | null): AddressResult => ({
  input,
  verdict: null,
  standardizedAddress: null,
  incomplete: false,
  corrected: false,
  uncertain: false,
  reasons: [],
  error,
});

// Never throws, so one bad address can't fail the others. Google's error
// details stay in the server log: they can name the Cloud project.
async function validateOne(input: string, regionCode: string): Promise<AddressResult> {
  const key = process.env.GOOGLE_ADDRESS_VALIDATION_API_KEY;
  if (!key) {
    console.error("Address Validation: GOOGLE_ADDRESS_VALIDATION_API_KEY isn't set");
    return notChecked(input, "Address checking isn't set up on the server.");
  }

  let res: Response;
  try {
    res = await fetch(VALIDATE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
      body: JSON.stringify({ address: { regionCode, addressLines: [input] } }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`Address Validation: couldn't reach Google: ${(err as Error).message}`);
    return notChecked(input, CHECK_FAILED);
  }

  const data = (await res.json().catch(() => ({}))) as GoogleResponse;
  if (!res.ok || !data.result?.verdict) {
    console.error(`Address Validation: HTTP ${res.status}: ${data.error?.message ?? "no verdict in response"}`);
    return notChecked(input, CHECK_FAILED);
  }
  return toAddressResult(input, data.result);
}

export async function validateAddresses(addresses: string[], regionCode = "CA"): Promise<AddressCheck> {
  const source = addressValidationMode();
  if (source === "mock") {
    return { source, results: addresses.map((input) => notChecked(input, null)) };
  }
  return { source, results: await Promise.all(addresses.map((a) => validateOne(a, regionCode))) };
}
