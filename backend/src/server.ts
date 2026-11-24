import path from "path"; // [google-routes] added
import express from "express";
import cors from "cors";
import { runClaim } from "./engine/runClaim";
import { getTripRoutes, type TripPoint } from "./engine/tripRoutes"; // [google-routes] added
import { routesMode } from "./engine/googleRoutes"; // [google-routes] added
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
import { SAMPLE_HISTORY } from "./engine/sampleClaims";

// [google-routes] added: loads GOOGLE_MAPS_API_KEY / ROUTES_MODE from backend/.env
try {
  process.loadEnvFile(path.join(__dirname, "..", ".env"));
} catch {
  // No .env file: Google Routes runs in mock mode
}

const app = express();
app.use(cors()); // lets the React dev server (port 5173) call this
app.use(express.json());

// Health check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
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
    res
      .status(400)
      .json({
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
    claimedDistance: String(claim.claimedDistance ?? b.claimedDistance ?? ""),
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
  const assignedId = String(claim.assignedOffice ?? b.assignedOffice ?? "").trim();
  pushOffice(assignedId, claim.assignedOfficeLat, claim.assignedOfficeLng);
  for (const p of claim.route) {
    if (String(p.type ?? "") === "non-assigned-office") {
      pushOffice(String(p.location ?? ""), p.lat, p.lng);
    }
  }

  // Anomaly flags. Needs the employee's name and the date; skipped if either is missing.
  const claimedKm = Number(claim.claimedDistance ?? b.claimedDistance);
  const flags =
    (claim.name ?? b.name) && (claim.date ?? b.date) && Number.isFinite(claimedKm)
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
          SAMPLE_HISTORY,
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

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () =>
  // [google-routes] was: console.log(`Backend running on http://localhost:${PORT}`),
  console.log(
    `Backend running on http://localhost:${PORT} (routes: ${routesMode()}, places: ${placesMode()})`,
  ),
);
