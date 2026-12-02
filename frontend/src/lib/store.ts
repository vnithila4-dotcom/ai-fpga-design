"use client";
import { create } from "zustand";
import { api, type Diagnostic, type Health, type Project, type Run, type TreeEntry, ApiError } from "./api";

export interface Tab { path: string; content: string; saved: string; readOnly?: boolean; title?: string }
export type BottomTab = "terminal" | "compilation" | "simulation" | "waveforms" | "synthesis" | "verification" | "problems";
export type CenterView = "editor" | "architecture" | "history";
export interface ConsoleLine { t: number; kind: "cmd" | "out" | "err" | "info" | "ok"; text: string }
export interface Reveal { path: string; line: number; col: number; nonce: number }

interface S {
  pid: string | null;
  project: Project | null;
  tree: TreeEntry[];
  health: Health | null;
  tabs: Tab[];
  active: string | null;
  view: CenterView;
  bottom: BottomTab;
  bottomOpen: boolean;
  bottomH: number;
  leftW: number;
  rightW: number;
  rightOpen: boolean;
  leftOpen: boolean;
  runs: Partial<Record<"compile" | "simulate" | "synthesize", Run>>;
  running: Partial<Record<"compile" | "simulate" | "synthesize", string>>;
  waveRun: string | null;
  console: ConsoleLine[];
  reveal: Reveal | null;
  cursor: { line: number; col: number };
  loadError: string | null;
  stateNonce: number; // bumps whenever project content changes (versions, hierarchy refresh)

  load: (pid: string) => Promise<void>;
  refreshTree: () => Promise<void>;
  refreshProject: () => Promise<void>;
  openFile: (path: string, at?: { line: number; col?: number }) => Promise<void>;
  openVirtual: (path: string, title: string, content: string) => void;
  closeTab: (path: string) => void;
  edit: (path: string, content: string) => void;
  save: (path?: string) => Promise<void>;
  saveAll: () => Promise<void>;
  reloadFromDisk: () => Promise<void>;
  log: (kind: ConsoleLine["kind"], text: string) => void;
  run: (kind: "compile" | "simulate" | "synthesize", opts?: { testbench?: string; top?: string; target?: string }) => Promise<Run | null>;
  stop: (kind: "compile" | "simulate" | "synthesize") => Promise<void>;
  set: (p: Partial<S>) => void;
}

