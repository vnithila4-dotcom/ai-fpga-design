from __future__ import annotations

import json
from typing import Iterator

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from . import db, store, toolchain
from .agent import Agent
from .config import settings
from .hdl import hierarchy_dict, find_tops, parse_project
from .sandbox import runner_mode
from .vcd import parse_vcd

app = FastAPI(title="AI FPGA Studio API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["*"], allow_headers=["*"])
app.add_middleware(GZipMiddleware, minimum_size=2000)


@app.exception_handler(store.StoreError)
async def store_error(_, exc: store.StoreError):
    from fastapi.responses import JSONResponse
    code = 404 if "not found" in str(exc).lower() else 409 if str(exc).startswith("CONFLICT") else 400
    return JSONResponse({"detail": str(exc)}, status_code=code)


# ---------- system ----------
@app.get("/api/health")
def health():
    mode = runner_mode()
    return {"tools": toolchain.tool_status(), "runner": mode,
            "isolation": {"docker": "containers, no network", "sandbox-exec": "macOS sandbox: no network, writes limited to the run directory",
                          "local": "NO OS sandbox: subprocess with timeouts/rlimits and source scanning only. Use Docker or a trusted-input machine."}[mode],
            "ai": {"configured": settings.ai_configured, "model": settings.ai_model, "base_url": settings.ai_base_url},
            "limits": {"compile_s": settings.compile_timeout, "sim_s": settings.sim_timeout, "synth_s": settings.synth_timeout}}


@app.get("/api/templates")
def templates():
    return store.list_templates()


# ---------- projects ----------
class ProjectIn(BaseModel):
    name: str
    description: str = ""
    language: str = "SystemVerilog"
    board: str = "Generic"
    template: str | None = None


class ProjectPatch(BaseModel):
    name: str | None = None
    description: str | None = None
    language: str | None = None
    board: str | None = None
    config: dict | None = None


def _card(p: dict) -> dict:
    pid = p["id"]
    files = store.get_files(pid)
    cur = store.hash_files(files)
    sim = store.latest_run(pid, "simulate")
    syn = store.latest_run(pid, "synthesize")
    last = db.q1("SELECT label, source, created_at FROM versions WHERE project_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1", (pid,))
    mods = parse_project(files)
    p.update(file_count=len(files), modules=[m.name for m in mods if not m.is_testbench][:6], tops=find_tops([m for m in mods if not m.is_testbench]),
             verification=({"status": sim["status"], "current": sim["state_hash"] == cur, "at": sim["created_at"], "testbench": sim["summary"].get("testbench")} if sim else None),
             synthesis=({"status": syn["status"], "current": syn["state_hash"] == cur} if syn else None),
             activity=({"label": last["label"], "source": last["source"], "at": last["created_at"]} if last else None))
    return p


@app.get("/api/projects")
def list_projects(q: str = ""):
    rows = [store.project_dict(r) for r in db.q("SELECT * FROM projects ORDER BY updated_at DESC")]
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in r["name"].lower() or ql in r["description"].lower()]
    return [_card(r) for r in rows]


@app.post("/api/projects")
def create_project(b: ProjectIn):
    return _card(store.create_project(b.name, b.description, b.language, b.board, b.template))


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    return _card(store.project_dict(store.project_row(pid)))


@app.patch("/api/projects/{pid}")
def patch_project(pid: str, b: ProjectPatch):
    return _card(store.update_project(pid, **b.model_dump()))


@app.delete("/api/projects/{pid}")
def del_project(pid: str):
    store.delete_project(pid)
    return {"ok": True}


@app.get("/api/recent-runs")
def recent_runs(limit: int = 12):
    rows = db.q("SELECT r.*, p.name AS pname FROM runs r JOIN projects p ON p.id=r.project_id WHERE r.status!='running' AND r.kind IN ('simulate','synthesize') ORDER BY r.created_at DESC LIMIT ?", (limit,))
    return [{**store.run_dict(r, with_log=False), "project_name": r["pname"]} for r in rows]


