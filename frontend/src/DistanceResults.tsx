import type { ClaimReport, RouteOption, TripRoutes } from "./api";

const km = (n: number | null) =>
  n === null ? "Not available" : `${n.toFixed(1)} km`;

function minutes(n: number): string {
  const total = Math.round(n);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

function routeTags(
  i: number,
  shortest: number | null,
  fastest: number | null,
): string {
  const tags = [
    i === shortest && "shortest",
    i === fastest && "fastest",
  ].filter(Boolean);
  return tags.length > 0 ? ` (${tags.join(", ")})` : "";
}

function RouteLine({ option, tags }: { option: RouteOption; tags: string }) {
  return (
    <>
      {km(option.distanceKm)}, {minutes(option.durationMinutes)}
      {option.description ? ` via ${option.description}` : ""}
      {tags}
    </>
  );
}

export default function DistanceResults({
  report,
  routes,
  pointNames,
  roundTrip = false,
}: {
  report: ClaimReport;
  routes: TripRoutes;
  pointNames: string[]; // route points as entered on the form, in trip order
  roundTrip?: boolean; // the last point is the return to the origin
}) {
  const check = report.distanceCheck;
  // Leg i runs from route point i to point i + 1, e.g. "Home → Surrey office".
  // Falls back to the server's label ("Origin to Stop 1") if a name is missing.
  const legName = (i: number, fallback: string) =>
    pointNames[i] && pointNames[i + 1]
      ? `${pointNames[i]} → ${pointNames[i + 1]}`
      : fallback;

  return (
    <>
      {roundTrip && pointNames.length > 1 && (
        <p>
          <strong>Round trip:</strong> {pointNames.join(" → ")}
        </p>
      )}

      <h3>Distance check</h3>
      {check.status === "ok" ? (
        <p>The distance driven (odometer) matches the Google routes for this trip.</p>
      ) : (
        <p
          className={
            check.status === "outside_range" ? "field-warning" : undefined
          }
        >
          {check.message}
        </p>
      )}

      <table className="results-table">
        <thead>
          <tr>
            <th scope="col">Leg</th>
            <th scope="col">Google distance</th>
            <th scope="col">Reimbursable</th>
            <th scope="col">Reason</th>
          </tr>
        </thead>
        <tbody>
          {report.legs.map((leg, i) => (
            <tr key={i}>
              <td>{legName(i, leg.label)}</td>
              <td>{km(leg.drivenKm)}</td>
              <td>{km(leg.km)}</td>
              <td>{leg.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {roundTrip ? "Total round-trip driven" : "Total driven"}: {km(report.totalDrivenKm)}.{" "}
        {roundTrip ? "Total round-trip reimbursable" : "Total reimbursable"}:{" "}
        {km(report.totalReimbursableKm)}.
      </p>

      <h3>Suggested routes</h3>
      {routes.source === "mock" && (
        <p className="field-warning">
          These are sample routes. The server isn't connected to Google.
        </p>
      )}
      {routes.legs.map((leg, i) => (
        <div key={i}>
          <h4>{legName(i, leg.label)}</h4>
          <p>{leg.departure.note}</p>
          {leg.error ? (
            <p className="field-error">{leg.error}</p>
          ) : (
            <ul>
              {leg.options.map((option, i) => (
                <li key={i}>
                  <RouteLine
                    option={option}
                    tags={routeTags(i, leg.shortestIndex, leg.fastestIndex)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      {routes.legs.length > 1 && routes.combinedRoutes.length > 0 && (
        <>
          <h4>Whole trip</h4>
          <ul>
            {routes.combinedRoutes.map((trip, i) => (
              <li key={i}>
                {km(trip.distanceKm)}, {minutes(trip.durationMinutes)}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
