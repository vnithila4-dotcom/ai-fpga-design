import json, time
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app import store, toolchain

c = TestClient(app)

def wait(rid, timeout=60):
    t = time.time()
    while time.time() - t < timeout:
        r = c.get(f"/api/runs/{rid}").json()
        if r["status"] != "running":
            return r
        time.sleep(0.1)
    raise AssertionError("run did not finish")

def test_health():
    h = c.get("/api/health").json()
    assert h["tools"]["iverilog"]["installed"] and h["tools"]["yosys"]["installed"]
    assert h["ai"]["configured"] is False

def test_project_workflow():
    p = c.post("/api/projects", json={"name": "Counter test", "template": "counter"}).json()
    pid = p["id"]
    assert any(f["path"] == "rtl/counter.v" for f in c.get(f"/api/projects/{pid}/tree").json())
    r = wait(c.post(f"/api/projects/{pid}/simulate", json={}).json()["id"])
    assert r["status"] == "passed" and r["summary"]["vcd"]
    wf = c.get(f"/api/runs/{r['id']}/waveform").json()
    names = {s["name"] for s in wf["signals"]}
    assert {"clk", "count"} <= names and wf["end_time"] > 0
    # verification status is attached to the project card
    assert c.get(f"/api/projects/{pid}").json()["verification"]["status"] == "passed"

    # Break the RTL -> real compiler error with file + line
    src = c.get(f"/api/projects/{pid}/files", params={"path": "rtl/counter.v"}).json()["content"]
    bad = src.replace("count <= count + 1'b1;", "count <= count + ;")
    assert c.put(f"/api/projects/{pid}/files", json={"path": "rtl/counter.v", "content": bad}).status_code == 200
    r2 = wait(c.post(f"/api/projects/{pid}/compile", json={"testbench": "tb/counter_tb.v"}).json()["id"])
    assert r2["status"] == "failed"
    d = [x for x in r2["diagnostics"] if x["severity"] == "error"]
    assert d and d[0]["file"] == "rtl/counter.v" and d[0]["line"] > 0
    assert c.get(f"/api/projects/{pid}").json()["verification"]["current"] is False

    # Functional bug (compiles, fails simulation): count by 2
    buggy = src.replace("count <= count + 1'b1;", "count <= count + 2'd2;")
    c.put(f"/api/projects/{pid}/files", json={"path": "rtl/counter.v", "content": buggy})
    r3 = wait(c.post(f"/api/projects/{pid}/simulate", json={}).json()["id"])
    assert r3["status"] == "failed" and "FAIL" in r3["log"]

    # versions + restore
    vs = c.get(f"/api/projects/{pid}/versions").json()
    assert len(vs) >= 3
    orig = vs[-1]["id"]
    assert c.post(f"/api/projects/{pid}/versions/{orig}/restore").status_code == 200
    assert c.get(f"/api/projects/{pid}/files", params={"path": "rtl/counter.v"}).json()["content"] == src

    # synthesis
    s = wait(c.post(f"/api/projects/{pid}/synthesize", json={"target": "ice40"}).json()["id"])
    assert s["status"] == "passed"
    res = {x["name"]: x["value"] for x in s["summary"]["resources"]}
    assert res["Flip-flops"] >= 9 and res["LUTs"] > 0
    assert c.get(f"/api/runs/{s['id']}/artifact/netlist.v").status_code == 200

def test_file_ops_and_validation():
    pid = c.post("/api/projects", json={"name": "Empty"}).json()["id"]
    assert c.put(f"/api/projects/{pid}/files", json={"path": "../evil.v", "content": ""}).status_code == 400
    assert c.put(f"/api/projects/{pid}/files", json={"path": "rtl/a.exe", "content": ""}).status_code == 400
    assert c.put(f"/api/projects/{pid}/files", json={"path": "rtl/a.v", "content": "module a; endmodule"}).status_code == 200
    assert c.post(f"/api/projects/{pid}/rename", json={"old": "rtl/a.v", "new": "rtl/b.v"}).status_code == 200
    assert c.get(f"/api/projects/{pid}/search", params={"q": "module"}).json()
    assert c.delete(f"/api/projects/{pid}/files", params={"path": "rtl/b.v"}).status_code == 200
    assert c.post(f"/api/projects/{pid}/simulate", json={}).status_code == 200  # no testbench -> reported error, not a crash

