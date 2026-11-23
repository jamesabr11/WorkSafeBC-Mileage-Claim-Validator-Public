# Deploys this folder to the hosted demo on Google Cloud Run.
# Usage (PowerShell, from the project folder):   .\deploy.ps1
# One-time setup comes first: see "Deploying to Cloud Run" in the README.
#
# Cloud Build builds the Dockerfile from the files in THIS folder (not from
# GitHub), so the script checks you're on the deploy branch with nothing
# uncommitted. Settings and keys come from Secret Manager, never from .env.

param(
  [string]$Service = "mileage-validator",
  [string]$Region = "us-west1",
  [string]$Branch = "feature/cloud-run-deploy",
  [switch]$Force # skip the branch / uncommitted-changes check
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
  Write-Error "gcloud isn't installed or isn't on PATH. See the README's deploy section."
}

$project = (gcloud config get-value project 2>$null)
if (-not $project) {
  Write-Error "No Google Cloud project selected. Run: gcloud config set project <project-id>"
}

if (-not $Force) {
  $current = (git rev-parse --abbrev-ref HEAD).Trim()
  if ($current -ne $Branch) {
    Write-Error "You're on '$current', not '$Branch'. Switch branches, or pass -Force to deploy anyway."
  }
  if (git status --porcelain) {
    Write-Error "There are uncommitted changes; they would be deployed too. Commit or stash them, or pass -Force."
  }
  git fetch origin $Branch --quiet
  $behind = (git rev-list --count "HEAD..origin/$Branch").Trim()
  if ($behind -ne "0") {
    Write-Error "Your '$Branch' is $behind commit(s) behind GitHub. Run: git pull"
  }
}

$commit = (git rev-parse --short HEAD).Trim()
Write-Host "Deploying $commit to '$Service' in project '$project' ($Region)..."

# Secret Manager secret name = environment variable name; :latest = newest version
$secrets = @(
  "DATABASE_URL",
  "SITE_PASSWORD",
  "GOOGLE_MAPS_API_KEY",
  "GOOGLE_ADDRESS_VALIDATION_API_KEY",
  "GOOGLE_PLACES_API_KEY",
  "GOOGLE_MAPS_BROWSER_KEY"
) | ForEach-Object { "$_=$($_):latest" }

gcloud run deploy $Service `
  --source . `
  --region $Region `
  --allow-unauthenticated `
  --min-instances 0 `
  --max-instances 2 `
  --memory 512Mi `
  --set-secrets ($secrets -join ",") `
  --labels "commit=$commit" `
  --quiet

if ($LASTEXITCODE -ne 0) { Write-Error "Deploy failed (see the messages above)." }

$url = (gcloud run services describe $Service --region $Region --format "value(status.url)")
Write-Host ""
Write-Host "Deployed $commit. Site: $url"
