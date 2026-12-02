# AI FPGA Studio

An app where you describe a digital circuit in plain English, and an AI engineer helps you **design it, test it, look at its signals, and measure how big it would be on an FPGA chip**. Everything runs on your own computer.

> **FPGA** = a chip you can re-wire to become any digital circuit. People describe circuits in a language called **Verilog / SystemVerilog** (called "HDL" or "RTL").

---

## 1. What you can do with it

| You want to… | Where in the app | What actually happens |
|---|---|---|
| Start a project | Dashboard → *New project*, or pick a **template** (LED blink, counter, PWM, UART TX/RX, FIFO, state machine, SPI, traffic light) | Files are created and saved |
| Write circuit code | Middle of the workspace (the code editor) | Same editor engine as VS Code, with Verilog colouring and error underlines |
| Check the code for mistakes | **Compile** button | A real compiler (Icarus Verilog) reads your code. Errors show file + line, click to jump there |
| Test the circuit | **Simulate** button | A real simulator runs your *testbench* (a test program for the circuit). Result: Passed / Failed |
| See signals over time | **Waveforms** tab | Draws every signal as a timing diagram. Zoom, scroll, drop cursors, read values |
| Find out how big the circuit is | **Synthesize** button | A real tool (Yosys) turns the code into chip building blocks and counts them (LUTs, flip-flops…) |
| See how modules connect | **Architecture** tab | Draws a box-and-wire diagram built from *your* code |
| Undo / compare / go back | **History** tab | Every save and every AI change is a saved version you can compare and restore |
| Ask for help in English | **AI Hardware Engineer** panel (right side) | The AI reads your project, writes code, runs the compiler/simulator itself, fixes errors, then **proposes** the change. Nothing is saved until you click **Apply** |

Keyboard shortcuts: `⌘S` save · `⌘B` compile · `⌘↵` simulate · `⌘J` bottom panel · `⌘L` AI panel · `⌘\` file list (Ctrl on Windows/Linux).

---

## 2. How to run it

```bash
./setup.sh          # one-time: installs everything and runs the tests
./start-studio.sh   # starts the app
```
Then open **http://localhost:3000**.

- To use the AI, put your key in `backend/.env` as `AI_API_KEY=...` (or run `AI_API_KEY=... ./setup.sh`). Everything except the AI works without a key.
- Detailed steps for another person or AI tool: see [SETUP.md](SETUP.md).
- **Tip:** don't keep the folder on the Desktop/Documents on a Mac with iCloud. iCloud can make file reads hang. Use something like `~/dev/`.

---

## 3. The big picture (how the pieces talk)

```
 Your browser                     Backend (Python)                 Real tools
┌──────────────────┐   HTTP    ┌──────────────────────┐  spawns  ┌──────────────────┐
│ Frontend (UI)    │ ───────▶  │ API server           │ ───────▶ │ iverilog / vvp   │
│  editor, waves,  │ ◀───────  │  projects, files,    │ (in a    │ yosys            │
│  diagrams, chat  │  JSON     │  versions, runs,     │ sandbox) └──────────────────┘
└──────────────────┘           │  AI agent            │
                               │        │   ▲         │  asks    ┌──────────────────┐
                               │   SQLite database    │ ───────▶ │ AI provider      │
                               └──────────────────────┘ (HTTPS)  │ (Groq, OpenAI…)  │
                                                                 └──────────────────┘
