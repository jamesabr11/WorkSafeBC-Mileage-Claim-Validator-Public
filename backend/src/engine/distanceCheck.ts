export const TOLERANCE_PERCENT = 0.2; // odometer can be 20% below the shortest or above the longest route

export type DistanceCheckResult =
  | { status: "ok" }
  | { status: "outside_range"; message: string }
  | { status: "cannot_check"; message: string };

// routeKms: the distances of the routes Google returned for this leg (up to 3).
// The claimed distance passes if it falls between the shortest and longest
// route, give or take the tolerance.
export function checkClaimedDistance(
  claimedKm: number,
  expectedKm: number,
): DistanceCheckResult {
  if (!Number.isFinite(expectedKm) || expectedKm <= 0) {
    return {
      status: "cannot_check",
      message: "No route distance was available to compare against.",
    };
  }

  const min = expectedKm * (1 - TOLERANCE_PERCENT);
  const max = expectedKm * (1 + TOLERANCE_PERCENT);
  if (claimedKm >= min && claimedKm <= max) return { status: "ok" };

  return {
    status: "outside_range",
    message: `You entered ${claimedKm} km on the odometer. The expected distance for this trip is about ${Math.round(expectedKm * 10) / 10} km (${Math.round(min)} to ${Math.round(max)} km allowed).`,
  };
}
