import { Claim, RoutePoint } from "./claimSchema";
import { officeById } from "./offices";

export interface ValidationIssue {
  level: "error" | "warning";
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

function resolveLocation(
  point: RoutePoint,
  claim: { homeAddress: string; assignedOffice: string },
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

function pointLabel(index: number): string {
  return index === 0 ? "Origin" : `Stop ${index}`;
}

// [places] added: a typed address must be picked from Google's suggestions,
// or entered by hand with a note so Accounting can check it
interface AddressSource {
  placeId?: string;
  manualEntry?: boolean;
  manualNote?: string;
}

function checkAddressSource(
  errors: ValidationIssue[],
  text: string,
  source: AddressSource,
  fields: { address: string; note: string },
  label: string,
) {
  if (!text.trim()) return;
  if (source.manualEntry) {
    if (!source.manualNote?.trim()) {
      errors.push({
        level: "error",
        field: fields.note,
        message: `${label}: Please describe where this is so Accounting can check it.`,
      });
    }
  } else if (!source.placeId?.trim()) {
    errors.push({
      level: "error",
      field: fields.address,
      message: `${label}: Please choose this address from the suggestions, or tick "I can't find this address" and describe the location.`,
    });
  }
}

export function validateClaim(claim: Claim): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const name = claim.name.trim();
  const homeAddress = claim.homeAddress.trim();
  const assignedOffice = claim.assignedOffice.trim();
  const purpose = claim.purpose.trim();
  const points = claim.route ?? [];

  const odometerRaw = claim.odometer ?? "";
  const driven =
    typeof odometerRaw === "string" ? parseFloat(odometerRaw) : odometerRaw;

  // Employee information (warnings)
  if (!name) {
    warnings.push({
      level: "warning",
      field: "name",
      message: "Please enter your name.",
    });
  }

  if (!homeAddress) {
    warnings.push({
      level: "warning",
      field: "homeAddress",
      message: "Please add your home address so commute rules can be applied.",
    });
  }

  // [places] added
  checkAddressSource(
    errors,
    homeAddress,
    {
      placeId: claim.homeAddressPlaceId,
      manualEntry: claim.homeAddressManualEntry,
      manualNote: claim.homeAddressManualNote,
    },
    { address: "homeAddress", note: "homeAddressManualNote" },
    "Home address",
  );

  if (!assignedOffice) {
    warnings.push({
      level: "warning",
      field: "assignedOffice",
      message:
        "Please select your assigned WorkSafeBC office so commute rules can be applied.",
    });
  }

  // Travel date (errors)
  if (!claim.date) {
    errors.push({
      level: "error",
      field: "date",
      message: "Please select the travel date.",
    });
  } else {
    const travelDate = new Date(claim.date + "T00:00");
    const now = new Date();
    if (travelDate > now) {
      errors.push({
        level: "error",
        field: "date",
        message: "The travel date can't be in the future.",
      });
    }
  }

  // Purpose (error)
  if (!purpose) {
    errors.push({
      level: "error",
      field: "purpose",
      message: "Please enter the business purpose of the trip.",
    });
  }

  // Route length (error)
  if (points.length < 2) {
    errors.push({
      level: "error",
      field: "route",
      message:
        "A trip needs at least two stops: where it starts and where it goes.",
    });
  }

  if (points.length > 9) {
    errors.push({
      level: "error",
      field: "route",
      message: "Maximum of 9 route points allowed.",
    });
  }

  // Distance driven per odometer (error/warning)
  if (Number.isNaN(driven) || driven <= 0 || !Number.isFinite(driven)) {
    errors.push({
      level: "error",
      field: "odometer",
      message:
        "Please enter the distance driven shown on your odometer. It must be greater than 0 km.",
    });
  } else if (driven > 850) {
    warnings.push({
      level: "warning",
      field: "odometer",
      message:
        "This distance is over 850 km. Claims this long may need additional approval.",
    });
  }

  // Route point validation
  let previousDeparture: { label: string; time: string } | null = null;

  points.forEach((point, i) => {
    const label = pointLabel(i);

    // Departure time (error) for every point the employee left, i.e. all but
    // the final destination. The form's time input gives "HH:mm" in 24-hour
    // form. A claim-level departureTime still counts for the origin.
    // Each departure must be later than the one before it.
    if (i === 0 || i < points.length - 1) {
      const departureTime =
        point.departureTime?.trim() ||
        (i === 0 ? (claim.departureTime?.trim() ?? "") : "");
      if (!departureTime) {
        errors.push({
          level: "error",
          field: `route.${i}.departureTime`,
          message: `${label}: Please enter the departure time.`,
        });
        previousDeparture = null;
      } else if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(departureTime)) {
        errors.push({
          level: "error",
          field: `route.${i}.departureTime`,
          message: `${label}: Please enter the departure time as hours and minutes, for example 08:30.`,
        });
        previousDeparture = null;
      } else {
        if (previousDeparture && departureTime <= previousDeparture.time) {
          errors.push({
            level: "error",
            field: `route.${i}.departureTime`,
            message: `${label}: The departure time must be later than the departure time from ${previousDeparture.label} (${previousDeparture.time}).`,
          });
        }
        previousDeparture = { label, time: departureTime };
      }
    }

    if (!point.type) {
      errors.push({
        level: "error",
        field: `route.${i}.type`,
        message: "Please select the location type.",
      });
      return;
    }

    if (point.type === "home" && !homeAddress) {
      errors.push({
        level: "error",
        field: `route.${i}.type`,
        message: "Please enter your home address first.",
      });
    }

    if (point.type === "assigned-office" && !assignedOffice) {
      errors.push({
        level: "error",
        field: `route.${i}.type`,
        message: "Please select your assigned WorkSafeBC office above first.",
      });
    }

    if (point.type === "non-assigned-office") {
      if (!point.location) {
        errors.push({
          level: "error",
          field: `route.${i}.location`,
          message: "Please select a WorkSafeBC office.",
        });
      } else if (point.location === assignedOffice) {
        errors.push({
          level: "error",
          field: `route.${i}.location`,
          message:
            'This is your assigned office. Choose "Assigned WorkSafeBC office" as the location type instead.',
        });
      } else if (!officeById(point.location)) {
        errors.push({
          level: "error",
          field: `route.${i}.location`,
          message: "Invalid office selection.",
        });
      }
    }

    if (point.type === "non-worksafebc" && !point.location.trim()) {
      errors.push({
        level: "error",
        field: `route.${i}.location`,
        message: "Please enter the address or location name.",
      });
    }

    if (point.type === "terminal" && !point.location.trim()) {
      errors.push({
        level: "error",
        field: `route.${i}.location`,
        message: "Please enter the terminal name.",
      });
    }

    // [places] added
    if (point.type === "non-worksafebc" || point.type === "terminal") {
      checkAddressSource(
        errors,
        point.location,
        point,
        { address: `route.${i}.location`, note: `route.${i}.manualNote` },
        label,
      );
    }

    // Consecutive duplicate locations
    if (i > 0) {
      const here = resolveLocation(point, claim).toLowerCase();
      const before = resolveLocation(points[i - 1], claim).toLowerCase();
      if (here && before && here === before) {
        errors.push({
          level: "error",
          field: `route.${i}.type`,
          message:
            "These two are the same location. Please check both entries.",
        });
      }
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
