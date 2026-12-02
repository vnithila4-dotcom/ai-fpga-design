# Setup instructions (for an AI coding agent or a human)

Goal: get AI FPGA Studio running locally. Everything is automated by one script.

1. **Preferably move this folder out of iCloud-synced locations** (not `~/Desktop` or `~/Documents`), e.g. `~/dev/ai-fpga-design`. iCloud can evict files and make Python/Node hang on reads. The script works around it for generated folders, but source files are still exposed.
2. Run, from the project root:
   ```bash
   ./setup.sh                      # installs iverilog + yosys (Homebrew/apt), Python venv, npm deps, backend/.env, runs tests
   # optional: AI_API_KEY=<key> ./setup.sh     (or edit backend/.env afterwards)
   ```
   It is idempotent and prints `Setup complete.` on success. If a step fails it exits with a message saying what is missing (Homebrew on macOS, Node >= 20.9, Python >= 3.10).
3. Run `./start-studio.sh` from the project root. It starts FastAPI and the website. Open http://localhost:3000. The website forwards `/api/*` to FastAPI on port 8787. Stop both with Ctrl+C.
4. Verify: open http://localhost:3000, create a project from the "UART transmitter" template, press **Simulate** — the Verification badge should turn **Passed** and the Waveforms tab should show signals.

AI engineer: needs `AI_API_KEY` in `backend/.env` (default provider Groq, model `openai/gpt-oss-120b`; change `AI_BASE_URL`/`AI_MODEL` for any OpenAI-compatible provider). Free Groq tiers are rate-limited (8k tokens/min) and will slow or interrupt agent runs.

The website and backend bind to loopback for local use. For separate local startup, set `STUDIO_API_URL` in the frontend environment if FastAPI uses a different address. If an older `frontend/.env.local` sets `NEXT_PUBLIC_API_URL`, remove that entry to use the website's `/api/*` routing.

Keep `backend/.env` private. It is ignored by Git.
