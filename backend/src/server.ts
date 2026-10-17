import express from "express";
import cors from "cors";
import { runClaim } from "./engine/runClaim";

const app = express();
app.use(cors()); // lets the React dev server (port 5173) call this
app.use(express.json());

// Takes the claim, runs the rules engine, returns the per-leg results.
app.post("/api/validate", (req, res) => {
  const b = req.body;
  if (!b || !Array.isArray(b.route)) {
    res.status(400).json({ error: "route is required" });
    return;
  }
  res.json(
    runClaim({
      route: b.route,
      homeAddress: String(b.homeAddress ?? ""),
      assignedOfficeAddress: String(b.assignedOfficeAddress ?? ""),
      claimedDistance: String(b.claimedDistance ?? ""),
    }),
  );
});

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () =>
  console.log(`Backend running on http://localhost:${PORT}`),
);
