"""Projects, files, versions, runs, proposals and chat persistence."""
from __future__ import annotations

import hashlib
import json
import re
import time
import uuid
from pathlib import Path, PurePosixPath

from . import db
from .hdl import hierarchy_dict, find_tops, parse_project, tb_files

TEMPLATES_DIR = Path(__file__).parent / "templates"
ALLOWED_EXT = {".v", ".sv", ".vh", ".svh", ".xdc", ".pcf", ".lpf", ".sdc", ".cst", ".tcl", ".md", ".txt", ".json", ".yaml", ".yml", ".mem", ".hex"}
MAX_FILE = 1_000_000
MAX_FILES = 300


class StoreError(ValueError):
    pass


def new_id(prefix: str = "") -> str:
    return prefix + uuid.uuid4().hex[:12]


def norm_path(p: str, allow_dir: bool = False) -> str:
    p = (p or "").strip().replace("\\", "/").strip("/")
    if not p or len(p) > 200:
        raise StoreError("Invalid path")
    pp = PurePosixPath(p)
    if pp.is_absolute() or any(part in ("..", ".", "") or part.startswith(".") for part in pp.parts):
        raise StoreError(f"Invalid path: {p}")
    if not re.fullmatch(r"[A-Za-z0-9_\-./ ]+", p):
        raise StoreError("Path may only contain letters, digits, space, _ - . /")
    if not allow_dir and pp.suffix.lower() not in ALLOWED_EXT:
        raise StoreError(f"Unsupported file type '{pp.suffix}'. Allowed: {', '.join(sorted(ALLOWED_EXT))}")
    return str(pp)


def hash_files(files: dict[str, str]) -> str:
    h = hashlib.sha256()
    for k in sorted(files):
        h.update(k.encode()); h.update(b"\0"); h.update(files[k].encode()); h.update(b"\1")
    return h.hexdigest()[:16]


# ---------------- projects ----------------
def project_row(pid: str):
    r = db.q1("SELECT * FROM projects WHERE id=?", (pid,))
    if not r:
        raise StoreError("Project not found")
    return r


def project_dict(r) -> dict:
    d = dict(r)
    d["config"] = json.loads(d["config"] or "{}")
    return d


def get_files(pid: str) -> dict[str, str]:
    return {r["path"]: r["content"] for r in db.q("SELECT path, content FROM files WHERE project_id=? AND is_dir=0", (pid,))}


def list_tree(pid: str) -> list[dict]:
    return [{"path": r["path"], "is_dir": bool(r["is_dir"]), "size": len(r["content"]), "updated_at": r["updated_at"]}
            for r in db.q("SELECT path, content, is_dir, updated_at FROM files WHERE project_id=? ORDER BY path", (pid,))]


