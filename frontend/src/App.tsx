import { useState } from "react";
import { get, useFieldArray, useForm } from "react-hook-form";
import {
  LOCATION_TYPES,
  MAX_STOPS,
  pointLabel,
  resolveLocation,
  validateClaim,
  type ClaimFormValues,
  type Issue,
  type IssueField,
  type LocationType,
} from "./validateClaim";
import { OFFICES, OFFICE_REGIONS, officeById } from "./offices";

function FieldIssues({ issues }: { issues: Issue[] }) {
  return (
    <>
      {issues.map((issue, i) => (
        <span
          key={ i }
          className={ issue.level === "error" ? "field-error" : "field-warning" }
          role={ issue.level === "error" ? "alert" : undefined }
        >
          { issue.message }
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
        <optgroup key={ region } label={ region }>
          {OFFICES.filter((office) => office.region === region && office.office_id !== exclude).map((office) => (
            <option key={ office.office_id } value={ office.office_id }>
              { office.name }: { office.address }
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

const emptyPoint = { type: "" as const, location: "" };

export default function App() {
  const {
    register,
    handleSubmit,
    watch,
    control,
    setValue,
    formState: { touchedFields },
  } = useForm<ClaimFormValues>({
    mode: "onTouched",
    defaultValues: {
      name: "",
      homeAddress: "",
      assignedOffice: "",
      date: "",
      departureTime: "",
      purpose: "",
      route: [emptyPoint], // Origin, Stop 1, etc.
      claimedDistance: ""
    },
  });

  const { fields, append, remove } = useFieldArray({ control, name: "route" });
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

  // A new stop goes below the last one
  const addStop = () => append(emptyPoint);

  // This tool validates only, so nothing is ever sent anywhere
  const onSubmit = () => setSubmitted(true);

  const assignedOfficeInfo = officeById(values.assignedOffice);

  return (
    <>
      <header>
        <h1>WorkSafeBC Mileage Claim Validator</h1>
      </header>

      <main>
        <section>
          <h2>Mileage Claim</h2>

          <form onSubmit={ handleSubmit(onSubmit) } noValidate>
            <fieldset>
              <legend>Employee Information</legend>

              <p>
                <label htmlFor="name">Employee Name:</label>
                <br />
                <input
                  type="text"
                  id="name"
                  placeholder="Enter your name"
                  { ...register("name") }
                />
                <FieldIssues issues={ issuesFor("name") } />
              </p>

              <p>
                <label htmlFor="home-address">Home Address:</label>
                <br />
                <input
                  type="text"
                  id="home-address"
                  placeholder="Enter your home address"
                  { ...register("homeAddress") }
                />
                <FieldIssues issues={ issuesFor("homeAddress") } />
              </p>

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
                <FieldIssues issues={ issuesFor("assignedOffice") } />
              </p>
            </fieldset>

            <fieldset>
              <legend>Trip Information</legend>

              <p>
                <label htmlFor="date">Travel Date:</label>
                <br />
                <input type="date" id="date" required { ...register("date") } />
                <FieldIssues issues={ issuesFor("date") } />
              </p>

              <p>
                <label htmlFor="departure-time">Departure Time:</label>
                <br />
                <input type="time" id="departure-time" required { ...register("departureTime") } />
                <FieldIssues issues={ issuesFor("departureTime") } />
              </p>

              <p>
                <label htmlFor="purpose">Business Purpose:</label>
                <br />
                <input
                  type="text"
                  id="purpose"
                  placeholder="Example: Business meeting"
                  required
                  { ...register("purpose") }
                />
                <FieldIssues issues={ issuesFor("purpose") } />
              </p>
            </fieldset>

            <fieldset>
              <legend>Route</legend>

              {fields.map((field, index) => {
                const label = pointLabel(index);
                const point = values.route?.[index] ?? emptyPoint;

                return (
                  <fieldset key={field.id}>
                    <legend>{label}</legend>

                    <p>
                      <label htmlFor={ `type-${index}` }>Location type:</label>
                      <br />
                      <select
                        id={ `type-${index}` }
                        {...register(`route.${index}.type`, {
                          // changing the type starts the location over
                          onChange: (event) => {
                            setValue(`route.${index}.location`, "");
                            setValue(`route.${index}.type`, event.target.value as LocationType, {
                              shouldTouch: true,
                            });
                          },
                        })}
                      >
                        <option value="">Select location type</option>
                        {LOCATION_TYPES.map((locType) => (
                          <option key={ locType.value } value={ locType.value }>
                            { locType.label }
                          </option>
                        ))}
                      </select>
                      <FieldIssues issues={ issuesFor(`route.${index}.type`) } />
                    </p>

                    {point.type === "home" && (
                      <p>
                        Home address:{ " " }
                        { resolveLocation(point, values) || '(Please enter your home address in the "Employee Information" section above)' }
                      </p>
                    )}

                    {point.type === "assigned-office" && (
                      <p>
                        Assigned office:{ " " }
                        {assignedOfficeInfo
                          ? `${assignedOfficeInfo.name}: ${assignedOfficeInfo.address}`
                          : '(Please select your assigned office in the "Employee Information" section above)'
                        }
                      </p>
                    )}

                    {point.type === "non-assigned-office" && (
                      <p>
                        <label htmlFor={ `location-${index}` }>WorkSafeBC office:</label>
                        <br />
                        <select
                          id={ `location-${index}` }
                          {...register(`route.${index}.location`, {
                            onChange: (event) =>
                              setValue(`route.${index}.location`, event.target.value, {
                                shouldTouch: true,
                              }),
                          })}
                        >
                          <OfficeOptions exclude={ values.assignedOffice }/>
                        </select>
                        <FieldIssues issues={ issuesFor(`route.${index}.location`) } />
                      </p>
                    )}

                    {(point.type === "non-worksafebc" || point.type === "terminal") && (
                      <p>
                        <label htmlFor={ `location-${index}` }>
                          { point.type === "terminal" ? "Terminal:" : "Address or location name:" }
                        </label>
                        <br />
                        <input
                          type="text"
                          id={ `location-${index}` }
                          placeholder={
                            point.type === "terminal"
                              ? "Example: Vancouver International Airport"
                              : "Enter address or location name"
                          }
                          { ...register(`route.${index}.location`) }
                        />
                        <FieldIssues issues={ issuesFor(`route.${index}.location`) } />
                      </p>
                    )}

                    {count > 1 && index > 0 && (
                      <button type="button" onClick={ () => remove(index) }>
                        Remove { label.toLowerCase() }
                      </button>
                    )}
                  </fieldset>
                );
              })}

              <p>
                <button type="button" onClick={ addStop } disabled={ count > MAX_STOPS }>
                  Add stop
                </button>
                { count > MAX_STOPS && <span className="field-warning"> You've reached the maximum of {MAX_STOPS} stops.</span> }
                <FieldIssues
                  issues={ submitted ? liveIssues.filter((issue) => issue.field === "route") : [] }
                />
              </p>

              <p>
                <label htmlFor="claimed-distance">Claimed Distance (km):</label>
                <br />
                <input
                  type="number"
                  id="claimed-distance"
                  min="0"
                  step="0.1"
                  placeholder="Please enter your claimed trip distance"
                  required
                  { ...register("claimedDistance") }
                />
                <FieldIssues issues={ issuesFor("claimedDistance") } />
              </p>
            </fieldset>

            <section>
              <h2>Validate Claim</h2>
              <p>
                Your claim will be checked for missing information and policy
                requirements.
              </p>
              <button type="submit">Validate Mileage Claim</button>
            </section>
          </form>
        </section>

        <section>
          <h2>Validation Results</h2>
          <div aria-live="polite">
            {submitted &&
              (liveIssues.length === 0 ? (
                <p>No issues found. This claim is ready to submit.</p>
              ) : (
                <ul>
                  {liveIssues.map((issue, i) => (
                    <li key={i}>
                      { issue.level === "error" ? "Error: " : "Review: " }
                      { issue.where ? `${issue.where}: ` : "" }
                      { issue.message }
                    </li>
                  ))}
                </ul>
              ))}
          </div>
        </section>
      </main>
    </>
  );
}