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
[[ -f backend/.env ]] || { cp backend/.env.example backend/.env; echo "Created backend/.env — set AI_API_KEY there to enable the AI engineer."; }
[[ -d frontend/node_modules ]] || (cd frontend && npm install)
(cd backend && "$VENV/bin/uvicorn" app.main:app --port 8787) &
API=$!; trap 'kill $API 2>/dev/null' EXIT
cd frontend && NEXT_PUBLIC_API_URL=http://127.0.0.1:8787 npx next dev -p 3000
