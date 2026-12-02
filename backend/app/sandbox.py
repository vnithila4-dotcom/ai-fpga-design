"""Isolated tool execution.

Generated HDL is never run inside the API process. Every tool call runs as a child process in a
throw-away working directory with: a hard wall-clock timeout, CPU/file-size rlimits, a scrubbed
environment, and (when available) an OS sandbox that denies network access and writes outside the
work dir. Modes: docker (strongest) > macOS sandbox-exec > plain subprocess with limits.
"""
from __future__ import annotations

import os
import resource
import shutil
import signal
import subprocess
import threading
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from .config import settings, tool_path

_procs: dict[str, subprocess.Popen] = {}
_stopped: set[str] = set()
_plock = threading.Lock()
MAX_OUTPUT = 400_000


@dataclass
class ToolResult:
    rc: int
    output: str
    timed_out: bool = False
    stopped: bool = False
    missing_tool: str | None = None
    runner: str = "local"


def _sandbox_profile(work: Path) -> str:
    w = str(work.resolve())
    return (
        "(version 1)(allow default)(deny network*)(deny file-write*)"
        f'(allow file-write* (subpath "{w}") (literal "/dev/null") (literal "/dev/dtracehelper") (literal "/dev/tty"))'
    )


@lru_cache(maxsize=1)
def runner_mode() -> str:
    pref = settings.runner
    if pref in ("auto", "docker") and shutil.which("docker"):
        try:
            if subprocess.run(["docker", "image", "inspect", settings.docker_image], capture_output=True, timeout=10).returncode == 0:
                return "docker"
        except Exception:
            pass
        if pref == "docker":
            return "local"  # requested but unusable -> reported via /api/health
    if pref != "local" and shutil.which("sandbox-exec"):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            try:
                r = subprocess.run(["sandbox-exec", "-p", _sandbox_profile(Path(d)), "/usr/bin/true"], capture_output=True, timeout=10)
                if r.returncode == 0:
                    return "sandbox-exec"
            except Exception:
                pass
    return "local"


def _limits(cpu: int):
    def f():
        os.setsid()
        resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu + 2))
        resource.setrlimit(resource.RLIMIT_FSIZE, (settings.max_vcd_bytes, settings.max_vcd_bytes))
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    return f


def run_tool(argv: list[str], cwd: Path, timeout: int, run_id: str | None = None) -> ToolResult:
    exe = argv[0]
    path = tool_path(exe)
    if not path:
        return ToolResult(127, f"{exe}: not installed. Install it (macOS: brew install icarus-verilog yosys).", missing_tool=exe)
    mode = runner_mode()
    cwd = cwd.resolve()
    env = {"PATH": os.pathsep.join(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]), "TMPDIR": str(cwd), "LANG": "C"}
    out_file = cwd / ".tool_stdout"
    full = [path, *argv[1:]]
    if mode == "docker":
        full = ["docker", "run", "--rm", "--network", "none", "--memory", "1g", "--cpus", "2", "--pids-limit", "256",
                "-v", f"{cwd}:/work", "-w", "/work", settings.docker_image, *argv]
    elif mode == "sandbox-exec":
        full = ["sandbox-exec", "-p", _sandbox_profile(cwd), *full]
    try:
        with open(out_file, "wb") as fh:
            p = subprocess.Popen(full, cwd=cwd, env=env, stdout=fh, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                 preexec_fn=_limits(timeout + 5))
    except OSError as e:
        return ToolResult(1, f"Failed to start {exe}: {e}", runner=mode)
    if run_id:
        with _plock:
            _procs[run_id] = p
    timed_out = False
    try:
        p.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        timed_out = True
        _kill(p)
    finally:
        with _plock:
            _procs.pop(run_id or "", None)
            stopped = (run_id in _stopped) if run_id else False
            _stopped.discard(run_id or "")
    data = out_file.read_bytes() if out_file.exists() else b""
    out_file.unlink(missing_ok=True)
    text = data[:MAX_OUTPUT].decode("utf-8", "replace")
    if len(data) > MAX_OUTPUT:
        text += f"\n[output truncated: {len(data)} bytes]"
    if timed_out:
        text += f"\n[killed: exceeded {timeout}s time limit]"
    return ToolResult(p.returncode if p.returncode is not None else -1, text, timed_out, stopped, runner=mode)


def _kill(p: subprocess.Popen) -> None:
    try:
        os.killpg(p.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        p.kill()
    try:
        p.wait(timeout=5)
    except Exception:
        pass


def stop_run(run_id: str) -> bool:
    with _plock:
        p = _procs.get(run_id)
        if p:
            _stopped.add(run_id)
    if p:
        _kill(p)
        return True
    return False
