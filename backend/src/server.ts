import {
  savePassingClaim,
  getAllClaims,
  getClaimById,
  getClaimHistory,
} from "./db";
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
  res.json({
    ok: await selectPlace(parsed.data.placeId, parsed.data.sessionToken),
  });
});

// Takes the claim, runs the rules engine, returns the per-leg results.
// [google-routes] was: app.post("/api/validate", (req, res) => {
app.post("/api/validate", async (req, res) => {
  const b = req.body;
  if (!b || !Array.isArray(b.route)) {
    res.status(400).json({ error: "route is required" });
    return;
  }
  const report = await runClaim({
    route: b.route,
    homeAddress: String(b.homeAddress ?? ""),
    assignedOfficeAddress: String(b.assignedOfficeAddress ?? ""),
    claimedDistance: String(b.claimedDistance ?? ""),
    date: b.date === undefined ? undefined : String(b.date),
    departureTime:
      b.departureTime === undefined ? undefined : String(b.departureTime),
    odometer: b.odometer === undefined ? undefined : String(b.odometer),
  });

  // Anomaly flags. Needs the employee's name and the date; skipped if either is missing.
  const claimedKm = Number(b.claimedDistance);
  const flags =
    b.name && b.date && Number.isFinite(claimedKm)
      ? checkAnomalies(
          {
            employee: String(b.name),
            date: String(b.date),
            claimedKm,
            route: b.route.map((p: { address?: unknown }) => ({
              address: String(p?.address ?? ""),
            })),
          },
          await getClaimHistory(String(b.name)),
        )
      : [];

  // [places] was: res.json({ ...report, flags });
  res.json({ ...report, flags: [...flags, ...manualAddressFlags(b)] });
});

// [google-routes] added: full route details (up to 3 options per leg with
// distance, travel time with/without traffic, and combined trip routes).
// Same body shape as /api/validate: { route: [{ type, address, departureTime }], date, departureTime }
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
    (p: { type?: unknown; address?: unknown; departureTime?: unknown }) => ({
      type: String(p?.type ?? ""),
      address: String(p?.address ?? ""),
      departureTime:
        p?.departureTime === undefined ? undefined : String(p.departureTime),
    }),
  );
  res.json(
    await getTripRoutes(points, {
      date: b.date === undefined ? undefined : String(b.date),
      departureTime:
        b.departureTime === undefined ? undefined : String(b.departureTime),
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

    // Validate route stops and departure times
    const validRoute = b.route.every(
      (
        stop: {
          type?: unknown;
          address?: unknown;
          departureTime?: unknown;
        },
        index: number
      ) => {
        if (!stop || typeof stop !== "object") {
          return false;
        }

        const isFinalStop = index === b.route.length - 1;

        const validTime = isFinalStop
          ? stop.departureTime === "" ||
            stop.departureTime === undefined
          : typeof stop.departureTime === "string" &&
            /^([01]\d|2[0-3]):[0-5]\d$/.test(stop.departureTime);

        return (
          typeof stop.type === "string" &&
          validTypes.has(stop.type) &&
          typeof stop.address === "string" &&
          stop.address.trim().length > 0 &&
          validTime
        );
      }
    );
    const claimedDistance = Number(b.claimedDistance);
    const odometer = Number(b.odometer);

    if (
      !validRoute ||
      b.claimedDistance === undefined ||
      b.claimedDistance === null ||
      String(b.claimedDistance).trim() === "" ||
      b.odometer === undefined ||
      b.odometer === null ||
      String(b.odometer).trim() === "" ||
      !Number.isFinite(claimedDistance) ||
      claimedDistance < 0 ||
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
      claimedDistance: String(claimedDistance),
      date: b.date,
      departureTime: b.departureTime,
      odometer: String(odometer),
    });

    // Retrieve this employee's previous claims from PostgreSQL
    const claimHistory = await getClaimHistory(b.name);

     // Check the new claim against actual saved claims
    const anomalyFlags = checkAnomalies(
     {
       employee: b.name,
       date: b.date,
       claimedKm: claimedDistance,
       route: b.route.map((stop: { address: string }) => ({
       address: stop.address,
    })),
  },
  claimHistory
);

    const flags = [
      ...anomalyFlags,
      ...manualAddressFlags(b),
    ];

    // Do not approve claims with incomplete route calculations
    if (
      report.totalDrivenKm === null ||
      report.totalReimbursableKm === null
    ) {
      res.status(422).json({
        error: "Mileage calculations are incomplete.",
        report,
        flags,
      });
      return;
    }

    // Insert claim and stops into PostgreSQL
    const savedClaim = await savePassingClaim({
      name: b.name,
      assignedOffice: b.assignedOffice,
      date: b.date,
      departureTime: b.departureTime,
      purpose: b.purpose,
      claimedDistance,
      odometer,
      route: b.route.map(
        (stop: {
          type: string;
          address: string;
          placeId?: string;
          manualEntry?: boolean;
          manualNote?: string;
          departureTime?: string;
        }) => ({
          type: stop.type,
          address: stop.address,
          placeId: stop.placeId,
          manualEntry: stop.manualEntry === true,
          manualNote: stop.manualNote,
          departureTime: stop.departureTime,
        })
      ),
      report: {
        ...report,
        flags,
      },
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
const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () =>
  // [google-routes] was: console.log(`Backend running on http://localhost:${PORT}`),
  console.log(
    `Backend running on http://localhost:${PORT} (routes: ${routesMode()}, places: ${placesMode()})`,
  ),
);
