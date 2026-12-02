"""Tool-using hardware engineering agent.

The agent never edits the user's files directly. It works on a *staged copy*; compile / simulate /
synthesize run against that copy in the sandbox; at the end the net change is stored as a Proposal
the user can review, apply, or reject.
"""
from __future__ import annotations

import difflib
import json
import time
from typing import Iterator

from . import store, toolchain
from .hdl import parse_project, rtl_files, tb_files
from .llm import LLM, LLMError, OpenAICompatLLM
from .config import settings
from .vcd import parse_vcd, value_at
from pathlib import Path

MAX_TOOL_CHARS = 4500

SYSTEM = """You are the AI hardware engineer inside AI FPGA Studio. You design, verify and debug Verilog/SystemVerilog for FPGAs using real tools (Icarus Verilog, Yosys) through function calls.

Rules:
- Work on the existing project. Read files before editing them. Prefer edit_file for small changes; do not regenerate files that do not need to change. Preserve existing behaviour and interfaces unless asked.
- RTL goes in rtl/, testbenches in tb/, notes in docs/. Testbenches must be self-checking, include $dumpfile("wave.vcd"); $dumpvars(0, <tb>);, print "TESTS_PASSED" only if every check passed, print "FAIL: ..." for failures, and call $finish.
- Your edits are staged, not saved. After changing RTL or testbench, call compile, then simulate. If either fails, read the diagnostics, fix, and re-run. Never claim a result you did not obtain from a tool.
- Do not invent synthesis or timing numbers; call synthesize and report what it returns. Yosys cannot report Fmax.
- Write brief engineering notes between tool calls (one sentence, e.g. "Compilation failed: undeclared signal 'cnt_next'."). Do not reveal long internal reasoning.
- Avoid SystemVerilog reserved words as identifiers (e.g. matches, final, bit, type).
- When finished, give a short summary: what changed, what was verified (and how), and any limitation. The user will review and apply your staged changes."""


def _fn(name: str, desc: str, props: dict, required: list[str] | None = None) -> dict:
    return {"type": "function", "function": {"name": name, "description": desc,
            "parameters": {"type": "object", "properties": props, "required": required or []}}}


S = {"type": "string"}
TOOLS = [
    _fn("get_project_context", "Structured summary of the project: modules, ports, hierarchy, clocks/resets, verification and synthesis status.", {}),
    _fn("list_files", "List all project files (staged view).", {}),
    _fn("read_file", "Read a project file.", {"path": S}, ["path"]),
    _fn("write_file", "Create a file or fully replace its content (staged).", {"path": S, "content": S}, ["path", "content"]),
    _fn("edit_file", "Replace one exact, unique occurrence of old_text with new_text in a file (staged).", {"path": S, "old_text": S, "new_text": S}, ["path", "old_text", "new_text"]),
    _fn("delete_file", "Delete a file (staged).", {"path": S}, ["path"]),
    _fn("scaffold_testbench", "Generate a self-checking testbench skeleton (clock, reset, DUT instance, dump, pass marker) for a module. Returns text; you then adapt it and write_file it.", {"module": S}, ["module"]),
    _fn("compile", "Compile RTL (+ optional testbench) with Icarus Verilog. Returns diagnostics with file/line.", {"testbench": {"type": "string", "description": "path of testbench; omit to lint RTL only"}}),
    _fn("simulate", "Compile and run a testbench with vvp. Returns pass/fail verdict, log and a run_id for waveform inspection.", {"testbench": S}),
    _fn("inspect_waveform", "Query the VCD of a simulation run: signal values at a time or transitions in a window.",
        {"run_id": S, "signals": {"type": "array", "items": S, "description": "signal names (e.g. 'count' or 'tb.dut.count'); empty = list available signals"},
         "t_start": {"type": "integer"}, "t_end": {"type": "integer"}}, ["run_id"]),
    _fn("synthesize", "Run Yosys synthesis. target: generic | ice40 | xilinx. Returns real cell counts and logic depth.", {"top": S, "target": S}),
]


