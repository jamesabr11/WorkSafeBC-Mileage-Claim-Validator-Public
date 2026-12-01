import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";
import {
  selectPlace,
  suggestPlaces,
  type PickedPlace,
  type PlaceKind,
  type PlaceSuggestion,
} from "./api";

const MIN_CHARS = 3;
const DEBOUNCE_MS = 300;
// Screen readers and some touch devices move focus off the field before the
// click lands, so the list stays open briefly after the field loses focus
const CLOSE_DELAY_MS = 200;
const NOT_SPECIFIC =
  "Google recognizes the street or area, but not this exact address. Check the street number, or select \"I can't find this address\".";

interface Props {
  id: string;
  // Guideline: no default text inside fields, so hints go in helper text instead
  placeholder?: string;
  describedBy?: string; // ids of the helper text and messages under the field
  invalid?: boolean; // the field has an error
  required?: boolean;
  kind: PlaceKind;
  registration: UseFormRegisterReturn;
  suggest: boolean; // false while the employee is entering the address by hand
  onPick: (suggestion: PickedPlace) => void;
  onType: () => void; // the text changed, so any earlier pick no longer applies
  onCantFind: () => void; // switch to entering the address by hand
}

// A text field with Google suggestions. A suggestion must be picked unless the
// employee enters the address by hand (handled by the parent form).
export default function AddressAutocomplete({
  id,
  placeholder,
  describedBy,
  invalid,
  required,
  kind,
  registration,
  suggest,
  onPick,
  onType,
  onCantFind,
}: Props) {
  const listId = useId();
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [fromGoogle, setFromGoogle] = useState(false);
  const [hint, setHint] = useState("");

  const inputRef = useRef<HTMLInputElement | null>(null);

  // One session per address: typing requests until a suggestion is picked
  const sessionToken = useRef<string | null>(null);
  const pending = useRef<{ timer?: number; closeTimer?: number; controller?: AbortController }>({});

  useEffect(() => {
    const current = pending.current;
    return () => {
      window.clearTimeout(current.timer);
      window.clearTimeout(current.closeTimer);
      current.controller?.abort();
    };
  }, []);

  const close = () => {
    window.clearTimeout(pending.current.closeTimer);
    setOpen(false);
    setActive(-1);
  };

  const search = (input: string) => {
    window.clearTimeout(pending.current.timer);
    pending.current.controller?.abort();
    setHint("");

    const query = input.trim();
    if (!suggest || query.length < MIN_CHARS) {
      setSuggestions([]);
      close();
      return;
    }

    sessionToken.current ??= crypto.randomUUID();
    const token = sessionToken.current;
    pending.current.timer = window.setTimeout(async () => {
      const controller = new AbortController();
      pending.current.controller = controller;
      const result = await suggestPlaces(query, kind, token, controller.signal);
      if (controller.signal.aborted) return;

      const found = result?.suggestions ?? [];
      setSuggestions(found);
      setFromGoogle(result?.source === "google");
      setActive(-1);
      // suggestions that arrive after the employee has moved on stay hidden
      setOpen(found.length > 0 && document.activeElement === inputRef.current);
    }, DEBOUNCE_MS);
  };

  const pick = (suggestion: PlaceSuggestion) => {
    if (!suggestion.precise) {
      setHint(NOT_SPECIFIC);
      return;
    }
    const token = sessionToken.current;
    sessionToken.current = null;
    setSuggestions([]);
    setHint("");
    close();

    // End the Places session and attach lat/lng for the rules engine. If Details
    // fails, still accept the pick with null coords (employee isn't blocked).
    void (async () => {
      const details = token
        ? await selectPlace(suggestion.placeId, token)
        : { ok: false, lat: null, lng: null, types: [], verifiedTerminal: false };
      onPick({
        ...suggestion,
        lat: details.lat,
        lng: details.lng,
        verifiedTerminal: details.verifiedTerminal || (kind === "terminal" && details.ok),
      });
    })();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => (i + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      pick(suggestions[active]);
    } else if (event.key === "Escape") {
      close();
    }
  };

  return (
    <div className="autocomplete">
      <input
        type="text"
        id={ id }
        placeholder={ placeholder }
        aria-describedby={ describedBy }
        aria-invalid={ invalid || undefined }
        required={ required }
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={ open }
        aria-controls={ listId }
        aria-activedescendant={ open && active >= 0 ? `${listId}-${active}` : undefined }
        { ...registration }
        ref={ (element) => {
          registration.ref(element);
          inputRef.current = element;
        } }
        onChange={ (event) => {
          void registration.onChange(event);
          onType();
          search(event.target.value);
        } }
        onBlur={ (event) => {
          void registration.onBlur(event);
          window.clearTimeout(pending.current.closeTimer);
          pending.current.closeTimer = window.setTimeout(() => {
            close();
            setHint("");
          }, CLOSE_DELAY_MS);
        } }
        onKeyDown={ onKeyDown }
      />
      {open && (
        <div className="autocomplete-panel">
          <ul role="listbox" id={ listId } aria-label="Suggested addresses">
            {suggestions.map((suggestion, i) => (
              <li
                key={ suggestion.placeId }
                id={ `${listId}-${i}` }
                role="option"
                aria-selected={ i === active }
                className={ [i === active ? "active" : "", suggestion.precise ? "" : "imprecise"].join(" ").trim() || undefined }
                // keeps focus in the field, so the list stays open until the click
                onMouseDown={ (event) => event.preventDefault() }
                onClick={ () => pick(suggestion) }
              >
                <strong>{ suggestion.mainText }</strong>
                { suggestion.secondaryText && <span> { suggestion.secondaryText }</span> }
                { !suggestion.precise && <em> (not an exact address)</em> }
              </li>
            ))}
          </ul>
          {hint && <p className="autocomplete-hint" role="status">{ hint }</p>}
          <div className="autocomplete-footer">
            {/* the open list covers the checkbox below the field, so offer it here too */}
            <button
              type="button"
              className="autocomplete-cant-find"
              onMouseDown={ (event) => event.preventDefault() }
              onClick={ () => {
                sessionToken.current = null;
                setSuggestions([]);
                close();
                onCantFind();
              } }
            >
              I can't find this address
            </button>
            {fromGoogle && <span className="autocomplete-attribution">Powered by Google</span>}
          </div>
        </div>
      )}
    </div>
  );
}
