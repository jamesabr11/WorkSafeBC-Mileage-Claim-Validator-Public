// Fake stand-in for the Google Routes call. The real one returns up to 3 route
// lengths in km for a trip, or an empty list if Google fails.
// Swap this out when the Routes code is ready; nothing else changes.
const FAKE_KM = 20;

export function getRouteKms(_origin: string, _destination: string): number[] {
  return [FAKE_KM - 1, FAKE_KM, FAKE_KM + 1];
}
