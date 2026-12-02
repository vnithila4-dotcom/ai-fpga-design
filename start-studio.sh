#!/bin/bash
# Starts the AI FPGA Studio backend (:8787) and frontend (:3000).
set -e
cd "$(dirname "$0")"
VENV="${STUDIO_VENV:-$HOME/.ai-fpga-studio/venv}"
if [[ ! -x "$VENV/bin/uvicorn" ]]; then
  echo "Creating Python venv at $VENV (kept outside iCloud-synced folders on purpose)…"
  python3 -m venv "$VENV" && "$VENV/bin/pip" install -q -r backend/requirements.txt
fi
for t in iverilog yosys; do command -v $t >/dev/null || echo "WARNING: $t not found. Install: brew install icarus-verilog yosys"; done
if [[ ! -f backend/.env ]]; then
  (umask 077 && cp backend/.env.example backend/.env)
  echo "Created backend/.env — set AI_API_KEY there to enable the AI engineer."
fi
[[ -d frontend/node_modules ]] || (cd frontend && npm install)
(cd backend && exec "$VENV/bin/uvicorn" app.main:app --host 127.0.0.1 --port 8787) &
API_PID=$!
trap 'kill "$API_PID" 2>/dev/null || true; wait "$API_PID" 2>/dev/null || true' EXIT

# Start the website only after FastAPI can serve requests.
"$VENV/bin/python" - "$API_PID" <<'PY'
import os
import sys
import time
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener

pid = int(sys.argv[1])
opener = build_opener(ProxyHandler({}))
deadline = time.monotonic() + 15
while time.monotonic() < deadline:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        sys.exit("The Studio backend exited. Check its startup output above.")
    try:
        with opener.open("http://127.0.0.1:8787/api/health", timeout=1):
            break
    except (URLError, TimeoutError):
        time.sleep(0.2)
else:
    sys.exit("The Studio backend did not become ready on port 8787.")
PY

cd frontend && STUDIO_API_URL=http://127.0.0.1:8787 npm run dev -- --hostname 127.0.0.1
