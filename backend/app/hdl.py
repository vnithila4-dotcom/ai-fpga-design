"""Lightweight Verilog/SystemVerilog structure extraction (modules, ports, instances).

This is a pragmatic regex/scanner parser, not a full elaborator: it does not expand macros or
generate blocks. Results are labelled accordingly in the UI.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field, asdict

HDL_EXT = (".v", ".sv", ".vh", ".svh")
SRC_EXT = (".v", ".sv")
KEYWORDS = {"module", "if", "else", "for", "while", "case", "begin", "end", "assign", "always", "initial", "wire", "reg", "logic",
            "input", "output", "inout", "parameter", "localparam", "function", "task", "generate", "genvar", "integer", "real"}


def strip_comments(s: str) -> str:
    def blank(m):
        return re.sub(r"[^\n]", " ", m.group())
    s = re.sub(r"/\*.*?\*/", blank, s, flags=re.S)
    return re.sub(r"//[^\n]*", blank, s)


@dataclass
class Port:
    name: str
    direction: str
    width: str = ""
    role: str = ""  # clock | reset | ""


@dataclass
class Instance:
    module: str
    name: str
    line: int
    conns: dict[str, str] = field(default_factory=dict)


@dataclass
class Module:
    name: str
    file: str
    line: int
    ports: list[Port] = field(default_factory=list)
    instances: list[Instance] = field(default_factory=list)
    params: dict[str, str] = field(default_factory=dict)
    is_testbench: bool = False

    def to_dict(self):
        return asdict(self)


def _balanced(s: str, i: int) -> int:
    """index just past the paren group starting at s[i]=='('"""
    d = 0
    for j in range(i, len(s)):
        if s[j] == "(":
            d += 1
        elif s[j] == ")":
            d -= 1
            if d == 0:
                return j + 1
    return len(s)


def _split_top(s: str) -> list[str]:
    out, d, cur = [], 0, ""
    for ch in s:
        if ch in "([{":
            d += 1
        elif ch in ")]}":
            d -= 1
        if ch == "," and d == 0:
            out.append(cur)
            cur = ""
        else:
            cur += ch
    if cur.strip():
        out.append(cur)
    return out


def _role(name: str) -> str:
    n = name.lower()
    if re.fullmatch(r"(.*_)?(clk|clock|sysclk)(_.*)?\d*", n) or n.endswith("clk"):
        return "clock"
    if re.fullmatch(r"(.*_)?(rst|reset|resetn|rstn|rst_n|reset_n|nrst)(_.*)?", n):
        return "reset"
    return ""


def _parse_ports(txt: str) -> list[Port]:
    ports, direction, width = [], "", ""
    for item in _split_top(txt):
        item = re.sub(r"\s+", " ", item.strip())
        if not item:
            continue
        m = re.match(r"(input|output|inout)\b\s*(.*)", item)
        if m:
            direction, rest, width = m.group(1), m.group(2), ""
        else:
            rest = item
        rest = re.sub(r"\b(wire|reg|logic|signed|unsigned|var|bit)\b", "", rest).strip()
        w = re.search(r"\[[^\]]*\]", rest)
        if w and m:
            width = w.group().replace(" ", "")
        elif w and not m:
            width = width
        rest_name = re.sub(r"\[[^\]]*\]", "", rest)
        rest_name = rest_name.split("=")[0].strip()
        nm = re.findall(r"[A-Za-z_][\w$]*", rest_name)
        if nm and direction:
            ports.append(Port(nm[-1], direction, width, _role(nm[-1])))
    return ports


def parse_module_text(text: str, file: str) -> list[Module]:
    s = strip_comments(text)
    mods: list[Module] = []
    for m in re.finditer(r"\bmodule\s+(?:automatic\s+|static\s+)?([A-Za-z_][\w$]*)", s):
        name = m.group(1)
        i = m.end()
        # skip imports and parameter list
        rest = s[i:]
        pm = re.match(r"\s*#\s*\(", rest)
        params: dict[str, str] = {}
        if pm:
            pend = _balanced(s, i + pm.end() - 1)
            for item in _split_top(s[i + pm.end():pend - 1]):
                pmm = re.search(r"([A-Za-z_][\w$]*)\s*=\s*(.+)$", item.strip(), re.S)
                if pmm:
                    params[pmm.group(1)] = pmm.group(2).strip()
            i = pend
        j = i
        while j < len(s) and s[j].isspace():
            j += 1
        ports: list[Port] = []
        if j < len(s) and s[j] == "(":
            end = _balanced(s, j)
            ports = _parse_ports(s[j + 1:end - 1])
            j = end
        em = re.search(r"\bendmodule\b", s[j:])
        body = s[j:j + em.start()] if em else s[j:]
        if not ports or any(not p.direction for p in ports):
            decl = re.findall(r"\b(input|output|inout)\b\s*(?:wire|reg|logic|signed)?\s*(?:signed\s*)?(\[[^\]]*\])?\s*([A-Za-z_][\w$,\s]*);", body)
            for d, w, names in decl:
                for n in [x.strip() for x in names.split(",") if x.strip()]:
                    if not any(p.name == n for p in ports):
                        ports.append(Port(n, d, (w or "").replace(" ", ""), _role(n)))
        line = s.count("\n", 0, m.start()) + 1
        mod = Module(name, file, line, ports, params=params)
        mod.is_testbench = not ports and bool(re.search(r"\$(finish|stop)\b|\binitial\b", body))
        mods.append(mod)
        mod._body = body  # type: ignore[attr-defined]
        mod._body_off = s.count("\n", 0, j)  # type: ignore[attr-defined]
    return mods


def parse_project(files: dict[str, str]) -> list[Module]:
    mods: list[Module] = []
    for path, text in sorted(files.items()):
        if path.lower().endswith(SRC_EXT):
            mods.extend(parse_module_text(text, path))
    names = {m.name for m in mods}
    for mod in mods:
        body = getattr(mod, "_body")
        off = getattr(mod, "_body_off")
        for im in re.finditer(r"(?<![\w$.])([A-Za-z_][\w$]*)\s*(#\s*\()?", body):
            t = im.group(1)
            if t not in names or t in KEYWORDS:
                continue
            k = im.end()
            if im.group(2):
                k = _balanced(body, im.end() - 1)
            nm = re.match(r"\s*([A-Za-z_][\w$]*)\s*(\[[^\]]*\])?\s*\(", body[k:])
            if not nm:
                continue
            pstart = k + nm.end() - 1
            pend = _balanced(body, pstart)
            conns = {}
            for c in _split_top(body[pstart + 1:pend - 1]):
                cm = re.match(r"\s*\.\s*([A-Za-z_][\w$]*)\s*\((.*)\)\s*$", c, re.S)
                if cm:
                    conns[cm.group(1)] = cm.group(2).strip()
            mod.instances.append(Instance(t, nm.group(1), mod.line + off + body.count("\n", 0, im.start()), conns))
    return mods


def find_tops(mods: list[Module]) -> list[str]:
    inst = {i.module for m in mods for i in m.instances}
    return [m.name for m in mods if m.name not in inst]


def is_testbench_path(path: str) -> bool:
    p = path.lower()
    base = p.rsplit("/", 1)[-1]
    return p.startswith(("tb/", "test/", "tests/", "sim/")) or "/tb/" in p or bool(re.search(r"(^|_)tb(_|\.)|testbench", base))


def rtl_files(files: dict[str, str]) -> list[str]:
    return sorted(p for p in files if p.lower().endswith(SRC_EXT) and not is_testbench_path(p))


def tb_files(files: dict[str, str]) -> list[str]:
    return sorted(p for p in files if p.lower().endswith(SRC_EXT) and is_testbench_path(p))


def hierarchy_dict(files: dict[str, str]) -> dict:
    mods = parse_project(files)
    return {"modules": [m.to_dict() for m in mods], "tops": find_tops(mods)}