def test_sandbox_blocks_dangerous_hdl():
    pid = c.post("/api/projects", json={"name": "Evil"}).json()["id"]
    c.put(f"/api/projects/{pid}/files", json={"path": "tb/e_tb.v", "content": 'module e_tb; initial begin $system("touch /tmp/pwned_fpga"); $finish; end endmodule'})
    r = wait(c.post(f"/api/projects/{pid}/simulate", json={"testbench": "tb/e_tb.v"}).json()["id"])
    assert r["status"] == "compile_error" and "sandbox policy" in r["log"]
    import os; assert not os.path.exists("/tmp/pwned_fpga")

def test_infinite_sim_times_out_and_stops(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "sim_timeout", 3)
    pid = c.post("/api/projects", json={"name": "Loop"}).json()["id"]
    c.put(f"/api/projects/{pid}/files", json={"path": "tb/l_tb.v", "content": "module l_tb; initial begin while (1) ; end endmodule"})
    r = wait(c.post(f"/api/projects/{pid}/simulate", json={"testbench": "tb/l_tb.v"}).json()["id"])
    assert r["status"] == "timeout"
    # user stop
    monkeypatch.setattr(settings, "sim_timeout", 30)
    rid = c.post(f"/api/projects/{pid}/simulate", json={"testbench": "tb/l_tb.v"}).json()["id"]
    time.sleep(1.5)
    assert c.post(f"/api/runs/{rid}/stop").json()["stopped"] is True
    assert wait(rid)["status"] == "stopped"

def test_hierarchy_and_context():
    pid = c.post("/api/projects", json={"name": "H"}).json()["id"]
    c.put(f"/api/projects/{pid}/files", json={"path": "rtl/top.v", "content":
        "module leaf #(parameter W=4)(input clk, input rst_n, input [W-1:0] d, output reg [W-1:0] q);\nalways @(posedge clk) q<=d;\nendmodule\n"
        "module top(input clk, input rst_n, input [3:0] a, output [3:0] y);\nwire [3:0] m;\nleaf #(.W(4)) u0(.clk(clk), .rst_n(rst_n), .d(a), .q(m));\nleaf u1(.clk(clk), .rst_n(rst_n), .d(m), .q(y));\nendmodule\n"})
    h = c.get(f"/api/projects/{pid}/hierarchy").json()
    assert h["tops"] == ["top"]
    top = next(m for m in h["modules"] if m["name"] == "top")
    assert [i["name"] for i in top["instances"]] == ["u0", "u1"] and top["instances"][0]["conns"]["q"] == "m"
    leaf = next(m for m in h["modules"] if m["name"] == "leaf")
    assert {p["name"]: p["role"] for p in leaf["ports"]}["rst_n"] == "reset"
    ctx = c.get(f"/api/projects/{pid}/context").json()
    assert "top.clk" in ctx["clock_ports"]

def test_agent_requires_provider():
    pid = c.post("/api/projects", json={"name": "A"}).json()["id"]
    assert c.post(f"/api/projects/{pid}/agent", json={"message": "hi"}).status_code == 503

def test_logic_depth_only_for_generic_target():
    files, _ = store.load_template("counter")
    g = toolchain.do_synthesize(files, None, "generic", "ld1"); i = toolchain.do_synthesize(files, None, "ice40", "ld2")
    assert g["timing"]["logic_depth"] is not None and i["timing"]["logic_depth"] is None
    assert not any("Detected loop" in d["message"] for d in i["diagnostics"])
