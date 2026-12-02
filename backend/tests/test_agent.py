"""The LLM is scripted (tests must not need network or keys); every tool call below hits the real toolchain."""
from app import store
from app.agent import Agent

RTL_BAD = "module cnt(input clk, input rst, output reg [3:0] q);\nalways @(posedge clk) if (rst) q <= 0; else q <= q + 1'b1\nendmodule\n"
RTL_OK = RTL_BAD.replace("1'b1\n", "1'b1;\n")
TB = """`timescale 1ns/1ps
module cnt_tb; reg clk=0,rst=1; wire [3:0] q; cnt d(.clk(clk),.rst(rst),.q(q)); always #5 clk=~clk;
initial begin $dumpfile("wave.vcd"); $dumpvars(0,cnt_tb); #22 rst=0; #100;
 if (q !== 4'd10) $display("FAIL q=%0d", q); else $display("TESTS_PASSED"); $finish; end endmodule
"""

class Scripted:
    def __init__(self, steps): self.steps = list(steps); self.seen = []
    def chat(self, messages, tools):
        self.seen.append(messages[-1])
        s = self.steps.pop(0)
        return s(messages) if callable(s) else s

def call(name, **a): return {"content": "", "tool_calls": [{"id": f"c{name}{len(str(a))}", "name": name, "arguments": a}]}

def test_agent_fixes_compile_error_then_proposes_and_apply():
    pid = store.create_project("Agent", "")["id"]
    llm = Scripted([
        {"content": "Creating a 4-bit counter and testbench.", "tool_calls": call("write_file", path="rtl/cnt.v", content=RTL_BAD)["tool_calls"] + call("write_file", path="tb/cnt_tb.v", content=TB)["tool_calls"]},
        call("compile", testbench="tb/cnt_tb.v"),
        call("edit_file", path="rtl/cnt.v", old_text="1'b1\n", new_text="1'b1;\n"),
        call("simulate", testbench="tb/cnt_tb.v"),
        lambda m: call("inspect_waveform", run_id=[x for x in m[-1]["content"].split() if x.startswith("run_id=")][0][7:], signals=["q"], t_start=0, t_end=60),
        {"content": "Counter verified: simulation passed.", "tool_calls": []},
    ])
    ag = Agent(pid, llm)
    evs = list(ag.run("make a counter", []))
    kinds = [e["type"] for e in evs]
    results = {e["name"]: e for e in evs if e["type"] == "tool_result"}
    first_compile = [e for e in evs if e["type"] == "tool_result" and e["name"] == "compile"][0]
    assert not first_compile["ok"] and "rtl/cnt.v" in first_compile["output"]   # real compiler error surfaced to the model
    assert results["simulate"]["ok"] and "TESTS_PASSED" in results["simulate"]["output"]
    assert "transitions" in results["inspect_waveform"]["output"]
    prop = next(e for e in evs if e["type"] == "proposal")["proposal"]
    assert prop["verification"]["simulate"]["status"] == "passed" and prop["verification"]["simulate"]["current"]
    assert {c["path"] for c in prop["changes"]} == {"rtl/cnt.v", "tb/cnt_tb.v"}
    # nothing written to the project until approval
    assert "rtl/cnt.v" not in store.get_files(pid)
    store.apply_proposal(prop["id"])
    assert store.get_files(pid)["rtl/cnt.v"] == RTL_OK
    vs = store.list_versions(pid)
    assert vs[0]["source"] == "ai" and any(r["kind"] == "simulate" and r["status"] == "passed" for r in vs[0]["runs"])  # traceable + sim result tied to version
    assert kinds[-1] == "done"

def test_conflict_detected_and_reject():
    pid = store.create_project("Conf", "", template="counter")["id"]
    ag = Agent(pid, Scripted([call("edit_file", path="rtl/counter.v", old_text="WIDTH = 8", new_text="WIDTH = 16"), {"content": "Widened.", "tool_calls": []}]))
    prop = next(e for e in ag.run("widen", []) if e["type"] == "proposal")["proposal"]
    store.write_file(pid, "rtl/counter.v", store.get_files(pid)["rtl/counter.v"] + "// user edit\n")
    try:
        store.apply_proposal(prop["id"]); assert False
    except store.StoreError as e:
        assert str(e).startswith("CONFLICT")
    assert store.reject_proposal(prop["id"])["status"] == "rejected"
    assert "WIDTH = 8" in store.get_files(pid)["rtl/counter.v"]

def test_step_limit_and_bad_tool_args(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "ai_max_steps", 3)
    pid = store.create_project("Loop", "")["id"]
    ag = Agent(pid, Scripted([call("list_files")] * 5))
    evs = list(ag.run("loop", []))
    assert any(e["type"] == "note" and "step limit" in e["text"] for e in evs)
    assert "ERROR" in Agent(pid, Scripted([])).call("read_file", {"path": "nope.v"})
    assert "unknown tool" in Agent(pid, Scripted([])).call("rm_rf", {})

def test_scaffold_testbench_compiles_and_refuses_to_pass_vacuously():
    from app import toolchain
    from app.agent import scaffold_tb
    files, _ = store.load_template("pwm")
    files["tb/pwm_gen_tb.v"] = scaffold_tb(files, "pwm")
    r = toolchain.do_simulate(files, "tb/pwm_gen_tb.v", "scaf2")
    assert r["status"] == "failed" and "no checks" in r["log"], r["log"]

def test_malformed_tool_call_is_retried_and_staged_work_survives_provider_failure():
    from app.llm import LLMError
    pid = store.create_project("Retry", "")["id"]
    def boom(m): raise LLMError('AI provider error 400: {"code":"tool_use_failed"}')
    def dead(m): raise LLMError("AI provider error 500: down")
    llm = Scripted([call("write_file", path="rtl/a.v", content="module a; endmodule"), boom, call("list_files"), dead])
    evs = list(Agent(pid, llm).run("x", []))
    assert any(e["type"] == "note" and "retry" in e["text"] for e in evs)
    assert any(e["type"] == "error" for e in evs)
    prop = next(e for e in evs if e["type"] == "proposal")["proposal"]   # not lost
    assert prop["changes"][0]["path"] == "rtl/a.v"
    assert evs[-1]["type"] == "done"
