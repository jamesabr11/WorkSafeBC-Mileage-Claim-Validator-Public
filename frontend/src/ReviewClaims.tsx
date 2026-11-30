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
import {
  DEFAULT_FILTERS,
  DISTANCE_CHECK_LABELS,
  FLAG_LABELS,
  filterClaims,
  isDateRangeInvalid,
  reviewReasons,
} from "./claimFilters";
import RouteMap from "./RouteMap";
import { planSavedRoute } from "./routeMapPlan";

const km = (value: string | null) =>
  value === null ? "—" : `${Number(value).toFixed(1)} km`;
const money = (value: string | null) =>
  value === null ? "—" : `$${Number(value).toFixed(2)}`;
const locationLabel = (type: string) =>
  LOCATION_TYPES.find((t) => t.value === type)?.label ?? type;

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
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const setFilter = <K extends keyof typeof filters>(key: K, value: (typeof filters)[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    listClaims()
      .then((data) => setClaims(data.claims))
      .catch((err: Error) => setError(err.message));
  }, []);

  const shown = useMemo(() => filterClaims(claims ?? [], filters), [claims, filters]);
  const clearFilters = () => setFilters(DEFAULT_FILTERS);

  if (error) return <p className="field-error" role="alert">{error}</p>;
  if (!claims) return <p>Loading claims…</p>;

  const flaggedCount = claims.filter((c) => c.status === "Flagged").length;

  return (
    <>
      <p className="review-summary">
        {claims.length} saved {claims.length === 1 ? "claim" : "claims"}, {flaggedCount} flagged.
      </p>

      {/* Two even rows: search + dates, then anomaly type, flagged only and clear */}
      <div className="review-filters">
        <div className="filter-search">
          <label htmlFor="claim-search">Search claims</label>
          <input
            id="claim-search"
            type="search"
            placeholder="Employee name or claim ID"
            value={filters.search}
            onChange={(e) => setFilter("search", e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="start-date">From date</label>
          <input
            id="start-date"
            type="date"
            value={filters.startDate}
            max={filters.endDate || undefined}
            onChange={(e) => setFilter("startDate", e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="end-date">To date</label>
          <input
            id="end-date"
            type="date"
            value={filters.endDate}
            min={filters.startDate || undefined}
            onChange={(e) => setFilter("endDate", e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="anomaly-type">Anomaly type</label>
          <select
            id="anomaly-type"
            value={filters.anomalyType}
            onChange={(e) => setFilter("anomalyType", e.target.value)}
          >
            <option value="">All anomaly types</option>
            {Object.entries(FLAG_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="filter-inline">
          <label className="manual-entry filter-check">
            <input
              type="checkbox"
              checked={filters.flaggedOnly}
              onChange={(e) => setFilter("flaggedOnly", e.target.checked)}
            />
            Flagged only
          </label>
        </div>

        <div className="filter-inline filter-clear">
          <button type="button" className="btn btn-outline-blue btn-md" onClick={clearFilters}>
            <i className="fa fa-times" aria-hidden="true"></i> Clear filters
          </button>
        </div>
      </div>

      {isDateRangeInvalid(filters) && (
        <p className="field-error" role="alert">
          From date cannot be after To date. The date filter is not applied until this is fixed.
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
    <button type="button" className="btn btn-outline-blue btn-sm back-button" onClick={onBack}>
      <i className="fa fa-arrow-left" aria-hidden="true"></i> Back to all claims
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
        <legend>Employee information</legend>
        <dl className="claim-fields">
          <dt>Employee name</dt>
          <dd>{claim.employee_name ?? "—"}</dd>
          <dt>Assigned office</dt>
          <dd>{claim.office_name ?? claim.office_id ?? "—"}</dd>
        </dl>
      </fieldset>

      <fieldset>
        <legend>Trip details</legend>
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
        <h2>Review claims</h2>
        {claimId === null ? (
          <ClaimList onOpen={(id) => onNavigate(`#review/${id}`)} />
        ) : (
          <ClaimView key={claimId} id={claimId} onBack={() => onNavigate("#review")} />
        )}
      </section>
    </main>
  );
}
