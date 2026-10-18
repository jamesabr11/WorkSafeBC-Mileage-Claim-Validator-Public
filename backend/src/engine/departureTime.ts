// Works out which departure time to send to Google for a trip.
//
// Google rejects past departure times for driving, but claims are always for
// past trips. So a past trip is moved forward to the same weekday and local
// time in a later week, which gives Google's typical traffic for that slot.
// It is kept at least a day ahead so Google uses typical traffic rather than
// today's live incidents.

export const TRIP_TIME_ZONE = "America/Vancouver";

const MIN_LEAD_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface DepartureInput {
  date?: string; // "YYYY-MM-DD", from the form's Travel Date
  departureTime?: string; // "HH:mm", 24-hour, from the form's departure time
}

export interface Departure {
  trafficAware: boolean; // false means Google ignores traffic
  requestedLocal: string | null; // what the employee entered, "YYYY-MM-DDTHH:mm"
  sentToGoogle: string | null; // ISO UTC time sent to Google, null if none
  sentToGoogleLocal: string | null; // the same time in Vancouver local time
  isProxy: boolean; // true when the date was moved forward
  note: string; // plain-language explanation for the results page
}

interface LocalDateTime {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseLocal(date: string, time: string): LocalDateTime | null {
  const d = DATE_RE.exec(date);
  const t = TIME_RE.exec(time);
  if (!d || !t) return null;
  const parts = {
    year: Number(d[1]),
    month: Number(d[2]),
    day: Number(d[3]),
    hour: Number(t[1]),
    minute: Number(t[2]),
  };
  const check = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (check.getUTCMonth() !== parts.month - 1 || check.getUTCDate() !== parts.day) {
    return null; // e.g. 2026-02-30
  }
  return parts;
}

// Offset of the time zone from UTC at a given instant, in ms.
function zoneOffsetMs(instantMs: number, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(
    fmt.formatToParts(new Date(instantMs)).map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return asUtc - Math.floor(instantMs / 1000) * 1000;
}

// The UTC instant of a wall-clock time in the trip time zone (handles DST).
function localToUtcMs(local: LocalDateTime, timeZone: string): number {
  const naive = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  const first = naive - zoneOffsetMs(naive, timeZone);
  const second = naive - zoneOffsetMs(first, timeZone);
  return second;
}

function addDays(local: LocalDateTime, days: number): LocalDateTime {
  const d = new Date(Date.UTC(local.year, local.month - 1, local.day) + days * DAY_MS);
  return {
    ...local,
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
const formatLocal = (l: LocalDateTime) =>
  `${l.year}-${pad(l.month)}-${pad(l.day)}T${pad(l.hour)}:${pad(l.minute)}`;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekdayOf = (l: LocalDateTime) =>
  WEEKDAYS[new Date(Date.UTC(l.year, l.month - 1, l.day)).getUTCDay()];

export function resolveDeparture(
  input: DepartureInput,
  now: Date = new Date(),
  timeZone: string = TRIP_TIME_ZONE,
): Departure {
  const date = input.date?.trim() ?? "";
  const time = input.departureTime?.trim() ?? "";

  const noTraffic = (note: string): Departure => ({
    trafficAware: false,
    requestedLocal: null,
    sentToGoogle: null,
    sentToGoogleLocal: null,
    isProxy: false,
    note,
  });

  if (!date || !time) {
    return noTraffic(
      "No departure date and time were provided, so travel times don't account for traffic.",
    );
  }

  const requested = parseLocal(date, time);
  if (!requested) {
    return noTraffic(
      `The departure date or time ("${date}" "${time}") isn't valid, so travel times don't account for traffic.`,
    );
  }

  const earliest = now.getTime() + MIN_LEAD_MS;
  let used = requested;
  let weeks = 0;
  while (localToUtcMs(used, timeZone) < earliest) {
    weeks += 1;
    used = addDays(requested, weeks * 7);
  }

  const sentMs = localToUtcMs(used, timeZone);
  const isProxy = weeks > 0;
  return {
    trafficAware: true,
    requestedLocal: formatLocal(requested),
    sentToGoogle: new Date(sentMs).toISOString(),
    sentToGoogleLocal: formatLocal(used),
    isProxy,
    note: isProxy
      ? `Travel times use typical traffic for a ${weekdayOf(requested)} at ${time}, because Google can't look up traffic for past dates.`
      : `Travel times use Google's predicted traffic for ${formatLocal(requested).replace("T", " ")}.`,
  };
}
