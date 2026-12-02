import pytest
from app import store, toolchain

IDS = [t["id"] for t in store.list_templates()]

def test_nine_templates():
    assert len(IDS) == 9

@pytest.mark.parametrize("tid", IDS)
def test_template_simulates_and_passes(tid):
    files, meta = store.load_template(tid)
    assert any(p.startswith("rtl/") for p in files) and any(p.startswith("tb/") for p in files) and any(p.startswith("docs/") for p in files)
    r = toolchain.do_simulate(files, meta["testbench"], f"t_{tid}")
    assert r["status"] == "passed", r["log"]
    assert r["vcd"] and r["vcd"]["size"] > 0

@pytest.mark.parametrize("tid", IDS)
def test_template_synthesizes(tid):
    files, _ = store.load_template(tid)
    r = toolchain.do_synthesize(files, None, "ice40", f"s_{tid}")
    assert r["status"] == "passed", r["log"][-800:]
    assert r["resources"]
