// Trip date handling for Google Routes.
//
// Claims keep a travel date, but departure times are not collected. Distances
// don't need a time of day, so Routes requests stay traffic-unaware. Travel
// times are average/static rather than traffic-aware.

export interface DepartureInput {
  date?: string; // "YYYY-MM-DD", from the form's Travel Date
}

export interface Departure {
  trafficAware: boolean; // always false: no departure time is collected
  requestedLocal: string | null;
  sentToGoogle: string | null;
  sentToGoogleLocal: string | null;
  isProxy: boolean;
  note: string; // plain-language explanation for the results page
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidDate(date: string): boolean {
  const d = DATE_RE.exec(date);
  if (!d) return false;
  const year = Number(d[1]);
  const month = Number(d[2]);
  const day = Number(d[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

export function resolveDeparture(input: DepartureInput): Departure {
  const date = input.date?.trim() ?? "";
  const dateNote =
    date && isValidDate(date)
      ? ` The trip date (${date}) is kept for the claim.`
      : date
        ? ` The trip date ("${date}") isn't a valid calendar date.`
        : "";

  return {
    trafficAware: false,
    requestedLocal: null,
    sentToGoogle: null,
    sentToGoogleLocal: null,
    isProxy: false,
    note: `Travel times don't account for traffic; distances don't need a departure time.${dateNote}`,
  };
}
