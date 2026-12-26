#!/usr/bin/env bash
# Local personal use: no Docker, no queue, no remote binding, no auto downloads.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
export PYTHONPATH="$root/backend${PYTHONPATH:+:$PYTHONPATH}"
export PLOA_CATALOG_DIR="${PLOA_CATALOG_DIR:-$root/var/ploa}"
export PLOA_WEB_BASE="/ploa/"
export PLOA_API_TARGET="http://127.0.0.1:8080"
export VITE_TEST_ALLOW_SYNTHETIC=0
export VITE_OFFLINE_PREVIEW=0
unset PLOA_TEST_ALLOW_SYNTHETIC
mkdir -p -- "$PLOA_CATALOG_DIR"
python -c 'import fastapi, uvicorn, duckdb' || { echo "Instale as dependências Python conforme README."; exit 1; }
test -d apps/web/node_modules || { echo "Execute npm ci em apps/web."; exit 1; }
(cd apps/web && npm run build)
python -m uvicorn ploa.adapters.http:app --host 127.0.0.1 --port 8080 &
api_pid=$!
trap 'kill "$api_pid" "${web_pid:-}" 2>/dev/null || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
(cd apps/web && exec node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort) &
web_pid=$!
printf '\nAplicativo: http://127.0.0.1:4173/ploa/\nPrévia documental real: http://127.0.0.1:4173/ploa/?view=legal&year=2026\nCtrl+C encerra a sessão.\n'
wait -n "$api_pid" "$web_pid"
