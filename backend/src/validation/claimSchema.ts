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
  departureTime: z.string().optional(), // "HH:mm", 24-hour; not needed for the final destination
});

export const claimSchema = z.object({
  name: z.string(),
  homeAddress: z.string(),
  assignedOffice: z.string(),
  date: z.string(),
  departureTime: z.string().optional(), // "HH:mm", 24-hour; used for the origin if it has none
  purpose: z.string(),
  route: z.array(routePointSchema),
  claimedDistance: z.union([z.string(), z.number()]),
});

// Google allows 280 characters across all fields, including the 2-letter region
const MAX_ADDRESS_LENGTH = 278;
const MAX_ADDRESSES = 10; // home address + 9 route points

export const addressValidationSchema = z.object({
  addresses: z.array(z.string().trim().min(1).max(MAX_ADDRESS_LENGTH)).min(1).max(MAX_ADDRESSES),
  regionCode: z.string().regex(/^[A-Z]{2}$/).default("CA"),
});

export type Claim = z.infer<typeof claimSchema>;
export type RoutePoint = z.infer<typeof routePointSchema>;
