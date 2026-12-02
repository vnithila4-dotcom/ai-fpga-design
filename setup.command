#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ "$(uname)" != Darwin ]]; then echo 'This installer is for macOS.'; exit 1; fi
if ! command -v brew >/dev/null; then
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do if [[ -x "$b" ]]; then eval "$("$b" shellenv)"; break; fi; done
fi
brew install python@3.12 icarus-verilog yosys ollama
"$(brew --prefix python@3.12)/bin/python3.12" -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
brew services start ollama
for i in {1..30}; do if ollama list >/dev/null 2>&1; then break; fi; sleep 1; done
RAM=$(sysctl -n hw.memsize)
MODEL=qwen2.5-coder:7b
if [[ "$RAM" -lt 16000000000 ]]; then MODEL=qwen2.5-coder:3b; fi
ollama pull "$MODEL"
echo "$MODEL" > .model
 echo "Installed. Run bash launch.command; select $MODEL in the sidebar."