@app.get("/api/recent-changes")
def recent_changes(limit: int = 8):
    rows = db.q("SELECT v.id, v.label, v.created_at, v.changed, v.project_id, p.name AS pname FROM versions v JOIN projects p ON p.id=v.project_id WHERE v.source='ai' ORDER BY v.created_at DESC LIMIT ?", (limit,))
    return [{"id": r["id"], "label": r["label"], "at": r["created_at"], "files": json.loads(r["changed"]), "project_id": r["project_id"], "project_name": r["pname"]} for r in rows]


# ---------- files ----------
class FileIn(BaseModel):
    path: str
    content: str = ""


class RenameIn(BaseModel):
    old: str
    new: str


@app.get("/api/projects/{pid}/tree")
def tree(pid: str):
    store.project_row(pid)
    return store.list_tree(pid)


@app.get("/api/projects/{pid}/files")
def read_file(pid: str, path: str):
    store.project_row(pid)
    path = store.norm_path(path)
    r = db.q1("SELECT content FROM files WHERE project_id=? AND path=? AND is_dir=0", (pid, path))
    if not r:
        raise HTTPException(404, "File not found")
    return {"path": path, "content": r["content"]}


@app.put("/api/projects/{pid}/files")
def put_file(pid: str, b: FileIn):
    return store.write_file(pid, b.path, b.content)


@app.post("/api/projects/{pid}/mkdir")
def mkdir(pid: str, b: FileIn):
    store.make_dir(pid, b.path)
    return {"ok": True}


@app.delete("/api/projects/{pid}/files")
def rm(pid: str, path: str):
    store.delete_path(pid, path)
    return {"ok": True}


@app.post("/api/projects/{pid}/rename")
def rename(pid: str, b: RenameIn):
    store.rename_path(pid, b.old, b.new)
    return {"ok": True}


@app.get("/api/projects/{pid}/search")
def search(pid: str, q: str = Query(min_length=1)):
    store.project_row(pid)
    return store.search_files(pid, q)


@app.get("/api/projects/{pid}/context")
def context(pid: str):
    return store.build_context(pid)


@app.get("/api/projects/{pid}/hierarchy")
def hierarchy(pid: str):
    store.project_row(pid)
    return hierarchy_dict(store.get_files(pid))


# ---------- runs ----------
class RunIn(BaseModel):
    testbench: str | None = None
    top: str | None = None
    target: str = "generic"


def _start(pid: str, kind: str, b: RunIn):
    store.project_row(pid)
    files = store.get_files(pid)
    store.snapshot_version(pid, "run", f"Snapshot before {kind}")  # no-op when state is already versioned
    tb = b.testbench
    if kind in ("simulate", "compile") and not tb and kind == "simulate":
        tb = toolchain.default_testbench(files, store.project_dict(store.project_row(pid))["config"].get("top_tb"))
    rid = toolchain.submit(pid, kind, files, testbench=tb, top=b.top, target=b.target)
    return store.get_run(rid)


@app.post("/api/projects/{pid}/compile")
def compile_(pid: str, b: RunIn = RunIn()):
    return _start(pid, "compile", b)


@app.post("/api/projects/{pid}/simulate")
def simulate(pid: str, b: RunIn = RunIn()):
    return _start(pid, "simulate", b)


@app.post("/api/projects/{pid}/synthesize")
def synthesize(pid: str, b: RunIn = RunIn()):
    return _start(pid, "synthesize", b)


@app.get("/api/projects/{pid}/runs")
def runs(pid: str, kind: str | None = None, limit: int = 40):
    store.project_row(pid)
    return store.list_runs(pid, kind, limit)


@app.get("/api/runs/{rid}")
def get_run(rid: str):
    r = store.get_run(rid)
    res = toolchain.run_result(rid)
    r["diagnostics"] = res.get("diagnostics", [])
    r["result"] = {k: v for k, v in res.items() if k not in ("diagnostics",)}
    return r


@app.post("/api/runs/{rid}/stop")
def stop_run(rid: str):
    return {"stopped": toolchain.stop(rid)}


