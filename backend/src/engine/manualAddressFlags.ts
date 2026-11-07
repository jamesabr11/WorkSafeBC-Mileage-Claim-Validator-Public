// Flags addresses the employee entered by hand because they couldn't find them
// in Google's suggestions. Like the anomaly flags, these never reject a claim;
// they tell Accounting which addresses to check.

export interface ManualAddressFlag {
  type: "manual_address";
  message: string;
}

interface ManualAddressInput {
  homeAddress?: unknown;
  homeAddressManualEntry?: unknown;
  homeAddressManualNote?: unknown;
  route?: unknown;
}

interface RoutePointInput {
  type?: unknown;
  location?: unknown;
  manualEntry?: unknown;
  manualNote?: unknown;
}

const pointLabel = (index: number) => (index === 0 ? "Origin" : `Stop ${index}`);

function flag(label: string, address: unknown, note: unknown): ManualAddressFlag {
  const noteText = String(note ?? "").trim();
  return {
    type: "manual_address",
    message:
      `${label}: "${String(address ?? "").trim()}" was entered by hand because it wasn't in Google's suggestions. ` +
      `Please check this address.${noteText ? ` Employee's note: ${noteText}` : ""}`,
  };
}

export function manualAddressFlags(claim: ManualAddressInput): ManualAddressFlag[] {
  const flags: ManualAddressFlag[] = [];

  if (claim.homeAddressManualEntry === true && String(claim.homeAddress ?? "").trim()) {
    flags.push(flag("Home address", claim.homeAddress, claim.homeAddressManualNote));
  }

  const route = Array.isArray(claim.route) ? (claim.route as RoutePointInput[]) : [];
  route.forEach((point, i) => {
    const typed = point?.type === "non-worksafebc" || point?.type === "terminal";
    if (typed && point.manualEntry === true && String(point.location ?? "").trim()) {
      flags.push(flag(pointLabel(i), point.location, point.manualNote));
    }
  });

  return flags;
}
