# WorkSafeBC Mileage Validator

A standalone proof-of-concept web application for validating WorkSafeBC mileage claims against selected travel policy rules.

## Project Overview

WorkSafeBC employees submit Travel & Business Expense (TBE) forms to claim mileage and other business expenses. Mileage claims may contain missing information, incorrect distances, duplicate entries, or other issues that require manual review by Accounting.

This project explores a pre-submission validation tool that can identify potential issues before a TBE claim is submitted.

The goal is to help employees correct common mileage issues earlier and reduce avoidable back-and-forth with Accounting.

## Project Goals

The proof of concept will explore:

* Validating required mileage claim information
* Checking claimed mileage against a calculated distance
* Applying selected travel policy rules
* Detecting unusual or potentially anomalous mileage entries
* Providing clear feedback about identified issues
* Helping employees correct problems before submission

## Project Scope

The initial focus is mileage-related claims within Travel & Business Expense forms.

The project is a standalone proof of concept and will not integrate with WorkSafeBC's existing production systems.

The final implementation may use synthetic, sample, or de-identified data.

## Planned Features

### Must Have

* Validate mileage claims before submission
* Verify travel distance and route
* Detect unusual or anomalous claims

### High Priority

* Provide actionable feedback to employees

### Medium Priority

* Provide contextual travel policy guidance

### Feature Details

* **Validate claims before submission:** check for missing origin, destination, purpose, or other required information, duplicate entries, values outside expected ranges, and entries that may not meet travel policy. Identify the affected entry and explain what to correct.
* **Verify travel distance and route:** compare the claimed distance with a calculated distance, flag differences beyond an agreed tolerance, and show both values. Support common scenarios involving home, assigned office, and work-related destinations.
* **Detect unusual or anomalous claims:** flag unusually high mileage, duplicate or near-duplicate entries, multiple claims for the same trip, distances that don't match the entered destinations, and incomplete information. Every flag includes a reason, and a flag never rejects a claim automatically.
* **Provide actionable feedback:** explain each issue in plain language, name the relevant rule, and recommend a corrective action.
* **Provide contextual travel policy guidance:** short, relevant explanations of the policy requirement behind each flag.

## Travel Policy Rules

The rules below are summarized from the sponsor's travel policy (sections 4.4 to 4.6) and worked examples.

### Mileage by Trip Type

Each leg of a trip is classified by where it starts and ends. Location types are home, assigned office, non-assigned WorkSafeBC office, non-WorkSafeBC location, and travel terminal (airport, ferry terminal, or other transit terminal).

| From | To | Reimbursable distance |
| --- | --- | --- |
| Home | Assigned office | Nil (regular commute) |
| Home | Non-assigned office | Distance beyond the normal home-to-assigned-office commute (minimum 0) |
| Home | Non-WorkSafeBC location | Lesser of distance from home or from the assigned office |
| Home | Travel terminal | Full mileage |
| Assigned office | Non-assigned office | Full mileage |
| Assigned office | Non-WorkSafeBC location | Full mileage |
| Non-WorkSafeBC location | Non-WorkSafeBC location | Full mileage |
| Non-WorkSafeBC location | Non-assigned office | Full mileage |
| Non-assigned office | Non-assigned office | Full mileage |
| Non-assigned office | Home | Distance beyond the normal commute (minimum 0) |

Location-type combinations not listed above are flagged for Accounting review rather than calculated.

### Other Policy Limits

* Travellers are expected to use Google Maps to determine mileage, and are reimbursed for actual mileage driven.
* Driving more than 425 km one way (850 km round trip) on the first and last day of travel requires additional approval and an airfare comparison. Multi-stop itineraries where air travel isn't practical are exempt from the comparison.
* The commute deduction applies only to daily commutes, not overnight travel.
* Commute-related reimbursement is the greater of $5.00 per day or the mileage allowance.
* Mileage is paid at the Appendix A rate per business kilometre, in Canadian dollars.

## Technology

The project technology stack is currently being researched.

Potential technologies include:

* Frontend: React / TypeScript
* Backend: Node.js or Python
* Database: To be determined
* Mapping / distance service: To be determined
* Testing: To be determined

The final technology choices will be based on project requirements, team experience, and technical research.

### Frontend (in use)

The frontend demo page is built with:

* React and TypeScript
* Vite (development server and build tool)
* React Hook Form (form handling)

## Route Distance Verification (`feature/google-routes-distance`)

