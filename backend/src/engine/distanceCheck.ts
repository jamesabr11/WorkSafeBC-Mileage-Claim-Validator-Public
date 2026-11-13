export const TOLERANCE_KM = 2;

export type DistanceCheckResult =
  | { status: "ok" }
  | { status: "outside_range"; message: string }
  | { status: "cannot_check"; message: string };

// routeKms: the distances of the routes Google returned for this leg (up to 3).
// The claimed distance passes if it falls between the shortest and longest
// route, give or take the tolerance.
export function checkClaimedDistance(
  claimedKm: number,
  routeKms: number[],
  toleranceKm: number = TOLERANCE_KM,
): DistanceCheckResult {
  if (routeKms.length === 0) {
    return {
      status: "cannot_check",
      message: "No route distance was available to compare against.",
    };
  }

  const shortest = Math.min(...routeKms);
  const longest = Math.max(...routeKms);

  if (
    claimedKm >= shortest - toleranceKm &&
    claimedKm <= longest + toleranceKm
  ) {
    return { status: "ok" };
  }

  return {
    status: "outside_range",
    message: `You entered ${claimedKm} km on the odometer. Routes for this trip are ${shortest} to ${longest} km.`,
  };
}
