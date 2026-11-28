param(
  [string]$Target = "auto",
  [string]$RepoUrl = $(if ($env:AGENT_MIGRATOR_REPO) { $env:AGENT_MIGRATOR_REPO } else { "https://github.com/chy19950722/agent-migrator.git" }),
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "Node.js (>= 18.18.0) is required. Please install Node.js first: https://nodejs.org/"
  exit 1
}

$nodeVer = (node -v).TrimStart('v')
if ([version]$nodeVer -lt [version]"18.18.0") {
  Write-Error "Node.js >= 18.18.0 is required (found v$nodeVer)."
  exit 1
}

$localCli = Join-Path $PSScriptRoot "bin\agent-migrator.mjs"
$workDir = $PSScriptRoot

if (-not (Test-Path $localCli)) {
  if (-not $RepoUrl) {
    Write-Error "Not inside a cloned agent-migrator repository and AGENT_MIGRATOR_REPO is not set."
    exit 1
  }
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Error "Git is required to clone $RepoUrl."
    exit 1
  }
  $workDir = Join-Path $env:USERPROFILE ".agent-migrator"
  if (Test-Path (Join-Path $workDir ".git")) {
    Write-Host "[agent-migrator] Updating existing checkout in $workDir..."
    git -C $workDir pull --ff-only
  } else {
    Write-Host "[agent-migrator] Cloning $RepoUrl into $workDir..."
    git clone $RepoUrl $workDir
  }
  $localCli = Join-Path $workDir "bin\agent-migrator.mjs"
}

$cliArgs = @($localCli, "install", "--target", $Target)
if ($DryRun) { $cliArgs += "--dry-run" }

& node @cliArgs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