def _trunc(s: str, n: int = MAX_TOOL_CHARS) -> str:
    return s if len(s) <= n else s[:n // 2] + f"\n...[{len(s) - n} chars truncated]...\n" + s[-n // 2:]


def scaffold_tb(files: dict[str, str], module: str) -> str:
    mods = {m.name: m for m in parse_project(files)}
    if module not in mods:
        return f"ERROR: module '{module}' not found. Known: {', '.join(mods) or 'none'}"
    m = mods[module]
    decl, conns = [], []
    clk = next((p.name for p in m.ports if p.role == "clock"), None)
    rst = next((p.name for p in m.ports if p.role == "reset"), None)
    for p in m.ports:
        w = (p.width + " ") if p.width else ""
        if p.direction == "input":
            init = " = 0" if p.name not in (rst,) else (" = 0" if "n" in p.name.lower().replace("reset", "").replace("rst", "") else " = 1")
            decl.append(f"    reg {w}{p.name}{init};")
        else:
            decl.append(f"    wire {w}{p.name};")
        conns.append(f"        .{p.name}({p.name})")
    tbn = f"{module}_tb"
    lparams = [f"    localparam {k} = {v};" for k, v in m.params.items()]
    lines = ["`timescale 1ns/1ps", f"module {tbn};", *lparams, *decl, "    integer errors = 0;", "    integer checks = 0;   // increment for every comparison you add", "",
             f"    {module} #(" + ", ".join(f".{k}({k})" for k in m.params) + ") dut (" if m.params else f"    {module} dut (", ",\n".join(conns), "    );", ""]
    if clk:
        lines += [f"    always #5 {clk} = ~{clk};", ""]
    lines += ["    initial begin", f'        $dumpfile("wave.vcd"); $dumpvars(0, {tbn});']
    if rst:
        active_low = rst.lower().endswith("n") or rst.lower().endswith("_n")
        lines += [f"        {rst} = {0 if active_low else 1};", f"        repeat (3) @(posedge {clk or 'clk'});", f"        @(negedge {clk or 'clk'}); {rst} = {1 if active_low else 0};"]
    lines += ["        // TODO: drive stimulus and compare outputs against expected values.",
              '        // On mismatch: $display("FAIL: ..."); errors = errors + 1;',
              '        if (checks == 0) $display("FAIL: testbench has no checks yet");',
              '        else if (errors == 0) $display("TESTS_PASSED"); else $display("FAIL: %0d errors", errors);', "        $finish;", "    end", "endmodule", ""]
    return "\n".join(lines)


class Agent:
    def __init__(self, pid: str, llm: LLM | None = None):
        self.pid = pid
        self.llm = llm or OpenAICompatLLM()
        self.base = store.get_files(pid)
        self.files = dict(self.base)
        self.runs: dict[str, dict] = {}   # kind -> {status, state_hash, run_id, summary}
        self.waves: dict[str, Path] = {}

    # ---- tool implementations ----
    def _record(self, kind: str, rid: str, status: str, summary: dict) -> None:
        self.runs[kind] = {"run_id": rid, "status": status, "state_hash": store.hash_files(self.files), "summary": summary}

    def _run(self, kind: str, **kw) -> tuple[str, dict]:
        rid = store.create_run(self.pid, kind, self.files, {"origin": "agent", **{k: v for k, v in kw.items() if v}})
        r = toolchain.execute(self.pid, kind, self.files, rid, **kw)
        self._record(kind, rid, r.get("status", "failed"), toolchain.summarize(kind, r))
        return rid, r

    def call(self, name: str, a: dict) -> str:
        if "_parse_error" in a:
            return "ERROR: invalid JSON arguments: " + str(a["_parse_error"])[:200]
        try:
            fn = getattr(self, "t_" + name, None)
            if not fn:
                return f"ERROR: unknown tool {name}"
            return _trunc(fn(**a))
        except TypeError as e:
            return f"ERROR: bad arguments for {name}: {e}"
        except store.StoreError as e:
            return f"ERROR: {e}"

    def t_get_project_context(self) -> str:
        ctx = store.build_context(self.pid)
        h = parse_project(self.files)
        ctx["modules"] = [{"name": m.name, "file": m.file, "testbench": m.is_testbench,
                           "ports": [f"{p.direction} {p.width} {p.name}".replace("  ", " ") for p in m.ports],
                           "instances": [f"{i.module} {i.name}" for i in m.instances]} for m in h]
        ctx["testbench_files"] = tb_files(self.files)
        ctx.pop("verification", None); ctx.pop("synthesis", None)
        ctx["staged_runs"] = {k: {"status": v["status"], "current": v["state_hash"] == store.hash_files(self.files)} for k, v in self.runs.items()}
        return json.dumps(ctx, indent=1)

    def t_list_files(self) -> str:
        return "\n".join(f"{p} ({len(c)} bytes){'  [modified]' if self.base.get(p) != c else ''}" for p, c in sorted(self.files.items())) or "(empty project)"

    def t_read_file(self, path: str) -> str:
        if path not in self.files:
            return f"ERROR: {path} not found. Use list_files."
        return "\n".join(f"{i:4d}  {l}" for i, l in enumerate(self.files[path].splitlines(), 1))

    def t_write_file(self, path: str, content: str) -> str:
        path = store.norm_path(path)
        if len(content) > store.MAX_FILE:
            return "ERROR: file too large"
        existed = path in self.files
        self.files[path] = content if content.endswith("\n") else content + "\n"
        return f"{'Replaced' if existed else 'Created'} {path} ({len(content.splitlines())} lines) [staged]"

    def t_edit_file(self, path: str, old_text: str, new_text: str) -> str:
        if path not in self.files:
            return f"ERROR: {path} not found"
        n = self.files[path].count(old_text)
        if n == 0:
            return "ERROR: old_text not found (must match exactly, including whitespace). Re-read the file."
        if n > 1:
            return f"ERROR: old_text matches {n} places; include more context to make it unique."
        self.files[path] = self.files[path].replace(old_text, new_text)
        return f"Edited {path} [staged]"

    def t_delete_file(self, path: str) -> str:
        if path not in self.files:
            return f"ERROR: {path} not found"
        del self.files[path]
        return f"Deleted {path} [staged]"

    def t_scaffold_testbench(self, module: str) -> str:
        return scaffold_tb(self.files, module)

    def _tb(self, tb: str | None) -> str | None:
        return tb or toolchain.default_testbench(self.files, (store.project_dict(store.project_row(self.pid))["config"] or {}).get("top_tb"))

    def t_compile(self, testbench: str | None = None) -> str:
        rid, r = self._run("compile", testbench=testbench or None)
        d = r["diagnostics"]
        head = f"compile {'OK' if r['ok'] else 'FAILED'} (errors={sum(x['severity']=='error' for x in d)}, warnings={sum(x['severity']=='warning' for x in d)})"
        if r.get("missing_tool"):
            head += f"\nTool missing: {r['missing_tool']}"
        return head + "\n" + "\n".join(f"{x['severity']} {x['file']}:{x['line']}: {x['message']}" for x in d[:40]) + ("\n--- raw ---\n" + r["log"][:1500] if not r["ok"] and not d else "")

    def t_simulate(self, testbench: str | None = None) -> str:
        tb = self._tb(testbench)
        rid, r = self._run("simulate", testbench=tb)
        if r.get("vcd"):
            self.waves[rid] = toolchain.run_dir(rid) / r["vcd"]["file"]
        errs = [x for x in r.get("diagnostics", []) if x["severity"] == "error"]
        out = f"simulate status={r['status']} run_id={rid}" + (f" reason={r.get('reason')}" if r.get("reason") else "")
        if r["status"] == "compile_error":
            out += "\n" + "\n".join(f"error {x['file']}:{x['line']}: {x['message']}" for x in errs[:30])
        else:
            out += "\n--- simulation output ---\n" + r["log"][-3500:]
        return out

    def t_inspect_waveform(self, run_id: str, signals: list[str] | None = None, t_start: int = 0, t_end: int | None = None) -> str:
        p = self.waves.get(run_id) or (toolchain.run_dir(run_id) / "wave.vcd")
        if not p.exists():
            return "ERROR: no waveform for that run_id"
        w = parse_vcd(p)
        by_name: dict[str, list[dict]] = {}
        for s in w["signals"]:
            by_name.setdefault(s["name"], []).append(s)
            by_name.setdefault(f'{s["path"]}.{s["name"]}', []).append(s)
        if not signals:
            return f"timescale={w['timescale']} end_time={w['end_time']}\n" + "\n".join(f"{s['path']}.{s['name']} [{s['width']}]" for s in w["signals"][:120])
        t_end = w["end_time"] if t_end is None else t_end
        out = [f"timescale={w['timescale']} window=[{t_start},{t_end}]"]
        for n in signals:
            for s in by_name.get(n, [])[:1] or []:
                ch = w["changes"][s["code"]]
                win = [c for c in ch if t_start <= c[0] <= t_end]
                out.append(f"{s['path']}.{s['name']}[{s['width']}] at {t_start}={value_at(ch, t_start)}; {len(win)} transitions: " +
                           " ".join(f"@{t}={v}" for t, v in win[:40]) + (" ..." if len(win) > 40 else ""))
            if n not in by_name:
                out.append(f"{n}: signal not found")
        return "\n".join(out)

    def t_synthesize(self, top: str | None = None, target: str = "generic") -> str:
        rid, r = self._run("synthesize", top=top or None, target=target or "generic")
        if r["status"] != "passed":
            return f"synthesis {r['status']}\n" + "\n".join(f"{x['severity']} {x['file']}:{x['line']}: {x['message']}" for x in r.get("diagnostics", [])[:20]) + "\n" + r["log"][-1500:]
        res = "\n".join(f"{x['name']}: {x['value'] if x['value'] is not None else 'n/a'} ({x['source']})" for x in r["resources"])
        return f"synthesis passed top={r['top']} target={r['target_label']}\n{res}\nlogic_depth(cell levels, not ns)={r['timing']['logic_depth']}\n{r['timing']['note']}"

    # ---- main loop ----
    def changes(self) -> list[dict]:
        out = []
        for p in sorted(set(self.base) | set(self.files)):
            b, a = self.base.get(p), self.files.get(p)
            if b == a:
                continue
            op = "create" if b is None else "delete" if a is None else "modify"
            diff = "".join(difflib.unified_diff((b or "").splitlines(True), (a or "").splitlines(True), f"a/{p}", f"b/{p}", n=3))
            out.append({"op": op, "path": p, "before": b, "after": a, "diff": diff})
        return out

    def run(self, user_message: str, history: list[dict]) -> Iterator[dict]:
        t0 = time.time()
        sys_prompt = SYSTEM + "\n\nCurrent project context:\n" + self.t_get_project_context()
        msgs: list[dict] = [{"role": "system", "content": sys_prompt}, *history, {"role": "user", "content": user_message}]
        final_text = ""
        malformed = 0
        for step in range(settings.ai_max_steps):
            if time.time() - t0 > settings.ai_max_seconds:
                yield {"type": "note", "text": f"Stopped: time limit of {settings.ai_max_seconds}s reached."}
                break
            try:
                resp = self.llm.chat(msgs, TOOLS)
            except LLMError as e:
                if "tool_use_failed" in str(e) and malformed < 3:
                    malformed += 1
                    yield {"type": "note", "text": f"The model produced a malformed tool call; asking it to retry ({malformed}/3)."}
                    msgs.append({"role": "user", "content": "Your last tool call was rejected because its JSON arguments were malformed (likely unescaped newlines or quotes in a long string). Retry with valid JSON: prefer write_file with the full file content, or a smaller edit_file."})
                    continue
                yield {"type": "error", "text": str(e)}
                break  # keep any staged work as a proposal below
            text, calls = resp["content"].strip(), resp["tool_calls"]
            asst: dict = {"role": "assistant", "content": text or None}
            if calls:
                asst["tool_calls"] = [{"id": c["id"], "type": "function", "function": {"name": c["name"], "arguments": json.dumps(c["arguments"])}} for c in calls]
            msgs.append(asst)
            if text:
                yield {"type": "text" if not calls else "note", "text": text}
            if not calls:
                final_text = text
                break
            for c in calls:
                cid = f"{step}-{c['id']}"
                yield {"type": "tool_start", "id": cid, "name": c["name"], "args": {k: (v if len(str(v)) < 200 else str(v)[:200] + "…") for k, v in c["arguments"].items()}}
                t1 = time.time()
                result = self.call(c["name"], c["arguments"])
                ok = not result.startswith("ERROR") and not any(result.startswith(x) for x in ("compile FAILED", "simulate status=compile_error", "simulate status=failed", "simulate status=timeout", "synthesis failed", "synthesis error"))
                yield {"type": "tool_result", "id": cid, "name": c["name"], "ok": ok, "ms": int((time.time() - t1) * 1000), "output": result[:2500]}
                msgs.append({"role": "tool", "tool_call_id": c["id"], "content": result})
        else:
            yield {"type": "note", "text": f"Stopped: step limit of {settings.ai_max_steps} reached."}
        ch = self.changes()
        if ch:
            cur = store.hash_files(self.files)
            ver = {}
            for kind, rr in self.runs.items():
                ver[kind] = {"status": rr["status"], "run_id": rr["run_id"], "current": rr["state_hash"] == cur, "summary": rr["summary"]}
            summary = final_text.splitlines()[0][:200] if final_text else f"{len(ch)} file(s) changed"
            pr = store.create_proposal(self.pid, summary, ch, ver, store.hash_files(self.base))
            yield {"type": "proposal", "proposal": pr}
        yield {"type": "done", "text": final_text, "elapsed": round(time.time() - t0, 1)}
