# WorkSafeBC Mileage Validator

A standalone proof-of-concept web application that checks WorkSafeBC mileage claims against selected travel policy rules before they are submitted.

## Table of Contents

1. [Project Overview](#project-overview)
2. [Live Demo](#live-demo)
3. [Recorded Demo](#recorded-demo)
4. [Key Features](#key-features)
5. [Travel Policy Rules](#travel-policy-rules)
6. [Technology Stack](#technology-stack)
7. [Application Architecture](#application-architecture)
8. [Project Structure](#project-structure)
9. [Prerequisites and Installation](#prerequisites-and-installation)
10. [Environment Configuration](#environment-configuration)
11. [Database Setup](#database-setup)
12. [Running the Application](#running-the-application)
13. [Deploying to Cloud Run](#deploying-to-cloud-run)
14. [Google API Integrations](#google-api-integrations)
15. [API Integration and Workflow](#api-integration-and-workflow)
16. [Testing](#testing)
17. [Known Limitations and Recommendations](#known-limitations-and-recommendations)

## Project Team BCIT CIT Students

- [James Abramski](https://www.linkedin.com/in/jamesabramski/)
- [Samantha Lum](https://www.linkedin.com/in/samantha-lum-39a408211/)
- [Austin Schmidt](https://www.linkedin.com/in/austin-schmidt-a89b2b209/)
- [Ishmeet Johal](https://www.linkedin.com/in/ishmeet-johal/)
- [Luis Labao](https://www.linkedin.com/in/luis-labao/)
- [Gai Deng](https://www.linkedin.com/in/gaideng/)
- [Nathan Sui](https://www.linkedin.com/in/nathan-siu-67692b266/)

**Quick start:** after the [prerequisites](#prerequisites-and-installation) are installed, clone the repository, copy the two `.env.example` files (see [Environment Configuration](#environment-configuration)), start PostgreSQL ([Database Setup](#database-setup)), then run `npm run dev` in `backend/` and in `frontend/`. Open `http://localhost:5173`.



## Project Overview

WorkSafeBC employees submit Travel & Business Expense (TBE) forms to claim mileage and other business expenses. Mileage claims can contain missing information, incorrect distances, duplicate entries, or other issues that Accounting has to review by hand.

This tool checks a claim **before** it is submitted, so employees can fix common problems early and reduce back-and-forth with Accounting.

**Objectives**

- Validate required mileage claim information.
- Compare the distance driven (odometer) with a calculated driving distance.
- Apply selected travel policy rules (see [Travel Policy Rules](#travel-policy-rules)).
- Flag unusual or potentially anomalous entries, without ever rejecting a claim automatically.
- Give clear, actionable feedback so employees can correct problems themselves.

**Scope:** mileage within Travel & Business Expense forms only. This is a standalone proof of concept; it does not integrate with WorkSafeBC production systems and should only use synthetic, sample, or de-identified data.

## Live Demo

**Development URL:** https://mileage-validator-2zf5ebz7iq-uw.a.run.app/

- **Log in:** the site opens on a login page. Enter the shared project password, which is provided separately by the project team. Once you're signed in, the browser remembers you for 7 days. The login page asks for a password only; there is no separate username.
- **Shared access:** everyone who has the password sees the same site and the same saved data. There are no individual user accounts.
- **Privacy warning: use fictional names and addresses.** Anyone with the password can open **Review claims** and see every submitted claim, including names and route addresses. Do not enter real employee names, home addresses, or other personal information.
- **Accidentally submitted personal information:** report it to the project contact, **[contact name and email to be added by the project team]**, with the claim date and, if you have it, the claim ID shown on **Review claims**. The project team will remove the claim from the database. The app has no delete option for users, so do not try to fix it by resubmitting.
- Do not share the password in issue trackers, screenshots, or other public places.

The hosted demo is a proof of concept. It uses synthetic data and should not be used for real claims. The first visit after a quiet spell can take a few seconds.

## Recorded Demo

A recorded walkthrough of the application is available here:

**Video link:** **[to be added: recording URL]**

The demo covers the application's key features: entering a claim with a one-way or round trip, address suggestions and address checks, the Google distance calculation and odometer check, the mileage calculation under the travel policy rules, the route map, the validation messages and anomaly flags, and the **Review claims** page.

## Key Features

| Feature                                            | What it does                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Claim validation**                               | Checks for missing origin, destination, purpose, or travel date, future dates, out-of-range values, and invalid distances. Each message names the affected entry and what to correct. The form runs the same checks live as the employee types (`frontend/src/validateClaim.ts`); the backend repeats them with Zod (`backend/src/validation/`). |
| **One way / round trip**                           | A **Round trip** button beside **Add stop** adds a final stop that copies the origin and stays in sync with it. Every leg, including the return, is calculated and checked. The button is disabled, with a hint, when the route already ends at the origin or the stop limit is reached (9 route points in total).                               |
| **Address autocomplete (Google Places)**           | Address fields suggest matching places while the employee types. A suggestion must be picked, or the employee ticks **I can't find this address** and describes the location.                                                                                                                                                                    |
| **Address validation (Google Address Validation)** | Addresses entered by hand are checked and classified `ACCEPT`, `CONFIRM`, or `FIX` before the claim continues.                                                                                                                                                                                                                                   |
| **Distance calculation (Google Routes)**           | Up to three driving routes per leg, with distance and average travel time (traffic-unaware; trip date only).                                                                                                                                                                                                                                     |
| **Distance check**                                 | Compares the odometer distance with Google's distance for the whole trip. Passes within 20%; otherwise the employee sees the expected range.                                                                                                                                                                                                     |
| **Route map (Google Maps JavaScript API)**         | An interactive map of the route used for the distance check, with markers in trip order. On a round trip, the return leg is drawn in a different colour with direction arrows.                                                                                                                                                                   |
| **Rules engine**                                   | Classifies each leg by location type and calculates the reimbursable distance (see [Travel Policy Rules](#travel-policy-rules)).                                                                                                                                                                                                                 |
| **Anomaly flags**                                  | Checked when a claim is saved: duplicate and possible duplicate claims, high mileage, weekend and statutory-holiday travel, stops near an office or home, unverified travel terminals, and hand-entered addresses. Every flag includes a reason.                                                                                                 |
| **Review claims**                                  | Lists saved claims as **Approved** or **Flagged**, with filters and the reasons for each flag.                                                                                                                                                                                                                                                   |
| **Unsaved-work warning**                           | The browser asks for confirmation before the page is reloaded or closed while the form has unsaved changes.                                                                                                                                                                                                                                      |
| **Feedback**                                       | Errors, warnings, and flags are shown in plain language with the rule behind them.                                                                                                                                                                                                                                                               |

## Travel Policy Rules

Summarized from the sponsor's travel policy (sections 4.4 to 4.6) and worked examples. The table reflects the rules in `backend/src/engine/tripTypeRules.ts`.

### Mileage by Trip Type

Each leg is classified by where it starts and ends. Location types are home, assigned office, non-assigned WorkSafeBC office, non-WorkSafeBC location, and travel terminal (airport, ferry terminal, or other transit terminal).

| From                    | To                      | Reimbursable distance                                                                        |
| ----------------------- | ----------------------- | -------------------------------------------------------------------------------------------- |
| Home                    | Assigned office         | Nil (regular commute)                                                                        |
| Home                    | Non-assigned office     | Distance beyond the normal home-to-assigned-office commute (minimum 0)                       |
| Home                    | Non-WorkSafeBC location | Lesser of distance from home or from the assigned office                                     |
| Home                    | Travel terminal         | Full mileage                                                                                 |
| Assigned office         | Non-assigned office     | Full mileage                                                                                 |
| Assigned office         | Home                    | Nil (regular commute)                                                                        |
| Assigned office         | Non-WorkSafeBC location | Full mileage                                                                                 |
| Assigned office         | Travel terminal         | Full mileage                                                                                 |
| Non-assigned office     | Non-assigned office     | Full mileage                                                                                 |
| Non-assigned office     | Home                    | Distance beyond the normal commute (minimum 0)                                               |
| Non-assigned office     | Assigned office         | Full mileage                                                                                 |
| Non-assigned office     | Non-WorkSafeBC location | Full mileage                                                                                 |
| Non-assigned office     | Travel terminal         | Full mileage                                                                                 |
| Non-WorkSafeBC location | Non-WorkSafeBC location | Full mileage                                                                                 |
| Non-WorkSafeBC location | Non-assigned office     | Full mileage                                                                                 |
| Non-WorkSafeBC location | Home                    | Lesser of distance from home or from the assigned office                                     |
| Non-WorkSafeBC location | Assigned office         | Full mileage                                                                                 |
| Non-WorkSafeBC location | Travel terminal         | Full mileage                                                                                 |
| Travel terminal         | Home                    | Full mileage                                                                                 |
| Travel terminal         | Assigned office         | Full mileage                                                                                 |
| Travel terminal         | Non-assigned office     | Full mileage                                                                                 |
| Travel terminal         | Non-WorkSafeBC location | Full mileage                                                                                 |
| Travel terminal         | Travel terminal         | Nil. Ferry, flight, or other transport between terminals; only distance driven is reimbursed |

Location-type combinations not listed (for example, home to home) are flagged "Needs review" rather than calculated.

**Round trips:** the return leg is an ordinary leg in this table, so the total reimbursable distance includes it.

### Other Policy Limits

- Travellers use Google Maps to determine mileage and are reimbursed for actual mileage driven. The app uses the Google Routes API for this (see [Google Routes](#google-routes-distances)).
- Driving more than 425 km one way (850 km round trip) on the first and last day of travel requires additional approval and an airfare comparison. **Partly implemented:** the app shows a warning when the total distance driven is over 850 km. It does not check the 425 km one-way limit or the airfare comparison.
- The commute deduction applies only to daily commutes, not overnight travel. **Not implemented:** the app does not track overnight travel.
- Commute-related reimbursement is the greater of $5.00 per day or the mileage allowance. **Not implemented.**
- Mileage is paid at the Appendix A rate per business kilometre, in Canadian dollars. **Partly implemented:** each saved claim stores a reimbursement rate (default $0.70 per km, the `reimbursement_rate` column) and the reimbursement amount. The rate is not entered on the form.

## Technology Stack

| Layer                   | Technologies                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Frontend**            | React 19, TypeScript, Vite, React Hook Form                                                                                 |
| **Backend**             | Node.js, Express 5, TypeScript, Zod, `pg`, `date-holidays` (statutory holidays), `cors`, `tsx` (dev server and test runner) |
| **Database**            | PostgreSQL (via the `pg` package), for submitted claims and claim history                                                   |
| **Google APIs**         | Places API (New), Address Validation API, Routes API, Maps JavaScript API                                                   |
| **Testing and tooling** | Node's built-in test runner (via `tsx`) and Vitest on the backend, Vitest and ESLint on the frontend                        |

## Application Architecture

```text
Browser (React + Vite, :5173)                     Backend (Express, :3001)                   External
─────────────────────────────                     ────────────────────────                   ────────
Claim form, live checks, route map
Address autocomplete  ────────────────────────►  /api/places/*                ─────────────►  Places API (New)
Validate Mileage Claim ───────────────────────►  /api/addresses/validate      ─────────────►  Address Validation API
                      ───────────────────────►  /api/claims/validate (Zod)
                      ───────────────────────►  /api/validate (rules engine) ─────────────►  Routes API
                      ───────────────────────►  /api/routes                  ─────────────►  Routes API (cached)
Submit Claim          ───────────────────────►  /api/claims                  ─────────────►  PostgreSQL
Review claims        ◄──────────────────────►  /api/claims, /api/claims/:id
Route map  ◄── route lines from /api/routes
Route map  ───────────────────────────────────────────────────────────────────────────────►  Maps JavaScript API (browser key)
```

| Component                                                       | Responsibility                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/App.tsx`                                          | The claim form, round trip, and the validation and save workflow.                                                                                                                                                                                                                         |
| `frontend/src/api.ts`                                           | Request and response types, `buildClaimRequest`, and the calls to the backend.                                                                                                                                                                                                            |
| `frontend/src/validateClaim.ts`                                 | Live form checks, and which addresses are sent to Address Validation.                                                                                                                                                                                                                     |
| `frontend/src/AddressAutocomplete.tsx`                          | Suggestion dropdown backed by the Places endpoints.                                                                                                                                                                                                                                       |
| `frontend/src/AddressReview.tsx`                                | Review screen for addresses Google marks `CONFIRM`.                                                                                                                                                                                                                                       |
| `frontend/src/DistanceResults.tsx`                              | Distance check, per-leg distances, suggested routes, and the 850 km warning.                                                                                                                                                                                                              |
| `frontend/src/RouteMap.tsx`, `routeMapPlan.ts`, `mapsLoader.ts` | The route map, the data it draws, and the Maps JavaScript API loader.                                                                                                                                                                                                                     |
| `frontend/src/ReviewClaims.tsx`, `claimFilters.ts`              | The **Review claims** page and its filters.                                                                                                                                                                                                                                               |
| `frontend/src/unsavedWarning.ts`                                | The browser warning for unsaved work.                                                                                                                                                                                                                                                     |
| `backend/src/server.ts`                                         | Express routes and `.env` loading.                                                                                                                                                                                                                                                        |
| `backend/src/db.ts`                                             | PostgreSQL connection, schema setup, and claim queries.                                                                                                                                                                                                                                   |
| `backend/src/sitePassword.ts`                                   | Optional shared-password login for the hosted demo.                                                                                                                                                                                                                                       |
| `backend/src/validation/`                                       | Zod schemas and claim validation rules.                                                                                                                                                                                                                                                   |
| `backend/src/engine/`                                           | Rules engine (`ruleEngine.ts`, `tripTypeRules.ts`), trip routes (`tripRoutes.ts`), Google clients (`googleRoutes.ts`, `googleAddressValidation.ts`, `googlePlaces.ts`, `officeGeocode.ts`), the odometer check (`distanceCheck.ts`), and anomaly, nearby-stop, and manual-address checks. |

Each Google service has its own API key. Backend keys stay on the server; only the Maps JavaScript key is exposed to the browser.

## Project Structure

```text
work-safebc-mileage-validator/
├── backend/
│   ├── database/
│   │   └── schema.sql          PostgreSQL tables and the WorkSafeBC office list
│   ├── src/
│   │   ├── server.ts           Express app and API endpoints
│   │   ├── db.ts              PostgreSQL connection, schema setup, claim queries
│   │   ├── sitePassword.ts     Optional shared-password login (hosted demo)
│   │   ├── validation/         Zod schemas, claim validation, office list
│   │   └── engine/             Rules engine, Google API clients, anomaly checks
│   ├── tests/                  Backend tests
│   ├── .env.example            Backend configuration template
│   └── package.json
├── frontend/
│   ├── src/                    React app, route map, review screens, and frontend tests
│   ├── public/                 Static assets (favicon)
│   ├── .env.example            Frontend configuration template
│   └── package.json
├── Dockerfile                  Image for the hosted demo (Cloud Run)
├── deploy.ps1                  Deploy script for the hosted demo
├── .dockerignore, .gcloudignore
└── README.md
```

There is no root `package.json`. Run npm commands inside `backend/` or `frontend/`.

## Prerequisites and Installation

- [Node.js](https://nodejs.org) 22 LTS (the version the Docker image uses). Check with `node -v`.
- Git
- PostgreSQL, either through [Docker Desktop](https://www.docker.com/products/docker-desktop/) (easiest) or a normal [PostgreSQL install](https://www.postgresql.org/download/). See [Database Setup](#database-setup).
- Google Cloud API keys for the features you want (see [Environment Configuration](#environment-configuration)). Without them the app still runs, in mock modes with the limits described there.

```bash
git clone <repo-url>
cd work-safebc-mileage-validator

cd backend && npm install && cd ..
cd frontend && npm install && cd ..
```

Run `npm install` again in a folder whenever its `package.json` changes.

## Environment Configuration

Copy each `.env.example` to `.env` in the same folder and fill in your own keys. `.env` files are ignored by git. **Never commit keys or other secrets.**

macOS or Linux:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Windows (PowerShell):

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

### Backend (`backend/.env`)

Each Google API has its own key, restricted in Google Cloud to that API only. No key falls back to another's. Set a daily quota cap on each API to prevent unexpected charges.

| Variable                            | Purpose                                                                                                                                             | Restrict the key to    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `GOOGLE_MAPS_API_KEY`               | Distance calculation (`googleRoutes.ts`)                                                                                                            | Routes API             |
| `GOOGLE_ADDRESS_VALIDATION_API_KEY` | Address checks (`googleAddressValidation.ts`)                                                                                                       | Address Validation API |
| `GOOGLE_PLACES_API_KEY`             | Address suggestions (`googlePlaces.ts`) and office coordinates (`officeGeocode.ts`)                                                                 | Places API (New)       |
| `ROUTES_MODE`                       | `google` or `mock`. Blank uses Google when the key is set, otherwise mock                                                                           | n/a                    |
| `ADDRESS_VALIDATION_MODE`           | `mock` skips address checks for local work. Blank otherwise                                                                                         | n/a                    |
| `PLACES_MODE`                       | `mock` returns a few sample suggestions. Blank otherwise                                                                                            | n/a                    |
| `PORT`                              | Backend port (default `3001`)                                                                                                                       | n/a                    |
| `DATABASE_URL`                      | PostgreSQL connection, for example `postgresql://worksafebc_app:<password>@localhost:5432/worksafebc`. See [Database Setup](#database-setup)        | n/a                    |
| `NODE_ENV`                          | Set to `production` in the Docker image. Disables the two mock modes above                                                                          | n/a                    |
| `SITE_PASSWORD`                     | Hosted demo only. One shared password for the whole site, asked for on a login page and remembered for 7 days. Blank means no password              | n/a                    |
| `GOOGLE_MAPS_BROWSER_KEY`           | Hosted demo only. The browser Maps key, handed to the page by `GET /api/config`. Locally, use `VITE_GOOGLE_MAPS_API_KEY` in `frontend/.env` instead | Maps JavaScript API    |

Behaviour without keys:

- **Routes:** mock mode returns fixed distances of 19, 20, and 21 km, with no route line, so the map is hidden.
- **Address validation:** a missing key stops the claim at the address review step, with the reason shown. The backend console logs `Address Validation: GOOGLE_ADDRESS_VALIDATION_API_KEY isn't set`. Use `ADDRESS_VALIDATION_MODE=mock` for local work.
- **Places:** no suggestions appear (the reason is logged in the backend console), so employees can only use **I can't find this address**. Use `PLACES_MODE=mock` for sample suggestions.
- `ADDRESS_VALIDATION_MODE=mock` and `PLACES_MODE=mock` are ignored when `NODE_ENV=production`, so unverified addresses can't pass in a real deployment.

### Frontend (`frontend/.env`)

| Variable                   | Purpose                                                                                                                                                                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VITE_GOOGLE_MAPS_API_KEY` | Browser key for the route map. Enable **Maps JavaScript API**, restrict the key by HTTP referrer (for example `http://localhost:5173/*` and the production origin) and to Maps JavaScript API only. Don't reuse the backend keys. Without it, the map is replaced by a short note and everything else works. |
| `VITE_API_URL`             | Optional. Backend address. Defaults to `http://localhost:3001` in development, and to the page's own address in a production build (the backend serves the page)                                                                                                                                             |

### Security Notes

- Vite exposes every `VITE_` variable to the browser, so only the referrer-restricted Maps key belongs in the frontend.
- Backend keys are read only by the server and are never sent to the browser.
- Only the `.env.example` templates are tracked by git. To confirm that no `.env` file is staged or committed, run `git ls-files '*.env'`; it should list only the two `.env.example` files.
- Restart the backend after editing `backend/.env`, and restart the Vite dev server after editing `frontend/.env`.

## Database Setup

Submitted claims are stored in PostgreSQL. The database is needed to save claims, for the **Review claims** page, and for the duplicate and high-mileage checks, which compare a claim with the employee's earlier claims. `backend/database/schema.sql` creates the tables (`offices`, `claims`, `claim_stops`) and adds the WorkSafeBC office list.

The steps below create a database named `worksafebc` and a user named `worksafebc_app`. Pick your own password and use it everywhere `<password>` appears. These are local development settings; use only synthetic or sample data.

### Option A: Docker (recommended)

1. Install and open [Docker Desktop](https://www.docker.com/products/docker-desktop/). Wait until it shows that Docker is running.
2. From the project folder, create and start the database. It runs `schema.sql` automatically the first time it starts.

   **Windows (PowerShell)**

   ```powershell
   docker run -d --name worksafebc-db -p 5432:5432 `
     -e POSTGRES_USER=worksafebc_app -e POSTGRES_PASSWORD=<password> -e POSTGRES_DB=worksafebc `
     -v "${PWD}\backend\database\schema.sql:/docker-entrypoint-initdb.d/schema.sql" `
     postgres:17
   ```

   **macOS or Linux**

   ```bash
   docker run -d --name worksafebc-db -p 5432:5432 \
     -e POSTGRES_USER=worksafebc_app -e POSTGRES_PASSWORD=<password> -e POSTGRES_DB=worksafebc \
     -v "$(pwd)/backend/database/schema.sql:/docker-entrypoint-initdb.d/schema.sql" \
     postgres:17
   ```

   In Git Bash on Windows, put `MSYS_NO_PATHCONV=1 ` in front of the macOS/Linux command, or use PowerShell.

3. Add the connection to `backend/.env`:

   ```
   DATABASE_URL=postgresql://worksafebc_app:<password>@localhost:5432/worksafebc
   ```

Day to day:

| Command                      | What it does                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `docker start worksafebc-db` | Starts the database (for example after restarting your computer). Saved claims are kept.           |
| `docker stop worksafebc-db`  | Stops it. Saved claims are kept.                                                                   |
| `docker rm -f worksafebc-db` | Deletes the database **and every saved claim**. Run the `docker run` command again to start fresh. |

### Option B: PostgreSQL installed on your computer

1. Install PostgreSQL from [postgresql.org/download](https://www.postgresql.org/download/). Keep the default port, `5432`, and note the password you choose for the `postgres` superuser.
2. Open **SQL Shell (psql)** (Windows) or a terminal running `psql -U postgres` (macOS/Linux), log in as `postgres`, and run:

   ```sql
   CREATE USER worksafebc_app WITH PASSWORD '<password>';
   CREATE DATABASE worksafebc OWNER worksafebc_app;
   ```

3. From the project folder, create the tables:

   ```bash
   psql -U worksafebc_app -d worksafebc -h localhost -f backend/database/schema.sql
   ```

   On Windows, `psql` is usually not on the PATH. Use its full path, with your version number in place of `17`:

   ```powershell
   & "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U worksafebc_app -d worksafebc -h localhost -f backend\database\schema.sql
   ```

4. Add the same `DATABASE_URL` line to `backend/.env` as in Option A.

### Check that it works

1. Restart the backend (`npm run dev` in `backend`). It reads `DATABASE_URL` only at startup.
2. Open `http://localhost:3001/api/claims` in a browser. A working database returns `{"count":0,"claims":[]}` (or your saved claims).
3. Submit a claim in the app, then open the **Review claims** tab. The claim should be listed.

### After `schema.sql` changes

The backend runs `schema.sql` every time it starts. It creates missing tables and adds missing offices, but it does not change existing tables. A **new table** therefore appears on its own after a restart, but a **changed table** (a new, renamed, or removed column) is not updated. The simplest fix deletes your saved claims and starts again:

- **Docker:** `docker rm -f worksafebc-db`, then the `docker run` command from Option A.
- **Installed PostgreSQL:** connect with `psql -U worksafebc_app -d worksafebc -h localhost`, run `DROP TABLE claim_stops, claims, offices;`, then run `schema.sql` again as in Option B, step 3.

To keep your saved claims, apply the change by hand instead (for example `ALTER TABLE claim_stops ADD COLUMN ...`).

### Troubleshooting

| Symptom                                                                           | Likely cause and fix                                                                                                                                               |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "The server returned an error (500)" when saving, or Review claims shows an error | The backend can't reach the database. Check it is running (`docker ps`, or the PostgreSQL service on Windows) and look in the backend console for the exact error. |
| Backend console: `DATABASE_URL is not configured.`                                | The line is missing from `backend/.env`, or the backend wasn't restarted after adding it.                                                                          |
| `ECONNREFUSED`                                                                    | Nothing is listening on port 5432: the database isn't running, or it uses a different port.                                                                        |
| `password authentication failed for user "worksafebc_app"`                        | The password in `DATABASE_URL` doesn't match the one used to create the user.                                                                                      |
| Backend console: `Database schema not applied`                                    | The backend couldn't run `schema.sql` at startup. The message after it gives the reason. You can also run `schema.sql` by hand (Option B, step 3).                 |
| `relation "claims" does not exist`                                                | The tables were never created. Check for `Database schema not applied` in the backend console, or run `schema.sql` by hand.                                        |
| `column ... does not exist`                                                       | Your database is older than `schema.sql`. See [After `schema.sql` changes](#after-schemasql-changes).                                                              |
| `port is already allocated` when running `docker run`                             | Another PostgreSQL is already using port 5432. Stop it, or change `-p 5432:5432` to `-p 5433:5432` and use `localhost:5433` in `DATABASE_URL`.                     |

## Running the Application

Start the database first (see [Database Setup](#database-setup); with Docker, `docker start worksafebc-db`). Then use two terminals.

```bash
# Terminal 1: backend
cd backend
npm run dev        # http://localhost:3001
```

```bash
# Terminal 2: frontend
cd frontend
npm run dev        # http://localhost:5173
```

The backend console shows whether routes and places are using `google` or `mock`. Press `Ctrl+C` to stop either server.

| Command           | Folder            | What it does                                                   |
| ----------------- | ----------------- | -------------------------------------------------------------- |
| `npm run dev`     | backend, frontend | Starts the dev server with live reload                         |
| `npm run build`   | backend           | Type-checks and compiles to `dist/`                            |
| `npm run build`   | frontend          | Type-checks and builds the production bundle to `dist/`        |
| `npm start`       | backend           | Runs the compiled backend from `dist/` (after `npm run build`) |
| `npm run preview` | frontend          | Serves the production build locally                            |

**Troubleshooting**

- `npm: command not found`: install Node.js and reopen your terminal.
- `Could not find package.json`: you are in the wrong folder. Run npm commands in `backend/` or `frontend/`.
- The page looks unstyled: the WorkSafeBC stylesheet and the Font Awesome icons load from the internet, so check your connection.
- Port already in use: Vite offers the next free port. Use the address it prints.
- Google rejected the Maps key: check the key, its referrer restriction, and that Maps JavaScript API is enabled. The map shows the same message.

## Deploying to Cloud Run

The hosted demo runs on **Google Cloud Run**, with the database on **Neon** (free PostgreSQL). It's one container: the backend serves both the API and the built React app at one address, behind a shared password. With no visitors it scales to zero, so it costs close to nothing while idle. The first visit after a quiet spell takes a few seconds to wake up.

| File                             | What it does                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| `Dockerfile`                     | Builds the frontend and backend into one image (Node 22)                            |
| `.dockerignore`, `.gcloudignore` | Keep `.env` files, `node_modules`, and build output out of the upload and the image |
| `deploy.ps1`                     | Builds and deploys from your copy of the `dev` branch                               |

Settings and keys live in Google **Secret Manager**, never in files. The backend creates the database tables on its first start (see [After `schema.sql` changes](#after-schemasql-changes)).

### One-time setup

Do this once per project. Everyone else on the team only needs step 2 (gcloud access) to deploy.

**1. Neon database**

1. Sign up at neon.com (no credit card needed for the free plan) and create a project. Choose the **AWS US West 2 (Oregon)** region. Cloud Run's `us-west1` is also in Oregon, despite the different number. Neon bills you directly, and only if you upgrade; there is no AWS account or bill.
2. Click **Connect**, choose the **pooled** connection, and copy the connection string. It looks like `postgresql://<user>:<password>@<host>-pooler.<region>.aws.neon.tech/<db>?sslmode=require&channel_binding=require`.
3. Remove `&channel_binding=require` from the end and keep `?sslmode=require`. This is the `DATABASE_URL` secret in step 5.

**2. Google Cloud project and gcloud**

1. In the Google Cloud console, create a project (for example `mileage-validator-demo`) and link it to the billing account with the credits.
2. Install the Google Cloud CLI for Windows from cloud.google.com/sdk, then open a new PowerShell window:

   ```powershell
   gcloud auth login
   gcloud config set project <project-id>
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
   ```

3. **Billing → Budgets & alerts:** create a budget (for example $25) with email alerts.

**3. Google API keys for the demo**

Create new keys for the demo; don't reuse your development keys. In **APIs & Services → Library**, enable Routes API, Address Validation API, Places API (New), and Maps JavaScript API. Then in **APIs & Services → Credentials**, create four API keys and restrict each to one API:

| Secret name                         | Restrict to API        | Application restriction                                                          |
| ----------------------------------- | ---------------------- | -------------------------------------------------------------------------------- |
| `GOOGLE_MAPS_API_KEY`               | Routes API             | None (server key)                                                                |
| `GOOGLE_ADDRESS_VALIDATION_API_KEY` | Address Validation API | None (server key)                                                                |
| `GOOGLE_PLACES_API_KEY`             | Places API (New)       | None (server key)                                                                |
| `GOOGLE_MAPS_BROWSER_KEY`           | Maps JavaScript API    | Websites: added after the first deploy (step 3 of [First deploy](#first-deploy)) |

In **APIs & Services → Enabled APIs → (each API) → Quotas**, set a daily request cap so a mistake can't run up a bill.

**4. Pick a site password**

Choose a password to give the sponsors. It's the `SITE_PASSWORD` secret.

**5. Secrets**

In **Security → Secret Manager**, create one secret per row below, with the value pasted exactly (no spaces or line breaks before or after it):

| Secret name                         | Value                                  |
| ----------------------------------- | -------------------------------------- |
| `DATABASE_URL`                      | The Neon connection string from step 1 |
| `SITE_PASSWORD`                     | The password from step 4               |
| `GOOGLE_MAPS_API_KEY`               | Routes key                             |
| `GOOGLE_ADDRESS_VALIDATION_API_KEY` | Address Validation key                 |
| `GOOGLE_PLACES_API_KEY`             | Places key                             |
| `GOOGLE_MAPS_BROWSER_KEY`           | Maps JavaScript API key                |

`deploy.ps1` attaches these six secrets by name, so the names must match exactly.

**6. Let Cloud Run read the secrets and build**

Cloud Run runs as the project's default compute service account. Give it access (PowerShell):

```powershell
$project = gcloud config get-value project
$number = gcloud projects describe $project --format "value(projectNumber)"
$sa = "serviceAccount:$number-compute@developer.gserviceaccount.com"
gcloud projects add-iam-policy-binding $project --member $sa --role roles/secretmanager.secretAccessor
gcloud projects add-iam-policy-binding $project --member $sa --role roles/run.builder
```

### First deploy

1. From the project folder, on an up-to-date `dev` with nothing uncommitted:

   ```powershell
   .\deploy.ps1
   ```

   The first run asks to create an Artifact Registry repository (answered yes automatically) and takes 5 to 10 minutes. It ends by printing the site address, `https://mileage-validator-<...>.us-west1.run.app`.

2. Open the address. Enter the site password on the login page.
3. Lock the browser key to the site. In **Credentials**, edit `GOOGLE_MAPS_BROWSER_KEY`, choose **Websites**, and add `https://mileage-validator-<...>.us-west1.run.app/*` (your address). Keep `http://localhost:5173/*` only if you also use this key locally.
4. Submit a test claim, then check it on **Review claims**, with its map.
5. Send the sponsors the address and the password.

### Updating the demo

```powershell
git checkout dev
git pull
.\deploy.ps1
```

- The script deploys the files on your computer, so it stops if you're not on `dev`, have uncommitted changes, or are behind GitHub. `-Force` skips those checks; `-Branch main` deploys from another branch. `-Service` and `-Region` change the Cloud Run service name and region (defaults `mileage-validator` and `us-west1`).
- Each deploy builds a new version (a "revision"). Traffic switches over once it starts, with no downtime, and saved claims stay in Neon.
- **Changed tables:** saved claims can't be thrown away once sponsors use the site, so a changed column needs an `ALTER TABLE` run on Neon (Neon console → **SQL Editor**) before deploying the code that needs it. New tables are created automatically.
- **Changed secret:** add a new version of the secret in Secret Manager, then run `.\deploy.ps1` again so new instances pick it up.

### Rolling back, logs, and costs

- **Roll back:** Cloud Run console → `mileage-validator` → **Revisions** → **Manage traffic**, and send 100% to an earlier revision. It takes seconds. Each revision is labelled with its git commit. Rolling back doesn't undo database changes.
- **Logs:** Cloud Run console → `mileage-validator` → **Logs** shows the backend console, including `Database schema not applied` and Google API errors.
- **Costs:** Cloud Run with `--min-instances 0` and `--max-instances 2` costs close to nothing for a demo, and Neon's free plan doesn't charge. The Google API calls are the real cost, kept in check by the site password, the quota caps, and the budget alert.

### Deploy troubleshooting

| Symptom                                                                                    | Likely cause and fix                                                                                                       |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `.\deploy.ps1 cannot be loaded because running scripts is disabled`                        | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or `powershell -ExecutionPolicy Bypass -File .\deploy.ps1` |
| `Permission denied on secret` or `Secret ... not found`                                    | A secret name is misspelled, or step 6 was skipped. Names must match the table in step 5 exactly                           |
| Build fails with a permissions error mentioning Cloud Build or storage                     | The `roles/run.builder` grant in step 6 is missing                                                                         |
| Site loads but saving fails; logs show `Database schema not applied` or a connection error | `DATABASE_URL` is wrong. Copy the pooled string again, keep `?sslmode=require`, remove `&channel_binding=require`          |
| "Google rejected the Maps key" on the map                                                  | The site address isn't in the browser key's website list (with `/*` at the end), or Maps JavaScript API isn't enabled      |
| Addresses show a reason such as "key not set" on the review screen                         | One of the server key secrets is missing or empty. Check the Cloud Run logs for `isn't set`                                |

## Google API Integrations

The app uses four Google APIs. Each has one job, its own API key, and its own on/off behaviour, so a missing key degrades one feature instead of breaking the whole app. They run in a fixed order as the employee fills in and validates a claim:

```text
Employee types an address     Employee clicks Validate          Claim is validated         Results are shown
────────────────────────      ────────────────────────          ──────────────────         ─────────────────
Places API (optional)    ──►  Address Validation API       ──►  Routes API            ──►  Maps JavaScript API
suggests real addresses       checks and standardizes           calculates distances       draws the Routes
                              hand-entered addresses            and route lines            results on a map
```

| API                        | Purpose                                                                            | Required?                                                   | Where it runs                                   | Key                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------- |
| **Places API (New)**       | Address autocomplete while typing; office coordinates                              | **Optional.** Without it, employees enter addresses by hand | Backend (`googlePlaces.ts`, `officeGeocode.ts`) | `GOOGLE_PLACES_API_KEY`                                             |
| **Address Validation API** | Verifies and standardizes hand-entered addresses before any distance is calculated | Needed for reliable route calculations                      | Backend (`googleAddressValidation.ts`)          | `GOOGLE_ADDRESS_VALIDATION_API_KEY`                                 |
| **Routes API**             | Calculates driving distances and route lines between addresses                     | Needed for the distance check                               | Backend (`googleRoutes.ts`)                     | `GOOGLE_MAPS_API_KEY`                                               |
| **Maps JavaScript API**    | Displays the calculated routes on an interactive map                               | Optional. Display only                                      | Browser (`mapsLoader.ts`, `RouteMap.tsx`)       | `VITE_GOOGLE_MAPS_API_KEY` (hosted demo: `GOOGLE_MAPS_BROWSER_KEY`) |

Backend keys never reach the browser. Only the Maps JavaScript key is exposed to the page, so restrict it by HTTP referrer (see [Environment Configuration](#environment-configuration)).

### Google Places API: optional address autocomplete

**Purpose:** make address entry quicker and less error-prone. As the employee types in the home, non-WorkSafeBC location, or travel terminal fields, the app suggests matching places (Canada only, favouring B.C.).

- **Optional by design.** If Places is switched off, has no key, or Google can't be reached, no suggestions appear and the claim form still works: the employee ticks **I can't find this address**, types the address, and describes the location for Accounting. Nothing else in the app depends on Places.
- **Picked suggestions are already real.** An address chosen from the dropdown is a Google place with a place ID and coordinates, so it skips Address Validation.
- **Hand-entered addresses are not trusted yet.** Anything typed without picking a suggestion continues to Address Validation, which is why that step matters even when Places is available.

Details: [Google Places (Address Suggestions)](#google-places-address-suggestions).

### Google Address Validation API: reliable addresses before routing

**Purpose:** make sure every address that reaches route calculation can actually be found, and is written in one standard form. Routes can only measure what it can locate, so an ambiguous or incomplete address would otherwise produce a wrong distance or none at all.

When the employee clicks **Validate Mileage Claim**, each hand-entered home address and each hand-entered non-WorkSafeBC location is checked and given a verdict:

| Verdict   | What happens                                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ACCEPT`  | The address is good. The claim continues with it as typed.                                                                                                                     |
| `CONFIRM` | Google corrected or couldn't fully confirm part of it. The employee sees Google's standardized address and chooses **Use suggested address** or **Keep what I entered**.       |
| `FIX`     | Parts of the address are missing or wrong (for example, no street number). The claim is **not** stopped: the address is used as typed and the claim is flagged for Accounting. |

- **Corrections are suggested, never silent.** The employee always decides whether to use Google's standardized version.
- **Skipped when unnecessary:** addresses picked from Places suggestions, WorkSafeBC offices (a fixed list), and travel terminals aren't checked. Approved addresses are remembered for the rest of the session, so they aren't checked again on the next click.
- **Addresses Google doesn't know** (worksites, rural properties, new subdivisions) are the usual case for `FIX`. They are flagged for Accounting with the employee's note instead of blocking the claim.
- **If the check can't run** (no key, or Google unreachable), the claim stops at the address review step with the reason, and the employee can retry. `ADDRESS_VALIDATION_MODE=mock` skips the check for local work only and is ignored in production, so unverified addresses can't pass in a real deployment.

Details: [Google Address Validation](#google-address-validation).

### Google Routes API: distances for mileage validation

**Purpose:** calculate the driving distance for each leg of the trip, which the app needs for two things: the reimbursable distance under the [policy rules](#travel-policy-rules), and the **distance check** that compares the employee's odometer reading with what Google calculates.

- Each leg between the validated addresses is requested separately and returns up to three driving routes, with distance, average travel time, and an encoded route line.
- A leg's distance is the average of its routes. The distances the rules compare against (home to assigned office, and assigned office to the stop) are averaged the same way.
- Ferry distance is excluded from distance driven: a route's ferry crossing is subtracted, and the leg report notes it. The app does not flag ferry crossings.
- Distances are traffic-unaware, because only the trip date (not a departure time) is collected. Identical requests are cached in memory, so one pair of addresses costs one Google call.
- If a leg has no route, that leg shows "Could not get a distance for this leg. Needs review." and the distance check is skipped. Without a key, mock mode returns fixed distances and no route lines.

Details: [Google Routes (Distances)](#google-routes-distances).

### Google Maps JavaScript API: route map

**Purpose:** show the employee the route their claim was checked against, so a wrong stop or an unexpected detour is easy to spot.

- The map draws each leg's route line and labelled markers (A, 1, 2 … B) in trip order, fitted to the view.
- It **reuses the route lines returned by the Routes API**. No extra route is requested, so the map always shows the same routes used in the check.
- On a round trip, the return leg is drawn in its own colour with direction arrows, and the final marker is omitted (it would sit on top of A).
- It is display only. If the key is missing or rejected, in mock mode, or if any leg has no route line, the map is replaced by a short note and everything else keeps working.

Details: [Route Map (Google Maps JavaScript API)](#route-map-google-maps-javascript-api).

### How the APIs work together

1. **Places** helps the employee enter real addresses. It is a convenience, not a requirement.
2. **Address Validation** is the quality gate. Whether an address was suggested, typed, or corrected, it ends up in a form Google can locate, so the next step gets dependable input.
3. **Routes** turns those validated addresses into distances and route lines. The rules engine and the distance check both use these results.
4. **Maps JavaScript API** draws the same Routes results, so what the employee sees on the map is what was checked.

Because each API has its own key, restrict each key in Google Cloud to its single API, and set a daily quota cap on each to avoid unexpected charges. With no keys at all, the app still runs in mock mode, with the limits listed in [Environment Configuration](#environment-configuration).

## API Integration and Workflow

### Validate Claim Workflow

When the employee clicks **Validate Mileage Claim**:

1. **Form checks.** The form's own checks must pass first.
2. **Address checks.** Each hand-entered home address and non-WorkSafeBC location is sent to `/api/addresses/validate`.
   - `CONFIRM` results go to a review screen, where the employee picks the suggested address or keeps theirs.
   - `FIX` results don't stop the claim; the address is used as typed and flagged for Accounting when the claim is saved.
   - Picked suggestions, WorkSafeBC offices, and travel terminals are not sent.
   - Approved addresses are remembered for the session, so they aren't checked again on the next click.
3. **Claim validation.** `/api/claims/validate` runs the Zod checks. Errors stop the process.
4. **Rules and routes.** `/api/validate` (rules engine) and `/api/routes` (route details) run with the same request body.
5. **Results.** The distance check, per-leg reimbursable distances, and the route map are shown. The map appears only when all of the above succeed and every leg has a route line.
6. **Submit Claim.** `POST /api/claims` checks the claim against earlier saved claims, computes the anomaly flags, and saves it as **Approved** (no flags, distance check passed) or **Flagged** (any flag, or a distance check that didn't pass). Flags are computed only at this point, for Accounting.

If the claim changes after validation, the results are marked out of date and the map is hidden until the employee validates again.

### Request Body

`/api/validate` and `/api/routes` take the same body, built by `buildClaimRequest` in `frontend/src/api.ts`. The trip `date` is included for the claim; departure times are not collected. Distances don't need a time of day, so Routes requests stay traffic-unaware.

```json
{
  "route": [
    { "type": "home", "address": "8008 Jadetree Ct, Vancouver, BC" },
    {
      "type": "non-worksafebc",
      "address": "10362 King George Blvd, Surrey, BC"
    },
    { "type": "non-assigned-office", "address": "6450 Roberts St, Burnaby, BC" }
  ],
  "homeAddress": "8008 Jadetree Ct, Vancouver, BC",
  "assignedOfficeAddress": "5500 152 St, Surrey, BC",
  "odometer": "32",
  "date": "2026-10-13"
}
```

The frontend sends both the raw form values (`location`, `assignedOffice`) for claim validation and the resolved addresses (`address`, `assignedOfficeAddress`) for the rules engine and Routes; each endpoint ignores fields it doesn't use. Route point types are `home`, `assigned-office`, `non-assigned-office`, `non-worksafebc`, and `terminal`. How an address was entered travels with the claim: `homeAddressPlaceId`, `homeAddressManualEntry`, and `homeAddressManualNote` for the home address, and `placeId`, `manualEntry`, and `manualNote` on each route point.

### Endpoints

| Endpoint                                 | Purpose                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                        | Health check (`{ "status": "ok" }`). Never asks for the site password                                   |
| `GET /api/config`                        | Settings the page needs at runtime: `{ "mapsKey" }` (the browser Maps key, or `null`)                   |
| `GET /api/claims`, `GET /api/claims/:id` | Saved claims for the **Review claims** page. The list is `{ "count", "claims" }`                        |
| `POST /api/claims`                       | Runs the checks again, computes the anomaly flags, and saves the claim as Approved or Flagged           |
| `POST /api/places/autocomplete`          | Address suggestions                                                                                     |
| `POST /api/places/select`                | Ends a Places billing session when a suggestion is picked, and returns the place's coordinates and type |
| `POST /api/addresses/validate`           | Google address check: `ACCEPT`, `CONFIRM`, or `FIX`                                                     |
| `POST /api/claims/validate`              | Checks the form's fields for missing or invalid information                                             |
| `POST /api/validate`                     | Rules engine with Google distances (mileage report only; no flags)                                      |
| `POST /api/routes`                       | Route options for each leg, and combined trip routes                                                    |

Any other `/api/*` path returns a 404 JSON response.

### Google Places (Address Suggestions)

- Every address field (home, non-WorkSafeBC locations, travel terminals) suggests places as the employee types. Suggestions start after 3 characters and a 300 ms pause, and older requests are cancelled.
- Results are limited to Canada and favour B.C. Travel terminal fields suggest only airports, ferry terminals, and train, bus, and transit stations.
- Only exact addresses and places can be picked. Suggestions that are only a street or area are labelled "(not an exact address)", and picking one asks the employee to check the number or enter the address by hand.
- A picked suggestion shows **Matched to a Google address.** Editing the text clears the match. The form and `/api/claims/validate` both reject a typed address that is neither picked nor entered by hand.
- Each address field uses a session token. Picking a suggestion makes the cheapest Place Details request (place ID only) to end the session, so the typing requests are billed as one session.
- The dropdown works with mouse and keyboard and shows "Powered by Google", which Google requires.
- `POST /api/places/autocomplete` takes `{ "input", "kind": "address" | "terminal", "sessionToken" }` (`input` 3 to 278 characters; `kind` defaults to `address`) and returns up to 5 suggestions as `{ source, suggestions: [{ placeId, text, mainText, secondaryText, precise }], error }`. Failures return no suggestions and a plain-language `error`, never a server error. `POST /api/places/select` takes `{ "placeId", "sessionToken" }` and returns `{ ok, lat, lng, types, verifiedTerminal }`; `ok` is false when the details can't be fetched.

**Addresses Google can't find** (worksites, rural properties, new subdivisions): the employee ticks **I can't find this address**, types the address, and describes where it is. These are still sent through Address Validation, but a `FIX` result doesn't stop the claim. When the claim is saved, the `manual_address` flag is added with the employee's note (`manualAddressFlags.ts`), and if Routes can't find the address either, that leg shows "Could not get a distance for this leg. Needs review."

### Google Address Validation

`POST /api/addresses/validate` takes `{ "addresses": ["..."], "regionCode": "CA" }`: up to 10 addresses, with `regionCode` optional and defaulting to `CA`. Each result has a `verdict`, `standardizedAddress`, `reasons`, and an `error`, in the same order as the request. The home address is checked when it was entered by hand, because the commute rules use it.

| Verdict             | Meaning                                                      | What the employee sees                                                                         |
| ------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `ACCEPT`            | Nothing needs review                                         | Nothing; the claim continues with the address as typed                                         |
| `CONFIRM`           | Google corrected something or couldn't confirm every part    | The suggested address, with **Use suggested address** and **Keep what I entered**              |
| `FIX`               | Parts are missing or wrong                                   | Nothing blocks the claim; the address is flagged for Accounting when saved                     |
| `null` with `error` | Key not set, Google unreachable, or Google returned an error | The reason on the review screen; fix the cause, then click **Validate Mileage Claim** to retry |
| `null`, no `error`  | Mock mode                                                    | A note that addresses weren't verified; the claim continues                                    |

The verdict comes from Google's `possibleNextAction`, except that an `ACCEPT` becomes `CONFIRM` when Google added, replaced, or respelled parts of the address, or couldn't confirm them. That field is in Preview, so when it's absent the verdict follows Google's published logic for the other response fields: only an address validated to `PREMISE` or `SUB_PREMISE` can be `ACCEPT`, and anything less specific, such as `BLOCK`, is `CONFIRM`.

### Google Routes (Distances)

- Each leg is requested separately, because Google doesn't return alternative routes when stops are included. The legs are then combined into up to three full-trip routes, fastest first, in the order the stops were entered.
- Each leg returns up to three routes with distance, travel time with and without traffic, a summary, and an encoded route line. Ferry distance is reported separately and not counted as distance driven.
- **Trip date only:** departure times are not collected. Routes requests use `TRAFFIC_UNAWARE`, so travel times are average/static. Distances (what the mileage check uses) are unaffected. The travel date is still kept on the claim and shown in the results note.
- Results are cached in memory for identical requests, so the same pair of addresses in one claim costs one Google call.
- **Distance check:** the odometer distance is compared with the sum over all legs of each leg's average route distance. The claim passes when it is within 20% of that total (`TOLERANCE_PERCENT` in `distanceCheck.ts`). If any leg has no route, the check is skipped and the result says so.
- `POST /api/routes` returns, per leg, the route options, which is shortest and fastest, any error, and a short note that times are traffic-unaware. For the trip, it returns the combined routes and the shortest and longest totals. `homeAddress`, `assignedOfficeAddress`, and `odometer` are ignored there.
- The rules engine (`runClaim.ts`) gets distances from `routeStub.ts` (`getRoutes()`/`getRouteKms()`). Lines changed for the Routes integration are marked `[google-routes]` in `server.ts`, `runClaim.ts`, and `routeStub.ts`.

### Route Map (Google Maps JavaScript API)

After a successful validation, an interactive map shows the route the claim was checked against: each leg's route line, with markers A, 1, 2 … B in trip order, fitted to the view and zoomable. On a round trip, the return leg has its own colour and arrows, and the final marker is omitted. It reuses the route lines from `/api/routes`, so no extra route is requested and the map can't differ from the check. The map is hidden in mock mode or if any leg failed, and a short message appears instead if the key is missing or Google rejects it. The Maps JavaScript API script is loaded by `frontend/src/mapsLoader.ts`; the drawing rules are in `frontend/src/routeMapPlan.ts`.

### Round Trip

- The **Round trip** button sits beside **Add stop**. It adds a final stop that copies the origin, and keeps that stop in sync with the origin as the origin changes. **Remove round trip** removes it again.
- Adding a stop while a round trip is on inserts it before the return stop.
- The return leg is calculated like any other leg, and the total distance driven is the sum of all legs.
- Saved claims don't store the trip type. The **Review claims** page and the map infer a round trip when the first and last stops are the same address.

## Testing

**Backend** (from `backend/`)

```bash
npm test          # runs the node:test suites, then the Vitest claim validation suite
npm run build     # type-check and compile to dist/
```

**Frontend** (from `frontend/`)

```bash
npm test          # Vitest
npm run lint      # ESLint
npm run build     # type-check and production build
```

Tests mock Google responses, so no API keys are needed.

| Area                   | Coverage                                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Rules engine           | Trip-type rules, sponsor worked examples, and rule coverage (`ruleEngine`, `examples`, `ruleCoverage`)                                   |
| Round trip             | Round-trip claims and their totals (`roundTrip`), and the frontend round-trip builder and map plan (`buildClaimRequest`, `routeMapPlan`) |
| Routes                 | Google client, caching, errors, mock mode, trip-date notes, and multi-leg combining (`googleRoutes`, `tripRoutes`, `departureTime`)      |
| Distance and anomalies | Odometer range check and anomaly flags (`distanceCheck`, `anomalyChecks`, `manualAddressFlags`)                                          |
| Employee report        | Mileage report returned to the employee (`employeeReport`)                                                                               |
| Site password          | Login page, session cookie, and what's blocked when not signed in (`sitePassword`)                                                       |
| Addresses              | Address Validation verdicts and Places suggestions (`addressValidation`, `googlePlaces`)                                                 |
| Office coordinates     | Office lookups for nearby checks (`officeGeocode`)                                                                                       |
| Claim validation       | Zod schema and claim rules (`validateClaim`)                                                                                             |
| Review claims          | Claim-list filters (`claimFilters`)                                                                                                      |
| Frontend map           | Map data and ordering (`routeMapPlan`, `routePointNames`) and the Maps API loader, including failure and retry (`mapsLoader`)            |
| Unsaved work           | The browser warning before leaving with unsaved changes (`unsavedWarning`)                                                               |

Manual check of the API (use a date later than today so the future-date error appears):

```bash
curl http://localhost:3001/api/health

curl -s -X POST http://localhost:3001/api/claims/validate \
  -H "Content-Type: application/json" \
  -d '{"name":"","homeAddress":"","assignedOffice":"","date":"2099-01-01","purpose":"","route":[{"type":"home","location":""}],"odometer":"-50"}'
```

The second request should return `"valid": false` with errors for a future date, missing purpose, incomplete route, invalid distance, and home address needed (among others), plus warnings for name, home address, and assigned office. On Windows, run these in Git Bash; PowerShell handles the JSON quotes differently.

Visual checks of the map (rendering, markers, zoom and pan, mobile layout) need a real Maps key and a browser; they aren't covered by automated tests.

## Known Limitations and Recommendations

This section separates what the proof of concept does today from what is incomplete or proposed.

### Implemented in the proof of concept

- Claim form with one-way and round-trip entry, a stop limit, and live validation messages.
- Address suggestions (Google Places), and checks on hand-entered addresses (Google Address Validation) with `ACCEPT`, `CONFIRM`, and `FIX` handling.
- Driving distances with up to three routes per leg (Google Routes), with mock mode when no key is set.
- Rules engine covering all 23 location-type combinations in the policy table, giving the reimbursable distance for each leg and for the trip.
- Odometer check against Google's total distance (within 20%), and a warning above 850 km.
- Anomaly flags on save: duplicate and possible duplicate claims, high mileage, weekend and statutory-holiday travel, stops near an office or home, unverified travel terminals, hand-entered addresses, and a failed distance check.
- Saved claims marked **Approved** or **Flagged**, with the **Review claims** list and its filters.
- Route map (Maps JavaScript API), including the return leg of a round trip.
- Unsaved-work warning in the browser.
- Shared-password login for the hosted demo.
- Automated tests for the backend (Node test runner and Vitest) and frontend (Vitest), plus ESLint and TypeScript builds.

### Known limitations

- **Missing home address blocks every leg:** the rules engine needs the home-to-assigned-office distance before calculating any leg, so without a home address even full-mileage legs return "Could not get a distance."
- **Trip type is not saved:** a round trip is inferred from matching first and last stops.
- **Ferry crossings are excluded but not flagged:** ferry distance is removed from distance driven, with a note on the leg.
- **Thresholds are placeholders:** the nearby-stop distance (1 km), the duplicate distance margin (5 km), and the high-mileage rule (more than 20% above the employee's average, after three earlier claims) are team placeholders, not sponsor-confirmed values.
- **Anomaly flags are computed on save only:** employees don't see them before they submit; they are shown to Accounting on **Review claims**.
- **Travel terminal autocomplete types:** suggestions are limited to five Google primary types (`airport`, `ferry_terminal`, `train_station`, `bus_station`, `transit_station`). SkyTrain stations (usually `subway_station` / `light_rail_station`) often don't appear; bus bays do. Multi-modal hubs can be uneven (e.g. Lonsdale SeaBus shows as a ferry terminal, while Waterfront SeaBus is folded into the station hub). Revisit the type list (still max five) so Lower Mainland rail and ferry terminals are easier to pick.
- **Map:** the map shows only each leg's default route, not the alternatives, and uses Google's legacy `Marker`.
- **No user accounts:** anyone who can open the app can use the **Review claims** page and see every saved claim, including names and route addresses. The hosted demo has one shared password (`SITE_PASSWORD`), which keeps out strangers but doesn't tell employees and Accounting apart. Use only synthetic or sample data.

### Proposed or not yet implemented

These are not in the proof of concept:

- The 425 km one-way limit and the airfare comparison. The app only warns above 850 km total.
- The $5.00 per day commute minimum, and tracking of overnight travel.
- Flags for tolls and for ferry crossings.
- Saving the trip type with each claim.
- Individual user accounts, with separate employee and Accounting roles.
- An administrator function to delete or redact claims. Removal is currently a manual database operation (see [Live Demo](#live-demo)).
- Traffic-aware travel times. Departure times are not collected, so routes are traffic-unaware.
- Alternative routes on the map.
- Outlier detection against other employees in the same job role, or by machine learning. The app only compares a claim with the same employee's earlier claims.

### Outstanding sponsor questions

- Is the Google Routes API an acceptable source for the "use Google Maps" requirement? Its distances can differ slightly from the Google Maps app.
- Is averaging Google's alternative routes for each leg acceptable? Is there an official rule for which route sets the expected distance? Example 10 chose "the southernmost route for consistency."
- Is typical traffic for the same weekday and time acceptable, given Google can't look up traffic for past dates?
- Should ferry crossings count as driven distance? The app currently excludes them.
- The app calculates a round trip as an explicit return stop that copies the origin. Does this match the sponsor's intent?
- What distances should count as "near" an office or home for the nearby-stop flag, and what duplicate and high-mileage thresholds should apply? The app uses placeholder values.
- The worked examples contain inconsistencies: home to the Surrey office is listed as both 29.5 km and 19.5 km (Example 10), Example 3 labels the Abbotsford distance as "Burnaby", Example 6 uses a Burnaby street address for the travel terminal, and Example 10 lists 52.9 km for two different legs.

### Recommendations for future development

1. **Replace the shared password with individual accounts** before any real claims are entered, with separate employee and Accounting roles.
2. **Store the trip type and each flag as explicit fields** rather than inferring round trips from addresses.
3. **Add an administrator tool to delete or redact claims**, and agree a retention period for saved claims.
4. **Get sponsor decisions** on the open questions above, and confirm the nearby-stop, duplicate, and high-mileage thresholds. The nearby-stop checks have no automated tests yet.
5. **Set up continuous integration** to run the backend and frontend tests, lint, and builds on each pull request. No CI is configured in the repository today.
6. **Move the route map off the legacy Google `Marker` class**, and consider showing alternative routes.
7. **Revisit the travel-terminal type list** so Lower Mainland SkyTrain stations are easier to pick.
8. **Automate browser tests** for the route map and the unsaved-work warning, which are currently checked by hand.
9. **Use an Isolation Forest for anomaly detection once real claim history exists.** The current flags are fixed rules. An Isolation Forest learns what a normal claim looks like and scores how unusual each new one is, so it can catch claims that no single threshold would. It needs no labelled data, works on a modest number of claims, and is fast. Keep the rule-based flags as the baseline, and keep a plain-language reason on every flag, because "unusual" does not mean "wrong".
   - **Why.** Fixed thresholds like "20% above average" are guesses that apply to everyone the same way, and they are easy to stay just under. Real claims differ by role, office, and trip type, so what is normal for one employee is unusual for another. A model learns those differences from real claims and ranks claims by how unusual they are, so Accounting can review the most unusual ones first.
   - **Features.** Use the odometer divided by Google's expected distance (a ratio works across short and long trips), trip type, number of stops, day of week, and office or job role.
   - **Keep simple baselines next to it.** A median and interquartile range per employee and per role are easy to explain, and they show why a claim was flagged.
   - **Other models, if needed.** Local Outlier Factor (compares a claim with similar ones, such as from the same office), DBSCAN (clusters claimed stops to find a place near an office that is claimed repeatedly), and an autoencoder (only with a large history).
   - **Learn from Accounting.** Store whether Accounting upheld or dismissed each flag. That measures how often flags are right, and once there are enough labels, a gradient boosted model (XGBoost or LightGBM) can predict which claims they will flag.
   - **Data needed.** Start by testing on a few hundred saved claims, and use per-role baselines until then. A new employee with no history is compared with their role and office, and falls back to the rules alone.
   - **Choosing the cutoff.** Isolation Forest gives each claim a score. Set the cutoff so that only the top few percent are flagged, so Accounting reviews a manageable number. Tune it by testing on past claims first.
   - **Needs a separate Python service.** The backend is TypeScript, so the model would run in a small Python service (scikit-learn) that the backend calls when a claim is saved. The rule-based flags would keep running in the backend, so the app still works if the service is down.
