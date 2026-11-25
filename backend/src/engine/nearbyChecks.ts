// Flags a stop typed as a non-WorkSafeBC location that is really next to an office
// (for example a coffee shop across the street) or next to the employee's home.
// It uses the coordinates stored when an address is picked from Google's suggestions.
// It only advises: a flag never blocks a claim. The distances below are team
// placeholders, not confirmed by the sponsor.

export const NEAR_OFFICE_KM = 1; // a non-WorkSafeBC stop this close to an office is flagged
export const NEAR_HOME_KM = 1; // a non-WorkSafeBC stop this close to the home address is flagged

export interface NearbyFlag {
  type: "near_office" | "near_home";
  message: string;
}

export interface StopGeo {
  type: string; // form value, e.g. "non-worksafebc"
  lat?: unknown; // number or numeric string; missing for manual entries
  lng?: unknown;
}

export interface OfficeGeo {
  name: string;
  lat?: unknown;
  lng?: unknown;
}

export interface Coord {
  lat: number;
  lng: number;
}

const R = 6371; // Earth radius in km
const rad = (d: number) => (d * Math.PI) / 180;

// Straight-line distance between two points, in km.
export function distanceKm(a: Coord, b: Coord): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Accepts numbers or numeric strings; empty or invalid values give null.
function coordOf(lat: unknown, lng: unknown): Coord | null {
  if (
    lat === undefined ||
    lat === null ||
    lat === "" ||
    lng === undefined ||
    lng === null ||
    lng === ""
  )
    return null;
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  return { lat: la, lng: ln };
}

const label = (i: number) => (i === 0 ? "Origin" : `Stop ${i}`);
const show = (km: number) =>
  km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;

export function checkNearbyStops(
  stops: StopGeo[],
  home: { lat?: unknown; lng?: unknown },
  offices: OfficeGeo[],
): NearbyFlag[] {
  const flags: NearbyFlag[] = [];
  const homeCoord = coordOf(home.lat, home.lng);
  const officeCoords = offices
    .map((o) => ({ name: o.name, coord: coordOf(o.lat, o.lng) }))
    .filter((o): o is { name: string; coord: Coord } => o.coord !== null);

  stops.forEach((stop, i) => {
    if (stop.type !== "non-worksafebc") return;
    const here = coordOf(stop.lat, stop.lng);
    if (!here) return; // manual entries and unpicked addresses have no coordinates

    let nearest: { name: string; km: number } | null = null;
    for (const o of officeCoords) {
      const km = distanceKm(here, o.coord);
      if (km <= NEAR_OFFICE_KM && (!nearest || km < nearest.km))
        nearest = { name: o.name, km };
    }
    if (nearest) {
      flags.push({
        type: "near_office",
        message: `${label(i)} is only ${show(nearest.km)} from ${nearest.name}. The employee may have visited the office. Check that this was a separate business stop.`,
      });
    }

    if (homeCoord) {
      const km = distanceKm(here, homeCoord);
      if (km <= NEAR_HOME_KM) {
        flags.push({
          type: "near_home",
          message: `${label(i)} is only ${show(km)} from their home address. Check that this stop was a separate business trip.`,
        });
      }
    }
  });

  return flags;
}
