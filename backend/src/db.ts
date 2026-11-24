import { Pool } from "pg";
import type { ClaimRecord } from "./engine/anomalyChecks";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export interface OfficeCoordRow {
  lat: number;
  lng: number;
}

function dbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

/** Read stored office coords. null = no coords yet. Throws if the DB is unreachable. */
export async function getOfficeCoords(
  officeId: string,
): Promise<OfficeCoordRow | null> {
  const { rows } = await pool.query<{ lat: string | number | null; lng: string | number | null }>(
    `SELECT lat, lng FROM offices WHERE office_id = $1`,
    [officeId],
  );
  if (rows.length === 0) return null;
  const lat = rows[0].lat === null ? NaN : Number(rows[0].lat);
  const lng = rows[0].lng === null ? NaN : Number(rows[0].lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

/** Persist office coords after a successful Places lookup. Throws if the DB is unreachable. */
export async function saveOfficeCoords(
  officeId: string,
  coord: OfficeCoordRow,
): Promise<void> {
  await pool.query(
    `UPDATE offices SET lat = $2, lng = $3 WHERE office_id = $1`,
    [officeId, coord.lat, coord.lng],
  );
}

export { dbConfigured };

// 1. Fetch all offices for the dropdown
export async function getAllOffices() {
  const { rows } = await pool.query(
    `SELECT office_id, name, address, region, lat, lng
     FROM offices
     ORDER BY region ASC, name ASC`
  );
  return rows;
}

// 2. Fetch employee history to replace SAMPLE_HISTORY in anomalyChecks
export async function getEmployeeClaimHistory(
  employeeId?: number,
  employeeName?: string
): Promise<ClaimRecord[]> {
  if (!employeeId && !employeeName?.trim()) return [];

  const { rows } = await pool.query(
    `SELECT
       c.claim_id,
       COALESCE(e.name, c.employee_name_snapshot) AS employee,
       TO_CHAR(c.travel_date, 'YYYY-MM-DD') AS date,
       c.claimed_distance_km::float AS "claimedKm",
       COALESCE(
         json_agg(
           json_build_object('address', s.location)
           ORDER BY s.stop_order ASC
         ) FILTER (WHERE s.stop_id IS NOT NULL),
         '[]'
       ) AS route
     FROM claims c
     LEFT JOIN employees e ON c.employee_id = e.employee_id
     LEFT JOIN claim_stops s ON c.claim_id = s.claim_id
     WHERE ($1::int IS NOT NULL AND c.employee_id = $1)
        OR ($1::int IS NULL AND LOWER(TRIM(COALESCE(e.name, c.employee_name_snapshot))) = LOWER(TRIM($2)))
     GROUP BY c.claim_id, e.name`,
    [employeeId ?? null, employeeName ?? null]
  );

  return rows;
}

// 3. Save a validated, passing claim inside a single transaction
export interface SaveClaimPayload {
  employeeId?: number;
  name: string;
  assignedOffice: string;
  date: string;
  departureTime?: string;
  purpose: string;
  claimedDistance: number;
  odometer: number;
  route: {
    type: string;
    address: string;
    placeId?: string;
    manualEntry: boolean;
    manualNote?: string;
    departureTime?: string;
  }[];
  report: {
    legs: { km: number | null; reason: string; drivenKm: number | null }[];
    totalDrivenKm: number | null;
    totalReimbursableKm: number | null;
    distanceCheck: { status: string; message?: string };
    flags?: unknown[];
  };
  routesSource?: string;
  ratePerKm?: number;
}

export async function savePassingClaim(data: SaveClaimPayload) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const rate = data.ratePerKm ?? 0.7;
    const reimbursableKm = data.report.totalReimbursableKm ?? 0;
    const amount = Math.round(reimbursableKm * rate * 100) / 100;
    const flags = data.report.flags ?? [];
    const status = flags.length > 0 || data.report.distanceCheck.status !== "ok" ? "Flagged" : "Approved";

    const claimRes = await client.query(
      `INSERT INTO claims (
        employee_id, employee_name_snapshot, office_id, travel_date, departure_time,
        business_purpose, claimed_distance_km, odometer_distance_km,
        total_driven_km, reimbursable_distance_km, reimbursement_rate, reimbursement_amount,
        distance_check_status, distance_check_message, routes_source, flags, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      RETURNING claim_id, status, reimbursement_amount, created_at`,
      [
        data.employeeId ?? null,
        data.name.trim() || null,
        data.assignedOffice || null,
        data.date,
        data.departureTime || null,
        data.purpose.trim(),
        data.claimedDistance,
        data.odometer,
        data.report.totalDrivenKm,
        data.report.totalReimbursableKm,
        rate,
        amount,
        data.report.distanceCheck.status,
        data.report.distanceCheck.message ?? null,
        data.routesSource ?? "google",
        JSON.stringify(flags),
        status,
      ]
    );

    const claimId = claimRes.rows[0].claim_id;

    for (let i = 0; i < data.route.length; i++) {
      const stop = data.route[i];
      const leg = data.report.legs[i]; // undefined for the final stop
      await client.query(
        `INSERT INTO claim_stops (
          claim_id, stop_order, location_type, location, place_id,
          manual_entry, manual_note, departure_time,
          leg_distance_km, leg_reimbursable_km, leg_reason
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          claimId,
          i,
          stop.type,
          stop.address,
          stop.placeId || null,
          stop.manualEntry,
          stop.manualNote?.trim() || null,
          stop.departureTime || null,
          leg?.drivenKm ?? null,
          leg?.km ?? null,
          leg?.reason ?? null,
        ]
      );
    }

    await client.query("COMMIT");
    return claimRes.rows[0];
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
