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
      <h3>Review Your Addresses</h3>
      <p>Your distances will be checked once these addresses are sorted out. Everything you entered is still in the form.</p>

      {items.map((item) => (
        <div key={ item.input }>
          <h4>{ item.labels.join(", ") }</h4>
          <p>You entered: { item.input }</p>

          {item.reasons.length > 0 && (
            <ul>
              {item.reasons.map((reason) => (
                <li key={ reason }>{ reason }</li>
              ))}
            </ul>
          )}

          {item.verdict === "CONFIRM" && (
            <>
              {item.standardizedAddress && <p>Suggested: { item.standardizedAddress }</p>}
              <p>
                {item.standardizedAddress && (
                  <button type="button" onClick={ () => onUseSuggested(item) }>
                    Use suggested address
                  </button>
                )}{ " " }
                <button type="button" onClick={ () => onKeepEntered(item) }>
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
        <button type="button" onClick={ onBackToForm }>
          Back to form
        </button>
      </p>
    </>
  );
}
