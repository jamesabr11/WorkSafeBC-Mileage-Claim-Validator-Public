import express from "express";
import { claimSchema } from "./schemas/claimSchema.js";
import { validateClaim } from "./validation/validateClaim.js";

export const app = express();

app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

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