```
- The **frontend** is what you see. It never runs your circuit code itself.
- The **backend** stores your projects and starts the tools.
- The **tools** (compiler, simulator, synthesizer) are normal programs; the backend runs them in an isolated mini-environment.
- The **AI provider** is a website/API that hosts the language model. Only the AI panel talks to it.

---

## 4. Every technology used, in plain words

### 4.1 Frontend (the screen you use) — folder `frontend/`

| Tech | What it is | What we use it for |
|---|---|---|
| **Next.js 16** | A framework for building websites with React | Runs the web app, pages (`/` dashboard and `/p/<id>` workspace) |
| **React 19** | A library for building screens out of small reusable pieces | Every panel (explorer, editor, AI chat…) is a React component |
| **TypeScript** | JavaScript with types, so mistakes are caught early | All frontend code is TypeScript; `npm run typecheck` checks it |
| **Tailwind CSS 4** | Style by adding short class names (like `px-3 text-mute`) | The dark, VS Code-like look. Colours/fonts are defined once in `globals.css` |
| **Monaco Editor** (`@monaco-editor/react`) | The code editor that powers VS Code | Editing files: syntax colours, tabs, search/replace, folding, error underlines, and side-by-side diffs |
| **React Flow** (`@xyflow/react`) | A library for drawing diagrams with boxes and wires | The Architecture view (modules, ports, connections; zoom and pan) |
| **HTML Canvas** (built into browsers, no library) | A drawing surface | The waveform viewer. We draw it ourselves from the simulator's data |
| **Zustand** | A tiny "shared memory" for the app's state | Open tabs, current project, running jobs, console text |
| **lucide-react** | A set of icons | Buttons and file icons |
| **clsx** | A helper to combine CSS class names | Small utility |
| **Inter & JetBrains Mono** (Google Fonts) | Fonts | Interface text and code text |
| Own small components (`ui.tsx`) | Buttons, pop-ups, menus, drag-to-resize bars | Instead of a UI kit; keeps it light |

### 4.2 Backend (the engine room) — folder `backend/`

| Tech | What it is | What we use it for |
|---|---|---|
| **Python 3** | A programming language | All backend code |
| **FastAPI** | A framework for building web APIs | The URLs the frontend calls (`/api/projects`, `/api/.../simulate`, …) |
| **Uvicorn** | The program that actually serves a FastAPI app | Runs the backend on port 8787 |
| **Pydantic** | Checks that incoming data has the right shape | Validates what the browser sends |
| **SQLite** | A database stored in one file | Projects, files, versions, runs, chat history, AI proposals. File lives at `~/.ai-fpga-studio/data/` |
| **httpx** | A Python library for calling other websites | Talks to the AI provider |
| **pytest** | A testing tool | 32 automated tests (see section 7) |

### 4.3 Hardware tools (the real engineering) — installed on your computer

| Tool | What it is | What we use it for |
|---|---|---|
| **Icarus Verilog** (`iverilog`) | A free Verilog compiler | *Compile* button: checks your code and builds a simulation |
| **vvp** | Icarus's simulation runner | *Simulate* button: runs the testbench and produces a **VCD** file |
| **VCD file** | A text file recording every signal change over time | The waveform viewer reads it |
| **Yosys** | A free synthesis tool | *Synthesize*: converts code to real chip building blocks and counts them |

**Synthesis targets** you can pick: *Generic gates*, *Lattice iCE40*, *Xilinx 7-series*.
Words you will see in the results: **LUT** (a tiny lookup-table logic block), **flip-flop / FF** (a 1-bit memory cell), **BRAM** (block memory), **DSP** (multiplier block).

### 4.4 The AI part

| Piece | What it does |
|---|---|
| **AI provider** | Any service that follows the "OpenAI chat" format and supports *tool calling*: Groq (default), OpenAI, OpenRouter, Ollama (runs locally), etc. Set `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` in `backend/.env` |
| **Tool calling** | The AI doesn't just reply with text. It can *ask the backend to do things*: read a file, edit a file, compile, simulate, look at a waveform, synthesize |
| **Agent loop** (`agent.py`) | Repeats "AI thinks → asks for a tool → we run it → AI sees the result" until done, with limits on steps (16) and time (5 min) |
| **Staging + proposals** | The AI works on a **temporary copy** of your project. When done it gives you a **proposal** (a diff plus what was verified). You choose *Apply*, *Review* or *Reject*. Your files change only on *Apply*, and a backup version is saved first |

### 4.5 Safety and isolation (so generated code can't hurt your computer)

Circuit code can contain commands that touch files. So every tool run happens like this:
1. In a **temporary folder** only for that run.
2. With a **time limit** (compile 30 s, simulate 60 s, synthesize 120 s) and a **file-size limit**.
3. With a **cleaned environment** (no secrets passed in).
4. Inside an **OS sandbox** when available: macOS `sandbox-exec` (no network, can only write inside the run folder) or **Docker** (`Dockerfile.tools`, no network). The app shows which one is active.
5. Dangerous code (like `$system(...)` or reading files with absolute paths) is **blocked before running**.

If none of those sandboxes is available, the app says so clearly, and you should only run code you trust.

---

## 5. Folder map

```
ai-fpga-design/
├── setup.sh               one-time setup (installs tools, deps, runs tests)
├── start-studio.sh        starts backend + frontend
├── SETUP.md               short setup guide for another person/AI tool
├── backend/
│   ├── app/
│   │   ├── main.py        all web API endpoints
│   │   ├── store.py       database logic: projects, files, versions, runs, proposals
│   │   ├── toolchain.py   compile / simulate / synthesize + result parsing
│   │   ├── sandbox.py     safe process runner (limits, sandbox, stop button)
│   │   ├── hdl.py         reads Verilog: modules, ports, instances (for diagrams & AI context)
│   │   ├── vcd.py         reads waveform files
│   │   ├── agent.py       the AI engineer (tools, staging, proposals)
│   │   ├── llm.py         talks to the AI provider (with rate-limit retry)
│   │   ├── db.py, config.py   database + settings
│   │   └── templates/     9 ready-made projects (RTL + testbench + docs)
│   ├── tests/             automated tests
│   ├── Dockerfile.tools   optional hardened tool container
│   └── .env.example       settings template (copy to .env)
└── frontend/src/
    ├── app/               pages: dashboard, workspace
    ├── components/        dashboard + workspace panels (Explorer, EditorArea, BottomPanel,
    │                      Waveform, Architecture, History, AIPanel, Workspace)
    └── lib/               api.ts (talks to backend), store.ts (app state), utils.ts
