import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { cleanKm } from "./cleanKm";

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

// Messages under a field. The id lets the field point at them (aria-describedby),
// so the error is tied to its label and input, as the WorkSafeBC form rules require.
function FieldIssues({ issues, id }: { issues: Issue[]; id?: string }) {
  if (issues.length === 0) return null;
  return (
    <span id={id} className="field-messages">
      {issues.map((issue, i) => (
        <span
          key={i}
          className={issue.level === "error" ? "field-error" : "field-warning"}
          role={issue.level === "error" ? "alert" : undefined}
        >
          {issue.message}
        </span>
      ))}
    </span>
  );
}

const msgId = (id: string) => `${id}-msg`;
const helpId = (id: string) => `${id}-help`;

// aria attributes that tie a field to its helper text and its messages
function describe(id: string, issues: Issue[], hasHelp = false) {
  const ids = [hasHelp ? helpId(id) : "", issues.length > 0 ? msgId(id) : ""]
    .filter(Boolean)
    .join(" ");
  return {
    "aria-describedby": ids || undefined,
    "aria-invalid": issues.some((issue) => issue.level === "error") || undefined,
  };
}

// Helper text under a field (guideline: hints go here, not inside the field)
function Help({ id, children }: { id: string; children: ReactNode }) {
  return (
    <small id={helpId(id)} className="field-help">
      {children}
    </small>
  );
}

// Required-field marker. The field itself also has `required`, which screen readers announce.
function Req() {
  return <span className="required" aria-hidden="true"> *</span>;
}

