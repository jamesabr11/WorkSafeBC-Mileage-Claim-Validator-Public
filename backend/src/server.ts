import {
  savePassingClaim,
  getAllClaims,
  getClaimById,
  getClaimHistory,
  applySchema,
} from "./db";
import path from "path"; // [google-routes] added
import fs from "fs";
import express from "express";
import { sitePassword } from "./sitePassword";
import cors from "cors";
import { runClaim } from "./engine/runClaim";
import { getTripRoutes, type TripPoint } from "./engine/tripRoutes"; // [google-routes] added
import { getRouteOptions, routesMode } from "./engine/googleRoutes"; // [google-routes] added; getRouteOptions for saved route lines
import { validateAddresses } from "./engine/googleAddressValidation"; // [address-validation] added
import {
  addressValidationSchema,
  claimSchema,
  placeSelectionSchema,
  placeSuggestionSchema,
} from "./validation/claimSchema"; // [places] added placeSelectionSchema, placeSuggestionSchema
import { placesMode, selectPlace, suggestPlaces } from "./engine/googlePlaces"; // [places] added
import { manualAddressFlags } from "./engine/manualAddressFlags"; // [places] added
import { fillClaimOfficeCoords } from "./engine/officeGeocode";
import { officeById } from "./validation/offices";
import { validateClaim } from "./validation/validateClaim";
import { checkAnomalies } from "./engine/anomalyChecks";

// [google-routes] added: loads GOOGLE_MAPS_API_KEY / ROUTES_MODE from backend/.env
try {
  process.loadEnvFile(path.join(__dirname, "..", ".env"));
} catch {
  // No .env file: Google Routes runs in mock mode
}

const app = express();

// Health check (before the password gate, so it can be checked without logging in)
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

// Shows a login page before anything else when SITE_PASSWORD is set (the hosted
// demo). Locally it's usually unset, so nothing changes.
app.use(sitePassword(process.env.SITE_PASSWORD));

app.use(cors()); // lets the React dev server (port 5173) call this
app.use(express.json());

// Settings the browser needs at runtime. The Maps key is a browser key (restricted
// by referrer in Google Cloud), so it's fine to hand out; the hosted demo sets it
// here instead of baking it into the frontend build.
app.get("/api/config", (req, res) => {
  res.json({ mapsKey: process.env.GOOGLE_MAPS_BROWSER_KEY?.trim() || null });
});

// Claim validation (Zod-based schema validation)
app.post("/api/claims/validate", (req, res) => {
  try {
    const parsed = claimSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        valid: false,
        errors: [
          {
            level: "error",
            field: "_schema",
            message: "Invalid request structure",
          },
        ],
        warnings: [],
      });
    }

    const result = validateClaim(parsed.data);

    res.json({
      valid: result.valid,
      errors: result.errors,
      warnings: result.warnings,
    });
  } catch (err) {
    res.status(500).json({
      valid: false,
      errors: [
        {
          level: "error",
          field: "_internal",
          message: "Internal server error",
        },
      ],
      warnings: [],
    });
  }
});

// [address-validation] added: ACCEPT / CONFIRM / FIX for each address.
// Body: { addresses: string[], regionCode?: "CA" }
app.post("/api/addresses/validate", async (req, res) => {
  const parsed = addressValidationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Please send 1 to 10 addresses, each under 280 characters.",
    });
    return;
  }
  res.json(
    await validateAddresses(parsed.data.addresses, parsed.data.regionCode),
  );
});

// [places] added: address and place suggestions while typing.
// Body: { input, kind?: "address" | "terminal", sessionToken? }
app.post("/api/places/autocomplete", async (req, res) => {
  const parsed = placeSuggestionSchema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: "Please send 3 to 278 characters to search for." });
    return;
  }
  const { input, kind, sessionToken } = parsed.data;
  res.json(await suggestPlaces(input, kind, sessionToken));
});

// [places] added: ends the typing session when a suggestion is picked.
// Body: { placeId, sessionToken? }
app.post("/api/places/select", async (req, res) => {
  const parsed = placeSelectionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "placeId is required" });
    return;
  }
  // Place Details: lat/lng + verifiedTerminal for near-home / terminal checks
  res.json(await selectPlace(parsed.data.placeId, parsed.data.sessionToken));
});

