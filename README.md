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