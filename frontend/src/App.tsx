import { useEffect, useRef, useState } from "react";
import { get, useFieldArray, useForm, type UseFormRegisterReturn } from "react-hook-form";
import {
  addressesToVerify,
  LOCATION_TYPES,
  MAX_STOPS,
  pointLabel,
  resolveLocation,
  routePointNames,
  endsAtOrigin,
  isReturnStop,
  validateClaim,
  type ClaimFormValues,
  type Issue,
  type IssueField,
  type LocationType,
} from "./validateClaim";
import { OFFICES, OFFICE_REGIONS, officeById } from "./offices";
import {
  buildClaimRequest,
  checkAddresses,
  checkClaim,
  getRoutes,
  runRules,
  submitClaim,
  type ClaimCheck,
  type ClaimReport,
  type TripRoutes,
  type SavedClaim,
} from "./api";
import AddressAutocomplete from "./AddressAutocomplete";
import AddressReview, { type ReviewItem } from "./AddressReview";
import DistanceResults from "./DistanceResults";
import RouteMap from "./RouteMap";
import { guardUnload } from "./unsavedWarning";

type ServerState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "review"; requestKey: string; items: ReviewItem[] }
  | { status: "rejected"; requestKey: string; check: ClaimCheck }
  | {
      status: "done";
      requestKey: string;
      check: ClaimCheck;
      report: ClaimReport;
      routes: TripRoutes;
      pointNames: string[]; // route points as entered, for the results
      roundTrip: boolean;
    };

function FieldIssues({ issues }: { issues: Issue[] }) {
  return (
    <>
      {issues.map((issue, i) => (
        <span
          key={i}
          className={issue.level === "error" ? "field-error" : "field-warning"}
          role={issue.level === "error" ? "alert" : undefined}
        >
          {issue.message}
        </span>
      ))}
    </>
  );
}

