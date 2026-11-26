// Pure validation logic: claim in, list of issues out.
// No React or DOM code here, so it is easy to test and to reuse on a backend.

import { officeById } from "./offices";

export type LocationType =
  | ""
  | "home"
  | "assigned-office"
  | "non-assigned-office"
  | "non-worksafebc"
  | "terminal";

export const LOCATION_TYPES: { value: Exclude<LocationType, "">; label: string }[] = [
  { value: "home", label: "Home" },
  { value: "assigned-office", label: "Assigned WorkSafeBC office" },
  { value: "non-assigned-office", label: "Non-assigned WorkSafeBC office" },
  { value: "non-worksafebc", label: "Non-WorkSafeBC location" },
  { value: "terminal", label: "Travel terminal" },
];

// One stop on the trip, in order. Origin is where the trip starts.
// - home / assigned-office: the address comes from the employee's earlier answers
// - non-assigned-office: `location` holds the id of the chosen WorkSafeBC office
// - non-worksafebc / terminal: `location` holds the address or place, which is
//   either picked from Google's suggestions (placeId) or entered by hand with
//   a note for Accounting (manualEntry, manualNote)
export interface RoutePoint {
  type: LocationType;
  location: string;
  placeId: string;
  manualEntry: boolean;
  manualNote: string;
  lat: number | null; // Place Details when picked; null if unknown / manual
  lng: number | null;
  verifiedTerminal: boolean; // true for verified airport / ferry / transit
}

// One Way: the route as entered. Round Trip: the last stop is the return to the
// origin (for example Home -> Office -> Home). The form adds that stop itself and
// keeps it identical to the origin; to the server it is an ordinary stop.
export type TripType = "one-way" | "round-trip";

export interface ClaimFormValues {
  tripType: TripType;
  name: string;
  homeAddress: string;
  homeAddressPlaceId: string;
  homeAddressManualEntry: boolean;
  homeAddressManualNote: string;
  homeAddressLat: number | null;
  homeAddressLng: number | null;
  assignedOffice: string;
  date: string;
  purpose: string;
  route: RoutePoint[];
  odometer: string;
}

// Where an issue belongs: a top-level field, a field on one stop
// (for example "route.1.location"), or the route as a whole.
export type IssueField =
  | Exclude<keyof ClaimFormValues, "route">
  | "route"
  | `route.${number}.${keyof RoutePoint}`;

// "error"   = must be fixed before submitting
// "warning" = flagged for review, not blocked
export interface Issue {
  level: "error" | "warning";
  field: IssueField;
  message: string;
  where?: string; // for example "Origin" or "Origin to Stop 1", shown in the results list
}

export const MAX_STOPS = 8; // # of stops after origin

// True for the automatic return stop of a round trip (always the last stop)
export function isReturnStop(
  claim: Pick<ClaimFormValues, "tripType" | "route">,
  index: number
): boolean {
  return claim.tripType === "round-trip" && index > 0 && index === claim.route.length - 1;
}

// Does the route already end where it starts? (Then a round trip must not add
// a second return stop.)
export function endsAtOrigin(
  claim: Pick<ClaimFormValues, "route" | "homeAddress" | "assignedOffice">
): boolean {
  const { route } = claim;
  if (route.length < 2) return false;
  const first = resolveLocation(route[0], claim).toLowerCase();
  const last = resolveLocation(route[route.length - 1], claim).toLowerCase();
  return first !== "" && first === last;
}

// "Origin", "Stop 1", ...
export function pointLabel(index: number): string {
  return index === 0 ? "Origin" : `Stop ${index}`;
}

// The address a route point stands for ("" if it isn't filled in yet)
export function resolveLocation(
  point: RoutePoint,
  claim: Pick<ClaimFormValues, "homeAddress" | "assignedOffice">
): string {
  switch (point.type) {
    case "home":
      return claim.homeAddress.trim();
    case "assigned-office":
      return officeById(claim.assignedOffice)?.address ?? "";
    case "non-assigned-office":
      return officeById(point.location)?.address ?? "";
    case "non-worksafebc":
    case "terminal":
      return point.location.trim();
    default:
      return "";
  }
}

