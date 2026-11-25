// Accounting's view of saved claims: a list (inbox) and one claim in full.
// Which one shows is decided by the URL hash: #review is the list, #review/12 is claim 12.

import { useEffect, useMemo, useState } from "react";
import {
  fetchClaim,
  listClaims,
  type ClaimDetail,
  type ClaimSummary,
  type StoredFlag,
} from "./api";
import { LOCATION_TYPES } from "./validateClaim";
import RouteMap from "./RouteMap";
import { planSavedRoute } from "./routeMapPlan";

const FLAG_LABELS: Record<string, string> = {
  duplicate: "Duplicate claim",
  possible_duplicate: "Possible duplicate",
  high_mileage: "High mileage",
  weekend_travel: "Weekend travel",
  holiday_travel: "Statutory holiday",
  manual_address: "Address entered by hand",
  distance_check: "Distance check",
};

const DISTANCE_CHECK_LABELS: Record<string, string> = {
  ok: "Matches the calculated distance",
  outside_range: "Outside the expected range",
  cannot_check: "Could not be checked",
};

const km = (value: string | null) =>
  value === null ? "—" : `${Number(value).toFixed(1)} km`;
const money = (value: string | null) =>
  value === null ? "—" : `$${Number(value).toFixed(2)}`;
const locationLabel = (type: string) =>
  LOCATION_TYPES.find((t) => t.value === type)?.label ?? type;

// Everything that made a claim "Flagged": its stored flags, plus a failed distance
// check, which flags the claim (see savePassingClaim in backend/src/db.ts) but
// isn't stored in the flags column.
function reviewReasons(claim: ClaimSummary): StoredFlag[] {
  if (claim.distance_check_status === "ok") return claim.flags;
  const label =
    DISTANCE_CHECK_LABELS[claim.distance_check_status] ?? claim.distance_check_status;
  return [
    {
      type: "distance_check",
      message: claim.distance_check_message
        ? `${label}. ${claim.distance_check_message}`
        : `${label}.`,
    },
    ...claim.flags,
  ];
}

function StatusBadge({ claim }: { claim: ClaimSummary }) {
  const flagged = claim.status === "Flagged";
  return (
    <span className={flagged ? "status-badge flagged" : "status-badge approved"}>
      {flagged ? `⚠ Flagged (${reviewReasons(claim).length})` : "✓ Approved"}
    </span>
  );
}

function FlagList({ flags }: { flags: StoredFlag[] }) {
  return (
    <ul className="flag-list">
      {flags.map((flag, i) => (
        <li key={i}>
          <strong>{FLAG_LABELS[flag.type ?? ""] ?? "Flag"}:</strong> {flag.message}
        </li>
      ))}
    </ul>
  );
}

function ClaimList({ onOpen }: { onOpen: (id: number) => void }) {
  const [claims, setClaims] = useState<ClaimSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flaggedOnly, setFlaggedOnly] = useState(true);
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [anomalyType, setAnomalyType] = useState("");

  useEffect(() => {
    listClaims()
      .then((data) => setClaims(data.claims))
      .catch((err: Error) => setError(err.message));
  }, []);

  const shown = useMemo(() => {
  const term = search.trim().toLowerCase();

  return (claims ?? []).filter((c) => {
    const matchesStatus =
      !flaggedOnly || c.status === "Flagged";

    const matchesSearch =
      !term ||
      (c.employee_name ?? "").toLowerCase().includes(term) ||
      String(c.claim_id).includes(term);

    const matchesStartDate =
      !startDate || c.travel_date >= startDate;

    const matchesEndDate =
      !endDate || c.travel_date <= endDate;

    const matchesAnomaly =
      !anomalyType ||
      reviewReasons(c).some(
        (flag) => flag.type === anomalyType,
      );

    return (
      matchesStatus &&
      matchesSearch &&
      matchesStartDate &&
      matchesEndDate &&
      matchesAnomaly
    );
  });
}, [claims, flaggedOnly, search, startDate, endDate, anomalyType]);

