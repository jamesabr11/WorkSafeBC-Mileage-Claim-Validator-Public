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
  | "full_mileage";

export interface TripRule {
  id: number;
  from: Location;
  to: Location;
  method: Method;
}

export const TRIP_RULES: TripRule[] = [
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
  {
    id: 7,
    from: "non_wsbc_location",
    to: "non_wsbc_location",
    method: "full_mileage",
  },
  {
    id: 8,
    from: "non_wsbc_location",
    to: "non_assigned_office",
    method: "full_mileage",
  },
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
];
