import fs from "fs";
import path from "path";
import { Pool } from "pg";

// Load backend/.env before creating the database connection pool.
// The hosted demo has no .env file: Cloud Run supplies the settings instead.
try {
  process.loadEnvFile(path.join(__dirname, "..", ".env"));
} catch {
  if (process.env.NODE_ENV !== "production") {
    console.warn("Database environment file could not be loaded.");
  }
}

// Confirm that the database connection is configured
if (!process.env.DATABASE_URL) {
  console.warn("DATABASE_URL is not configured.");
}

// Create PostgreSQL connection pool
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

// Runs database/schema.sql at startup, so a new database (like the hosted demo's)
// gets its tables and offices without anyone running psql. The file only creates
// what's missing (IF NOT EXISTS, ON CONFLICT DO NOTHING), so re-running it never
// touches saved claims. It does NOT change existing tables: a changed column
// needs its own ALTER TABLE step.
// The advisory lock stops two servers starting at once from both creating tables.
const SCHEMA_LOCK_ID = 727001;

export async function applySchema() {
  if (!process.env.DATABASE_URL) return;
  const sql = fs.readFileSync(path.join(__dirname, "..", "database", "schema.sql"), "utf8");
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [SCHEMA_LOCK_ID]);
    await client.query(sql);
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [SCHEMA_LOCK_ID]).catch(() => {});
    client.release();
  }
}

// 1. Fetch all offices for the dropdown
export async function getAllOffices() {
  const { rows } = await pool.query(
    `SELECT office_id, name, address, region, lat, lng
     FROM offices
     ORDER BY region ASC, name ASC`
  );
  return rows;
}

// 2. Save a validated, passing claim inside a single transaction
export interface SaveClaimPayload {
  name: string;
  assignedOffice: string;
  date: string;
  purpose: string;
  odometer: number; // distance driven; this is the claim
  route: {
    type: string;
    address: string;
    placeId?: string;
    manualEntry: boolean;
    manualNote?: string;
  }[];
  report: {
    legs: { km: number | null; reason: string; drivenKm: number | null }[];
    totalDrivenKm: number | null;
    totalReimbursableKm: number | null;
    distanceCheck: { status: string; message?: string };
    flags?: unknown[];
  };
  legPolylines?: (string | null)[]; // encoded route line per leg, for the review map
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
        employee_name_snapshot, office_id, travel_date,
        business_purpose, odometer_distance_km,
        total_driven_km, reimbursable_distance_km, reimbursement_rate, reimbursement_amount,
        distance_check_status, distance_check_message, routes_source, flags, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      RETURNING claim_id, status, reimbursement_amount, created_at`,
      [
        data.name.trim() || null,
        data.assignedOffice || null,
        data.date,
        data.purpose.trim(),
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
          manual_entry, manual_note,
          leg_distance_km, leg_reimbursable_km, leg_reason, leg_polyline
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          claimId,
          i,
          stop.type,
          stop.address,
          stop.placeId || null,
          stop.manualEntry,
          stop.manualNote?.trim() || null,
          leg?.drivenKm ?? null,
          leg?.km ?? null,
          leg?.reason ?? null,
          data.legPolylines?.[i] ?? null, // undefined for the final stop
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
      c.employee_name_snapshot AS employee_name,
      TO_CHAR(c.travel_date, 'YYYY-MM-DD') AS travel_date,
      c.business_purpose,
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
    ORDER BY c.created_at DESC, c.claim_id DESC
  `);

  return rows;
}

// DATABASE: Retrieve a detailed individual claim
export async function getClaimById(claimId: number) {
  const claimResult = await pool.query(
    `
    SELECT
      c.claim_id,
      c.employee_name_snapshot AS employee_name,
      c.office_id,
      o.name AS office_name,
      TO_CHAR(c.travel_date, 'YYYY-MM-DD') AS travel_date,
      c.business_purpose,
      c.odometer_distance_km,
      c.total_driven_km,
      c.reimbursable_distance_km,
      c.reimbursement_rate,
      c.reimbursement_amount,
      c.distance_check_status,
      c.distance_check_message,
      c.routes_source,
      c.flags,
      c.status,
      c.created_at
    FROM claims c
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
      manual_entry,
      manual_note,
      leg_distance_km,
      leg_reimbursable_km,
      leg_reason,
      leg_polyline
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
      c.odometer_distance_km AS "claimedKm", -- the odometer distance is the claim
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