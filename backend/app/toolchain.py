"""Compile / simulate / synthesize services. All functions operate on an in-memory file map so the
AI agent can verify *proposed* (unsaved) changes exactly like saved ones."""
from __future__ import annotations

import json
import re
import shutil
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import store
from .config import settings, tool_path
from .hdl import parse_project, rtl_files, tb_files, find_tops, is_testbench_path
from .sandbox import run_tool, stop_run, runner_mode

_pool = ThreadPoolExecutor(max_workers=4)
DIAG_RE = re.compile(r"^(?P<file>[^\s:][^:]*?):(?P<line>\d+):(?:(?P<col>\d+):)?\s*(?:(?P<sev>error|warning|sorry|note|Error|Warning|ERROR|WARNING):\s*)?(?P<msg>.*)$")


def tool_status() -> dict:
    out = {}
    for t in ("iverilog", "vvp", "yosys"):
        p = tool_path(t)
        out[t] = {"installed": bool(p), "path": p}
    return out


def run_dir(run_id: str) -> Path:
    return settings.runs_dir / run_id


def _write_work(files: dict[str, str], work: Path, only: list[str] | None = None) -> None:
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    for p, c in files.items():
        if only is not None and p not in only and not p.lower().endswith((".vh", ".svh", ".mem", ".hex")):
            continue
        dst = work / p
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_text(c)


SAFETY_PATTERNS = [
    (re.compile(r"\$system\b"), "$system is not allowed"),
    (re.compile(r"\$(fopen|readmemh|readmemb|fscanf|fgets|dumpfile)\s*\(\s*\"(/|[^\"]*\.\.)"), "absolute or parent-relative file paths are not allowed"),
    (re.compile(r"`include\s+\"(/|[^\"]*\.\.)"), "absolute or parent-relative `include paths are not allowed"),
    (re.compile(r"\$(fopen|fwrite|fdisplay)\b.*"), None),  # placeholder, handled below
]


def safety_check(files: dict[str, str]) -> list[dict]:
    diags = []
    for path, text in files.items():
        if not path.lower().endswith((".v", ".sv", ".vh", ".svh")):
            continue
        for i, ln in enumerate(text.splitlines(), 1):
            code = ln.split("//")[0]
            for rx, msg in SAFETY_PATTERNS[:3]:
                if rx.search(code):
                    diags.append({"file": path, "line": i, "col": 0, "severity": "error", "message": f"Blocked by sandbox policy: {msg}"})
    return diags


def parse_diagnostics(log: str, known: set[str] | None = None) -> list[dict]:
    diags = []
    for ln in log.splitlines():
        m = DIAG_RE.match(ln.strip())
        if not m:
            ym = re.match(r"^(ERROR|Warning|WARNING):\s*(.*)$", ln.strip())
            if ym:
                diags.append({"file": None, "line": 0, "col": 0, "severity": "error" if ym.group(1) == "ERROR" else "warning", "message": ym.group(2)})
            continue
        f = m.group("file")
        if known is not None and f not in known:
            continue
        sev = (m.group("sev") or "").lower()
        msg = m.group("msg").strip()
        if not sev:
            sev = "error" if re.search(r"syntax error|error", msg, re.I) else "note"
        if sev == "sorry":
            sev = "error"
        diags.append({"file": f, "line": int(m.group("line")), "col": int(m.group("col") or 0), "severity": sev, "message": msg or "(no message)"})
    return diags


def pick_top(files: dict[str, str], tb_path: str) -> str | None:
    mods = [m for m in parse_project({tb_path: files[tb_path]})]
    if not mods:
        return None
    for m in mods:
        if m.is_testbench:
            return m.name
    for m in mods:
        if not m.ports:
            return m.name
    return mods[0].name


def default_testbench(files: dict[str, str], preferred: str | None = None) -> str | None:
    if preferred and preferred in files:
        return preferred
    tbs = tb_files(files)
    return tbs[0] if tbs else None


def _sources(files: dict[str, str], tb: str | None) -> list[str]:
    srcs = rtl_files(files)
    if tb:
        srcs = srcs + [tb]
    return srcs


