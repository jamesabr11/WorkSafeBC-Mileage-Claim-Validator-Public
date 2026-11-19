import { z } from "zod";

const locationTypeEnum = z.enum([
  "home",
  "assigned-office",
  "non-assigned-office",
  "non-worksafebc",
  "terminal",
]);

const MAX_NOTE_LENGTH = 500;

// [places] added: a typed address is either picked from Google's suggestions
// (placeId) or entered by hand with a note for Accounting (manualEntry)
const addressSourceFields = {
  placeId: z.string().max(300).optional(),
  manualEntry: z.boolean().optional(),
  manualNote: z.string().max(MAX_NOTE_LENGTH).optional(),
};

const routePointSchema = z.object({
  type: locationTypeEnum,
  location: z.string(),
  departureTime: z.string().optional(), // "HH:mm", 24-hour; not needed for the final destination
  ...addressSourceFields, // [places] added
});

export const claimSchema = z.object({
  name: z.string(),
  homeAddress: z.string(),
  // [places] added: how the home address was entered (see addressSourceFields)
  homeAddressPlaceId: addressSourceFields.placeId,
  homeAddressManualEntry: addressSourceFields.manualEntry,
  homeAddressManualNote: addressSourceFields.manualNote,
  assignedOffice: z.string(),
  date: z.string(),
  departureTime: z.string().optional(), // "HH:mm", 24-hour; used for the origin if it has none
  purpose: z.string(),
  route: z.array(routePointSchema),
  odometer: z.union([z.string(), z.number()]), // distance driven; this is the claim
  claimedDistance: z.union([z.string(), z.number()]).optional(), // being phased out
});

// Google allows 280 characters across all fields, including the 2-letter region
const MAX_ADDRESS_LENGTH = 278;
const MAX_ADDRESSES = 10; // home address + 9 route points

export const addressValidationSchema = z.object({
  addresses: z
    .array(z.string().trim().min(1).max(MAX_ADDRESS_LENGTH))
    .min(1)
    .max(MAX_ADDRESSES),
  regionCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .default("CA"),
});

// Session tokens come from crypto.randomUUID() in the browser
const sessionTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .optional();

export const placeSuggestionSchema = z.object({
  input: z.string().trim().min(3).max(MAX_ADDRESS_LENGTH),
  kind: z.enum(["address", "terminal"]).default("address"),
  sessionToken: sessionTokenSchema,
});

export const placeSelectionSchema = z.object({
  placeId: z.string().regex(/^[A-Za-z0-9_-]{1,300}$/),
  sessionToken: sessionTokenSchema,
});

export type Claim = z.infer<typeof claimSchema>;
export type RoutePoint = z.infer<typeof routePointSchema>;
