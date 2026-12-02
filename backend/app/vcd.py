"""Streaming VCD parser -> compact JSON for the waveform viewer."""
from __future__ import annotations

from pathlib import Path

MAX_CHANGES = 2_000_000


def parse_vcd(path: Path) -> dict:
    scope: list[str] = []
    signals: list[dict] = []
    by_code: dict[str, list] = {}
    timescale = ""
    t = 0
    end = 0
    total = 0
    truncated = False
    in_defs = True
    with open(path, "r", errors="replace") as f:
        pending_ts = False
        for raw in f:
            line = raw.strip()
            if not line:
                continue
            if in_defs:
                if pending_ts:
                    timescale = (timescale + " " + line.replace("$end", "")).strip()
                    pending_ts = "$end" not in line
                    continue
                if line.startswith("$timescale"):
                    body = line[len("$timescale"):].replace("$end", "").strip()
                    timescale = body
                    pending_ts = "$end" not in line
                elif line.startswith("$scope"):
                    parts = line.split()
                    scope.append(parts[2] if len(parts) > 2 else "?")
                elif line.startswith("$upscope"):
                    if scope:
                        scope.pop()
                elif line.startswith("$var"):
                    p = line.split()
                    # $var type size code name [index] $end
                    if len(p) >= 6:
                        kind, size, code = p[1], int(p[2]), p[3]
                        toks = p[4:-1] if p[-1] == "$end" else p[4:]
                        if len(toks) > 1 and toks[-1].startswith("["):
                            toks = toks[:-1]
                        name = " ".join(toks)
                        signals.append({"code": code, "name": name, "path": ".".join(scope), "width": size, "kind": kind})
                        by_code.setdefault(code, [])
                elif line.startswith("$enddefinitions"):
                    in_defs = False
                continue
            c = line[0]
            if c == "#":
                try:
                    t = int(line[1:])
                    end = max(end, t)
                except ValueError:
                    pass
            elif c in "01xXzZ":
                code = line[1:]
                if code in by_code and total < MAX_CHANGES:
                    by_code[code].append([t, c.lower()])
                    total += 1
                elif total >= MAX_CHANGES:
                    truncated = True
            elif c in "bBrR":
                sp = line.split()
                if len(sp) == 2 and sp[1] in by_code and total < MAX_CHANGES:
                    v = sp[0][1:].lower() if c in "bB" else sp[0][1:]
                    by_code[sp[1]].append([t, v])
                    total += 1
                elif total >= MAX_CHANGES:
                    truncated = True
    return {"timescale": timescale, "end_time": end, "signals": signals, "changes": by_code, "truncated": truncated,
            "change_count": total}


def value_at(changes: list, t: int) -> str | None:
    lo, hi, ans = 0, len(changes) - 1, None
    while lo <= hi:
        mid = (lo + hi) // 2
        if changes[mid][0] <= t:
            ans = changes[mid][1]
            lo = mid + 1
        else:
            hi = mid - 1
    return ans
