#!/bin/bash
set -e
cd "$(dirname "$0")"
for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do if [[ -x "$b" ]]; then eval "$("$b" shellenv)"; break; fi; done
.venv/bin/python -m streamlit run app.py --server.address 127.0.0.1
