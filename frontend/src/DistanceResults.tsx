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
}: {
  report: ClaimReport;
  routes: TripRoutes;
}) {
  const check = report.distanceCheck;

  return (
    <>
      <h3>Distance Check</h3>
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
          {report.legs.map((leg) => (
            <tr key={leg.label}>
              <td>{leg.label}</td>
              <td>{km(leg.drivenKm)}</td>
              <td>{km(leg.km)}</td>
              <td>{leg.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Total driven: {km(report.totalDrivenKm)}. Total reimbursable:{" "}
        {km(report.totalReimbursableKm)}.
      </p>

      {report.flags && report.flags.length > 0 && (
        <>
          <h3>Flagged for Review</h3>
          <ul>
            {report.flags.map((flag, i) => (
              <li key={i} className="field-warning">
                {flag.message}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>Suggested Routes</h3>
      {routes.source === "mock" && (
        <p className="field-warning">
          These are sample routes. The server isn't connected to Google.
        </p>
      )}
      {routes.legs.map((leg) => (
        <div key={leg.label}>
          <h4>{leg.label}</h4>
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
