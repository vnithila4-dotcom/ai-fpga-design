"use client";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Bot, History as HistoryIcon, RotateCcw, User, Play, Camera } from "lucide-react";
import { api, type Version } from "@/lib/api";
import { useStudio } from "@/lib/store";
import { cn, timeAgo } from "@/lib/utils";
import { Badge, Button, ConfirmModal, Empty, Segmented, Spinner, StatusPill } from "@/components/ui";
import { defineTheme } from "./EditorArea";

export const Diff = dynamic(() => import("@monaco-editor/react").then((m) => m.DiffEditor), { ssr: false, loading: () => <div className="flex h-full items-center justify-center"><Spinner /></div> });
export const diffOptions = { readOnly: true, renderSideBySide: true, fontSize: 12.5, fontFamily: "var(--font-jb), ui-monospace, monospace", minimap: { enabled: false }, scrollBeyondLastLine: false, automaticLayout: true } as const;

export function HistoryView() {
  const { pid, stateNonce, reloadFromDisk } = useStudio();
  const [vs, setVs] = useState<Version[] | null>(null); const [sel, setSel] = useState<string | null>(null);
  const [mode, setMode] = useState<"prev" | "cur">("prev"); const [file, setFile] = useState<string | null>(null);
  const [snaps, setSnaps] = useState<Record<string, Record<string, string>>>({}); const [restore, setRestore] = useState<Version | null>(null);
  const [curFiles, setCurFiles] = useState<Record<string, string>>({});
  const load = () => pid && api.get<Version[]>(`/api/projects/${pid}/versions`).then((v) => { setVs(v); setSel((s) => s ?? v[0]?.id ?? null); });
  useEffect(() => { load(); }, [pid, stateNonce]);
  const idx = vs?.findIndex((v) => v.id === sel) ?? -1; const v = idx >= 0 ? vs![idx] : null; const prev = idx >= 0 ? vs![idx + 1] : null;
  const need = useMemo(() => [v?.id, mode === "prev" ? prev?.id : null].filter(Boolean) as string[], [v, prev, mode]);
  useEffect(() => { need.forEach((id) => { if (!snaps[id]) api.get<Record<string, string>>(`/api/projects/${pid}/versions/${id}/files`).then((s) => setSnaps((m) => ({ ...m, [id]: s }))); }); }, [need, pid, snaps]);
  useEffect(() => { if (mode === "cur" && vs?.[0]) api.get<Record<string, string>>(`/api/projects/${pid}/versions/${vs[0].id}/files`).then(setCurFiles); }, [mode, vs, pid]);
  const left = mode === "prev" ? (prev ? snaps[prev.id] : {}) : curFiles; const right = v ? snaps[v.id] : undefined;
  const files = useMemo(() => right && left ? [...new Set([...Object.keys(left), ...Object.keys(right)])].filter((p) => left[p] !== right[p]).sort() : [], [left, right]);
  useEffect(() => { if (!file || !files.includes(file)) setFile(files[0] ?? null); }, [files, file]);

  if (!vs) return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  if (!vs.length) return <Empty icon={<HistoryIcon size={22} />} title="No versions yet">Every save, AI change and restore creates a version here.</Empty>;
  return (
    <div className="flex h-full min-h-0">
      <div className="w-[300px] shrink-0 overflow-auto border-r border-line bg-bg1">
        <div className="flex h-8 items-center border-b border-line px-3 text-[11px] font-semibold uppercase tracking-wider text-mute">Version history · {vs.length}</div>
        {vs.map((x, i) => (
          <button key={x.id} onClick={() => setSel(x.id)} className={cn("block w-full border-b border-line/60 px-3 py-2 text-left hover:bg-bg2", sel === x.id && "bg-bg3")}>
            <div className="flex items-center gap-1.5 text-[12px]">{x.source === "ai" ? <Bot size={12} className="text-accent" /> : x.source === "run" ? <Camera size={12} className="text-dim" /> : <User size={12} className="text-mute" />}<span className="truncate">{x.label || x.source}</span>{i === 0 && <Badge className="ml-auto text-accent">current</Badge>}</div>
            <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-dim"><span>{timeAgo(x.created_at)}</span><span>{x.changed.length} file{x.changed.length === 1 ? "" : "s"}</span>
              {x.runs.filter((r) => r.kind === "simulate").slice(-1).map((r) => <StatusPill key={r.id} status={r.status} />)}</div>
          </button>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {v && (
          <div className="flex h-9 shrink-0 items-center gap-3 border-b border-line px-3 text-[12px]">
            <span className="font-medium">{v.label}</span><Badge>{v.source === "ai" ? "AI change" : v.source}</Badge>
            <Segmented value={mode} onChange={setMode} options={[{ value: "prev", label: "vs previous" }, { value: "cur", label: "vs current" }]} />
            <div className="ml-auto flex items-center gap-2">
              {v.runs.map((r) => <span key={r.id} className="flex items-center gap-1 text-[11px] text-dim">{r.kind}<StatusPill status={r.status} /></span>)}
              {idx > 0 && <Button size="sm" onClick={() => setRestore(v)}><RotateCcw size={11} />Restore this version</Button>}
            </div>
          </div>
        )}
        {v && v.runs.length === 0 && <div className="shrink-0 border-b border-line bg-bg1 px-3 py-1 text-[11px] text-dim"><Play size={10} className="mr-1 inline" />No simulation or synthesis has been run on this exact version.</div>}
        <div className="flex min-h-0 flex-1">
          <div className="w-[180px] shrink-0 overflow-auto border-r border-line">
            {files.length === 0 ? <div className="p-3 text-[12px] text-mute">{mode === "cur" && idx === 0 ? "This is the current version." : "No file differences."}</div> : files.map((f) => <button key={f} onClick={() => setFile(f)} className={cn("mono block w-full truncate px-3 py-1 text-left text-[11.5px] hover:bg-bg3", file === f ? "bg-bg3 text-fg" : "text-mute")}>{f}</button>)}
          </div>
          <div className="min-w-0 flex-1">{file && left && right ? <Diff original={left[file] ?? ""} modified={right[file] ?? ""} language="systemverilog" theme="studio" beforeMount={defineTheme} options={diffOptions} /> : <Empty title="Select a changed file" />}</div>
        </div>
      </div>
      {restore && <ConfirmModal title="Restore version" confirm="Restore" danger={false} onClose={() => setRestore(null)} onConfirm={async () => { await api.post(`/api/projects/${pid}/versions/${restore.id}/restore`); await reloadFromDisk(); load(); }}>Replace all project files with the snapshot “{restore.label}”. Your current state is saved as a version first, so nothing is lost.</ConfirmModal>}
    </div>
  );
}
