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

Development setup instructions will be added as the technology stack is finalized.

## Data and Privacy

This repository should not contain confidential WorkSafeBC information, personal employee information, credentials, API keys, or other sensitive data.

Only approved sample, synthetic, or de-identified data should be used during development.

## Project Status

**Current phase:** Planning, research, and project setup

### Current Tasks

* [x] Create source code repository
* [x] Establish initial project structure
* [ ] Finalize technology stack
* [ ] Complete competitor research
* [ ] Complete project plan
* [ ] Complete risk register
* [ ] Confirm initial validation rules
* [ ] Develop proof of concept
* [ ] Test validation workflow
* [ ] Prepare final demonstration
