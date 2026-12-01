import { useEffect, useMemo, useRef, useState } from "react";
import { getMapsKey, type TripRoutes } from "./api";
import { loadMaps, onMapsAuthFailure } from "./mapsLoader";
import { planMap, type MapPlan } from "./routeMapPlan";

const OUTBOUND_COLOUR = "#0069aa"; // WorkSafeBC blue, same as buttons
const RETURN_COLOUR = "#2e7d32"; // green, same as the success text
const VANCOUVER = { lat: 49.2827, lng: -123.1207 }; // fallback view until fitBounds runs

// Draws either fresh routes from /api/routes (claim form) or a ready-made plan
// built from a saved claim (Review claims page, see planSavedRoute).
export default function RouteMap({
  routes,
  savedPlan,
}: {
  routes?: TripRoutes;
  savedPlan?: MapPlan | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const plan = useMemo(
    () => (savedPlan !== undefined ? savedPlan : routes ? planMap(routes) : null),
    [routes, savedPlan],
  );
  const [error, setError] = useState<string | null>(null);
  // undefined while asking for the key (see getMapsKey), null if there is none
  const [mapsKey, setMapsKey] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void getMapsKey().then((key) => {
      if (!cancelled) setMapsKey(key);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!plan || !mapsKey || !el.current) return;
    let cancelled = false;
    const drawn: { setMap(m: null): void }[] = [];
    setError(null);

    const unsubscribe = onMapsAuthFailure(() => {
      setError("Google rejected the Maps key (check the key, its referrer restriction, and that Maps JavaScript API is enabled).");
    });

    loadMaps(mapsKey)
      .then(() => {
        if (cancelled || !el.current) return;
        const map = new google.maps.Map(el.current, {
          center: VANCOUVER,
          zoom: 10,
          gestureHandling: "cooperative",
          mapTypeControl: false,
          streetViewControl: false,
        });
        const bounds = new google.maps.LatLngBounds();
        const paths = plan.paths.map((p) => google.maps.geometry.encoding.decodePath(p));
        const arrow = { path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 2.5 };
        paths.forEach((path, i) => {
          const back = plan.returnFrom !== null && i >= plan.returnFrom;
          // The way back is thinner and drawn on top, so it still shows where it
          // follows the same road as the way out. Arrows show the direction.
          drawn.push(
            new google.maps.Polyline({
              map,
              path,
              strokeColor: back ? RETURN_COLOUR : OUTBOUND_COLOUR,
              strokeWeight: back ? 3 : 6,
              zIndex: back ? 2 : 1,
              icons: [{ icon: { ...arrow, strokeColor: back ? RETURN_COLOUR : "#ffffff", fillColor: back ? RETURN_COLOUR : OUTBOUND_COLOUR, fillOpacity: 1 }, offset: "50%", repeat: "120px" }],
            }),
          );
          path.forEach((pt) => bounds.extend(pt));
        });
        // Each stop sits where its leg begins; the last sits where the final leg ends.
        const positions = [...paths.map((p) => p[0]), paths[paths.length - 1].at(-1)!];
        plan.stops.forEach((stop, i) =>
          drawn.push(
            new google.maps.Marker({
              map,
              position: positions[i],
              label: stop.label,
              title: i === 0 && plan.returnFrom !== null ? `${stop.address} (start and return)` : stop.address,
            }),
          ),
        );
        map.fitBounds(bounds);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });

    return () => {
      cancelled = true;
      unsubscribe();
      drawn.forEach((o) => o.setMap(null));
    };
  }, [plan, mapsKey]);

  if (!plan) return null; // mock mode or a failed leg: nothing trustworthy to draw
  if (mapsKey === undefined) return null; // still asking for the key
  if (!mapsKey) return <p className="field-note">Route map unavailable: no Google Maps key is configured.</p>;

  return (
    <div>
      <h3>Route map</h3>
      {error && <p className="field-warning">Route map unavailable: {error}</p>}
      {plan.returnFrom !== null && (
        <p className="field-note">
          <span style={{ color: OUTBOUND_COLOUR }}>■</span> Outbound &nbsp; <span style={{ color: RETURN_COLOUR }}>■</span> Return to start (A)
        </p>
      )}
      <div ref={el} className="route-map" role="img" aria-label="Map of the calculated route" hidden={!!error} />
    </div>
  );
}
