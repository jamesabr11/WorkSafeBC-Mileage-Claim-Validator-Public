import type { AddressResult } from "./api";
import type { AddressTarget } from "./validateClaim";

export type ReviewItem = AddressTarget & AddressResult;

interface Props {
  items: ReviewItem[];
  onUseSuggested: (item: ReviewItem) => void;
  onKeepEntered: (item: ReviewItem) => void;
  onBackToForm: () => void;
}

export default function AddressReview({ items, onUseSuggested, onKeepEntered, onBackToForm }: Props) {
  return (
    <>
      <div className="alert-box alert-warning" role="status">
        <i className="fa fa-exclamation-triangle" aria-hidden="true"></i>
        <div>
          <h3>Check your addresses</h3>
          <p>
            Google couldn't fully match {items.length === 1 ? "this address" : "these addresses"}.
            Choose what to use below, and we'll then check your distances. Everything you
            entered is still in the form.
          </p>
        </div>
      </div>

      {items.map((item) => (
        <div key={ item.input } className="review-card">
          <h4>{ item.labels.join(", ") }</h4>
          <p><span className="field-note">You entered:</span> { item.input }</p>

          {item.reasons.length > 0 && (
            <ul>
              {item.reasons.map((reason) => (
                <li key={ reason }>{ reason }</li>
              ))}
            </ul>
          )}

          {item.verdict === "CONFIRM" && (
            <>
              {item.standardizedAddress && (
                <p><span className="field-note">Suggested:</span> <strong>{ item.standardizedAddress }</strong></p>
              )}
              <p className="button-row">
                {item.standardizedAddress && (
                  <button type="button" className="btn btn-outline-blue btn-sm" onClick={ () => onUseSuggested(item) }>
                    <i className="fa fa-check" aria-hidden="true"></i> Use suggested address
                  </button>
                )}
                <button type="button" className="btn btn-outline-grey btn-sm" onClick={ () => onKeepEntered(item) }>
                  Keep what I entered
                </button>
              </p>
            </>
          )}

          {item.verdict === "FIX" && (
            <p className="field-error">
              Please correct this address in the form. If it's a place name, enter its street address.
            </p>
          )}

          {item.error && <p className="field-error">{ item.error }</p>}
        </div>
      ))}

      <p>
        <button type="button" className="btn btn-outline-grey btn-md" onClick={ onBackToForm }>
          <i className="fa fa-arrow-left" aria-hidden="true"></i> Back to form
        </button>
      </p>
    </>
  );
}