// Where each issue's field is on the page, for the links in the error summary
function fieldElementId(field: IssueField): string {
  const stop = /^route\.(\d+)\.(\w+)$/.exec(field);
  if (stop) {
    const [, index, key] = stop;
    if (key === "type") return `type-${index}`;
    if (key === "manualNote") return `location-${index}-note`;
    return `location-${index}`;
  }
  const ids: Partial<Record<IssueField, string>> = {
    name: "name",
    homeAddress: "home-address",
    homeAddressManualNote: "home-address-note",
    assignedOffice: "assigned-office",
    date: "date",
    purpose: "purpose",
    odometer: "odometer",
    route: "add-stop",
  };
  return ids[field] ?? "claim-form";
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
          <label htmlFor={`${id}-note`}>
            Describe where this is, so Accounting can check it<Req />
          </label>
          <textarea
            id={`${id}-note`}
            rows={2}
            required
            {...describe(`${id}-note`, noteIssues, true)}
            {...manualNote}
          />
          <Help id={`${id}-note`}>For example, logging block 4, km 23 on the forest service road.</Help>
          <FieldIssues issues={noteIssues} id={msgId(`${id}-note`)} />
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

  // Error summary at the top of the form
  const summaryRef = useRef<HTMLDivElement>(null);
  const errorCount = liveIssues.filter((issue) => issue.level === "error").length;
  const summaryHasErrors = errorCount > 0;

  // Distance driven is typed in, never stepped up or down (see the field below)
  const odometerField = register("odometer");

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
      // Take the user to the summary of what to fix (after it renders)
      window.setTimeout(() => {
        summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        summaryRef.current?.focus({ preventScroll: true });
      }, 0);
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

  // Move focus to the confirmation box when a claim is saved
  const successRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (savedClaim) successRef.current?.focus();
  }, [savedClaim]);

  const isStale =
    (server.status === "done" || server.status === "rejected" || server.status === "review") &&
    server.requestKey !== JSON.stringify(buildClaimRequest(values));

  const assignedOfficeInfo = officeById(values.assignedOffice);

  return (
    <>
      <main>
        <section>
          <h2>Mileage claim</h2>
          <p className="page-intro measure">
            Enter your trip, then validate it before you submit.{" "}
            <span className="required-note">
              <span className="required" aria-hidden="true">*</span> Required field
            </span>
          </p>

          <form id="claim-form" onSubmit={handleSubmit(onSubmit)} noValidate>
            {/* Error summary: one alert at the top of the form after Validate, linking to
                each field (guideline: alerts go near the top, with the alert icon, a short
                plain-language statement, then what to do) */}
            {submitted && liveIssues.length > 0 && (
              <div
                ref={summaryRef}
                tabIndex={-1}
                className={summaryHasErrors ? "alert-box alert-error" : "alert-box alert-warning"}
                role={summaryHasErrors ? "alert" : "status"}
                aria-labelledby="summary-heading"
              >
                <i
                  className={summaryHasErrors ? "fa fa-exclamation-circle" : "fa fa-exclamation-triangle"}
                  aria-hidden="true"
                ></i>
                <div>
                  <h3 id="summary-heading">
                    {summaryHasErrors
                      ? `Your claim has ${errorCount} ${errorCount === 1 ? "problem" : "problems"} to fix`
                      : `Your claim has ${liveIssues.length} ${liveIssues.length === 1 ? "item" : "items"} to review`}
                  </h3>
                  <p>
                    {summaryHasErrors
                      ? "Fix the items below, then select Validate mileage claim again."
                      : "You can still validate and submit. Accounting will see these notes."}
                  </p>
                  <ul>
                    {liveIssues.map((issue, i) => (
                      <li key={i}>
                        <a
                          href={`#${fieldElementId(issue.field)}`}
                          onClick={(event) => {
                            event.preventDefault();
                            const target = document.getElementById(fieldElementId(issue.field));
                            target?.scrollIntoView({ behavior: "smooth", block: "center" });
                            target?.focus({ preventScroll: true });
                          }}
                        >
                          {issue.level === "error" ? "" : "Review: "}
                          {issue.where ? `${issue.where}: ` : ""}
                          {issue.message}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <fieldset>
              <legend>Employee information</legend>

              <p>
                <label htmlFor="name">Employee name</label>
                <input
                  type="text"
                  id="name"
                  autoComplete="name"
                  {...describe("name", issuesFor("name"))}
                  {...register("name")}
                />
                <FieldIssues issues={issuesFor("name")} id={msgId("name")} />
              </p>

              <div className="form-field">
                <label htmlFor="home-address">Home address</label>
                <AddressAutocomplete
                  id="home-address"
                  describedBy={describe("home-address", issuesFor("homeAddress"))["aria-describedby"]}
                  invalid={describe("home-address", issuesFor("homeAddress"))["aria-invalid"]}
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
                <FieldIssues issues={issuesFor("homeAddress")} id={msgId("home-address")} />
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
                <label htmlFor="assigned-office">Assigned WorkSafeBC office</label>
                <select
                  id="assigned-office"
                  {...describe("assigned-office", issuesFor("assignedOffice"))}
                  {...register("assignedOffice", {
                    // a dropdown choice is final, so show its messages right away
                    onChange: (event) =>
                      setValue("assignedOffice", event.target.value, { shouldTouch: true }),
                  })}
                >
                  <OfficeOptions />
                </select>
                <FieldIssues issues={issuesFor("assignedOffice")} id={msgId("assigned-office")} />
              </p>
            </fieldset>

            <fieldset>
              <legend>Trip information</legend>

              <p>
                <label htmlFor="date">
                  Travel date<Req />
                </label>
                <input
                  type="date"
                  id="date"
                  required
                  max={new Date().toLocaleDateString("en-CA")}
                  {...describe("date", issuesFor("date"))}
                  {...register("date")}
                />
                <FieldIssues issues={issuesFor("date")} id={msgId("date")} />
              </p>

              <p>
                <label htmlFor="purpose">
                  Business purpose<Req />
                </label>
                <input
                  type="text"
                  id="purpose"
                  required
                  {...describe("purpose", issuesFor("purpose"), true)}
                  {...register("purpose")}
                />
                <Help id="purpose">For example, site inspection.</Help>
                <FieldIssues issues={issuesFor("purpose")} id={msgId("purpose")} />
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

                    {/* Remove sits at the top-right of its own stop, well away from "Add stop"
                        below the list, so one can't be clicked by mistake for the other */}
                    {count > (roundTrip ? 3 : 2) && index > 0 && (
                      <div className="stop-actions">
                        <button
                          type="button"
                          className="btn btn-outline-grey btn-sm"
                          onClick={() => remove(index)}
                        >
                          <i className="fa fa-trash-o" aria-hidden="true"></i> Remove {label.toLowerCase()}
                        </button>
                      </div>
                    )}

                    <p>
                      <label htmlFor={`type-${index}`}>
                        Location type<Req />
                      </label>
                      <select
                        id={`type-${index}`}
                        required
                        {...describe(`type-${index}`, issuesFor(`route.${index}.type`))}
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
                      <FieldIssues issues={issuesFor(`route.${index}.type`)} id={msgId(`type-${index}`)} />
                    </p>

                    {point.type === "home" && (
                      <p className="resolved-location">
                        <i className="fa fa-home" aria-hidden="true"></i> Home address:{" "}
                        {resolveLocation(point, values) || 'Enter your home address under "Employee information" above.'}
                      </p>
                    )}

                    {point.type === "assigned-office" && (
                      <p className="resolved-location">
                        <i className="fa fa-building-o" aria-hidden="true"></i> Assigned office:{" "}
                        {assignedOfficeInfo
                          ? `${assignedOfficeInfo.name}: ${assignedOfficeInfo.address}`
                          : 'Select your assigned office under "Employee information" above.'
                        }
                      </p>
                    )}

                    {point.type === "non-assigned-office" && (
                      <p>
                        <label htmlFor={`location-${index}`}>
                          WorkSafeBC office<Req />
                        </label>
                        <select
                          id={`location-${index}`}
                          required
                          {...describe(`location-${index}`, issuesFor(`route.${index}.location`))}
                          {...register(`route.${index}.location`, {
                            onChange: (event) =>
                              setValue(`route.${index}.location`, event.target.value, {
                                shouldTouch: true,
                              }),
                          })}
                        >
                          <OfficeOptions exclude={values.assignedOffice} />
                        </select>
                        <FieldIssues issues={issuesFor(`route.${index}.location`)} id={msgId(`location-${index}`)} />
                      </p>
                    )}

                    {(point.type === "non-worksafebc" || point.type === "terminal") && (
                      <div className="form-field">
                        <label htmlFor={`location-${index}`}>
                          {point.type === "terminal" ? "Terminal" : "Address or location name"}
                          <Req />
                        </label>
                        <AddressAutocomplete
                          id={`location-${index}`}
                          required
                          describedBy={
                            describe(`location-${index}`, issuesFor(`route.${index}.location`), point.type === "terminal")["aria-describedby"]
                          }
                          invalid={describe(`location-${index}`, issuesFor(`route.${index}.location`))["aria-invalid"]}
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
                        {point.type === "terminal" && (
                          <Help id={`location-${index}`}>For example, Vancouver International Airport.</Help>
                        )}
                        <FieldIssues issues={issuesFor(`route.${index}.location`)} id={msgId(`location-${index}`)} />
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

                  </fieldset>
                );
              })}

              <div className="route-actions">
                <button
                  type="button"
                  id="add-stop"
                  className="btn btn-outline-blue btn-md"
                  onClick={addStop}
                  disabled={count > MAX_STOPS}
                >
                  <i className="fa fa-plus" aria-hidden="true"></i> Add stop
                </button>
                {/* Round trip is an on/off setting, so it's a switch
                    (guideline: use switches for on/off states) */}
                <label className={roundTripBlocked ? "rt-switch is-disabled" : "rt-switch"}>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={roundTrip}
                    onChange={toggleRoundTrip}
                    disabled={roundTripBlocked}
                  />
                  <span className="rt-switch-track" aria-hidden="true"></span>
                  <span className="rt-switch-text">Round trip</span>
                </label>
                {/* registers tripType so the form submits it */}
                <input type="hidden" {...register("tripType")} />
                {count > MAX_STOPS && <span className="field-warning"> You've reached the maximum of {MAX_STOPS} stops.</span>}
                {routeAlreadyReturns && (
                  <span className="field-note">Your route already ends at its origin, so no return stop is needed.</span>
                )}
                {roundTrip && (
                  <span className="field-note">
                    Round trip: {routePointNames(values).join(" → ")}
                  </span>
                )}
                <FieldIssues
                  issues={submitted ? liveIssues.filter((issue) => issue.field === "route") : []}
                />
              </div>

              <p>
                <label htmlFor="odometer">
                  {values.tripType === "round-trip"
                    ? "Distance driven, total for the round trip"
                    : "Distance driven"}
                  <Req />
                </label>
                {/* A text field, not type="number": a number field changes its value when the
                    mouse wheel or arrow keys are used over it, which could change the km by
                    accident. inputMode still brings up the number keypad on phones. Follows the
                    WorkSafeBC decimal-field pattern (text input + unit label). */}
                <span className="input-with-unit">
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    id="odometer"
                    required
                    {...describe("odometer", issuesFor("odometer"), true)}
                    {...odometerField}
                    onChange={(event) => {
                      event.target.value = cleanKm(event.target.value);
                      odometerField.onChange(event);
                    }}
                  />
                  <span className="input-unit" aria-hidden="true">km</span>
                </span>
                <Help id="odometer">
                  From your odometer. For example, 42.5.
                </Help>
                <FieldIssues issues={issuesFor("odometer")} id={msgId("odometer")} />
              </p>
            </fieldset>

            <section>
              <h2>Validate your claim</h2>
              <p className="measure">
                We'll check your claim for missing information and the travel policy rules,
                and compare your distance with Google Maps. Nothing is sent to Accounting yet.
              </p>
              {/* One solid (primary) button at a time, per the WorkSafeBC button rules:
                  Validate is primary until the claim checks out, then Submit Claim takes over */}
              <button
                type="submit"
                className={
                  server.status === "done" && !isStale
                    ? "btn btn-outline-blue btn-md"
                    : "btn btn-blue btn-md"
                }
                disabled={server.status === "loading"}
              >
                <i className="fa fa-check" aria-hidden="true"></i>{" "}
                {server.status === "loading" ? "Checking..." : "Validate mileage claim"}
              </button>
            </section>
          </form>
        </section>

        <section>
          <h2>Validation results</h2>
          <div aria-live="polite">
            {!submitted && server.status === "idle" && (
              <p className="field-note">Your results will show here after you validate your claim.</p>
            )}

            {/* The full list of form issues is in the summary at the top of the form */}
            {submitted && summaryHasErrors && (
              <p>
                Your claim has problems to fix first.{" "}
                <a
                  href="#claim-form"
                  onClick={(event) => {
                    event.preventDefault();
                    summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    summaryRef.current?.focus({ preventScroll: true });
                  }}
                >
                  See the list at the top of the form
                </a>
                .
              </p>
            )}

            {server.status === "loading" && (
              <p>Checking your claim with Google Maps…</p>
            )}

            {server.status === "error" && (
              <div className="alert-box alert-error" role="alert">
                <i className="fa fa-exclamation-circle" aria-hidden="true"></i>
                <div>
                  <h3>We couldn't check your claim</h3>
                  <p>{server.message}</p>
                  <p>Please try again. If it keeps happening, the server may be offline.</p>
                </div>
              </div>
            )}

            {isStale && (
              <div className="alert-box alert-warning" role="status">
                <i className="fa fa-exclamation-triangle" aria-hidden="true"></i>
                <div>
                  <h3>Your claim has changed</h3>
                  <p>Select Validate mileage claim again to update these results.</p>
                </div>
              </div>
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
              <div className="alert-box alert-error" role="alert">
                <i className="fa fa-exclamation-circle" aria-hidden="true"></i>
                <div>
                  <h3>Your claim couldn't be checked</h3>
                  <p>Fix these, then select Validate mileage claim again.</p>
                  <ul>
                    {server.check.errors.map((issue, i) => (
                      <li key={i}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              </div>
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
                <h2>Submit your claim</h2>

                <p className="measure">
                  Check the distances and results above. When you submit, your claim goes to
                  Accounting for review.
                </p>

                {savedClaim?.requestKey !== server.requestKey ? (
                  <button
                    type="button"
                    className="btn btn-blue btn-md"
                    onClick={handleSaveClaim}
                    disabled={savingClaim}
                  >
                    <i className="fa fa-paper-plane" aria-hidden="true"></i>{" "}
                    {savingClaim ? "Submitting..." : "Submit claim"}
                  </button>
                ) : (
                  // Confirmation box (guideline: clear success heading and a reference number)
                  <div
                    className="submission-success"
                    role="status"
                    tabIndex={-1}
                    ref={successRef}
                  >
                    <h3>Claim submitted</h3>

                    <p className="reference-number">
                      Reference number: <strong>{savedClaim.claim.claim_id}</strong>
                    </p>

                    {/* Status and reimbursement amount are for Accounting only
                        (see the Review claims page), so they aren't shown here. */}
                    <p>
                      Your mileage claim has been sent to Accounting for review.
                    </p>
                  </div>
                )}

                {saveError && (
                  <div className="alert-box alert-error" role="alert">
                    <i className="fa fa-exclamation-circle" aria-hidden="true"></i>
                    <div>
                      <h3>Your claim wasn't submitted</h3>
                      <p>{saveError}</p>
                      <p>Please try again.</p>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </section>
      </main>
    </>
  );
}