// A short name for each route point, as entered on the form: "Home", an office
// name such as "Surrey office", or the address or place typed for other stops.
export function routePointNames(
  claim: Pick<ClaimFormValues, "route" | "assignedOffice">
): string[] {
  const officeName = (id: string) => {
    const name = officeById(id)?.name;
    if (!name) return "WorkSafeBC office";
    return /office/i.test(name) ? name : `${name} office`;
  };
  return claim.route.map((point) => {
    switch (point.type) {
      case "home":
        return "Home";
      case "assigned-office":
        return officeName(claim.assignedOffice);
      case "non-assigned-office":
        return officeName(point.location);
      case "non-worksafebc":
      case "terminal":
        return point.location.trim() || "Unnamed stop";
      default:
        return "Unnamed stop";
    }
  });
}

export type AddressField ="homeAddress" | `route.${number}.location`;

// One distinct address and every form field that holds it
export interface AddressTarget {
  address: string;
  fields: AddressField[];
  labels: string[]; // for example "Home address" or "Stop 1"
}

// The typed addresses Google should check. Addresses picked from Google's
// suggestions already exist, so only ones entered by hand are checked. The home
// address counts even when it isn't on the route, because the commute rules use
// it. WorkSafeBC offices come from a fixed list, and terminals are entered by
// name, not street address.
export function addressesToVerify(
  claim: Pick<ClaimFormValues, "homeAddress" | "homeAddressManualEntry" | "route">
): AddressTarget[] {
  const targets = new Map<string, AddressTarget>();
  const add = (text: string, field: AddressField, label: string) => {
    const address = text.trim();
    if (!address) return;
    const key = address.toLowerCase();
    const target = targets.get(key) ?? { address, fields: [], labels: [] };
    target.fields.push(field);
    target.labels.push(label);
    targets.set(key, target);
  };

  if (claim.homeAddressManualEntry) add(claim.homeAddress, "homeAddress", "Home address");
  claim.route.forEach((point, i) => {
    if (point.type === "non-worksafebc" && point.manualEntry) {
      add(point.location, `route.${i}.location`, pointLabel(i));
    }
  });
  return [...targets.values()];
}

// A typed address must be picked from the suggestions, or entered by hand
// with a note so Accounting can check it
function checkAddressSource(
  add: (level: Issue["level"], field: IssueField, message: string, where?: string) => void,
  text: string,
  source: { placeId: string; manualEntry: boolean; manualNote: string },
  fields: { address: IssueField; note: IssueField },
  where: string
) {
  if (!text.trim()) return;
  if (source.manualEntry) {
    if (!source.manualNote.trim()) {
      add("error", fields.note, "Describe this location so Accounting can verify it.", where);
    }
  } else if (!source.placeId) {
    add(
      "error",
      fields.address,
      "Select the address from the list. If it isn't listed, check \"I can't find this address\" and describe the location.",
      where
    );
  }
}