def do_compile(files: dict[str, str], testbench: str | None, run_id: str, build: bool = True) -> dict:
    t0 = time.time()
    work = run_dir(run_id) / "work"
    unsafe = safety_check(files)
    if unsafe:
        return {"ok": False, "diagnostics": unsafe, "log": "\n".join(d["message"] for d in unsafe), "top": None, "duration": 0, "testbench": testbench}
    srcs = _sources(files, testbench)
    if not srcs:
        return {"ok": False, "diagnostics": [{"file": None, "line": 0, "col": 0, "severity": "error", "message": "No Verilog/SystemVerilog source files in project"}],
                "log": "No sources", "top": None, "duration": 0, "testbench": testbench}
    _write_work(files, work, only=srcs)
    top = pick_top(files, testbench) if testbench else None
    extra: list[str] = []
    if testbench and top and "$dumpfile" not in files[testbench]:
        (work / "_auto_dump.sv").write_text(f'`timescale 1ns/1ps\nmodule _auto_dump; initial begin $dumpfile("auto.vcd"); $dumpvars(0, {top}); end endmodule\n')
        extra = ["_auto_dump.sv"]
    argv = ["iverilog", "-g2012", "-Wall"]
    if top:
        argv += ["-s", top] + (["-s", "_auto_dump"] if extra else []) + ["-o", "sim.vvp"]
    else:
        argv += ["-tnull"]
    argv += srcs + extra
    res = run_tool(argv, work, settings.compile_timeout, run_id)
    diags = parse_diagnostics(res.output, set(srcs))
    ok = res.rc == 0 and not res.missing_tool and not any(d["severity"] == "error" for d in diags)
    return {"ok": ok, "diagnostics": diags, "log": res.output, "top": top, "duration": round(time.time() - t0, 3), "testbench": testbench,
            "command": " ".join(argv), "missing_tool": res.missing_tool, "stopped": res.stopped, "timed_out": res.timed_out, "runner": res.runner}


def classify_sim(rc: int, log: str) -> tuple[str, str]:
    """Return (status, reason). The testbench convention is to print TESTS_PASSED on success."""
    lines = [l.strip() for l in log.splitlines()]
    if any(l == "TESTS_PASSED" or l.startswith("TESTS_PASSED") for l in lines) and rc == 0 and not any(re.search(r"\bFAIL(ED)?\b|\bERROR\b", l) for l in lines):
        return "passed", "Testbench printed TESTS_PASSED"
    if rc != 0:
        return "failed", f"vvp exited with code {rc}"
    if any(re.search(r"\bFAIL(ED)?\b|\bERROR\b|\$fatal|assertion", l, re.I) for l in lines):
        return "failed", "Failure message in simulation output"
    return "completed", "Simulation finished without a TESTS_PASSED marker; no pass/fail verdict"


def do_simulate(files: dict[str, str], testbench: str | None, run_id: str) -> dict:
    tb = testbench
    if not tb:
        return {"ok": False, "status": "error", "compile": None, "log": "", "diagnostics": [{"file": None, "line": 0, "col": 0, "severity": "error",
                "message": "No testbench found. Add a testbench under tb/ (module with no ports) and select it."}], "vcd": None}
    if tb not in files:
        return {"ok": False, "status": "error", "compile": None, "log": "", "diagnostics": [{"file": tb, "line": 0, "col": 0, "severity": "error", "message": f"Testbench {tb} not found"}], "vcd": None}
    comp = do_compile(files, tb, run_id)
    if not comp["ok"] or not comp["top"]:
        status = "stopped" if comp.get("stopped") else "compile_error"
        return {"ok": False, "status": status, "compile": comp, "log": comp["log"], "diagnostics": comp["diagnostics"], "vcd": None, "testbench": tb}
    work = run_dir(run_id) / "work"
    t0 = time.time()
    res = run_tool(["vvp", "-n", "sim.vvp"], work, settings.sim_timeout, run_id)
    dur = round(time.time() - t0, 3)
    log = comp["log"].strip() + ("\n" if comp["log"].strip() else "") + res.output
    vcds = sorted(work.glob("*.vcd"), key=lambda p: p.stat().st_mtime, reverse=True)
    vcd = None
    if vcds:
        dest = run_dir(run_id) / "wave.vcd"
        shutil.move(str(vcds[0]), dest)
        vcd = {"file": "wave.vcd", "size": dest.stat().st_size}
    if res.stopped:
        status, reason = "stopped", "Stopped by user"
    elif res.timed_out:
        status, reason = "timeout", f"Exceeded {settings.sim_timeout}s (testbench may be missing $finish)"
    elif res.missing_tool:
        status, reason = "error", res.output
    elif res.rc in (-25, 153):  # SIGXFSZ: output file size rlimit
        status, reason = "failed", f"Simulation output exceeded the {settings.max_vcd_bytes // 1048576} MB file limit (waveform too large; shorten the run or dump fewer signals)"
        log += f"\n[{reason}]"
    else:
        status, reason = classify_sim(res.rc, res.output)
    shutil.rmtree(work, ignore_errors=True)
    return {"ok": status in ("passed", "completed"), "status": status, "reason": reason, "log": log, "diagnostics": comp["diagnostics"],
            "vcd": vcd, "duration": dur, "testbench": tb, "top": comp["top"], "compile": {k: comp[k] for k in ("ok", "duration", "command")}}