const clearFilters = () => {
  setFlaggedOnly(false);
  setSearch("");
  setStartDate("");
  setEndDate("");
  setAnomalyType("");
};

  if (error) return <p className="field-error" role="alert">{error}</p>;
  if (!claims) return <p>Loading claims…</p>;

  const flaggedCount = claims.filter((c) => c.status === "Flagged").length;

  return (
    <>
      <p className="review-summary">
        {claims.length} saved {claims.length === 1 ? "claim" : "claims"}, {flaggedCount} flagged.
      </p>

      <div className="review-filters">
  <label className="manual-entry">
    <input
      type="checkbox"
      checked={flaggedOnly}
      onChange={(e) => setFlaggedOnly(e.target.checked)}
    />
    Flagged only
  </label>

  <div>
    <label htmlFor="claim-search">
      Search claims
    </label>
    <input
      id="claim-search"
      type="search"
      placeholder="Employee name or claim ID"
      value={search}
      onChange={(e) => setSearch(e.target.value)}
    />
  </div>

  <div>
    <label htmlFor="start-date">From date</label>
    <input
      id="start-date"
      type="date"
      value={startDate}
      max={endDate || undefined}
      onChange={(e) => setStartDate(e.target.value)}
    />
  </div>

  <div>
    <label htmlFor="end-date">To date</label>
    <input
      id="end-date"
      type="date"
      value={endDate}
      min={startDate || undefined}
      onChange={(e) => setEndDate(e.target.value)}
    />
  </div>

  <div>
    <label htmlFor="anomaly-type">Anomaly type</label>
    <select
      id="anomaly-type"
      value={anomalyType}
      onChange={(e) => setAnomalyType(e.target.value)}
    >
      <option value="">All anomaly types</option>

      {Object.entries(FLAG_LABELS).map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  </div>

  <button type="button" onClick={clearFilters}>
    Clear filters
  </button>
</div>

{startDate && endDate && startDate > endDate && (
  <p className="field-error" role="alert">
    From date cannot be after To date.
  </p>
)}

<p className="review-summary">
  Showing {shown.length} of {claims.length} claims.
</p>
      {shown.length === 0 ? (
        <p>
          {claims.length === 0
            ? "No claims have been saved yet."
            : "No claims match these filters."}
        </p>
      ) : (
        <div className="table-scroll">
          <table className="results-table claims-table">
            <thead>
              <tr>
                <th>Claim #</th>
                <th>Employee</th>
                <th>Travel date</th>
                <th>Driven (odometer)</th>
                <th>Reimbursable</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.claim_id} onClick={() => onOpen(c.claim_id)}>
                  <td>
                    <a
                      href={`#review/${c.claim_id}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {c.claim_id}
                    </a>
                  </td>
                  <td>{c.employee_name ?? "—"}</td>
                  <td>{c.travel_date}</td>
                  <td>{km(c.odometer_distance_km)}</td>
                  <td>{km(c.reimbursable_distance_km)}</td>
                  <td>{money(c.reimbursement_amount)}</td>
                  <td><StatusBadge claim={c} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function ClaimView({ id, onBack }: { id: number; onBack: () => void }) {
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A new id remounts this component (see key below), so state starts fresh
  useEffect(() => {
    fetchClaim(id)
      .then(setClaim)
      .catch((err: Error) => setError(err.message));
  }, [id]);

  // Built once per claim so the map isn't redrawn on every render
  const savedPlan = useMemo(() => (claim ? planSavedRoute(claim.stops) : null), [claim]);

  const back = (
    <button type="button" className="link-button" onClick={onBack}>
      ← Back to all claims
    </button>
  );

  if (error) return <>{back}<p className="field-error" role="alert">{error}</p></>;
  if (!claim) return <>{back}<p>Loading claim…</p></>;

  return (
    <>
      {back}

      <div className="claim-heading">
        <h3>Claim #{claim.claim_id}</h3>
        <StatusBadge claim={claim} />
      </div>

      {reviewReasons(claim).length > 0 && (
        <div className="flag-panel" role="note">
          <h4>Flagged for review</h4>
          <FlagList flags={reviewReasons(claim)} />
        </div>
      )}

      <fieldset>
        <legend>Employee Information</legend>
        <dl className="claim-fields">
          <dt>Employee name</dt>
          <dd>{claim.employee_name ?? "—"}</dd>
          <dt>Assigned office</dt>
          <dd>{claim.office_name ?? claim.office_id ?? "—"}</dd>
        </dl>
      </fieldset>

      <fieldset>
        <legend>Trip Details</legend>
        <dl className="claim-fields">
          <dt>Travel date</dt>
          <dd>{claim.travel_date}</dd>
          <dt>Business purpose</dt>
          <dd>{claim.business_purpose}</dd>
          <dt>Distance driven (odometer)</dt>
          <dd>{km(claim.odometer_distance_km)}</dd>
        </dl>
      </fieldset>

      <fieldset>
        <legend>Route</legend>
        <ol className="claim-stops">
          {claim.stops.map((stop, i) => {
            const isLast = i === claim.stops.length - 1;
            return (
              <li key={stop.stop_id}>
                <div>
                  <strong>{i === 0 ? "Origin" : isLast ? "Destination" : `Stop ${i}`}</strong>{" "}
                  <span className="stop-type">({locationLabel(stop.location_type)})</span>
                </div>
                <div>{stop.location}</div>
                {stop.manual_entry && (
                  <div className="field-warning">
                    Entered by hand{stop.manual_note ? `: ${stop.manual_note}` : ""}
                  </div>
                )}
                {!isLast && (
                  <div className="stop-leg">
                    To next stop: {km(stop.leg_distance_km)} driven,{" "}
                    {km(stop.leg_reimbursable_km)} reimbursable
                    {stop.leg_reason && <div className="field-note">{stop.leg_reason}</div>}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </fieldset>

      {/* The route the claim was checked and paid on, saved at submission */}
      <div className="review-map">
        {savedPlan ? (
          <RouteMap savedPlan={savedPlan} />
        ) : (
          <>
            <h3>Route map</h3>
            <p className="field-note">
              No route map is saved for this claim. Maps are only kept for claims
              submitted with Google routes (not mock mode) after maps were added.
            </p>
          </>
        )}
      </div>

      <fieldset>
        <legend>Reimbursement</legend>
        <dl className="claim-fields">
          <dt>Total driven</dt>
          <dd>{km(claim.total_driven_km)}</dd>
          <dt>Reimbursable distance</dt>
          <dd>{km(claim.reimbursable_distance_km)}</dd>
          <dt>Rate</dt>
          <dd>{money(claim.reimbursement_rate)} per km</dd>
          <dt>Amount</dt>
          <dd><strong>{money(claim.reimbursement_amount)}</strong></dd>
          <dt>Distance check</dt>
          <dd>
            {DISTANCE_CHECK_LABELS[claim.distance_check_status] ?? claim.distance_check_status}
            {claim.distance_check_message && (
              <div className="field-note">{claim.distance_check_message}</div>
            )}
          </dd>
          <dt>Submitted</dt>
          <dd>{new Date(claim.created_at).toLocaleString()}</dd>
        </dl>
      </fieldset>

      {back}
    </>
  );
}

export default function ReviewClaims({
  claimId,
  onNavigate,
}: {
  claimId: number | null;
  onNavigate: (hash: string) => void;
}) {
  return (
    <main>
      <section>
        <h2>Review Claims</h2>
        {claimId === null ? (
          <ClaimList onOpen={(id) => onNavigate(`#review/${id}`)} />
        ) : (
          <ClaimView key={claimId} id={claimId} onBack={() => onNavigate("#review")} />
        )}
      </section>
    </main>
  );
}