def create_project(name: str, description: str = "", language: str = "SystemVerilog", board: str = "Generic", template: str | None = None) -> dict:
    name = name.strip()
    if not name or len(name) > 80:
        raise StoreError("Project name must be 1-80 characters")
    files: dict[str, str] = {}
    meta: dict = {}
    if template:
        files, meta = load_template(template)
        description = description or meta.get("description", "")
        language = meta.get("language", language)
    pid = new_id("p_")
    now = time.time()
    config = {"top_tb": meta.get("testbench"), "clock_mhz": meta.get("clock_mhz"), "reset": meta.get("reset"), "synth_target": "generic"}
    with db.tx() as c:
        c.execute("INSERT INTO projects(id,name,description,language,board,template,config,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                  (pid, name, description, language, board, template, json.dumps(config), now, now))
        for p, content in files.items():
            c.execute("INSERT INTO files(project_id,path,content,is_dir,updated_at) VALUES(?,?,?,0,?)", (pid, p, content, now))
    snapshot_version(pid, "template" if template else "user", f"Created project{' from template ' + template if template else ''}")
    return project_dict(project_row(pid))


def update_project(pid: str, **fields) -> dict:
    project_row(pid)
    cur = project_dict(project_row(pid))
    for k in ("name", "description", "language", "board"):
        if fields.get(k) is not None:
            cur[k] = str(fields[k])
    if fields.get("config") is not None:
        cur["config"] = {**cur["config"], **fields["config"]}
    db.x("UPDATE projects SET name=?,description=?,language=?,board=?,config=?,updated_at=? WHERE id=?",
         (cur["name"], cur["description"], cur["language"], cur["board"], json.dumps(cur["config"]), time.time(), pid))
    return project_dict(project_row(pid))


def delete_project(pid: str) -> None:
    project_row(pid)
    with db.tx() as c:
        for t in ("files", "versions", "runs", "proposals", "messages"):
            c.execute(f"DELETE FROM {t} WHERE project_id=?", (pid,))
        c.execute("DELETE FROM projects WHERE id=?", (pid,))


def touch(pid: str) -> None:
    db.x("UPDATE projects SET updated_at=? WHERE id=?", (time.time(), pid))


# ---------------- files ----------------
def write_file(pid: str, path: str, content: str, source: str = "user", label: str = "", snapshot: bool = True) -> dict:
    project_row(pid)
    path = norm_path(path)
    if len(content) > MAX_FILE:
        raise StoreError("File too large (max 1 MB)")
    if db.q1("SELECT 1 FROM files WHERE project_id=? AND path=? AND is_dir=1", (pid, path)):
        raise StoreError("A folder with that name exists")
    if not db.q1("SELECT 1 FROM files WHERE project_id=? AND path=?", (pid, path)) and \
            db.q1("SELECT COUNT(*) n FROM files WHERE project_id=?", (pid,))["n"] >= MAX_FILES:
        raise StoreError("Too many files in project")
    now = time.time()
    with db.tx() as c:
        c.execute("INSERT INTO files(project_id,path,content,is_dir,updated_at) VALUES(?,?,?,0,?) "
                  "ON CONFLICT(project_id,path) DO UPDATE SET content=excluded.content, updated_at=excluded.updated_at", (pid, path, content, now))
        parent = PurePosixPath(path).parent
        for anc in list(parent.parents)[::-1] + [parent]:
            if str(anc) not in (".", ""):
                c.execute("INSERT OR IGNORE INTO files(project_id,path,content,is_dir,updated_at) VALUES(?,?,'',1,?)", (pid, str(anc), now))
    touch(pid)
    v = snapshot_version(pid, source, label or f"Saved {path}") if snapshot else None
    return {"path": path, "version": v}


def make_dir(pid: str, path: str) -> None:
    path = norm_path(path, allow_dir=True)
    project_row(pid)
    db.x("INSERT OR IGNORE INTO files(project_id,path,content,is_dir,updated_at) VALUES(?,?,'',1,?)", (pid, path, time.time()))


def delete_path(pid: str, path: str, source: str = "user") -> None:
    path = norm_path(path, allow_dir=True)
    with db.tx() as c:
        c.execute("DELETE FROM files WHERE project_id=? AND (path=? OR path LIKE ?)", (pid, path, path + "/%"))
    touch(pid)
    snapshot_version(pid, source, f"Deleted {path}")


def rename_path(pid: str, old: str, new: str) -> None:
    old = norm_path(old, allow_dir=True)
    new = norm_path(new, allow_dir=True)
    if db.q1("SELECT 1 FROM files WHERE project_id=? AND path=?", (pid, new)):
        raise StoreError("Destination already exists")
    rows = db.q("SELECT path,is_dir FROM files WHERE project_id=? AND (path=? OR path LIKE ?)", (pid, old, old + "/%"))
    if not rows:
        raise StoreError("Path not found")
    with db.tx() as c:
        for r in rows:
            np = new + r["path"][len(old):]
            if not r["is_dir"]:
                norm_path(np)
            c.execute("UPDATE files SET path=? WHERE project_id=? AND path=?", (np, pid, r["path"]))
    touch(pid)
    snapshot_version(pid, "user", f"Renamed {old} → {new}")


def search_files(pid: str, query: str) -> list[dict]:
    out = []
    ql = query.lower()
    for p, c in get_files(pid).items():
        if ql in p.lower():
            out.append({"path": p, "line": 0, "text": "(file name)"})
        for i, ln in enumerate(c.splitlines(), 1):
            if ql in ln.lower():
                out.append({"path": p, "line": i, "text": ln.strip()[:160]})
                if len(out) > 200:
                    return out
    return out


# ---------------- versions ----------------
def snapshot_version(pid: str, source: str, label: str = "", force: bool = False) -> dict | None:
    files = get_files(pid)
    h = hash_files(files)
    last = db.q1("SELECT id,state_hash,snapshot FROM versions WHERE project_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1", (pid,))
    if last and last["state_hash"] == h and not force:
        return None
    prev = json.loads(last["snapshot"]) if last else {}
    changed = sorted({k for k in set(files) | set(prev) if files.get(k) != prev.get(k)})
    vid = new_id("v_")
    db.x("INSERT INTO versions(id,project_id,state_hash,source,label,snapshot,changed,created_at) VALUES(?,?,?,?,?,?,?,?)",
         (vid, pid, h, source, label, json.dumps(files), json.dumps(changed), time.time()))
    return {"id": vid, "state_hash": h}


def list_versions(pid: str) -> list[dict]:
    out = []
    for r in db.q("SELECT id,state_hash,source,label,changed,created_at FROM versions WHERE project_id=? ORDER BY created_at DESC, rowid DESC", (pid,)):
        runs = db.q("SELECT id,kind,status,summary FROM runs WHERE project_id=? AND state_hash=? AND kind IN ('simulate','synthesize','compile') ORDER BY created_at", (pid, r["state_hash"]))
        out.append({"id": r["id"], "state_hash": r["state_hash"], "source": r["source"], "label": r["label"],
                    "changed": json.loads(r["changed"]), "created_at": r["created_at"],
                    "runs": [{"id": x["id"], "kind": x["kind"], "status": x["status"], "summary": json.loads(x["summary"])} for x in runs]})
    return out


def version_snapshot(pid: str, vid: str) -> dict[str, str]:
    r = db.q1("SELECT snapshot FROM versions WHERE id=? AND project_id=?", (vid, pid))
    if not r:
        raise StoreError("Version not found")
    return json.loads(r["snapshot"])


def restore_version(pid: str, vid: str) -> None:
    snap = version_snapshot(pid, vid)
    # Keep the pre-restore state recoverable.
    snapshot_version(pid, "user", "Before restore", force=False)
    with db.tx() as c:
        c.execute("DELETE FROM files WHERE project_id=?", (pid,))
        now = time.time()
        dirs = set()
        for p, content in snap.items():
            c.execute("INSERT INTO files(project_id,path,content,is_dir,updated_at) VALUES(?,?,?,0,?)", (pid, p, content, now))
            for anc in PurePosixPath(p).parents:
                if str(anc) != ".":
                    dirs.add(str(anc))
        for d in dirs:
            c.execute("INSERT OR IGNORE INTO files(project_id,path,content,is_dir,updated_at) VALUES(?,?,'',1,?)", (pid, d, now))
    touch(pid)
    snapshot_version(pid, "restore", f"Restored version {vid}")


# ---------------- runs ----------------
def create_run(pid: str, kind: str, files: dict[str, str], params: dict | None = None, status: str = "running") -> str:
    rid = new_id("r_")
    db.x("INSERT INTO runs(id,project_id,kind,state_hash,status,params,created_at) VALUES(?,?,?,?,?,?,?)",
         (rid, pid, kind, hash_files(files), status, json.dumps(params or {}), time.time()))
    return rid


def finish_run(rid: str, status: str, summary: dict, log: str) -> None:
    db.x("UPDATE runs SET status=?, summary=?, log=?, finished_at=? WHERE id=?", (status, json.dumps(summary), log, time.time(), rid))


def run_dict(r, with_log: bool = True) -> dict:
    d = {"id": r["id"], "project_id": r["project_id"], "kind": r["kind"], "state_hash": r["state_hash"], "status": r["status"],
         "summary": json.loads(r["summary"]), "params": json.loads(r["params"]), "created_at": r["created_at"], "finished_at": r["finished_at"]}
    if with_log:
        d["log"] = r["log"]
    return d


def list_runs(pid: str, kind: str | None = None, limit: int = 50) -> list[dict]:
    if kind:
        rows = db.q("SELECT * FROM runs WHERE project_id=? AND kind=? ORDER BY created_at DESC LIMIT ?", (pid, kind, limit))
    else:
        rows = db.q("SELECT * FROM runs WHERE project_id=? ORDER BY created_at DESC LIMIT ?", (pid, limit))
    return [run_dict(r, with_log=False) for r in rows]


def get_run(rid: str) -> dict:
    r = db.q1("SELECT * FROM runs WHERE id=?", (rid,))
    if not r:
        raise StoreError("Run not found")
    return run_dict(r)


def latest_run(pid: str, kind: str) -> dict | None:
    r = db.q1("SELECT * FROM runs WHERE project_id=? AND kind=? AND status!='running' ORDER BY created_at DESC LIMIT 1", (pid, kind))
    return run_dict(r, with_log=False) if r else None


# ---------------- templates ----------------
def list_templates() -> list[dict]:
    out = []
    for d in sorted(TEMPLATES_DIR.iterdir()) if TEMPLATES_DIR.exists() else []:
        if (d / "template.json").is_file():
            m = json.loads((d / "template.json").read_text())
            m["id"] = d.name
            m["files"] = sorted(str(p.relative_to(d)) for p in d.rglob("*") if p.is_file() and p.name != "template.json")
            out.append(m)
    return out


def load_template(tid: str) -> tuple[dict[str, str], dict]:
    d = TEMPLATES_DIR / tid
    if not re.fullmatch(r"[a-z0-9_\-]+", tid) or not (d / "template.json").is_file():
        raise StoreError(f"Unknown template '{tid}'")
    meta = json.loads((d / "template.json").read_text())
    files = {str(p.relative_to(d)): p.read_text() for p in sorted(d.rglob("*")) if p.is_file() and p.name != "template.json"}
    return files, meta


# ---------------- chat + proposals ----------------
def add_message(pid: str, role: str, content: dict) -> int:
    db.x("INSERT INTO messages(project_id,role,content,created_at) VALUES(?,?,?,?)", (pid, role, json.dumps(content), time.time()))
    return db.q1("SELECT last_insert_rowid() i")["i"]


def get_messages(pid: str, limit: int = 200) -> list[dict]:
    rows = db.q("SELECT id,role,content,created_at FROM messages WHERE project_id=? ORDER BY id DESC LIMIT ?", (pid, limit))
    return [{"id": r["id"], "role": r["role"], "content": json.loads(r["content"]), "created_at": r["created_at"]} for r in reversed(rows)]


def clear_messages(pid: str) -> None:
    db.x("DELETE FROM messages WHERE project_id=?", (pid,))


def create_proposal(pid: str, summary: str, changes: list[dict], verification: dict, base_hash: str) -> dict:
    prid = new_id("pr_")
    db.x("INSERT INTO proposals(id,project_id,status,summary,changes,verification,base_hash,created_at) VALUES(?,?,?,?,?,?,?,?)",
         (prid, pid, "pending", summary, json.dumps(changes), json.dumps(verification), base_hash, time.time()))
    return get_proposal(prid)


def get_proposal(prid: str) -> dict:
    r = db.q1("SELECT * FROM proposals WHERE id=?", (prid,))
    if not r:
        raise StoreError("Proposal not found")
    return {"id": r["id"], "project_id": r["project_id"], "status": r["status"], "summary": r["summary"],
            "changes": json.loads(r["changes"]), "verification": json.loads(r["verification"]),
            "base_hash": r["base_hash"], "created_at": r["created_at"], "resolved_at": r["resolved_at"]}


def apply_proposal(prid: str, force: bool = False) -> dict:
    p = get_proposal(prid)
    if p["status"] != "pending":
        raise StoreError(f"Proposal already {p['status']}")
    pid = p["project_id"]
    current = get_files(pid)
    conflicts = [c["path"] for c in p["changes"] if c["op"] != "create" and current.get(c["path"]) != c.get("before")]
    if conflicts and not force:
        raise StoreError("CONFLICT: these files changed since the proposal was made: " + ", ".join(conflicts))
    snapshot_version(pid, "user", "Before AI changes")  # never silently overwrite user work
    for c in p["changes"]:
        if c["op"] == "delete":
            db.x("DELETE FROM files WHERE project_id=? AND path=?", (pid, c["path"]))
        else:
            write_file(pid, c["path"], c["after"], snapshot=False)
    touch(pid)
    v = snapshot_version(pid, "ai", "AI: " + p["summary"][:90], force=True)
    db.x("UPDATE proposals SET status='applied', resolved_at=? WHERE id=?", (time.time(), prid))
    return {"proposal": get_proposal(prid), "version": v}


def reject_proposal(prid: str) -> dict:
    p = get_proposal(prid)
    if p["status"] != "pending":
        raise StoreError(f"Proposal already {p['status']}")
    db.x("UPDATE proposals SET status='rejected', resolved_at=? WHERE id=?", (time.time(), prid))
    return get_proposal(prid)


def pending_proposals(pid: str) -> list[dict]:
    return [get_proposal(r["id"]) for r in db.q("SELECT id FROM proposals WHERE project_id=? AND status='pending' ORDER BY created_at", (pid,))]


# ---------------- structured project context ("project memory") ----------------
def build_context(pid: str) -> dict:
    p = project_dict(project_row(pid))
    files = get_files(pid)
    h = hierarchy_dict(files)
    mods = parse_project(files)
    tbs = tb_files(files)
    sim = latest_run(pid, "simulate")
    syn = latest_run(pid, "synthesize")
    clocks = sorted({(m.name, pt.name) for m in mods for pt in m.ports if pt.role == "clock"})
    resets = sorted({(m.name, pt.name) for m in mods for pt in m.ports if pt.role == "reset"})
    return {
        "name": p["name"], "description": p["description"], "language": p["language"], "board": p["board"],
        "clock_mhz": p["config"].get("clock_mhz"), "reset_style": p["config"].get("reset"),
        "tops": h["tops"],
        "modules": [{"name": m["name"], "file": m["file"], "testbench": m["is_testbench"],
                     "ports": [f"{pt['direction']} {pt['width']} {pt['name']}".replace("  ", " ") for pt in m["ports"]],
                     "instances": [f"{i['module']} {i['name']}" for i in m["instances"]]} for m in h["modules"]],
        "clock_ports": [f"{m}.{n}" for m, n in clocks], "reset_ports": [f"{m}.{n}" for m, n in resets],
        "constraints": sorted(f for f in files if f.lower().endswith((".xdc", ".pcf", ".lpf", ".sdc", ".cst"))),
        "testbench_files": tbs,
        "verification": ({"status": sim["status"], "summary": sim["summary"], "at": sim["created_at"], "current": sim["state_hash"] == hash_files(files)} if sim else None),
        "synthesis": ({"status": syn["status"], "summary": syn["summary"], "current": syn["state_hash"] == hash_files(files)} if syn else None),
    }