# ---------------- synthesis ----------------
TARGETS = {
    "generic": {"label": "Generic gates (yosys synth)", "cmd": "synth -flatten -top {top}"},
    "ice40": {"label": "Lattice iCE40 (synth_ice40)", "cmd": "synth_ice40 -flatten -top {top}"},
    "xilinx": {"label": "Xilinx 7-series (synth_xilinx)", "cmd": "synth_xilinx -flatten -top {top}"},
}


def _count(types: dict, pattern: str) -> int:
    rx = re.compile(pattern)
    return sum(int(v) for k, v in types.items() if rx.fullmatch(k.lstrip("\\")))


def resource_summary(target: str, types: dict, total_cells: int) -> list[dict]:
    """Every row says where the number comes from. Nothing is estimated beyond what yosys reports."""
    U = "unsupported"
    if target == "ice40":
        rows = [("LUTs", _count(types, r"SB_LUT4"), "tool report"), ("Flip-flops", _count(types, r"SB_DFF\w*"), "tool report"),
                ("BRAM (4K blocks)", _count(types, r"SB_RAM40_4K\w*"), "tool report"), ("DSP blocks", _count(types, r"SB_MAC16"), "tool report"),
                ("Carry cells", _count(types, r"SB_CARRY"), "tool report")]
    elif target == "xilinx":
        rows = [("LUTs", _count(types, r"LUT[1-6]"), "tool report"), ("Flip-flops", _count(types, r"FD[CPRS]E?"), "tool report"),
                ("BRAM (18K/36K)", _count(types, r"RAMB(18|36)E1\w*"), "tool report"), ("DSP blocks", _count(types, r"DSP48E1"), "tool report"),
                ("Carry (CARRY4)", _count(types, r"CARRY4"), "tool report")]
    else:
        rows = [("LUTs", None, U), ("Flip-flops", _count(types, r"\$_(S?DFF\w*|ALDFF\w*|DFFSR\w*|DLATCH\w*)"), "tool report (gate-level cells)"),
                ("BRAM", None, U), ("DSP blocks", None, U)]
    out = [{"name": n, "value": v, "source": s} for n, v, s in rows]
    out.append({"name": "Total mapped cells", "value": total_cells, "source": "tool report"})
    return out


