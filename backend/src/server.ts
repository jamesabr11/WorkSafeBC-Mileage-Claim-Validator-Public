import path from "path"; // [google-routes] added
import express from "express";
import cors from "cors";
import { runClaim } from "./engine/runClaim";
import { getTripRoutes, type TripPoint } from "./engine/tripRoutes"; // [google-routes] added
import { routesMode } from "./engine/googleRoutes"; // [google-routes] added

// [google-routes] added: loads GOOGLE_MAPS_API_KEY / ROUTES_MODE from backend/.env
try {
  process.loadEnvFile(path.join(__dirname, "..", ".env"));
} catch {
  // No .env file: Google Routes runs in mock mode
}

const app = express();
app.use(cors()); // lets the React dev server (port 5173) call this
app.use(express.json());

// Takes the claim, runs the rules engine, returns the per-leg results.
// [google-routes] was: app.post("/api/validate", (req, res) => {
app.post("/api/validate", async (req, res) => {
  const b = req.body;
  if (!b || !Array.isArray(b.route)) {
    res.status(400).json({ error: "route is required" });
    return;
  }
  res.json(
    // [google-routes] was: runClaim({ (now awaited, plus date and departureTime)
    await runClaim({
      route: b.route,
      homeAddress: String(b.homeAddress ?? ""),
      assignedOfficeAddress: String(b.assignedOfficeAddress ?? ""),
      claimedDistance: String(b.claimedDistance ?? ""),
      date: b.date === undefined ? undefined : String(b.date), // [google-routes] added
      departureTime: b.departureTime === undefined ? undefined : String(b.departureTime), // [google-routes] added
    }),
  );
});

// [google-routes] added: full route details (up to 3 options per leg with
// distance, travel time with/without traffic, and combined trip routes).
// Same body shape as /api/validate: { route: [{ type, address }], date, departureTime }
const MAX_ROUTE_POINTS = 9; // origin + 8 stops, matching the form's MAX_STOPS

app.post("/api/routes", async (req, res) => {
  const b = req.body;
  if (!b || !Array.isArray(b.route) || b.route.length < 2) {
    res.status(400).json({ error: "route needs at least a start and a destination" });
    return;
  }
  if (b.route.length > MAX_ROUTE_POINTS) {
    res.status(400).json({ error: `route can have at most ${MAX_ROUTE_POINTS} points` });
    return;
  }
  const points: TripPoint[] = b.route.map((p: { type?: unknown; address?: unknown }) => ({
    type: String(p?.type ?? ""),
    address: String(p?.address ?? ""),
  }));
  res.json(
    await getTripRoutes(points, {
      date: b.date === undefined ? undefined : String(b.date),
      departureTime: b.departureTime === undefined ? undefined : String(b.departureTime),
    }),
  );
});

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () =>
  // [google-routes] was: console.log(`Backend running on http://localhost:${PORT}`),
  console.log(`Backend running on http://localhost:${PORT} (routes: ${routesMode()})`),
);
