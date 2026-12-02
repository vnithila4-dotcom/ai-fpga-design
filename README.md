# FPGA AI Studio — V5

AI-driven automation of RTL design and functional verification for FPGA systems.

## Overview

A local Python/Streamlit application that uses a customized pretrained Qwen2.5-Coder 7B model through Ollama to generate synthesizable HDL from natural-language specifications. It integrates deterministic HDL compilation, simulation, independent benchmark tests, bounded AI correction attempts and generic synthesis.

## Architecture

Specification → AI RTL generation and testbench preparation → architecture checks → Icarus Verilog compilation → VVP functional simulation → targeted correction on failure → Yosys synthesis on simulation success → downloadable results.

## Installation (macOS)

Install Homebrew if necessary (the setup script can install it). From the repository directory in Terminal:

```bash
bash setup.command
ollama pull qwen2.5-coder:7b
ollama create fpga-ai -f Modelfile
bash launch.command
```

The setup script installs Python 3.12, Icarus Verilog, Yosys, Ollama, and Streamlit. The 7B model is the configuration used for the 16 GB Mac prototype; users with less RAM may instead use `qwen2.5-coder:3b` in the sidebar or change the Modelfile base model before creating the custom model. The launcher opens a local application at http://localhost:8501. If Ollama is not running, start it before generation.

## Usage

1. Choose the Ollama model `fpga-ai` in the sidebar.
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

- `engine.py`: AI requests, structured output, validation, independent testbenches, simulation, correction and synthesis.
- `app.py`: Streamlit interface and result management.
- `Modelfile`: custom Ollama configuration.
- `requirements.txt`, `setup.command`, `launch.command`: environment and startup.

Third-party tools and the base model retain their respective licenses. This repository does not redistribute model weights or tool binaries.