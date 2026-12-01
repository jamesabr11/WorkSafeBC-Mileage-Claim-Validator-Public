export type Location =
  | "home"
  | "assigned_office"
  | "non_assigned_office"
  | "non_wsbc_location"
  | "travel_terminal";

export type Method =
  | "nil"
  | "incremental_excess"
  | "lesser_of_home_or_office"
  | "full_mileage"
  | "transport_leg";

export interface TripRule {
  id: number;
  from: Location;
  to: Location;
  method: Method;
}

export const TRIP_RULES: TripRule[] = [
  // From home
  { id: 1, from: "home", to: "assigned_office", method: "nil" },
  {
    id: 2,
    from: "home",
    to: "non_assigned_office",
    method: "incremental_excess",
  },
  {
    id: 3,
    from: "home",
    to: "non_wsbc_location",
    method: "lesser_of_home_or_office",
  },
  { id: 4, from: "home", to: "travel_terminal", method: "full_mileage" },
  // From the assigned office
  {
    id: 5,
    from: "assigned_office",
    to: "non_assigned_office",
    method: "full_mileage",
  },
  {
    id: 6,
    from: "assigned_office",
    to: "non_wsbc_location",
    method: "full_mileage",
  },
  { id: 7, from: "assigned_office", to: "home", method: "nil" },
  {
    id: 8,
    from: "assigned_office",
    to: "travel_terminal",
    method: "full_mileage",
  },
  // From a non-assigned office
  {
    id: 9,
    from: "non_assigned_office",
    to: "non_assigned_office",
    method: "full_mileage",
  },
  {
    id: 10,
    from: "non_assigned_office",
    to: "home",
    method: "incremental_excess",
  },
  {
    id: 11,
    from: "non_assigned_office",
    to: "assigned_office",
    method: "full_mileage",
  },
  {
    id: 12,
    from: "non_assigned_office",
    to: "non_wsbc_location",
    method: "full_mileage",
  },
  {
    id: 13,
    from: "non_assigned_office",
    to: "travel_terminal",
    method: "full_mileage",
  },
  // From a non-WSBC location
  {
    id: 14,
    from: "non_wsbc_location",
    to: "non_wsbc_location",
    method: "full_mileage",
  },
  {
    id: 15,
    from: "non_wsbc_location",
    to: "non_assigned_office",
    method: "full_mileage",
  },
  {
    id: 16,
    from: "non_wsbc_location",
    to: "home",
    method: "lesser_of_home_or_office",
  },
  {
    id: 17,
    from: "non_wsbc_location",
    to: "assigned_office",
    method: "full_mileage",
  },
  {
    id: 18,
    from: "non_wsbc_location",
    to: "travel_terminal",
    method: "full_mileage",
  },
  // From a travel terminal
  { id: 19, from: "travel_terminal", to: "home", method: "full_mileage" },
  {
    id: 20,
    from: "travel_terminal",
    to: "assigned_office",
    method: "full_mileage",
  },
  {
    id: 21,
    from: "travel_terminal",
    to: "non_assigned_office",
    method: "full_mileage",
  },
  {
    id: 22,
    from: "travel_terminal",
    to: "non_wsbc_location",
    method: "full_mileage",
  },
  {
    id: 23,
    from: "travel_terminal",
    to: "travel_terminal",
    method: "transport_leg",
  }, // flight or ferry: ticket, not distance
];
