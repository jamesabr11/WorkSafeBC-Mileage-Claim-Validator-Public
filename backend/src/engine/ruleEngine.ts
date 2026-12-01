import { TRIP_RULES, Location } from "./tripTypeRules";

export interface Leg {
  from: Location;
  to: Location;
  legKm: number; // distance of this leg
  officeToLocationKm?: number; // only needed for home to non-WSBC location legs
}

// km is null when the leg can't be worked out. reason says why, in plain words.
export interface LegResult {
  km: number | null;
  reason: string;
}

const round = (n: number) => Math.round(n * 100) / 100;

export function calculateLeg(leg: Leg, homeToAssignedKm: number): LegResult {
  const rule = TRIP_RULES.find((r) => r.from === leg.from && r.to === leg.to);
  if (!rule) {
    return {
      km: null,
      reason: `No rule for ${leg.from} to ${leg.to}. Needs review.`,
    };
  }

  switch (rule.method) {
    case "nil":
      return {
        km: 0,
        reason:
          "Regular commute between home and the assigned office. Not reimbursed.",
      };
    case "incremental_excess": {
      const km = round(Math.max(0, leg.legKm - homeToAssignedKm));
      return {
        km,
        reason: `${leg.legKm} km minus the ${homeToAssignedKm} km regular commute.`,
      };
    }
    case "lesser_of_home_or_office": {
      if (leg.officeToLocationKm === undefined) {
        return {
          km: null,
          reason:
            "Missing the distance from the assigned office. Needs review.",
        };
      }
      const km = round(Math.min(leg.legKm, leg.officeToLocationKm));
      return {
        km,
        reason: `Lesser of ${leg.legKm} km from home and ${leg.officeToLocationKm} km from the assigned office.`,
      };
    }
    case "transport_leg":
      return {
        km: 0,
        reason:
          "Only distance driven is reimbursed. Travel between terminals (ferry, flight, etc.) is not. The ticket cost is claimed separately.",
      };
    case "full_mileage":
      return { km: round(leg.legKm), reason: "Full mileage." };
  }
}
