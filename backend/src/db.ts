import path from "path";
import { Pool } from "pg";
import type { ClaimRecord } from "./engine/anomalyChecks";

// Load backend/.env before creating the database connection pool
try {
  process.loadEnvFile(path.join(__dirname, "..", ".env"));
} catch {
  console.warn("Database environment file could not be loaded.");
}

// Confirm that the database connection is configured
if (!process.env.DATABASE_URL) {
  console.warn("DATABASE_URL is not configured.");
}

// Create PostgreSQL connection pool
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// 1. Fetch all offices for the dropdown
export async function getAllOffices() {
  const { rows } = await pool.query(
    `SELECT office_id, name, address, region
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

// DATABASE: Retrieve submitted claims for Accounting

export async function getAllClaims() {
  const { rows } = await pool.query(`
    SELECT
      c.claim_id,
      COALESCE(e.name, c.employee_name_snapshot) AS employee_name,
      c.travel_date,
      c.business_purpose,
      c.claimed_distance_km,
      c.odometer_distance_km,
      c.total_driven_km,
      c.reimbursable_distance_km,
      c.reimbursement_rate,
      c.reimbursement_amount,
      c.distance_check_status,
      c.distance_check_message,
      c.flags,
      c.status,
      c.created_at
    FROM claims c
    LEFT JOIN employees e
      ON c.employee_id = e.employee_id
    ORDER BY c.created_at DESC, c.claim_id DESC
  `);

  return rows;
}

// DATABASE: Retrieve a detailed individual claim
export async function getClaimById(claimId: number) {
  const claimResult = await pool.query(
    `
    SELECT
      c.*,
      COALESCE(e.name, c.employee_name_snapshot) AS employee_name,
      o.name AS office_name
    FROM claims c
    LEFT JOIN employees e
      ON c.employee_id = e.employee_id
    LEFT JOIN offices o
      ON c.office_id = o.office_id
    WHERE c.claim_id = $1
    `,
    [claimId]
  );

  if (claimResult.rows.length === 0) {
    return null;
  }

  const stopsResult = await pool.query(
    `
    SELECT
      stop_id,
      stop_order,
      location_type,
      location,
      departure_time,
      leg_distance_km,
      leg_reimbursable_km,
      leg_reason
    FROM claim_stops
    WHERE claim_id = $1
    ORDER BY stop_order ASC
    `,
    [claimId]
  );

  return {
    ...claimResult.rows[0],
    stops: stopsResult.rows,
  };
}

// DATABASE: Retrieve previous claims for anomaly detection
export async function getClaimHistory(employeeName: string) {
  const result = await pool.query(
    `
    SELECT
      c.employee_name_snapshot AS employee,
      c.travel_date AS date,
      c.claimed_distance_km AS "claimedKm",
      COALESCE(
        json_agg(
          json_build_object('address', s.location)
          ORDER BY s.stop_order
        ) FILTER (WHERE s.stop_id IS NOT NULL),
        '[]'::json
      ) AS route
    FROM claims c
    LEFT JOIN claim_stops s ON c.claim_id = s.claim_id
    WHERE LOWER(TRIM(c.employee_name_snapshot)) = LOWER(TRIM($1))
    GROUP BY c.claim_id
    ORDER BY c.claim_id DESC
    `,
    [employeeName]
  );

  return result.rows.map((row) => ({
    employee: String(row.employee),
    date: new Date(row.date).toISOString().slice(0, 10),
    claimedKm: Number(row.claimedKm),
    route: row.route as { address: string }[],
  }));
}