export const useStudio = create<S>((set, get) => ({
  pid: null, project: null, tree: [], health: null, tabs: [], active: null, view: "editor", bottom: "terminal", bottomOpen: true, bottomH: 280,
  leftW: 250, rightW: 400, rightOpen: true, leftOpen: true, runs: {}, running: {}, waveRun: null, console: [], reveal: null, cursor: { line: 1, col: 1 }, loadError: null, stateNonce: 0,

  set: (p) => set(p),
  log: (kind, text) => set((s) => ({ console: [...s.console.slice(-400), { t: Date.now(), kind, text }] })),

  load: async (pid) => {
    set({ pid, project: null, tree: [], tabs: [], active: null, runs: {}, running: {}, waveRun: null, console: [], loadError: null, view: "editor" });
    try {
      const [project, tree, health, runs] = await Promise.all([
        api.get<Project>(`/api/projects/${pid}`), api.get<TreeEntry[]>(`/api/projects/${pid}/tree`), api.get<Health>("/api/health"), api.get<Run[]>(`/api/projects/${pid}/runs`),
      ]);
      const latest: S["runs"] = {};
      for (const r of runs) if (r.status !== "running" && !latest[r.kind]) latest[r.kind] = r;
      // load diagnostics/result for latest runs so Problems is populated after reload
      for (const k of Object.keys(latest) as (keyof S["runs"])[]) { try { latest[k] = await api.get<Run>(`/api/runs/${latest[k]!.id}`); } catch {} }
      const sim = latest.simulate;
      set({ project, tree, health, runs: latest, waveRun: sim?.summary?.vcd ? sim.id : null });
      const first = tree.find((t) => !t.is_dir && t.path === project.config?.top_tb) ?? tree.find((t) => !t.is_dir && t.path.startsWith("rtl/")) ?? tree.find((t) => !t.is_dir);
      if (first) await get().openFile(first.path);
    } catch (e) { set({ loadError: e instanceof ApiError ? e.message : String(e) }); }
  },
  refreshTree: async () => { const pid = get().pid; if (!pid) return; set({ tree: await api.get<TreeEntry[]>(`/api/projects/${pid}/tree`), stateNonce: get().stateNonce + 1 }); },
  refreshProject: async () => { const pid = get().pid; if (!pid) return; set({ project: await api.get<Project>(`/api/projects/${pid}`) }); },

  openFile: async (path, at) => {
    const s = get();
    if (!s.tabs.find((t) => t.path === path)) {
      const f = await api.get<{ content: string }>(`/api/projects/${s.pid}/files?path=${encodeURIComponent(path)}`);
      set({ tabs: [...get().tabs, { path, content: f.content, saved: f.content }] });
    }
    set({ active: path, view: "editor", reveal: at ? { path, line: at.line, col: at.col ?? 1, nonce: Date.now() } : get().reveal });
  },
  openVirtual: (path, title, content) => {
    const s = get();
    if (!s.tabs.find((t) => t.path === path)) set({ tabs: [...s.tabs, { path, content, saved: content, readOnly: true, title }] });
    set({ active: path, view: "editor" });
  },
  closeTab: (path) => {
    const s = get(); const i = s.tabs.findIndex((t) => t.path === path); if (i < 0) return;
    const tabs = s.tabs.filter((t) => t.path !== path);
    set({ tabs, active: s.active === path ? (tabs[Math.min(i, tabs.length - 1)]?.path ?? null) : s.active });
  },
  edit: (path, content) => set((s) => ({ tabs: s.tabs.map((t) => (t.path === path ? { ...t, content } : t)) })),
  save: async (path) => {
    const s = get(); const p = path ?? s.active; const tab = s.tabs.find((t) => t.path === p);
    if (!tab || tab.readOnly || tab.content === tab.saved) return;
    try {
      await api.put(`/api/projects/${s.pid}/files`, { path: tab.path, content: tab.content });
      set({ tabs: get().tabs.map((t) => (t.path === tab.path ? { ...t, saved: tab.content } : t)), stateNonce: get().stateNonce + 1 });
      get().refreshProject();
    } catch (e: any) { get().log("err", `Save failed for ${tab.path}: ${e.message}`); throw e; }
  },
  saveAll: async () => { for (const t of get().tabs) if (!t.readOnly && t.content !== t.saved) await get().save(t.path); },
  reloadFromDisk: async () => {
    const s = get();
    const tabs = await Promise.all(s.tabs.map(async (t) => {
      if (t.readOnly) return t;
      try { const f = await api.get<{ content: string }>(`/api/projects/${s.pid}/files?path=${encodeURIComponent(t.path)}`); return { ...t, content: f.content, saved: f.content }; } catch { return null; }
    }));
    const kept = tabs.filter(Boolean) as Tab[];
    set({ tabs: kept, active: kept.find((t) => t.path === s.active) ? s.active : kept[0]?.path ?? null, stateNonce: s.stateNonce + 1 });
    await get().refreshTree(); await get().refreshProject();
  },

  run: async (kind, opts = {}) => {
    const s = get();
    if (s.running[kind]) return null;
    try { await s.saveAll(); } catch { return null; }
    const log = get().log;
    const tb = opts.testbench;
    const label = kind === "compile" ? "compile" : kind === "simulate" ? "simulate" : "synthesize";
    log("cmd", `$ ${label}${tb ? " " + tb : ""}${opts.target ? " --target " + opts.target : ""}`);
    set({ bottomOpen: true, bottom: kind === "compile" ? "compilation" : kind === "simulate" ? "simulation" : "synthesis" });
    let run: Run;
    try { run = await api.post<Run>(`/api/projects/${s.pid}/${kind}`, { testbench: tb, top: opts.top, target: opts.target ?? "generic" }); }
    catch (e: any) { log("err", e.message); return null; }
    set({ running: { ...get().running, [kind]: run.id } });
    try {
      for (;;) {
        await new Promise((r) => setTimeout(r, 350));
        const r = await api.get<Run>(`/api/runs/${run.id}`);
        if (r.status !== "running") { run = r; break; }
      }
    } catch (e: any) { log("err", e.message); set({ running: { ...get().running, [kind]: undefined } }); return null; }
    const running = { ...get().running }; delete running[kind];
    set({ runs: { ...get().runs, [kind]: run }, running, waveRun: kind === "simulate" && run.summary?.vcd ? run.id : get().waveRun });
    if (run.log) log(run.status === "passed" ? "out" : "err", run.log.trim().slice(-6000));
    const errs = (run.diagnostics ?? []).filter((d) => d.severity === "error").length;
    log(run.status === "passed" ? "ok" : "err", `${label}: ${run.status}${run.summary?.reason ? " — " + run.summary.reason : ""}${errs ? ` (${errs} error${errs > 1 ? "s" : ""})` : ""}`);
    get().refreshProject();
    return run;
  },
  stop: async (kind) => { const id = get().running[kind]; if (id) { await api.post(`/api/runs/${id}/stop`); get().log("info", "Stop requested"); } },
}));

export function allProblems(runs: S["runs"]): (Diagnostic & { source: string })[] {
  const out: (Diagnostic & { source: string })[] = [];
  const seen = new Set<string>();
  for (const k of ["compile", "simulate", "synthesize"] as const) {
    for (const d of runs[k]?.diagnostics ?? []) {
      if (d.severity === "note") continue;
      const key = `${d.file}:${d.line}:${d.message}`;
      if (seen.has(key)) continue; seen.add(key);
      out.push({ ...d, source: k });
    }
  }
  return out;
}
