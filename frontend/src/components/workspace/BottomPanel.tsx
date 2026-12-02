"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, FlaskConical, Hammer, Play, ShieldCheck, Square, TerminalSquare, TriangleAlert, Waves, Cpu, ListChecks, XCircle, Download } from "lucide-react";
import { API, api, type Diagnostic, type Run } from "@/lib/api";
import { allProblems, useStudio, type BottomTab } from "@/lib/store";
import { cn, timeAgo, statusTone } from "@/lib/utils";
import { Badge, Button, Empty, ErrorBox, IconBtn, Spinner, StatusIcon, StatusPill } from "@/components/ui";
import { WaveformPanel } from "./Waveform";

const TABS: { id: BottomTab; label: string; icon: React.ReactNode }[] = [
  { id: "terminal", label: "Terminal", icon: <TerminalSquare size={12} /> },
  { id: "compilation", label: "Compilation", icon: <Hammer size={12} /> },
  { id: "simulation", label: "Simulation", icon: <FlaskConical size={12} /> },
  { id: "waveforms", label: "Waveforms", icon: <Waves size={12} /> },
  { id: "synthesis", label: "Synthesis", icon: <Cpu size={12} /> },
  { id: "verification", label: "Verification", icon: <ShieldCheck size={12} /> },
  { id: "problems", label: "Problems", icon: <TriangleAlert size={12} /> },
];

export function BottomPanel() {
  const { bottom, set, bottomOpen, runs, running } = useStudio();
  const problems = allProblems(runs);
  const errs = problems.filter((p) => p.severity === "error").length;
  return (
    <div className="flex h-full min-h-0 flex-col bg-bg1">
      <div className="flex h-8 shrink-0 items-center border-b border-line pl-1 pr-2">
        <div className="flex min-w-0 flex-1 overflow-x-auto">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => set({ bottom: t.id, bottomOpen: true })} className={cn("flex h-8 items-center gap-1.5 whitespace-nowrap px-3 text-[12px]", bottom === t.id && bottomOpen ? "text-fg shadow-[inset_0_-1px_0_var(--color-accent)]" : "text-mute hover:text-fg")}>
              {t.icon}{t.label}
              {t.id === "problems" && problems.length > 0 && <span className={cn("rounded px-1 text-[10px]", errs ? "bg-[#2a1517] text-err" : "bg-[#2a2010] text-warn")}>{problems.length}</span>}
              {((t.id === "compilation" && running.compile) || (t.id === "simulation" && running.simulate) || (t.id === "synthesis" && running.synthesize)) && <Spinner className="h-3 w-3" />}
            </button>
          ))}
        </div>
        <IconBtn onClick={() => set({ bottomOpen: !bottomOpen })} aria-label={bottomOpen ? "Collapse panel" : "Expand panel"} title="Toggle panel (⌘J)">{bottomOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}</IconBtn>
      </div>
      {bottomOpen && (
        <div className="min-h-0 flex-1">
          {bottom === "terminal" && <TerminalTab />}
          {bottom === "compilation" && <CompilationTab />}
          {bottom === "simulation" && <SimulationTab />}
          {bottom === "waveforms" && <WaveformPanel />}
          {bottom === "synthesis" && <SynthesisTab />}
          {bottom === "verification" && <VerificationTab />}
          {bottom === "problems" && <ProblemsTab />}
        </div>
      )}
    </div>
  );
}