export function validateClaim(claim: ClaimFormValues): Issue[] {
  const issues: Issue[] = [];
  const add = (
    level: Issue["level"],
    field: IssueField,
    message: string,
    where?: string
  ) => issues.push({ level, field, message, where });


  const name = claim.name.trim();
  const homeAddress = claim.homeAddress.trim();
  const assignedOffice = claim.assignedOffice.trim();
  const purpose = claim.purpose.trim();
  const points = claim.route ?? [];
  const driven = parseFloat(claim.odometer);

  // --------------------------------------------------------------
  // Warning / Error Messages
  // --------------------------------------------------------------
  
  // Employee information
  if (!name) {
    add("warning", "name", "Please enter your name.");
  }

  // Home address (needed for commute rules and for "Home" route points)
  if (!homeAddress) {
    add("warning", "homeAddress", "Please add your home address so commute rules can be applied.");
  }
  checkAddressSource(
    add,
    homeAddress,
    {
      placeId: claim.homeAddressPlaceId,
      manualEntry: claim.homeAddressManualEntry,
      manualNote: claim.homeAddressManualNote,
    },
    { address: "homeAddress", note: "homeAddressManualNote" },
    "Home address"
  );

  // Assigned WorkSafeBC office (needed for commute rules and for "Assigned office" route points)
  if (!assignedOffice) {
    add("warning", "assignedOffice", "Please select your assigned WorkSafeBC office so commute rules can be applied.");
  }

  // Trip date
  if (!claim.date) {
    add("error", "date", "Please select the travel date.");
  } else if (new Date(claim.date + "T00:00") > new Date()) {
    add("error", "date", "The travel date can't be in the future.");
  }

  // Purpose
  if (!purpose) add("error", "purpose", "Please enter the business purpose of the trip.");

  // Route: an ordered list of stops
  if (points.length < 2) {
    add("error", "route", "Add at least two stops: where the trip starts and where it ends.");
  }

  // A round trip needs somewhere to go before the return to the origin
  if (claim.tripType === "round-trip" && points.length === 2) {
    add("error", "route", "A round trip needs a destination. Add a stop between the origin and the return.");
  }

  // Distance driven (odometer)
  if (Number.isNaN(driven) || driven <= 0) {
    add("error", "odometer", "Please enter the distance driven shown on your odometer. It must be greater than 0 km.");
  } else if (driven > 850) {
    add("warning", "odometer", "This distance is over 850 km. Claims this long may need additional approval.");
  }


  // Two neighbouring stops can't be the same location
  const checkNeighbour = (i: number) => {
    const here = resolveLocation(points[i], claim).toLowerCase();
    const before = resolveLocation(points[i - 1], claim).toLowerCase();
    if (here && before && here === before) {
      add(
        "error",
        `route.${i}.type`,
        "These two stops are the same location. Please check both entries.",
        `${pointLabel(i - 1)} to ${pointLabel(i)}`
      );
    }
  };

  points.forEach((point, i) => {
    const label = pointLabel(i);

    // The return stop is a copy of the origin, which is checked as the origin.
    // Only make sure the stop before it isn't the origin too.
    if (isReturnStop(claim, i)) {
      checkNeighbour(i);
      return;
    }

    if (!point.type) {
      add("error", `route.${i}.type`, "Please select the location type.", label);
      return;
    }

    if (point.type === "home" && !homeAddress) {
      add("error", `route.${i}.type`, "Please enter your home address first.", label);
    }

    if (point.type === "assigned-office" && !assignedOffice) {
      add("error", `route.${i}.type`, "Please select your assigned WorkSafeBC office above first.", label);
    }

    if (point.type === "non-assigned-office") {
      if (!point.location) {
        add("error", `route.${i}.location`, "Please select a WorkSafeBC office.", label);
      } else if (point.location === assignedOffice) {
        add(
          "error",
          `route.${i}.location`,
          "This is your assigned office. Choose \"Assigned WorkSafeBC office\" as the location type instead.",
          label
        );
      }
    }

    if (point.type === "non-worksafebc" && !point.location.trim()) {
      add("error", `route.${i}.location`, "Please enter the address or location name.", label);
    }

    if (point.type === "terminal" && !point.location.trim()) {
      add("error", `route.${i}.location`, "Please enter the terminal name.", label);
    }

    if (point.type === "non-worksafebc" || point.type === "terminal") {
      checkAddressSource(
        add,
        point.location,
        point,
        { address: `route.${i}.location`, note: `route.${i}.manualNote` },
        label
      );
    }

    if (i > 0) checkNeighbour(i);
  });

  return issues;
}