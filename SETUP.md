# Setup instructions (for an AI coding agent or a human)

Goal: get AI FPGA Studio running locally. Everything is automated by one script.

1. **Preferably move this folder out of iCloud-synced locations** (not `~/Desktop` or `~/Documents`), e.g. `~/dev/ai-fpga-design`. iCloud can evict files and make Python/Node hang on reads. The script works around it for generated folders, but source files are still exposed.
2. Run, from the project root:
   ```bash
   ./setup.sh                      # installs iverilog + yosys (Homebrew/apt), Python venv, npm deps, backend/.env, runs tests
   # optional: AI_API_KEY=<key> ./setup.sh     (or edit backend/.env afterwards)
   ```
   It is idempotent and prints `Setup complete.` on success. If a step fails it exits with a message saying what is missing (Homebrew, Node >= 20, Python >= 3.10).
3. Start: `./start-studio.sh` → UI http://localhost:3000, API http://127.0.0.1:8787. Ctrl+C stops both.
4. Verify: open http://localhost:3000, create a project from the "UART transmitter" template, press **Simulate** — the Verification badge should turn **Passed** and the Waveforms tab should show signals.

AI engineer: needs `AI_API_KEY` in `backend/.env` (default provider Groq, model `openai/gpt-oss-120b`; change `AI_BASE_URL`/`AI_MODEL` for any OpenAI-compatible provider). Free Groq tiers are rate-limited (8k tokens/min) and will slow or interrupt agent runs.

Do not commit `backend/.env` (it is git-ignored). Port 8000 is not used; the API uses 8787.
