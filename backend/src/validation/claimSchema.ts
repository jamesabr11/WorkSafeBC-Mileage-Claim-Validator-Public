import { z } from "zod";

const locationTypeEnum = z.enum([
  "home",
  "assigned-office",
  "non-assigned-office",
  "non-worksafebc",
  "terminal",
]);

const routePointSchema = z.object({
  type: locationTypeEnum,
  location: z.string(),
});

export const claimSchema = z.object({
  name: z.string(),
  homeAddress: z.string(),
  assignedOffice: z.string(),
  date: z.string(),
  departureTime: z.string().optional(), // "HH:mm", 24-hour
  purpose: z.string(),
  route: z.array(routePointSchema),
  claimedDistance: z.union([z.string(), z.number()]),
});

export type Claim = z.infer<typeof claimSchema>;
export type RoutePoint = z.infer<typeof routePointSchema>;