// Takes the claim, runs the rules engine, returns the per-leg results.
// [google-routes] was: app.post("/api/validate", (req, res) => {
app.post("/api/validate", async (req, res) => {
  const b = req.body;
  if (!b || !Array.isArray(b.route)) {
    res.status(400).json({ error: "route is required" });
    return;
  }

  // On-demand lat/lng for offices on this claim only. Prefers DB-stored
  // coords; otherwise Places lookup + save. If the DB is down, one-shot
  // lookup with no cache. Failures leave coords null; the claim still runs.
  const claim = await fillClaimOfficeCoords({
    ...b,
    assignedOffice: b.assignedOffice,
    assignedOfficeLat: b.assignedOfficeLat,
    assignedOfficeLng: b.assignedOfficeLng,
    route: b.route,
  });

  const report = await runClaim({
    route: claim.route,
    homeAddress: String(claim.homeAddress ?? b.homeAddress ?? ""),
    homeLat: claim.homeAddressLat ?? b.homeAddressLat ?? null,
    homeLng: claim.homeAddressLng ?? b.homeAddressLng ?? null,
    assignedOfficeAddress: String(
      claim.assignedOfficeAddress ?? b.assignedOfficeAddress ?? "",
    ),
    assignedOfficeLat: claim.assignedOfficeLat,
    assignedOfficeLng: claim.assignedOfficeLng,
    date:
      claim.date === undefined && b.date === undefined
        ? undefined
        : String(claim.date ?? b.date),
    odometer:
      claim.odometer === undefined && b.odometer === undefined
        ? undefined
        : String(claim.odometer ?? b.odometer ?? ""),
  });

  // Offices that appear on this claim, with coords when resolved (for near-office checks)
  const officesForFlags: { name: string; lat: number; lng: number }[] = [];
  const pushOffice = (id: string, lat: unknown, lng: unknown) => {
    const la = Number(lat);
    const ln = Number(lng);
    if (!id || !Number.isFinite(la) || !Number.isFinite(ln)) return;
    if (officesForFlags.some((o) => o.lat === la && o.lng === ln)) return;
    officesForFlags.push({
      name: officeById(id)?.name ?? id,
      lat: la,
      lng: ln,
    });
  };
  const assignedId = String(
    claim.assignedOffice ?? b.assignedOffice ?? "",
  ).trim();
  pushOffice(assignedId, claim.assignedOfficeLat, claim.assignedOfficeLng);
  for (const p of claim.route) {
    if (String(p.type ?? "") === "non-assigned-office") {
      pushOffice(String(p.location ?? ""), p.lat, p.lng);
    }
  }

  // Anomaly flags, using the odometer distance as the claim. Needs the employee's
  // name, the date and a distance; skipped if any is missing.
  const claimedKm = Number(claim.odometer ?? b.odometer);
  const hasDistance =
    String(claim.odometer ?? b.odometer ?? "").trim() !== "" &&
    Number.isFinite(claimedKm);
  const flags =
    (claim.name ?? b.name) && (claim.date ?? b.date) && hasDistance
      ? checkAnomalies(
          {
            employee: String(claim.name ?? b.name),
            date: String(claim.date ?? b.date),
            claimedKm,
            // Pass geo fields through so nearby checks can use them when wired
            route: claim.route.map((p: Record<string, unknown>) => ({
              address: String(p?.address ?? ""),
              type: p?.type === undefined ? undefined : String(p.type),
              lat: p?.lat,
              lng: p?.lng,
              verifiedTerminal:
                p?.verifiedTerminal === undefined
                  ? undefined
                  : Boolean(p.verifiedTerminal),
            })),
            home: {
              lat: claim.homeAddressLat ?? b.homeAddressLat,
              lng: claim.homeAddressLng ?? b.homeAddressLng,
            },
            offices: officesForFlags,
          },
          await getClaimHistory(String(b.name)),
        )
      : [];

  // [places] was: res.json({ ...report, flags });
  res.json({ ...report, flags: [...flags, ...manualAddressFlags(b)] });
});