def do_synthesize(files: dict[str, str], top: str | None, target: str, run_id: str) -> dict:
    t0 = time.time()
    target = target if target in TARGETS else "generic"
    work = run_dir(run_id) / "work"
    srcs = rtl_files(files)
    if not srcs:
        return {"ok": False, "status": "error", "log": "No RTL sources to synthesize", "diagnostics": [], "resources": [], "target": target}
    unsafe = safety_check(files)
    if unsafe:
        return {"ok": False, "status": "error", "log": unsafe[0]["message"], "diagnostics": unsafe, "resources": [], "target": target}
    mods = parse_project({p: files[p] for p in srcs})
    if not top:
        tops = find_tops(mods)
        top = tops[0] if tops else (mods[0].name if mods else None)
    if not top:
        return {"ok": False, "status": "error", "log": "No module found", "diagnostics": [], "resources": [], "target": target}
    if not re.fullmatch(r"[A-Za-z_][\w$]*", top):
        return {"ok": False, "status": "error", "log": "Invalid top module name", "diagnostics": [], "resources": [], "target": target}
    _write_work(files, work, only=srcs)
    script = "; ".join([
        "read_verilog -sv " + " ".join(srcs),
        f"hierarchy -check -top {top}",
        TARGETS[target]["cmd"].format(top=top),
        "tee -q -o stat.json stat -json",
        "tee -o stat.txt stat",
        *(["ltp -noff"] if target == "generic" else []),  # ltp only understands yosys-internal FF cells
        "write_verilog -noattr netlist.v",
    ])
    res = run_tool(["yosys", "-q", "-l", "yosys.log", "-p", script], work, settings.synth_timeout, run_id)
    logf = work / "yosys.log"
    log = logf.read_text(errors="replace") if logf.exists() else res.output
    if res.output.strip() and res.output.strip() not in log:
        log = res.output + "\n" + log
    diags = parse_diagnostics(log, set(srcs))
    if res.missing_tool:
        return {"ok": False, "status": "error", "log": res.output, "diagnostics": [], "resources": [], "target": target, "missing_tool": "yosys"}
    types: dict = {}
    total = 0
    sj = work / "stat.json"
    if res.rc == 0 and sj.exists():
        try:
            data = json.loads(sj.read_text())
            d = data.get("design") or (data.get("modules") or {}).get("\\" + top) or next(iter((data.get("modules") or {}).values()), {})
            types = d.get("num_cells_by_type") or {}
            total = int(d.get("num_cells", sum(int(v) for v in types.values())))
        except Exception as e:  # noqa: BLE001
            log += f"\n[could not parse stat.json: {e}]"
    ltp = None
    m = re.search(r"Longest topological path in \S+ \(length=(\d+)\)", log)
    if m:
        ltp = int(m.group(1))
    netlist = None
    stat_txt = (work / "stat.txt").read_text(errors="replace") if (work / "stat.txt").exists() else ""
    if (work / "netlist.v").exists():
        shutil.copy(work / "netlist.v", run_dir(run_id) / "netlist.v")
        netlist = {"file": "netlist.v", "size": (work / "netlist.v").stat().st_size}
    shutil.rmtree(work, ignore_errors=True)
    if res.stopped:
        status = "stopped"
    elif res.timed_out:
        status = "timeout"
    else:
        status = "passed" if res.rc == 0 else "failed"
    return {"ok": status == "passed", "status": status, "top": top, "target": target, "target_label": TARGETS[target]["label"], "log": log, "diagnostics": diags,
            "cells_by_type": types, "resources": resource_summary(target, types, total) if status == "passed" else [],
            "timing": {"logic_depth": ltp, "fmax": None,
                       "depth_note": None if target == "generic" else "Logic depth is only reported for the generic target (yosys ltp does not understand vendor FF primitives).",
                       "note": "Yosys alone cannot report Fmax or slack: that requires place-and-route (e.g. nextpnr), which is not integrated. 'logic_depth' is yosys's longest topological path (cell levels), not nanoseconds."},
            "stat_text": stat_txt, "netlist": netlist, "duration": round(time.time() - t0, 3)}


# ---------------- run orchestration ----------------
def _status_of(kind: str, r: dict) -> str:
    return r.get("status") or ("passed" if r.get("ok") else "failed")


def summarize(kind: str, r: dict) -> dict:
    diags = r.get("diagnostics") or []
    s = {"errors": sum(1 for d in diags if d["severity"] == "error"), "warnings": sum(1 for d in diags if d["severity"] == "warning"),
         "duration": r.get("duration")}
    if kind == "simulate":
        s.update(testbench=r.get("testbench"), vcd=r.get("vcd"), reason=r.get("reason"), top=r.get("top"))
    if kind == "synthesize":
        s.update(top=r.get("top"), target=r.get("target"), resources=r.get("resources"), timing=r.get("timing"), netlist=r.get("netlist"), cells_by_type=r.get("cells_by_type"))
    if kind == "compile":
        s.update(testbench=r.get("testbench"), top=r.get("top"))
    return s


def execute(pid: str, kind: str, files: dict[str, str], run_id: str, testbench: str | None = None, top: str | None = None, target: str = "generic") -> dict:
    try:
        if kind == "compile":
            r = do_compile(files, testbench, run_id)
            r["status"] = "stopped" if r.get("stopped") else ("passed" if r["ok"] else "failed")
        elif kind == "simulate":
            r = do_simulate(files, testbench, run_id)
        elif kind == "synthesize":
            r = do_synthesize(files, top, target, run_id)
        else:
            raise ValueError(kind)
    except Exception as e:  # noqa: BLE001 - never leave a run stuck in "running"
        r = {"ok": False, "status": "error", "log": f"Internal error: {e}", "diagnostics": []}
    status = _status_of(kind, r)
    store.finish_run(run_id, status, summarize(kind, r), r.get("log", ""))
    # persist structured diagnostics for the Problems panel
    (run_dir(run_id)).mkdir(parents=True, exist_ok=True)
    (run_dir(run_id) / "result.json").write_text(json.dumps({k: v for k, v in r.items() if k != "log"}, default=str))
    return r


def submit(pid: str, kind: str, files: dict[str, str], **kw) -> str:
    run_id = store.create_run(pid, kind, files, {k: v for k, v in kw.items() if v is not None})
    _pool.submit(execute, pid, kind, files, run_id, **kw)
    return run_id


def run_result(run_id: str) -> dict:
    f = run_dir(run_id) / "result.json"
    return json.loads(f.read_text()) if f.exists() else {}


def stop(run_id: str) -> bool:
    return stop_run(run_id)
