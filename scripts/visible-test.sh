#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PWCLI="${CODEX_HOME:-$HOME/.codex}/skills/playwright/scripts/playwright_cli.sh"

if [[ ! -f "$PWCLI" ]]; then
  echo "Playwright CLI wrapper not found at $PWCLI" >&2
  exit 1
fi

cd "$ROOT"
bun run build
bun run preview > /tmp/browser-rack-preview.log 2>&1 &
PREVIEW_PID=$!

cleanup() {
  bash "$PWCLI" keyup a >/dev/null 2>&1 || true
  bash "$PWCLI" keyup d >/dev/null 2>&1 || true
  bash "$PWCLI" keyup g >/dev/null 2>&1 || true
  bash "$PWCLI" close >/dev/null 2>&1 || true
  kill "$PREVIEW_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

for _ in {1..50}; do
  if curl --insecure --silent --fail https://127.0.0.1:4173/ >/dev/null; then break; fi
  sleep 0.1
done

bash "$PWCLI" close >/dev/null 2>&1 || true
bash "$PWCLI" open https://127.0.0.1:4173 --headed --config playwright-cli.json >/dev/null
bash "$PWCLI" snapshot >/dev/null
bash "$PWCLI" click e24 >/dev/null
sleep 1
bash "$PWCLI" keydown a >/dev/null
bash "$PWCLI" keydown d >/dev/null
bash "$PWCLI" keydown g >/dev/null

echo "Browser Rack is visible and playing. Use the Rack, then press Enter here to stop."
read -r