function DiagList({ diags, empty }: { diags: Diagnostic[]; empty?: string }) {
  const openFile = useStudio((s) => s.openFile);
  if (!diags.length) return empty ? <div className="px-3 py-2 text-[12px] text-mute">{empty}</div> : null;
  return (
    <div className="divide-y divide-line/60">
      {diags.map((d, i) => (
        <button key={i} disabled={!d.file} onClick={() => d.file && openFile(d.file, { line: d.line || 1, col: d.col || 1 })} className="flex w-full items-start gap-2 px-3 py-1 text-left hover:bg-bg3 disabled:cursor-default">
          {d.severity === "error" ? <XCircle size={13} className="mt-0.5 shrink-0 text-err" /> : d.severity === "warning" ? <TriangleAlert size={13} className="mt-0.5 shrink-0 text-warn" /> : <span className="w-[13px]" />}
          <span className="min-w-0 flex-1 text-[12px]">{d.message}</span>
          {d.file && <span className="mono shrink-0 text-[11px] text-info">{d.file}:{d.line}</span>}
        </button>
      ))}
    </div>
  );
}
const Log = ({ text }: { text?: string }) => <pre className="mono m-0 whitespace-pre-wrap break-words px-3 py-2 text-[11.5px] leading-[17px] text-mute">{text || ""}</pre>;
function Toolbar({ children }: { children: React.ReactNode }) { return <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3 text-[12px]">{children}</div>; }

// ---------------- Terminal (tool console, not a shell) ----------------
function TerminalTab() {
  const { console: lines, run, set, project, tree } = useStudio();
  const [v, setV] = useState(""); const ref = useRef<HTMLDivElement>(null); const hist = useRef<string[]>([]); const hi = useRef(-1);
  useEffect(() => { ref.current?.scrollTo(0, ref.current.scrollHeight); }, [lines.length]);
  const exec = (cmd: string) => {
    const log = useStudio.getState().log; const [c, ...a] = cmd.trim().split(/\s+/);
    hist.current.unshift(cmd); hi.current = -1;
    if (c === "clear") return set({ console: [] });
    if (c === "compile") { log("info", "(compile uses the first testbench if any)"); return void run("compile", { testbench: a[0] }); }
    if (c === "sim" || c === "simulate") return void run("simulate", { testbench: a[0] });
    if (c === "synth" || c === "synthesize") return void run("synthesize", { target: a[0] ?? project?.config?.synth_target ?? "generic" });
    if (c === "ls") return log("out", tree.filter((t) => !t.is_dir).map((t) => t.path).join("\n"));
    if (c === "help" || c === "?") return log("info", "This is the studio tool console, not a system shell. Commands:\n  compile [tb]     compile RTL (+ testbench)\n  sim [tb]         run a simulation\n  synth [target]   synthesize (generic | ice40 | xilinx)\n  ls               list project files\n  clear");
    log("err", `Unknown command '${c}'. Type 'help'.`);
  };
  return (
    <div className="flex h-full flex-col">
      <div ref={ref} className="mono min-h-0 flex-1 overflow-auto px-3 py-2 text-[11.5px] leading-[17px]">
        {lines.length === 0 && <div className="text-dim">Tool console. Output of compile / simulate / synthesize appears here. Type <span className="text-mute">help</span>.</div>}
        {lines.map((l, i) => <pre key={i} className={cn("m-0 whitespace-pre-wrap break-words", l.kind === "cmd" && "mt-1.5 text-fg", l.kind === "out" && "text-mute", l.kind === "err" && "text-[#ff9a9e]", l.kind === "ok" && "text-accent", l.kind === "info" && "text-info")}>{l.text}</pre>)}
      </div>
      <div className="flex h-8 shrink-0 items-center gap-2 border-t border-line px-3"><span className="mono text-accent">$</span>
        <input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => {
          if (e.key === "Enter" && v.trim()) { useStudio.getState().log("cmd", "$ " + v); exec(v); setV(""); }
          if (e.key === "ArrowUp") { hi.current = Math.min(hi.current + 1, hist.current.length - 1); setV(hist.current[hi.current] ?? ""); }
          if (e.key === "ArrowDown") { hi.current = Math.max(hi.current - 1, -1); setV(hist.current[hi.current] ?? ""); }
        }} placeholder="compile · sim · synth · help" className="mono h-6 flex-1 bg-transparent text-[12px] outline-none placeholder:text-dim" /></div>
    </div>
  );
}