```

---

## 6. How the important features work (simple version)

- **Verification result.** A test counts as **Passed** only if the simulation ended normally *and* the testbench printed `TESTS_PASSED`. No such line → "No verdict". The app never assumes success.
- **Waveforms.** The simulator writes a VCD file → the backend turns it into compact JSON → the browser draws it on a canvas. If your testbench forgets to dump signals, the app adds the dump automatically.
- **Resource numbers.** Taken straight from Yosys's report. If a target can't provide a number (e.g. BRAM for "generic"), it says **unsupported** instead of guessing.
- **Timing (Fmax).** **Not available.** That needs a place-and-route tool (like nextpnr), which isn't included. The app tells you so rather than inventing a number.
- **Architecture diagram.** Built by scanning *your* code for `module` and instance lines. It doesn't expand macros or `generate` blocks, and it guesses clock/reset from names like `clk`, `rst_n`.
- **Versions.** Every save, AI-apply and restore stores a full snapshot. Each simulation/synthesis result is tied to the exact code it ran on, so each version shows its own results. "stale" means the code changed since the last run.
- **Templates.** Real files that pass their own tests: LED blink, counter, PWM, UART transmitter, UART receiver, FIFO, finite state machine (sequence detector), SPI master, traffic light.

---

## 7. Testing

```bash
cd backend && ~/.ai-fpga-studio/venv/bin/python -m pytest tests
```
32 tests, using the **real** compiler, simulator and synthesizer:
- all 9 templates simulate to *Passed* and synthesize,
- broken code gives a real error with file and line; a logic bug fails the simulation,
- infinite loops time out and the **Stop** button works,
- dangerous code is blocked,
- version history, restore, search, rename, file validation,
- the AI agent loop (with a scripted fake AI so tests need no internet): fixing compile errors, proposals, apply/reject, conflict detection, retry on bad tool calls.

The frontend is checked with `npm run typecheck` and `npm run build`.

---

## 8. Honest limits

- **Single user, local only.** No login. Don't put the backend on the public internet.
- **SQLite** instead of PostgreSQL, and a simple thread pool instead of Redis/workers. Fine for one person; not for a team server.
- **UI kit:** hand-written components, not shadcn/ui.
- **Monaco loads from a CDN**, so the first page load needs internet.
- **AI quality and speed** depend on the provider. Free tiers (e.g. Groq's 8,000 tokens/minute) are slow and can interrupt long agent runs. AI output can be wrong: always review proposals.
- **Passing tests ≠ correct design.** It only means the circuit agrees with *that* testbench.
- **Not included:** other simulators (Verilator), place-and-route/timing, flashing a board, multi-user features.
- Data location: `~/.ai-fpga-studio/data` (kept out of iCloud/Dropbox on purpose).

---

## 9. Settings (`backend/.env`)

| Setting | Meaning | Default |
|---|---|---|
| `AI_API_KEY` | Your AI provider key (keep secret; file is git-ignored) | empty |
| `AI_BASE_URL` | Provider address | Groq |
| `AI_MODEL` | Which model | `openai/gpt-oss-120b` |
| `AI_MAX_STEPS`, `AI_MAX_SECONDS` | Limits for one AI task | 16, 300 |
| `TOOL_RUNNER` | `auto`, `docker` or `local` | `auto` |
| `COMPILE_TIMEOUT`, `SIM_TIMEOUT`, `SYNTH_TIMEOUT` | Tool time limits (s) | 30, 60, 120 |
| `FPGA_DATA_DIR` | Where the database lives | `~/.ai-fpga-studio/data` |

---

# Legacy prototype: FPGA AI Studio V5 (Streamlit)



AI-driven automation of RTL design and functional verification for FPGA systems.

## Overview

A Python/Streamlit application that uses the Groq API to generate synthesizable HDL from natural-language specifications. It integrates deterministic HDL compilation, simulation, independent benchmark tests, bounded AI correction attempts and generic synthesis.

## Architecture

Specification → Groq AI RTL generation and testbench preparation → architecture checks → Icarus Verilog compilation → VVP functional simulation → targeted correction on failure → Yosys synthesis on simulation success → downloadable results.

## Installation (macOS)

Install Homebrew if necessary (the setup script can install it). From the repository directory in Terminal:

```bash
bash setup.command
export GROQ_API_KEY="your_groq_api_key"
bash launch.command
```

The setup script installs Python 3.12, Icarus Verilog, Yosys, and Streamlit. The launcher opens a local application at http://localhost:8501. You can either export `GROQ_API_KEY` in your shell or enter your Groq API key directly in the sidebar.

## Usage

1. Enter your Groq API key in the sidebar (if `GROQ_API_KEY` is not already set in the environment) and choose a Groq model (default: `llama-3.3-70b-versatile`).
2. Select a design objective and a maximum number of RTL attempts.
3. Enter a circuit specification. For independent verification choose the counter or half-adder benchmark (this overrides the text specification).
4. Leave handwritten reference fallback disabled when evaluating AI generation.
5. Click Generate and verify. Review the result specification, RTL origin, testbench, simulation logs, and synthesis report. Download files as needed.

## Demonstrated results

Previously reported local successful runs:

| Circuit | RTL origin | RTL attempts | Testbench repairs | Simulation | Generic synthesis |
|---|---|---:|---:|---|---|
| 4-bit synchronous counter (V3) | AI-generated | 1 | 0 | PASS | PASS |
| Half-adder (V5) | AI-generated | 1 | 0 | PASS | PASS |

These are individual successful runs, not an overall success rate. The counter test covers reset, counting and overflow; the half-adder test covers all four binary input combinations. Other circuits can use AI-generated tests, but their correctness is not independently established.

## Scope and limitations

- The base neural network is pretrained; this project does not train or fine-tune its weights.
- Generic synthesis does not establish target FPGA area, timing, or power. Automatic multi-candidate optimization and quantitative speed comparisons are not implemented.
- Generated HDL and testbenches can be incorrect. Passing tests is not a proof of arbitrary specification compliance.
- Generated HDL is executed locally. The code checks are not a security sandbox. Use trusted inputs on a non-sensitive machine; do not expose this application as a public execution service without proper isolation and access controls.
- This is a local prototype, not a deployed Vercel application.

## Source files

- `engine.py`: Groq API requests, structured output, validation, independent testbenches, simulation, correction and synthesis.
- `app.py`: Streamlit interface and result management.
- `requirements.txt`, `setup.command`, `launch.command`: environment and startup.

Third-party tools and the base model retain their respective licenses. This repository does not redistribute model weights or tool binaries.