This branch replaces the backend's fake route distances (`routeStub.ts`) with the Google Routes API. It's built on `feature/trip-type-rules`, so the rules engine and `/api/validate` now use real distances.

### What It Does

* Returns up to three driving routes per leg, each with distance, travel time with and without traffic, a route summary, and a route line for maps.
* Requests each leg separately, because Google doesn't return alternative routes when stops are included. The legs are then combined into up to three full-trip routes.
* Accounts for the trip's date and time. Each leg uses the departure time from the point it starts at, so later legs use the time the employee left that stop. Google rejects past departure times for driving, so a past trip is moved to the same weekday and local Vancouver time in a later week (at least a day ahead). That gives Google's typical traffic for that time slot. Without a departure time, travel times ignore traffic. Distances are unaffected either way.
* Reuses results for identical requests, so the same pair of addresses in one claim only costs one Google call.
* Runs in mock mode when no API key is set. Mock mode returns the same 19, 20, and 21 km values as the original stub.

### Setup

1. Create a Google Cloud project with billing, enable the **Routes API**, and create an API key restricted to the Routes API. Set a daily quota cap on the Routes API to prevent unexpected charges.
2. Copy `backend/.env.example` to `backend/.env` and set `GOOGLE_MAPS_API_KEY`. This key is only for the Routes API; address checks use their own key (see [Address Verification](#address-verification)). The `.env` file is ignored by git and must never be committed.
3. From `backend/`, run `npm install`, then `npm run dev`. The console shows whether routes are coming from `google` or `mock`.
4. Run `npm test` to run the backend tests. They use mocked Google responses and don't need a key.

### Endpoints

Both endpoints take the same request body. `date` and the departure times are optional. Each route point's `departureTime` is when the employee left it; the final destination doesn't need one. A top-level `departureTime` is used for any point without its own.

```json
{
  "route": [
    { "type": "home", "address": "8008 Jadetree Ct, Vancouver, BC", "departureTime": "08:00" },
    { "type": "non-worksafebc", "address": "10362 King George Blvd, Surrey, BC", "departureTime": "10:30" },
    { "type": "non-assigned-office", "address": "6450 Roberts St, Burnaby, BC" }
  ],
  "homeAddress": "8008 Jadetree Ct, Vancouver, BC",
  "assignedOfficeAddress": "5500 152 St, Surrey, BC",
  "claimedDistance": "32",
  "date": "2026-10-13"
}
```

* `POST /api/validate`: the existing rules engine endpoint. The response shape is unchanged.
* `POST /api/routes`: the full route details. For each leg, it returns the departure time used, the route options, which option is shortest and which is fastest, and any error. For the whole trip, it returns the combined routes, the shortest and longest total distance, and how the departure time was handled. `homeAddress`, `assignedOfficeAddress`, and `claimedDistance` are ignored here.

### Frontend Connection

* The origin and every stop except the final destination have a departure time field (`<input type="time">`). Its value is already `"HH:mm"` in 24-hour time, which is the format the backend expects. A stop's departure time must be later than the previous one; the form and the backend validation both reject it otherwise.
* The request sends each point's `departureTime`, plus the origin's time as the top-level `departureTime`.
* When the form's own checks pass, **Validate Mileage Claim** checks typed addresses first (see [Address Verification](#address-verification)). It then sends one request body (built in `frontend/src/api.ts`) to `/api/claims/validate`. If that passes, it sends the same body to `/api/validate` and `/api/routes`, and shows the distance check, per-leg reimbursable distances, and suggested routes.
* The request body includes both the raw form values (`location`, `assignedOffice`) for claim validation and the resolved addresses (`address`, `assignedOfficeAddress`) for the rules engine and Google Routes. Each endpoint ignores the fields it doesn't use.
* The frontend calls `http://localhost:3001` by default. Set `VITE_API_URL` in `frontend/.env` to use a different backend address.

### Changes to the Rules Engine Code (Let Austin Know)

These are minimal edits to code from `feature/trip-type-rules` so it can use real Google distances. Each edited line is marked with a `[google-routes]` comment.

* [ ] `routeStub.ts`: `getRouteKms()` now calls Google through `googleRoutes.ts`, is async, and takes an optional departure date and time. It returns the same `number[]` (km, Google's default route first, empty on failure).
* [ ] `runClaim.ts`: `runClaim()` is now async and awaits each `getRouteKms()` call. `ClaimInput` has optional `date` and `departureTime` fields, which are passed to every route lookup.
* [ ] `server.ts`: loads `backend/.env`, awaits `runClaim()`, passes `date` and `departureTime` through, and adds `POST /api/routes`.
* [ ] `package.json`: adds an `npm test` script. No new packages were added.

Per-stop departure times (`feature/stop-departure-times-fix`), marked with a `[stop-times]` comment:

* [ ] `runClaim.ts`: `ClaimPoint` has an optional `departureTime`. Each leg's Google lookups use the departure time of the point the leg starts from, and the home-to-assigned-office lookup uses the origin's time. Points without a time fall back to the claim's `departureTime`.

Found while testing with real Google distances (rules engine logic, not changed):

* [ ] **What "claimed distance" means.** The distance check compares the claimed distance with the distance driven. In sponsor Example 3, entering the reimbursable 34.7 km gets flagged as outside the 60.55 to 68.99 km driving range. Decide whether the form asks for the distance driven or the distance claimed for reimbursement, and label the field to match.
* [ ] **Missing home address blocks every leg.** `runClaim()` needs the home-to-assigned-office distance before calculating any leg. Without a home address, even full-mileage legs such as office to office return "Could not get a distance." The old stub hid this because it returned distances for empty addresses.

### Not Yet Included

* Round-trip calculation.
* Address autocomplete (Google Places).
* Flags for BC statutory holidays, ferry distance, tolls, and address partial matches.

### Open Questions for the Sponsor

* Is the Google Routes API an acceptable source for the "use Google Maps" requirement? Its distances can differ slightly from the Google Maps app.
* Is there an official rule for which route sets the expected distance? Example 10 chose "the southernmost route for consistency."
* Is typical traffic for the same weekday and time acceptable, given Google can't look up traffic for past dates?
* Should ferry crossings count as driven distance?
* Should the return leg of a round trip be calculated separately?
* The worked examples list home to the Surrey office as both 29.5 km and 19.5 km (Example 10). Which is correct? Example 3 also labels the Abbotsford distance as "Burnaby", Example 6 uses a Burnaby street address for the travel terminal, and Example 10 lists 52.9 km for two different legs.

## Address Verification

**Validate Mileage Claim** checks typed addresses with the Google Address Validation API before claim validation and route calculations run. The code is in `backend/src/engine/googleAddressValidation.ts`.

### Setup

Each Google API has its own key in `backend/.env`. No key falls back to another's.

| Variable | Used for | Restrict the key in Google Cloud to |
| --- | --- | --- |
| `GOOGLE_MAPS_API_KEY` | Google Routes (`googleRoutes.ts`) | Routes API |
| `GOOGLE_ADDRESS_VALIDATION_API_KEY` | Address checks (`googleAddressValidation.ts`) | Address Validation API |
| `GOOGLE_PLACES_API_KEY` | Address suggestions (`googlePlaces.ts`) | Places API (New) |

1. Enable the **Address Validation API** in Google Cloud, create a second API key restricted to it, and set a daily quota cap.
2. Set `GOOGLE_ADDRESS_VALIDATION_API_KEY` in `backend/.env`.
3. Restart the backend.

Claims stop at the address step until this key is set and allowed to call the API. The failure reason is in the backend console.

To work locally without a key, set `ADDRESS_VALIDATION_MODE=mock`. This is separate from `ROUTES_MODE`, and it's ignored when `NODE_ENV=production`, so unverified addresses can't pass in a real deployment.

### What Gets Checked

Only addresses the employee entered by hand with **I can't find this address** are checked. Addresses picked from [Address Suggestions](#address-suggestions) already exist in Google, so they skip this check.

* The home address, even when it isn't on the route, because the commute rules use it.
* Non-WorkSafeBC locations.
* WorkSafeBC offices (a fixed list) and travel terminals (entered by name) aren't checked.
* An address Google can't verify (`FIX`) goes ahead flagged for Accounting instead of stopping the claim, because the employee has already said Google doesn't have it.

### Results

`POST /api/addresses/validate` takes `{ "addresses": ["..."], "regionCode": "CA" }`, with up to 10 addresses. `regionCode` is optional and defaults to `CA`. Each result has a `verdict`, a `standardizedAddress`, `incomplete`, `corrected`, and `uncertain` flags, plain-language `reasons`, and an `error`. Results are in the same order as the addresses sent.

| Verdict | Meaning | What the employee sees |
| --- | --- | --- |
| `ACCEPT` | Nothing needs review | Nothing. The check continues with the address as typed |
| `CONFIRM` | Google corrected something or couldn't confirm every part | The suggested address, with **Use suggested address** and **Keep what I entered** |
| `FIX` | Parts are missing or wrong | A request to correct the address in the form |
| `null` with `error` | The key isn't set, Google couldn't be reached, or Google returned an error | The reason. Click **Validate Mileage Claim** to retry |
| `null` with no `error` | Mock mode (`ADDRESS_VALIDATION_MODE=mock`) | A note that addresses weren't verified. The check continues |

The verdict comes from Google's `possibleNextAction`, except that an `ACCEPT` becomes `CONFIRM` when Google added, replaced, or respelled parts of the address, or couldn't confirm them. That field is in Preview, so when it's absent the verdict comes from Google's published logic for the other response fields. In that case, only an address validated to `PREMISE` or `SUB_PREMISE` can be `ACCEPT`; anything less specific, such as `BLOCK`, is `CONFIRM`.

## Address Suggestions

Every field where the employee types an address (home address, non-WorkSafeBC locations, and travel terminals) suggests matching places from the Google Places API (New) while they type. The employee must pick a suggestion, or tick **I can't find this address** and describe the location. The code is in `backend/src/engine/googlePlaces.ts` and `frontend/src/AddressAutocomplete.tsx`.

### Picking an Address

* A picked suggestion shows **Matched to a Google address.** Changing the text afterwards clears the match, so it must be picked again.
* Only exact addresses and places can be picked. When Google only knows the street or area (a whole street, neighbourhood, city, or postal code, or a street where that house number isn't known), the suggestion is labelled "(not an exact address)" and picking it asks the employee to check the number or enter the address by hand, since the distance would be vague.
* Picked addresses already exist in Google, so they skip [Address Verification](#address-verification).
* The form and the backend validation (`/api/claims/validate`) both reject a typed address that is neither picked nor entered by hand.

### Addresses Google Can't Find

Some places have no address in Google, such as worksites, rural properties, and new subdivisions. For these, the employee ticks **I can't find this address** (also shown at the bottom of the suggestion list), types the address, and describes where it is.

* Address Verification checks these addresses. A suggested correction (`CONFIRM`) is shown for review as before, but an address Google can't verify (`FIX`) no longer stops the claim.
* `/api/validate` adds a `manual_address` flag for each one, with the employee's note, so Accounting can check it. It appears under **Flagged for Review** with the other flags. The code is in `backend/src/engine/manualAddressFlags.ts`.
* If Google Routes can't find the address either, that leg shows "Could not get a distance. Needs review."

The claim request carries how each address was entered: `homeAddressPlaceId`, `homeAddressManualEntry`, and `homeAddressManualNote` for the home address, and `placeId`, `manualEntry`, and `manualNote` on each route point.

### Setup

1. Enable **Places API (New)** in Google Cloud, create an API key restricted to it, and set a daily quota cap.
2. Set `GOOGLE_PLACES_API_KEY` in `backend/.env`.
3. Restart the backend. The console shows `places: google`.

Without a key, no suggestions appear (the reason is in the backend console), so employees can only use **I can't find this address**. To work locally without a key, set `PLACES_MODE=mock` for a few sample suggestions. It's ignored when `NODE_ENV=production`.

### How It Works

* Suggestions start after 3 characters, once typing pauses for 300 milliseconds. Older requests are cancelled.
* Results are limited to Canada and favour B.C. Travel terminal fields only suggest airports, ferry terminals, and train, bus, and transit stations.
* Each address field uses a session token. When a suggestion is picked, the backend makes the cheapest Place Details request (place ID only) to end the session, so the typing requests are billed as one session.
* The dropdown works with the mouse or keyboard (arrow keys, Enter, Escape) and shows "Powered by Google", which Google requires when its results aren't shown on a Google map.

### Endpoints

* `POST /api/places/autocomplete` takes `{ "input": "8008 jade", "kind": "address" | "terminal", "sessionToken": "..." }`. `input` must be 3 to 278 characters; `kind` defaults to `address`. It returns `{ source, suggestions: [{ placeId, text, mainText, secondaryText, precise }], error }`, where `precise` is false for a whole street or area, with up to 5 suggestions. Failures return no suggestions and a plain-language `error`, never a server error.
* `POST /api/places/select` takes `{ "placeId": "...", "sessionToken": "..." }` and returns `{ "ok": true | false }`.

## Route Map

After a successful validation, an interactive Google map shows the route the claim was checked against (each leg's default route, with markers A, 1, 2 … B in trip order). It reuses the polylines from the existing Routes call; no extra route is requested. The map is hidden in sample (mock) mode or if any leg failed.

### Setup

1. In Google Cloud, enable **Maps JavaScript API**.
2. Create a **separate** API key for it. This key ships to the browser, so restrict it by HTTP referrer (e.g. `http://localhost:5173/*` and the production origin) and to **Maps JavaScript API** only. Don't reuse the server-side keys.
3. Copy `frontend/.env.example` to `frontend/.env` and set `VITE_GOOGLE_MAPS_API_KEY`. Without it the map is replaced by a short note and everything else works as before.

## Project Structure

```text
work-safebc-mileage-validator/
├── README.md
├── .gitignore
├── docs/
├── frontend/
├── backend/
├── data/
└── tests/
```


## Development

The project is currently in the planning and research phase.

### Frontend demo page

The `frontend/` folder contains a React form that validates a mileage claim as you fill it in. Nothing is sent anywhere; it only checks what you type.

**Prerequisites**

* [Node.js](https://nodejs.org) 22 LTS (or 20.19 or newer). Check with `node -v`.
* Git

**Set up and launch**

```bash
git clone <repo-url>
cd work-safebc-mileage-validator/frontend
npm install
npm run dev
```

Open the address the terminal prints (usually http://localhost:5173). Press `Ctrl+C` in the terminal to stop the server.

Run `npm install` again whenever someone adds a package (you will see changes to `package.json`).

**Other commands** (run from the `frontend/` folder)

| Command | What it does |
|---|---|
| `npm run dev` | Starts the demo page with live reload |
| `npm run build` | Type-checks and builds for production. Run before pushing to catch errors |
| `npm run lint` | Checks the code with oxlint |
| `npm run preview` | Serves the production build locally |

**Troubleshooting**

* `npm: command not found`: install Node.js and reopen your terminal.
* `Could not find package.json`: you are in the wrong folder. `cd` into `frontend`.
* The page looks unstyled: the WorkSafeBC stylesheet loads from the internet, so check your connection.
* Port already in use: Vite offers the next free port. Use the address it prints.

## Backend Validation — Quick Test Guide

Claim validation is part of the combined backend in `backend/`, alongside the rules engine and Google Routes endpoints. Its code is in `backend/src/validation/`.

### 1. Install Dependencies and Run Tests

From the repository root:

```bash
cd backend
npm install
npm test
```

`npm test` runs the Google Routes tests and the claim validation tests.

### 2. Start the Server

```bash
npm run dev
```

The server runs at `http://localhost:3001`. Keep it running and open a second terminal for requests.

| Endpoint | What it does |
|---|---|
| `GET /api/health` | Health check |
| `POST /api/addresses/validate` | Checks addresses with Google: ACCEPT, CONFIRM, or FIX |
| `POST /api/claims/validate` | Checks the form's fields for missing or invalid information |
| `POST /api/validate` | Runs the rules engine with Google distances |
| `POST /api/routes` | Returns Google route options for each leg |

Run `npm run build` before pushing. It type-checks the code and catches errors such as missing imports that `npm run dev` and the tests don't report.

### 3. Test the API

On Windows, run these `curl` commands in Git Bash (installed with Git). PowerShell handles the quotes in the JSON differently.

**Health check (GET):**

```bash
curl http://localhost:3001/api/health
```

**Test invalid claim (POST):**

This example includes a future date, missing purpose, invalid distance, and incomplete route to demonstrate error and warning responses.

```bash
curl -s -X POST http://localhost:3001/api/claims/validate \
  -H "Content-Type: application/json" \
  -d '{
    "name": "",
    "homeAddress": "",
    "assignedOffice": "",
    "date": "2026-11-20",
    "purpose": "",
    "route": [
      {"type": "home", "location": ""}
    ],
    "claimedDistance": "-50"
  }'
```

**Expected result:** `"valid": false`, with 6 errors (future date, missing origin departure time, missing purpose, incomplete route, invalid distance, home address needed) and 3 warnings (name, home address, assigned office).

## Data and Privacy

This repository should not contain confidential WorkSafeBC information, personal employee information, credentials, API keys, or other sensitive data.

Only approved sample, synthetic, or de-identified data should be used during development.

## Project Status

**Current phase:** Planning, research, and project setup

### Current Tasks

* [x] Create source code repository
* [x] Establish initial project structure
* [x] Finalize technology stack
* [x] Complete competitor research
* [x] Complete project plan
* [x] Complete risk register
* [x] Confirm initial validation rules
* [ ] Develop proof of concept
* [ ] Test validation workflow
* [ ] Prepare final demonstration