// [google-routes] added: full route details (up to 3 options per leg with
// distance, travel time, and combined trip routes).
// Same body shape as /api/validate: { route: [{ type, address }], date }
const MAX_ROUTE_POINTS = 9; // origin + 8 stops, matching the form's MAX_STOPS

app.post("/api/routes", async (req, res) => {
  const b = req.body;
  if (!b || !Array.isArray(b.route) || b.route.length < 2) {
    res
      .status(400)
      .json({ error: "route needs at least a start and a destination" });
    return;
  }
  if (b.route.length > MAX_ROUTE_POINTS) {
    res
      .status(400)
      .json({ error: `route can have at most ${MAX_ROUTE_POINTS} points` });
    return;
  }
  const points: TripPoint[] = b.route.map(
    (p: { type?: unknown; address?: unknown }) => ({
      type: String(p?.type ?? ""),
      address: String(p?.address ?? ""),
    }),
  );
  res.json(
    await getTripRoutes(points, {
      date: b.date === undefined ? undefined : String(b.date),
    }),
  );
});

// DATABASE: Retrieve all claims for Accounting

app.get("/api/claims", async (req, res) => {
  try {
    const claims = await getAllClaims();

    res.json({
      count: claims.length,
      claims,
    });
  } catch (error) {
    console.error("Error retrieving claims:", error);

    res.status(500).json({
      error: "Unable to retrieve mileage claims.",
    });
  }
});

// DATABASE: Retrieve an individual claim report

app.get("/api/claims/:id", async (req, res) => {
  try {
    const claimId = Number(req.params.id);

    if (!Number.isSafeInteger(claimId) || claimId <= 0) {
      res.status(400).json({
        error: "Invalid claim ID.",
      });
      return;
    }

    const claim = await getClaimById(claimId);

    if (!claim) {
      res.status(404).json({
        error: "Claim not found.",
      });
      return;
    }

    res.json(claim);
  } catch (error) {
    console.error("Error retrieving claim:", error);

    res.status(500).json({
      error: "Unable to retrieve claim details.",
    });
  }
});

// DATABASE: Save a mileage claim to PostgreSQL

