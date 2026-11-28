#!/usr/bin/env bash
set -euo pipefail

TARGET="${1:-auto}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
CLI_PATH="${SCRIPT_DIR}/bin/agent-migrator.mjs"

if ! command -v node >/dev/null 2>&1; then
  echo "[agent-migrator] Error: Node.js (>= 18.18.0) is required." >&2
  exit 1
fi

if [ ! -f "$CLI_PATH" ]; then
  REPO_URL="${AGENT_MIGRATOR_REPO:-}"
  if [ -z "$REPO_URL" ]; then
    echo "[agent-migrator] Error: Not inside a cloned repo and AGENT_MIGRATOR_REPO is not set." >&2
    exit 1
  fi
  WORK_DIR="${HOME}/.agent-migrator"
  if [ -d "${WORK_DIR}/.git" ]; then
    echo "[agent-migrator] Updating checkout in ${WORK_DIR}..."
    git -C "$WORK_DIR" pull --ff-only
  else
    echo "[agent-migrator] Cloning ${REPO_URL} into ${WORK_DIR}..."
    git clone "$REPO_URL" "$WORK_DIR"
  fi
  CLI_PATH="${WORK_DIR}/bin/agent-migrator.mjs"
fi

node "$CLI_PATH" install --target "$TARGET"