@app.get("/api/runs/{rid}/waveform")
def waveform(rid: str):
    p = toolchain.run_dir(rid) / "wave.vcd"
    if not p.exists():
        raise HTTPException(404, "This run produced no VCD file. Add $dumpfile/$dumpvars to the testbench (or the studio auto-adds one when none exists).")
    if p.stat().st_size > settings.max_vcd_bytes:
        raise HTTPException(413, "VCD too large to display")
    return parse_vcd(p)


@app.get("/api/runs/{rid}/artifact/{name}")
def artifact(rid: str, name: str):
    if name not in ("wave.vcd", "netlist.v"):
        raise HTTPException(404)
    p = toolchain.run_dir(rid) / name
    if not p.exists():
        raise HTTPException(404, "Artifact not found")
    return FileResponse(p, filename=name, media_type="text/plain")


@app.get("/api/projects/{pid}/artifacts")
def artifacts(pid: str):
    out = []
    for r in store.list_runs(pid, limit=60):
        s = r["summary"]
        if r["kind"] == "simulate" and s.get("vcd"):
            out.append({"run_id": r["id"], "name": "wave.vcd", "kind": "waveform", "size": s["vcd"]["size"], "at": r["created_at"], "label": s.get("testbench")})
        if r["kind"] == "synthesize" and s.get("netlist"):
            out.append({"run_id": r["id"], "name": "netlist.v", "kind": "netlist", "size": s["netlist"]["size"], "at": r["created_at"], "label": s.get("target")})
    return out


# ---------- versions ----------
@app.get("/api/projects/{pid}/versions")
def versions(pid: str):
    store.project_row(pid)
    return store.list_versions(pid)


@app.get("/api/projects/{pid}/versions/{vid}/files")
def version_files(pid: str, vid: str):
    return store.version_snapshot(pid, vid)


@app.post("/api/projects/{pid}/versions/{vid}/restore")
def restore(pid: str, vid: str):
    store.restore_version(pid, vid)
    return {"ok": True}


# ---------- AI ----------
class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=8000)


@app.get("/api/projects/{pid}/messages")
def messages(pid: str):
    store.project_row(pid)
    return {"messages": store.get_messages(pid), "pending": store.pending_proposals(pid)}


@app.delete("/api/projects/{pid}/messages")
def clear_msgs(pid: str):
    store.clear_messages(pid)
    return {"ok": True}


def _history(pid: str) -> list[dict]:
    h = []
    for m in store.get_messages(pid, 30):
        c = m["content"]
        if m["role"] == "user":
            h.append({"role": "user", "content": c["text"]})
        elif m["role"] == "assistant" and c.get("text"):
            h.append({"role": "assistant", "content": c["text"]})
    return h[-12:]


@app.post("/api/projects/{pid}/agent")
def agent_stream(pid: str, b: ChatIn):
    store.project_row(pid)
    if not settings.ai_configured:
        raise HTTPException(503, "AI provider not configured. Copy backend/.env.example to backend/.env and set AI_API_KEY.")
    history = _history(pid)
    store.add_message(pid, "user", {"text": b.message})
    agent = Agent(pid)

    def gen() -> Iterator[bytes]:
        events: list[dict] = []
        final = ""
        try:
            for ev in agent.run(b.message, history):
                events.append(ev)
                if ev["type"] == "done":
                    final = ev.get("text", "")
                yield (json.dumps(ev) + "\n").encode()
        except Exception as e:  # noqa: BLE001
            ev = {"type": "error", "text": f"Agent crashed: {e}"}
            events.append(ev)
            yield (json.dumps(ev) + "\n").encode()
        finally:
            store.add_message(pid, "assistant", {"text": final, "events": [e for e in events if e["type"] != "done"]})

    return StreamingResponse(gen(), media_type="application/x-ndjson")


@app.post("/api/proposals/{prid}/apply")
def apply_prop(prid: str, force: bool = False):
    return store.apply_proposal(prid, force)


@app.post("/api/proposals/{prid}/reject")
def reject_prop(prid: str):
    return store.reject_proposal(prid)


@app.get("/api/proposals/{prid}")
def get_prop(prid: str):
    return store.get_proposal(prid)