app.post("/api/claims", async (req, res) => {
  try {
    const b = req.body;

    // Validate required claim information
    if (
      !b ||
      typeof b.name !== "string" ||
      !b.name.trim() ||
      typeof b.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(b.date) ||
      typeof b.purpose !== "string" ||
      !b.purpose.trim() ||
      !Array.isArray(b.route) ||
      b.route.length < 2 ||
      b.route.length > MAX_ROUTE_POINTS ||
      typeof b.assignedOffice !== "string" ||
      !b.assignedOffice.trim() ||
      typeof b.homeAddress !== "string" ||
      typeof b.assignedOfficeAddress !== "string"
    ) {
      res.status(400).json({
        error: "Missing or invalid claim information.",
      });
      return;
    }

    // Valid location types
    const validTypes = new Set([
      "home",
      "assigned-office",
      "non-assigned-office",
      "non-worksafebc",
      "terminal",
    ]);

    // Validate route stops (trip date only: no departure times)
    const validRoute = b.route.every(
      (stop: { type?: unknown; address?: unknown }) =>
        Boolean(stop) &&
        typeof stop === "object" &&
        typeof stop.type === "string" &&
        validTypes.has(stop.type) &&
        typeof stop.address === "string" &&
        stop.address.trim().length > 0,
    );

    // The odometer distance is the claim; there is no separate claimed distance
    const odometer = Number(b.odometer);

    if (
      !validRoute ||
      b.odometer === undefined ||
      b.odometer === null ||
      String(b.odometer).trim() === "" ||
      !Number.isFinite(odometer) ||
      odometer < 0
    ) {
      res.status(400).json({
        error: "Invalid route or mileage information.",
      });
      return;
    }

    // Run the team's existing mileage calculation engine
    const report = await runClaim({
      route: b.route,
      homeAddress: b.homeAddress,
      assignedOfficeAddress: b.assignedOfficeAddress,
      date: b.date,
      odometer: String(odometer),
    });

    // Retrieve this employee's previous claims from PostgreSQL
    const claimHistory = await getClaimHistory(b.name);

    // Check the new claim against actual saved claims
    const claim = await fillClaimOfficeCoords({ ...b, route: b.route });
    const anomalyFlags = checkAnomalies(
      {
        employee: b.name,
        date: b.date,
        claimedKm: odometer,
        route: claim.route.map((p: Record<string, unknown>) => ({
          address: String(p?.address ?? ""),
          type: String(p?.type ?? ""),
          lat: p?.lat,
          lng: p?.lng,
        })),
        home: { lat: b.homeAddressLat, lng: b.homeAddressLng },
        offices: [
          {
            name: "your assigned office",
            lat: claim.assignedOfficeLat,
            lng: claim.assignedOfficeLng,
          },
        ],
      },
      claimHistory,
    );

    const flags = [...anomalyFlags, ...manualAddressFlags(b)];

    // Do not approve claims with incomplete route calculations
    if (report.totalDrivenKm === null || report.totalReimbursableKm === null) {
      res.status(422).json({
        error: "Mileage calculations are incomplete.",
        report,
        flags,
      });
      return;
    }

    // Route line for each leg, so the Review claims page can draw the map.
    // Same lookup the mileage calculation just made (Google's default route,
    // which the claim is paid on), so it comes from the route cache.
    // Null in mock mode or if a lookup fails; the claim still saves without a map.
    const legPolylines: (string | null)[] = await Promise.all(
      b.route.slice(0, -1).map(async (stop: { address: string }, i: number) => {
        try {
          const lookup = await getRouteOptions(
            stop.address,
            b.route[i + 1].address,
            {
              date: b.date,
            },
          );
          return lookup.options[0]?.encodedPolyline ?? null;
        } catch {
          return null;
        }
      }),
    );

    // Insert claim and stops into PostgreSQL
    const savedClaim = await savePassingClaim({
      name: b.name,
      assignedOffice: b.assignedOffice,
      date: b.date,
      purpose: b.purpose,
      odometer,
      route: b.route.map(
        (stop: {
          type: string;
          address: string;
          placeId?: string;
          manualEntry?: boolean;
          manualNote?: string;
        }) => ({
          type: stop.type,
          address: stop.address,
          placeId: stop.placeId,
          manualEntry: stop.manualEntry === true,
          manualNote: stop.manualNote,
        }),
      ),
      report: {
        ...report,
        flags,
      },
      legPolylines,
      routesSource: routesMode(),
    });

    res.status(201).json({
      message: "Mileage claim saved successfully.",
      claim: savedClaim,
    });
  } catch (error) {
    console.error("Error saving mileage claim:", error);

    res.status(500).json({
      error: "Unable to save mileage claim.",
    });
  }
});

// Unknown API paths answer with JSON, not the web page below
app.use("/api", (req, res) => {
  res.status(404).json({ error: "Not found." });
});

// Serve the built React app (frontend/dist) when it exists, so one server and
// one address handle both the pages and the API. That's how the hosted demo
// runs. Locally the Vite dev server (port 5173) serves the pages instead.
const FRONTEND_DIST = path.join(__dirname, "..", "..", "frontend", "dist");
if (fs.existsSync(path.join(FRONTEND_DIST, "index.html"))) {
  app.use(express.static(FRONTEND_DIST));
}

const PORT = Number(process.env.PORT ?? 3001);

// Create any missing tables first (safe to repeat; see applySchema in db.ts).
// If the database can't be reached, start anyway: the claim pages report the error.
applySchema()
  .catch((err: Error) =>
    console.error(`Database schema not applied: ${err.message}`),
  )
  .finally(() =>
    app.listen(PORT, () =>
      // [google-routes] was: console.log(`Backend running on http://localhost:${PORT}`),
      console.log(
        `Backend running on http://localhost:${PORT} (routes: ${routesMode()}, places: ${placesMode()})`,
      ),
    ),
  );