function OfficeOptions({ exclude }: { exclude?: string }) {
  return (
    <>
      <option value="">Select an office</option>
      {OFFICE_REGIONS.map((region) => (
        <optgroup key={region} label={region}>
          {OFFICES.filter((office) => office.region === region && office.office_id !== exclude).map((office) => (
            <option key={office.office_id} value={office.office_id}>
              {office.name}: {office.address}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

// Under a typed address: whether it matched a Google suggestion, or the
// "I can't find this address" option with a note for Accounting
function AddressSource({
  id,
  matched,
  manualEntry,
  manualCheckbox,
  manualNote,
  noteIssues,
}: {
  id: string;
  matched: boolean;
  manualEntry: boolean;
  manualCheckbox: UseFormRegisterReturn;
  manualNote: UseFormRegisterReturn;
  noteIssues: Issue[];
}) {
  return (
    <>
      {matched && !manualEntry && <span className="field-ok">Matched to a Google address.</span>}
      <label className="manual-entry">
        <input type="checkbox" {...manualCheckbox} /> I can't find this address
      </label>
      {manualEntry && (
        <span className="manual-note">
          <label htmlFor={`${id}-note`}>Describe where this is, so Accounting can check it:</label>
          <textarea
            id={`${id}-note`}
            rows={2}
            placeholder="Example: Logging block 4, km 23 on the forest service road"
            {...manualNote}
          />
          <FieldIssues issues={noteIssues} />
        </span>
      )}
    </>
  );
}

const emptyPoint = {
  type: "" as const,
  location: "",
  placeId: "",
  manualEntry: false,
  manualNote: "",
  lat: null as number | null,
  lng: null as number | null,
  verifiedTerminal: false,
};

const addressKey = (address: string) => address.trim().toLowerCase();

export default function App() {
  const {
    register,
    handleSubmit,
    watch,
    control,
    setValue,
    getValues,
    setFocus,
    formState: { touchedFields, isDirty },
  } = useForm<ClaimFormValues>({
    mode: "onTouched",
    defaultValues: {
      tripType: "one-way",
      name: "",
      homeAddress: "",
      homeAddressPlaceId: "",
      homeAddressManualEntry: false,
      homeAddressManualNote: "",
      homeAddressLat: null,
      homeAddressLng: null,
      assignedOffice: "",
      date: "",
      purpose: "",
      route: [emptyPoint, emptyPoint], // Origin, Stop 1, etc.
      odometer: "",
    },
  });

  const { fields, append, insert, remove } = useFieldArray({ control, name: "route" });
  const count = fields.length;

  // Re-checked on every change, using the same rules as before
  const values = watch();
  const liveIssues = validateClaim(values);

  // Set after the first click on Validate; the results list then stays live
  const [submitted, setSubmitted] = useState(false);

  // Show a field's messages once the user has left it (or after Validate)
  const issuesFor = (field: IssueField) =>
    submitted || get(touchedFields, field)
      ? liveIssues.filter((issue) => issue.field === field)
      : [];

  const roundTrip = values.tripType === "round-trip";

  // A new stop goes below the last one, or just above the return stop of a round trip
  const addStop = () => (roundTrip ? insert(count - 1, emptyPoint) : append(emptyPoint));

  // Round trip: adds a final stop that copies the origin (and is kept in step with it
  // below). Clicking again removes that stop and goes back to one way.
  const toggleRoundTrip = () => {
    if (roundTrip) {
      remove(count - 1);
      setValue("tripType", "one-way", { shouldDirty: true });
    } else {
      append({ ...(values.route?.[0] ?? emptyPoint) });
      setValue("tripType", "round-trip", { shouldDirty: true });
    }
  };
  // Not offered when the route already returns to the origin, so there is never a
  // second return stop, or when there is no room for one more stop
  const routeAlreadyReturns = !roundTrip && endsAtOrigin(values);
  const roundTripBlocked = !roundTrip && (routeAlreadyReturns || count > MAX_STOPS);

  // Keep the return stop identical to the origin whenever the origin changes
  const originKey = JSON.stringify(values.route?.[0]);
  const returnKey = JSON.stringify(values.route?.[count - 1]);
  useEffect(() => {
    if (!roundTrip || count < 2 || originKey === returnKey) return;
    const origin = JSON.parse(originKey) as Record<string, unknown>;
    for (const [key, value] of Object.entries(origin)) {
      setValue(`route.${count - 1}.${key}` as `route.${number}.type`, value as never);
    }
  }, [roundTrip, count, originKey, returnKey, setValue]);

  const [server, setServer] = useState<ServerState>({ status: "idle" });
  // Database submission status
  const [savingClaim, setSavingClaim] = useState(false);

  const [savedClaim, setSavedClaim] = useState<{
    requestKey: string;
    claim: SavedClaim;
  } | null>(null);

  const [saveError, setSaveError] = useState<string | null>(null);

  // Unsaved work: something entered, and not (in its current form) saved as a claim
  const hasUnsavedWork =
    isDirty && savedClaim?.requestKey !== JSON.stringify(buildClaimRequest(values));
  useEffect(() => guardUnload(window, hasUnsavedWork), [hasUnsavedWork]);
  const [addressesMocked, setAddressesMocked] = useState(false);

  // Addresses Google accepted or the employee confirmed, so they aren't sent
  // (and billed) again, and a confirmed address isn't questioned twice
  const approvedAddresses = useRef(new Set<string>());

  // The backend (and Google) is only called once the form's own checks pass.
  // Addresses entered by hand come first: nothing else runs until any Google
  // suggested a correction for is confirmed or kept.
  const onSubmit = async (data: ClaimFormValues) => {
    setSubmitted(true);
    if (validateClaim(data).some((issue) => issue.level === "error")) {
      setServer({ status: "idle" });
      return;
    }

    const request = buildClaimRequest(data);
    const requestKey = JSON.stringify(request);
    setServer({ status: "loading" });
    try {
      const targets = addressesToVerify(data).filter(
        (target) => !approvedAddresses.current.has(addressKey(target.address))
      );
      const addressCheck = targets.length > 0 ? await checkAddresses(targets.map((t) => t.address)) : null;
      setAddressesMocked(addressCheck?.source === "mock");

      if (addressCheck?.source === "google") {
        const items = targets.map((target, i) => ({ ...target, ...addressCheck.results[i] }));
        // Only addresses entered by hand are checked. One Google can't fix
        // (FIX) goes ahead flagged for Accounting instead of stopping the claim.
        items
          .filter((item) => item.verdict === "ACCEPT" || item.verdict === "FIX")
          .forEach((item) => approvedAddresses.current.add(addressKey(item.address)));
        const toReview = items.filter((item) => item.verdict !== "ACCEPT" && item.verdict !== "FIX");
        if (toReview.length > 0) {
          setServer({ status: "review", requestKey, items: toReview });
          return;
        }
      }
      const check = await checkClaim(request);
      if (!check.valid) {
        setServer({ status: "rejected", requestKey, check });
        return;
      }
      const [report, routes] = await Promise.all([runRules(request), getRoutes(request)]);
      setServer({
        status: "done",
        requestKey,
        check,
        report,
        routes,
        pointNames: routePointNames(data),
        roundTrip: data.tripType === "round-trip",
      });
    } catch (err) {
      setServer({ status: "error", message: (err as Error).message });
    }
  };

  // DATABASE: Submit validated claim to PostgreSQL


  const handleSaveClaim = async () => {
    if (savingClaim || server.status !== "done" || isStale) {
      return;
    }

    const request = buildClaimRequest(getValues());
    const requestKey = JSON.stringify(request);

    // Prevent submitting the same claim twice
    if (savedClaim?.requestKey === requestKey) {
      return;
    }

    setSavingClaim(true);
    setSaveError(null);

    try {
      const response = await submitClaim(request);

      setSavedClaim({
        requestKey,
        claim: response.claim,
      });

    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Unable to save mileage claim."
      );

    } finally {
      setSavingClaim(false);
    }
  };

  // Clears one address from the review. The last one continues the check.
  const finishReview = (item: ReviewItem, approvedAddress: string) => {
    approvedAddresses.current.add(addressKey(approvedAddress));
    if (server.status !== "review") return;
    const items = server.items.filter((other) => other !== item);
    if (items.length > 0) {
      setServer({ status: "review", requestKey: JSON.stringify(buildClaimRequest(getValues())), items });
    } else {
      void handleSubmit(onSubmit)();
    }
  };

  const acceptSuggestion = (item: ReviewItem) => {
    const suggested = item.standardizedAddress ?? item.input;
    item.fields.forEach((field) => setValue(field, suggested));
    finishReview(item, suggested);
  };

  // The form still holds everything the employee entered
  const backToForm = () => {
    if (server.status !== "review") return;
    setServer({ status: "idle" });
    setFocus(server.items[0].fields[0]);
  };

  const isStale =
    (server.status === "done" || server.status === "rejected" || server.status === "review") &&
    server.requestKey !== JSON.stringify(buildClaimRequest(values));

  const assignedOfficeInfo = officeById(values.assignedOffice);

  return (
    <>
      <main>
        <section>
          <h2>Mileage Claim</h2>

          <form onSubmit={handleSubmit(onSubmit)} noValidate>
            <fieldset>
              <legend>Employee Information</legend>

              <p>
                <label htmlFor="name">Employee Name:</label>
                <br />
                <input
                  type="text"
                  id="name"
                  placeholder="Enter your name"
                  {...register("name")}
                />
                <FieldIssues issues={issuesFor("name")} />
              </p>

              <div className="form-field">
                <label htmlFor="home-address">Home Address:</label>
                <br />
                <AddressAutocomplete
                  id="home-address"
                  placeholder="Enter your home address"
                  kind="address"
                  registration={register("homeAddress")}
                  suggest={!values.homeAddressManualEntry}
                  onPick={(suggestion) => {
                    setValue("homeAddress", suggestion.text, { shouldTouch: true, shouldDirty: true });
                    setValue("homeAddressPlaceId", suggestion.placeId);
                    setValue("homeAddressLat", suggestion.lat);
                    setValue("homeAddressLng", suggestion.lng);
                  }}
                  onType={() => {
                    setValue("homeAddressPlaceId", "");
                    setValue("homeAddressLat", null);
                    setValue("homeAddressLng", null);
                  }}
                  onCantFind={() => {
                    setValue("homeAddressManualEntry", true);
                    setValue("homeAddressLat", null);
                    setValue("homeAddressLng", null);
                  }}
                />
                <FieldIssues issues={issuesFor("homeAddress")} />
                <AddressSource
                  id="home-address"
                  matched={Boolean(values.homeAddressPlaceId)}
                  manualEntry={values.homeAddressManualEntry}
                  manualCheckbox={register("homeAddressManualEntry")}
                  manualNote={register("homeAddressManualNote")}
                  noteIssues={issuesFor("homeAddressManualNote")}
                />
              </div>

              <p>
                <label htmlFor="assigned-office">Assigned WorkSafeBC Office:</label>
                <br />
                <select
                  id="assigned-office"
                  {...register("assignedOffice", {
                    // a dropdown choice is final, so show its messages right away
                    onChange: (event) =>
                      setValue("assignedOffice", event.target.value, { shouldTouch: true }),
                  })}
                >
                  <OfficeOptions />
                </select>
                <FieldIssues issues={issuesFor("assignedOffice")} />
              </p>
            </fieldset>

            <fieldset>
              <legend>Trip Information</legend>

              <p>
                <label htmlFor="date">Travel Date:</label>
                <br />
                <input type="date" id="date" required {...register("date")} />
                <FieldIssues issues={issuesFor("date")} />
              </p>

              <p>
                <label htmlFor="purpose">Business Purpose:</label>
                <br />
                <input
                  type="text"
                  id="purpose"
                  placeholder="Example: Business meeting"
                  required
                  {...register("purpose")}
                />
                <FieldIssues issues={issuesFor("purpose")} />
              </p>
            </fieldset>

            <fieldset>
              <legend>Route</legend>

              {fields.map((field, index) => {
                const label = pointLabel(index);
                const point = values.route?.[index] ?? emptyPoint;
                const isReturn = isReturnStop(values, index);
                const isFinal = count > 1 && index === (roundTrip ? count - 2 : count - 1);

                // Round trip's last stop: a normal stop in the route, but always the origin
                if (isReturn) {
                  return (
                    <fieldset key={field.id}>
                      <legend>{label} (return to origin)</legend>
                      <p>
                        Returns to {routePointNames(values)[0]}, the same as Origin. This stop
                        updates when the origin changes.
                      </p>
                    </fieldset>
                  );
                }

                return (
                  <fieldset key={field.id}>
                    <legend>{label}{isFinal ? " (final destination)" : ""}</legend>

                    <p>
                      <label htmlFor={`type-${index}`}>Location type:</label>
                      <br />
                      <select
                        id={`type-${index}`}
                        {...register(`route.${index}.type`, {
                          // changing the type starts the location over
                          onChange: (event) => {
                            setValue(`route.${index}.location`, "");
                            setValue(`route.${index}.placeId`, "");
                            setValue(`route.${index}.manualEntry`, false);
                            setValue(`route.${index}.manualNote`, "");
                            setValue(`route.${index}.lat`, null);
                            setValue(`route.${index}.lng`, null);
                            setValue(`route.${index}.verifiedTerminal`, false);
                            setValue(`route.${index}.type`, event.target.value as LocationType, {
                              shouldTouch: true,
                            });
                          },
                        })}
                      >
                        <option value="">Select location type</option>
                        {LOCATION_TYPES.map((locType) => (
                          <option key={locType.value} value={locType.value}>
                            {locType.label}
                          </option>
                        ))}
                      </select>
                      <FieldIssues issues={issuesFor(`route.${index}.type`)} />
                    </p>

                    {point.type === "home" && (
                      <p>
                        Home address:{" "}
                        {resolveLocation(point, values) || '(Please enter your home address in the "Employee Information" section above)'}
                      </p>
                    )}

                    {point.type === "assigned-office" && (
                      <p>
                        Assigned office:{" "}
                        {assignedOfficeInfo
                          ? `${assignedOfficeInfo.name}: ${assignedOfficeInfo.address}`
                          : '(Please select your assigned office in the "Employee Information" section above)'
                        }
                      </p>
                    )}

                    {point.type === "non-assigned-office" && (
                      <p>
                        <label htmlFor={`location-${index}`}>WorkSafeBC office:</label>
                        <br />
                        <select
                          id={`location-${index}`}
                          {...register(`route.${index}.location`, {
                            onChange: (event) =>
                              setValue(`route.${index}.location`, event.target.value, {
                                shouldTouch: true,
                              }),
                          })}
                        >
                          <OfficeOptions exclude={values.assignedOffice} />
                        </select>
                        <FieldIssues issues={issuesFor(`route.${index}.location`)} />
                      </p>
                    )}

                    {(point.type === "non-worksafebc" || point.type === "terminal") && (
                      <div className="form-field">
                        <label htmlFor={`location-${index}`}>
                          {point.type === "terminal" ? "Terminal:" : "Address or location name:"}
                        </label>
                        <br />
                        <AddressAutocomplete
                          id={`location-${index}`}
                          placeholder={
                            point.type === "terminal"
                              ? "Example: Vancouver International Airport"
                              : "Enter address or location name"
                          }
                          kind={point.type === "terminal" ? "terminal" : "address"}
                          registration={register(`route.${index}.location`)}
                          suggest={!point.manualEntry}
                          onPick={(suggestion) => {
                            setValue(`route.${index}.location`, suggestion.text, { shouldTouch: true, shouldDirty: true });
                            setValue(`route.${index}.placeId`, suggestion.placeId);
                            setValue(`route.${index}.lat`, suggestion.lat);
                            setValue(`route.${index}.lng`, suggestion.lng);
                            setValue(`route.${index}.verifiedTerminal`, suggestion.verifiedTerminal);
                          }}
                          onType={() => {
                            setValue(`route.${index}.placeId`, "");
                            setValue(`route.${index}.lat`, null);
                            setValue(`route.${index}.lng`, null);
                            setValue(`route.${index}.verifiedTerminal`, false);
                          }}
                          onCantFind={() => {
                            setValue(`route.${index}.manualEntry`, true);
                            setValue(`route.${index}.lat`, null);
                            setValue(`route.${index}.lng`, null);
                            setValue(`route.${index}.verifiedTerminal`, false);
                          }}
                        />
                        <FieldIssues issues={issuesFor(`route.${index}.location`)} />
                        <AddressSource
                          id={`location-${index}`}
                          matched={Boolean(point.placeId)}
                          manualEntry={point.manualEntry}
                          manualCheckbox={register(`route.${index}.manualEntry`)}
                          manualNote={register(`route.${index}.manualNote`)}
                          noteIssues={issuesFor(`route.${index}.manualNote`)}
                        />
                      </div>
                    )}

                    {count > (roundTrip ? 3 : 2) && index > 0 && (
                      <button type="button" onClick={() => remove(index)}>
                        Remove {label.toLowerCase()}
                      </button>
                    )}
                  </fieldset>
                );
              })}

              <p>
                <button type="button" onClick={addStop} disabled={count > MAX_STOPS}>
                  Add stop
                </button>{" "}
                <button type="button" onClick={toggleRoundTrip} aria-pressed={roundTrip} disabled={roundTripBlocked}>
                  {roundTrip ? "Remove round trip" : "Round trip"}
                </button>
                {/* registers tripType so the form submits it */}
                <input type="hidden" {...register("tripType")} />
                {count > MAX_STOPS && <span className="field-warning"> You've reached the maximum of {MAX_STOPS} stops.</span>}
                {routeAlreadyReturns && (
                  <>
                    <br />
                    <span className="field-note">Your route already ends at its origin, so no return stop is needed.</span>
                  </>
                )}
                {roundTrip && (
                  <>
                    <br />
                    <span className="field-note">
                      Round trip: {routePointNames(values).join(" → ")}
                    </span>
                  </>
                )}
                <FieldIssues
                  issues={submitted ? liveIssues.filter((issue) => issue.field === "route") : []}
                />
              </p>

              <p>
                <label htmlFor="odometer">
                  {values.tripType === "round-trip"
                    ? "Distance Driven (km), total for the round trip:"
                    : "Distance Driven (km):"}
                </label>
                <br />
                <input
                  type="number"
                  id="odometer"
                  min="0"
                  step="0.1"
                  placeholder="Enter the distance shown on your odometer for this trip"
                  required
                  // Scrolling over a focused number input would change its value; blur it so
                  // the page scrolls instead. Typing and arrow keys work as usual.
                  onWheel={(event) => event.currentTarget.blur()}
                  {...register("odometer")}
                />
                <FieldIssues issues={issuesFor("odometer")} />
              </p>
            </fieldset>

            <section>
              <h2>Validate Claim</h2>
              <p>
                Your claim will be checked for missing information and policy
                requirements.
              </p>
              <button type="submit" disabled={server.status === "loading"}>
                {server.status === "loading" ? "Checking..." : "Validate Mileage Claim"}
              </button>
            </section>
          </form>
        </section>

        <section>
          <h2>Validation Results</h2>
          <div aria-live="polite">
            {submitted &&
              (liveIssues.length === 0 ? (
                <p>No issues found in the form.</p>
              ) : (
                <ul>
                  {liveIssues.map((issue, i) => (
                    <li key={i}>
                      {issue.level === "error" ? "Error: " : "Review: "}
                      {issue.where ? `${issue.where}: ` : ""}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              ))}

            {server.status === "loading" && <p>Checking your claim with Google Maps...</p>}

            {server.status === "error" && <p className="field-error">{server.message}</p>}

            {isStale && (
              <p className="field-warning">
                The claim has changed since it was checked. Click Validate Mileage Claim again to update the results.
              </p>
            )}

            {server.status === "review" && !isStale && (
              <AddressReview
                items={server.items}
                onUseSuggested={acceptSuggestion}
                onKeepEntered={(item) => finishReview(item, item.input)}
                onBackToForm={backToForm}
              />
            )}

            {server.status === "rejected" && (
              <ul>
                {server.check.errors.map((issue, i) => (
                  <li key={i}>Error: {issue.message}</li>
                ))}
              </ul>
            )}

            {server.status === "done" && addressesMocked && (
              <p className="field-warning">Addresses weren't verified. The server isn't connected to Google.</p>
            )}

            {server.status === "done" && (
              <DistanceResults
                report={server.report}
                routes={server.routes}
                pointNames={server.pointNames}
                roundTrip={server.roundTrip}
              />
            )}

            {server.status === "done" && !isStale && <RouteMap routes={server.routes} />}
            {/* Submit validated claim to PostgreSQL */}
            {server.status === "done" && !isStale && (
              <section className="claim-submission">
                <h2>Submit Mileage Claim</h2>

                <p>
                  Please review your mileage calculations and validation
                  results before submitting your claim.
                </p>

                {savedClaim?.requestKey !== server.requestKey ? (
                  <button
                    type="button"
                    onClick={handleSaveClaim}
                    disabled={savingClaim}
                  >
                    {savingClaim ? "Submitting..." : "Submit Claim"}
                  </button>
                ) : (
                  <div className="submission-success">
                    <h3>Claim Submitted Successfully!</h3>

                    <p>
                      <strong>Claim ID:</strong>{" "}
                      {savedClaim.claim.claim_id}
                    </p>

                    {/* Status and reimbursement amount are for Accounting only
                        (see the Review claims page), so they aren't shown here. */}
                    <p>
                      Your mileage claim has been sent to Accounting for review.
                    </p>
                  </div>
                )}

                {saveError && (
                  <p className="field-error" role="alert">
                    {saveError}
                  </p>
                )}
              </section>
            )}
          </div>
        </section>
      </main>
    </>
  );
}