// ---------------- Compilation ----------------
function CompilationTab() {
  const { runs, run, running } = useStudio(); const r = runs.compile;
  return (
    <div className="flex h-full flex-col">
      <Toolbar>
        <Button size="sm" onClick={() => run("compile")} disabled={!!running.compile}><Hammer size={12} />Compile</Button>
        {r ? <><StatusPill status={r.status} /><span className="text-mute">{r.summary.errors} errors · {r.summary.warnings} warnings · {r.summary.duration}s</span><span className="text-dim">{timeAgo(r.created_at)}</span></> : <span className="text-mute">Not compiled yet.</span>}
      </Toolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {!r ? <Empty icon={<Hammer size={22} />} title="No compilation results">Compile runs Icarus Verilog on all RTL files plus the selected testbench. <span className="kbd">⌘B</span></Empty> : (
          <>
            {r.result?.missing_tool && <div className="p-3"><ErrorBox>Icarus Verilog is not installed. Run <span className="mono">brew install icarus-verilog</span>.</ErrorBox></div>}
            <DiagList diags={(r.diagnostics ?? []).filter((d) => d.severity !== "note")} empty={r.status === "passed" ? "No errors or warnings." : undefined} />
            {r.result?.command && <div className="mono border-t border-line px-3 py-1.5 text-[11px] text-dim">$ {r.result.command}</div>}
            <details className="border-t border-line"><summary className="cursor-pointer px-3 py-1.5 text-[11.5px] text-mute hover:text-fg">Raw compiler output</summary><Log text={r.log} /></details>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------- Simulation ----------------
export function useTestbenches() {
  const { tree, project } = useStudio();
  return useMemo(() => {
    const isTb = (p: string) => /\.(v|sv)$/.test(p) && (/^(tb|test|tests|sim)\//.test(p) || /(^|\/)[^/]*(_tb|tb_|testbench)[^/]*$/.test(p));
    const list = tree.filter((t) => !t.is_dir && isTb(t.path)).map((t) => t.path);
    const pref = project?.config?.top_tb as string | undefined;
    return { list, pref: pref && list.includes(pref) ? pref : list[0] };
  }, [tree, project]);
}
function SimulationTab() {
  const { runs, run, running, stop, pid, set } = useStudio(); const tbs = useTestbenches(); const [tb, setTb] = useState<string>("");
  const [hist, setHist] = useState<Run[]>([]);
  useEffect(() => { if (!tb && tbs.pref) setTb(tbs.pref); }, [tbs.pref, tb]);
  useEffect(() => { if (pid) api.get<Run[]>(`/api/projects/${pid}/runs?kind=simulate`).then(setHist).catch(() => {}); }, [pid, runs.simulate?.id]);
  const r = runs.simulate; const busy = !!running.simulate;
  return (
    <div className="flex h-full flex-col">
      <Toolbar>
        <select value={tb} onChange={(e) => setTb(e.target.value)} className="mono h-6 max-w-[240px] rounded border border-line2 bg-bg0 px-1.5 text-[11.5px] outline-none" aria-label="Testbench">
          {tbs.list.length === 0 && <option value="">no testbench found</option>}{tbs.list.map((t) => <option key={t}>{t}</option>)}
        </select>
        {busy ? <Button size="sm" variant="danger" onClick={() => stop("simulate")}><Square size={11} />Stop</Button> : <Button size="sm" variant="primary" disabled={!tb} onClick={() => run("simulate", { testbench: tb })}><Play size={11} />Simulate</Button>}
        {r && <><StatusPill status={busy ? "running" : r.status} /><span className="text-mute">{r.summary.reason ?? ""}</span></>}
        {r?.summary.vcd && <button onClick={() => set({ bottom: "waveforms", waveRun: r.id })} className="ml-auto flex items-center gap-1 text-info hover:underline"><Waves size={12} />Open waveform</button>}
      </Toolbar>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto">
          {!r ? <Empty icon={<FlaskConical size={22} />} title="No simulation results">{tbs.list.length ? "Select a testbench and press Simulate." : "This project has no testbench. Add one under tb/ (a module with no ports), or ask the AI engineer to generate one."} <span className="kbd">⌘↵</span></Empty> : (
            <>
              {r.status === "compile_error" && <DiagList diags={(r.diagnostics ?? []).filter((d) => d.severity === "error")} />}
              <Log text={r.log} />
            </>
          )}
        </div>
        <div className="hidden w-[250px] shrink-0 overflow-auto border-l border-line lg:block">
          <div className="px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-dim">History</div>
          {hist.slice(0, 20).map((h) => (
            <button key={h.id} onClick={async () => { const full = await api.get<Run>(`/api/runs/${h.id}`); useStudio.setState({ runs: { ...useStudio.getState().runs, simulate: full }, waveRun: full.summary.vcd ? full.id : useStudio.getState().waveRun }); }} className={cn("flex w-full items-center justify-between gap-2 px-3 py-1 text-left hover:bg-bg3", r?.id === h.id && "bg-bg3")}>
              <span className="mono truncate text-[11px] text-mute">{(h.summary.testbench ?? "").split("/").pop()}</span><span className="flex items-center gap-1.5"><span className="text-[10.5px] text-dim">{timeAgo(h.created_at)}</span><StatusIcon status={h.status} /></span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------- Synthesis ----------------
function SynthesisTab() {
  const { runs, run, running, project, stop } = useStudio(); const r = runs.synthesize; const busy = !!running.synthesize;
  const [target, setTarget] = useState<string>(project?.config?.synth_target ?? "generic"); const [net, setNet] = useState(false);
  const res = r?.summary?.resources as { name: string; value: number | null; source: string }[] | undefined;
  const tops = project?.tops ?? [];
  const [top, setTop] = useState("");
  return (
    <div className="flex h-full flex-col">
      <Toolbar>
        <select value={target} onChange={(e) => setTarget(e.target.value)} className="h-6 rounded border border-line2 bg-bg0 px-1.5 text-[11.5px] outline-none" aria-label="Synthesis target"><option value="generic">Generic gates</option><option value="ice40">Lattice iCE40</option><option value="xilinx">Xilinx 7-series</option></select>
        <select value={top} onChange={(e) => setTop(e.target.value)} className="mono h-6 rounded border border-line2 bg-bg0 px-1.5 text-[11.5px] outline-none" aria-label="Top module"><option value="">top: auto{tops[0] ? ` (${tops[0]})` : ""}</option>{(project?.modules ?? []).map((m) => <option key={m}>{m}</option>)}</select>
        {busy ? <Button size="sm" variant="danger" onClick={() => stop("synthesize")}><Square size={11} />Stop</Button> : <Button size="sm" variant="primary" onClick={() => run("synthesize", { target, top: top || undefined })}><Cpu size={12} />Synthesize</Button>}
        {r && <><StatusPill status={busy ? "running" : r.status} /><span className="text-mute">{r.summary.top && <>top <span className="mono text-fg">{r.summary.top}</span> · </>}{r.summary.duration}s</span></>}
        {r?.summary.netlist && <a className="ml-auto flex items-center gap-1 text-mute hover:text-fg" href={`${API}/api/runs/${r.id}/artifact/netlist.v`} download><Download size={12} />netlist.v</a>}
      </Toolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {!r ? <Empty icon={<Cpu size={22} />} title="No synthesis results">Yosys synthesizes the RTL files (testbenches excluded) and reports cell counts for the chosen target. Pick the board family that matches your device for meaningful LUT/FF numbers.</Empty> : r.status !== "passed" ? (
          <><div className="p-3"><ErrorBox>Synthesis {r.status}.</ErrorBox></div><DiagList diags={(r.diagnostics ?? []).filter((d) => d.severity === "error")} /><Log text={r.log} /></>
        ) : (
          <div className="grid grid-cols-[360px_1fr] gap-4 p-3">
            <div>
              <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-dim">Resource utilization · {r.result?.target_label}</div>
              <table className="w-full text-[12px]"><tbody>
                {res?.map((x) => (
                  <tr key={x.name} className="border-b border-line/60"><td className="py-1 text-mute">{x.name}</td>
                    <td className="mono py-1 text-right">{x.value === null ? <span className="text-dim">n/a</span> : x.value}</td>
                    <td className="py-1 pl-3 text-right"><Badge className={x.source.startsWith("tool") ? "text-accent" : "text-dim"} >{x.source === "unsupported" ? "unsupported for target" : "measured by yosys"}</Badge></td></tr>
                ))}
              </tbody></table>
              <div className="mt-3 rounded border border-line bg-bg0 p-2 text-[11.5px] leading-[17px] text-mute">
                <div className="mb-0.5 font-medium text-fg">Timing</div>
                {r.summary.timing?.logic_depth != null ? <div>Logic depth: <span className="mono text-fg">{r.summary.timing.logic_depth}</span> cell levels <span className="text-dim">(yosys ltp on generic gates, not nanoseconds)</span></div> : <div className="text-dim">Logic depth: <span className="text-warn">unsupported</span> for this target — use the Generic target for a depth figure.</div>}
                <div className="text-dim">Fmax / slack: <span className="text-warn">unsupported</span> — {r.summary.timing?.note}</div>
              </div>
            </div>
            <div className="min-w-0">
              <div className="mb-1.5 flex items-center gap-3 text-[10.5px] font-semibold uppercase tracking-wider text-dim">Cells by type
                {r.summary.netlist && <button className="normal-case tracking-normal text-info hover:underline" onClick={async () => { const t = await (await fetch(`${API}/api/runs/${r.id}/artifact/netlist.v`)).text(); useStudio.getState().openVirtual(`artifact:${r.id}/netlist.v`, `netlist (${r.summary.target})`, t); }}>open netlist in editor</button>}</div>
              <div className="mono grid grid-cols-2 gap-x-6 text-[11.5px]">{Object.entries((r.summary.cells_by_type ?? {}) as Record<string, number>).sort((a, b) => b[1] - a[1]).map(([k, v]) => <div key={k} className="flex justify-between border-b border-line/50 py-0.5"><span className="truncate text-mute">{k}</span><span>{v}</span></div>)}</div>
              <button onClick={() => setNet(!net)} className="mt-3 text-[11.5px] text-mute hover:text-fg">{net ? "Hide" : "Show"} yosys log</button>{net && <Log text={r.log} />}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- Verification ----------------
function VerificationTab() {
  const { pid, runs, set } = useStudio(); const [hist, setHist] = useState<Run[]>([]); const cur = useStudio((s) => s.project?.verification);
  useEffect(() => { if (pid) api.get<Run[]>(`/api/projects/${pid}/runs?kind=simulate&limit=100`).then(setHist).catch(() => {}); }, [pid, runs.simulate?.id]);
  const byTb = useMemo(() => { const m = new Map<string, Run[]>(); hist.forEach((h) => { const k = h.summary.testbench ?? "?"; (m.get(k) ?? m.set(k, []).get(k)!).push(h); }); return [...m.entries()]; }, [hist]);
  if (!hist.length) return <Empty icon={<ShieldCheck size={22} />} title="No verification runs">A testbench passes when the simulation exits cleanly and prints <span className="mono">TESTS_PASSED</span>. Anything else is reported as failed or "no verdict" — the studio never assumes success.</Empty>;
  return (
    <div className="h-full overflow-auto p-3">
      <div className="mb-3 flex items-center gap-2 text-[12px]"><span className="text-mute">Current design:</span>{cur ? <StatusPill status={cur.status} stale={!cur.current} /> : <StatusPill status={null} />}{cur && !cur.current && <span className="text-dim">code changed since the last simulation — re-run to verify the current state.</span>}</div>
      <table className="w-full text-[12px]"><thead><tr className="border-b border-line text-left text-[10.5px] uppercase tracking-wider text-dim"><th className="py-1 font-medium">Testbench</th><th className="font-medium">Latest</th><th className="font-medium">Reason</th><th className="font-medium">Runs</th><th className="font-medium">Pass rate</th><th className="font-medium">When</th></tr></thead><tbody>
        {byTb.map(([tb, rs]) => { const done = rs.filter((x) => ["passed", "failed"].includes(x.status)); const pass = done.filter((x) => x.status === "passed").length; return (
          <tr key={tb} className="border-b border-line/50 hover:bg-bg2"><td className="mono py-1.5">{tb}</td><td><StatusPill status={rs[0].status} /></td><td className="max-w-[260px] truncate text-mute" title={rs[0].summary.reason}>{rs[0].summary.reason ?? ""}</td><td className="mono">{rs.length}</td><td className="mono text-mute">{done.length ? `${pass}/${done.length}` : "—"}</td><td className="text-dim">{timeAgo(rs[0].created_at)}</td></tr>
        ); })}
      </tbody></table>
      <div className="mt-4 text-[11px] text-dim">Passing a self-written testbench shows consistency with that testbench, not proof of specification compliance. AI-generated testbenches deserve review.</div>
    </div>
  );
}

// ---------------- Problems ----------------
function ProblemsTab() {
  const { runs } = useStudio(); const p = allProblems(runs);
  if (!p.length) return <Empty icon={<ListChecks size={22} />} title="No problems detected">Errors and warnings from the latest compile, simulation and synthesis runs appear here. Click one to jump to its source line.</Empty>;
  return <div className="h-full overflow-auto"><DiagList diags={p} /></div>;
}
