#!/usr/bin/env bash
# AI FPGA Studio — full setup. Idempotent: safe to re-run.
#   ./setup.sh                 install everything, run the test suite, print how to start
#   ./setup.sh --skip-tests    skip the backend test suite
#   AI_API_KEY=... ./setup.sh  also write the key into backend/.env (otherwise add it later)
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(pwd)"
SKIP_TESTS=0; [[ "${1:-}" == "--skip-tests" ]] && SKIP_TESTS=1
VENV="${STUDIO_VENV:-$HOME/.ai-fpga-studio/venv}"   # outside iCloud/Dropbox-synced folders on purpose
say()  { printf '\n\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mWARN:\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

if [[ "$(uname)" == Darwin && ( "$ROOT" == "$HOME/Desktop"* || "$ROOT" == "$HOME/Documents"* || "$ROOT" == *"Mobile Documents"* ) ]]; then
  warn "This folder is under Desktop/Documents, which iCloud may sync/evict. That can make Python/Node hang on file reads."
  warn "Recommended: move the project to e.g. ~/dev/ai-fpga-design and re-run. Continuing with .nosync protection for generated folders."
  ICLOUD=1
else ICLOUD=0; fi

say "1/6 System packages (Icarus Verilog + Yosys)"
need=()
command -v iverilog >/dev/null && command -v vvp >/dev/null || need+=(icarus-verilog)
command -v yosys >/dev/null || need+=(yosys)
if ((${#need[@]})); then
  case "$(uname)" in
    Darwin)
      for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [[ -x $b ]] && eval "$($b shellenv)" && break; done
      command -v brew >/dev/null || die "Homebrew not found. Install it from https://brew.sh then re-run."
      brew install "${need[@]}" ;;
    Linux)
      pk=(); for n in "${need[@]}"; do [[ $n == icarus-verilog ]] && pk+=(iverilog) || pk+=("$n"); done
      if command -v apt-get >/dev/null; then sudo apt-get update && sudo apt-get install -y "${pk[@]}"
      elif command -v dnf >/dev/null; then sudo dnf install -y "${pk[@]/iverilog/iverilog}" 
      else die "Install manually: ${pk[*]}"; fi ;;
    *) die "Unsupported OS $(uname). Install iverilog and yosys manually." ;;
  esac
fi
{ iverilog -V 2>&1 | head -1; } || true; yosys -V || true

say "2/6 Node.js (needs >= 20)"
command -v node >/dev/null || die "Node.js not found. Install Node 20+ (https://nodejs.org or 'brew install node') and re-run."
(( $(node -p 'process.versions.node.split(".")[0]') >= 20 )) || die "Node $(node -v) is too old; need >= 20."
node -v; npm -v

say "3/6 Python backend environment at $VENV"
command -v python3 >/dev/null || die "python3 not found (need 3.10+)."
python3 -c 'import sys; sys.exit(sys.version_info < (3,10))' || die "Python 3.10+ required."
[[ -x "$VENV/bin/python" ]] || python3 -m venv "$VENV"
"$VENV/bin/pip" install -q --upgrade pip
"$VENV/bin/pip" install -q -r backend/requirements.txt
"$VENV/bin/python" -c "import fastapi, uvicorn, httpx, pydantic; print('backend deps OK')"

say "4/6 Frontend dependencies"
if ((ICLOUD)); then   # iCloud skips *.nosync items; symlink the big generated dirs to them
  for d in node_modules .next; do
    [[ -L frontend/$d ]] && continue
    if [[ -d frontend/$d ]]; then mv "frontend/$d" "frontend/$d.nosync"; else mkdir -p "frontend/$d.nosync"; fi
    ln -s "$d.nosync" "frontend/$d"
  done
fi
(cd frontend && npm install --no-audit --no-fund)
[[ -f frontend/.env.local ]] || echo "NEXT_PUBLIC_API_URL=http://127.0.0.1:8787" > frontend/.env.local

say "5/6 Configuration (backend/.env)"
if [[ ! -f backend/.env ]]; then cp backend/.env.example backend/.env; echo "created backend/.env from template"; fi
set_env() { # set_env KEY VALUE  (replace or append, portable sed)
  if grep -q "^$1=" backend/.env; then python3 - "$1" "$2" <<'PY'
import sys,re
k,v=sys.argv[1],sys.argv[2]; p="backend/.env"; s=open(p).read()
open(p,"w").write(re.sub(rf"^{k}=.*$", lambda m:f"{k}={v}", s, flags=re.M))
PY
  else echo "$1=$2" >> backend/.env; fi; }
[[ -n "${AI_API_KEY:-}" ]] && { set_env AI_API_KEY "$AI_API_KEY"; echo "AI_API_KEY written to backend/.env"; }
grep -q "^FPGA_DATA_DIR=" backend/.env || echo "FPGA_DATA_DIR=~/.ai-fpga-studio/data" >> backend/.env
chmod 600 backend/.env
if ! grep -Eq '^AI_API_KEY=.+' backend/.env; then
  warn "No AI key set. The editor, simulator, waveforms, synthesis, history and templates work; the AI engineer needs one."
  warn "Edit backend/.env: AI_API_KEY=...  (default provider Groq, model openai/gpt-oss-120b; any OpenAI-compatible endpoint works)"
fi

say "6/6 Verification"
if ((SKIP_TESTS)); then echo "tests skipped"; else
  (cd backend && "$VENV/bin/python" -m pytest tests -q) || die "Backend tests failed — see output above."
fi
(cd frontend && npx tsc --noEmit) && echo "frontend type-check OK"

cat <<MSG

\033[1;32mSetup complete.\033[0m
Start:   ./start-studio.sh          (backend http://127.0.0.1:8787, UI http://localhost:3000)
Stop:    Ctrl+C
Notes:   - project data: ~/.ai-fpga-studio/data   - backend config: backend/.env
         - Monaco editor loads from a CDN, so the first page load needs internet
         - Ports busy? set them in start-studio.sh (backend 8787, frontend 3000)
MSG
