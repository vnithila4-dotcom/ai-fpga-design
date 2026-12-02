"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Bot, Cpu, FlaskConical, Hammer, History, Network, PanelBottom, PanelLeft, Play, Save, Code2, Square, Loader2 } from "lucide-react";
import { useStudio } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Button, ErrorBox, IconBtn, Resizer, Segmented, Spinner, StatusPill } from "@/components/ui";
import { Logo } from "@/components/Logo";
import { Explorer } from "./Explorer";
import { EditorArea } from "./EditorArea";
import { BottomPanel, useTestbenches } from "./BottomPanel";
import { AIPanel } from "./AIPanel";
import { ArchitectureView } from "./Architecture";
import { HistoryView } from "./History";

export function Workspace({ pid }: { pid: string }) {
  const s = useStudio(); const q = useSearchParams(); const tbs = useTestbenches();
  const wide = useRef<HTMLDivElement>(null);
  useEffect(() => { s.load(pid); /* eslint-disable-next-line */ }, [pid]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const m = e.metaKey || e.ctrlKey; if (!m) return; const st = useStudio.getState();
      if (e.key === "s") { e.preventDefault(); st.save(); }
      else if (e.key === "b") { e.preventDefault(); st.run("compile", { testbench: tbs.pref }); }
      else if (e.key === "Enter") { e.preventDefault(); st.run("simulate", { testbench: tbs.pref }); }
      else if (e.key === "j") { e.preventDefault(); st.set({ bottomOpen: !st.bottomOpen }); }
      else if (e.key === "l") { e.preventDefault(); st.set({ rightOpen: !st.rightOpen }); }
      else if (e.key === "\\") { e.preventDefault(); st.set({ leftOpen: !st.leftOpen }); }
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [tbs.pref]);
  useEffect(() => {
    const b = (e: BeforeUnloadEvent) => { if (useStudio.getState().tabs.some((t) => !t.readOnly && t.content !== t.saved)) { e.preventDefault(); } };
    window.addEventListener("beforeunload", b); return () => window.removeEventListener("beforeunload", b);
  }, []);

  if (s.loadError) return <div className="mx-auto mt-24 max-w-lg"><ErrorBox>{s.loadError}</ErrorBox><div className="mt-3"><Link href="/" className="text-info hover:underline">← Back to dashboard</Link></div></div>;
  if (!s.project) return <div className="flex h-screen items-center justify-center"><Spinner /></div>;
  const dirty = s.tabs.some((t) => !t.readOnly && t.content !== t.saved);
  const v = s.project.verification;
  const runBtn = (kind: "compile" | "simulate" | "synthesize", icon: React.ReactNode, label: string, extra?: { testbench?: string }, tip?: string) => (
    s.running[kind]
      ? <Button size="sm" variant="danger" onClick={() => s.stop(kind)} title="Stop"><Square size={10} />Stop</Button>
      : <Button size="sm" onClick={() => s.run(kind, { ...extra, target: s.project?.config?.synth_target })} title={tip}>{icon}{label}</Button>
  );

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <header className="flex h-10 shrink-0 items-center gap-3 border-b border-line bg-bg1 px-3">
        <Link href="/" className="flex items-center gap-1.5" aria-label="Dashboard"><Logo size={16} /></Link>
        <span className="text-dim">/</span>
        <div className="flex items-baseline gap-2"><span className="text-[13px] font-medium">{s.project.name}</span><span className="text-[11px] text-dim">{s.project.language} · {s.project.board}</span></div>
        <Segmented value={s.view} onChange={(v) => s.set({ view: v })} options={[{ value: "editor", label: <><Code2 size={11} />Editor</> }, { value: "architecture", label: <><Network size={11} />Architecture</> }, { value: "history", label: <><History size={11} />History</> }]} />
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => s.save()} disabled={!dirty} title="Save (⌘S)"><Save size={12} />{dirty ? "Save" : "Saved"}</Button>
          {runBtn("compile", <Hammer size={12} />, "Compile", { testbench: tbs.pref }, "Compile (⌘B)")}
          {s.running.simulate ? <Button size="sm" variant="danger" onClick={() => s.stop("simulate")}><Square size={10} />Stop</Button> : <Button size="sm" variant="primary" onClick={() => s.run("simulate", { testbench: tbs.pref })} title="Simulate (⌘↵)"><Play size={11} />Simulate</Button>}
          {runBtn("synthesize", <Cpu size={12} />, "Synthesize")}
          <span className="mx-1 h-4 w-px bg-line2" />
          <IconBtn active={s.leftOpen} onClick={() => s.set({ leftOpen: !s.leftOpen })} title="Toggle explorer (⌘\\)" aria-label="Toggle explorer"><PanelLeft size={14} /></IconBtn>
          <IconBtn active={s.bottomOpen} onClick={() => s.set({ bottomOpen: !s.bottomOpen })} title="Toggle panel (⌘J)" aria-label="Toggle bottom panel"><PanelBottom size={14} /></IconBtn>
          <IconBtn active={s.rightOpen} onClick={() => s.set({ rightOpen: !s.rightOpen })} title="Toggle AI engineer (⌘L)" aria-label="Toggle AI panel"><Bot size={14} /></IconBtn>
        </div>
      </header>

      <div className="flex min-h-0 flex-1" ref={wide}>
        {s.leftOpen && (<><div style={{ width: s.leftW }} className="shrink-0"><Explorer /></div><Resizer dir="h" onDrag={(d) => s.set({ leftW: Math.min(500, Math.max(180, useStudio.getState().leftW + d)) })} /></>)}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
            {s.view === "editor" && <EditorArea />}
            {s.view === "architecture" && <ArchitectureView />}
            {s.view === "history" && <HistoryView />}
          </div>
          {s.bottomOpen && <Resizer dir="v" onDrag={(d) => s.set({ bottomH: Math.min(window.innerHeight - 200, Math.max(120, useStudio.getState().bottomH - d)) })} />}
          <div style={{ height: s.bottomOpen ? s.bottomH : 32 }} className="shrink-0"><BottomPanel /></div>
        </div>
        {s.rightOpen && (<><Resizer dir="h" onDrag={(d) => s.set({ rightW: Math.min(700, Math.max(300, useStudio.getState().rightW - d)) })} /><div style={{ width: s.rightW }} className="shrink-0"><AIPanel autoPrompt={q.get("prompt") ?? undefined} /></div></>)}
      </div>

      <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-line bg-bg1 px-3 text-[11px] text-mute">
        <span className="flex items-center gap-1.5">{(["iverilog", "yosys"] as const).map((t) => <span key={t} className="flex items-center gap-1" title={s.health?.tools[t]?.path ?? "not installed"}><span className={cn("h-1.5 w-1.5 rounded-full", s.health?.tools[t]?.installed ? "bg-accent" : "bg-err")} />{t}</span>)}</span>
        <span title={s.health?.isolation} className="flex items-center gap-1"><span className={cn("h-1.5 w-1.5 rounded-full", s.health?.runner === "local" ? "bg-warn" : "bg-accent")} />sandbox: {s.health?.runner}</span>
        {Object.values(s.running).some(Boolean) && <span className="flex items-center gap-1 text-info"><Loader2 size={11} className="spin" />running {Object.keys(s.running).join(", ")}</span>}
        <span className="ml-auto flex items-center gap-3">
          {v && <span className="flex items-center gap-1">verification <StatusPill status={v.status} stale={!v.current} /></span>}
          {s.active && !s.active.startsWith("artifact:") && <span className="mono">Ln {s.cursor.line}, Col {s.cursor.col}</span>}
          <span className="mono text-dim">{s.health?.ai.configured ? s.health.ai.model : "AI off"}</span>
        </span>
      </footer>
    </div>
  );
}
