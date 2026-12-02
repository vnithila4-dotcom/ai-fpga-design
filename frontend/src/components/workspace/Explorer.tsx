"use client";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FilePlus, FileText, Folder, FolderOpen, FolderPlus, Search, FileCode2, Waves, Cpu, ScrollText, Settings2, X } from "lucide-react";
import { api } from "@/lib/api";
import type { TreeEntry } from "@/lib/api";
import { useStudio } from "@/lib/store";
import { cn, bytes } from "@/lib/utils";
import { ConfirmModal, ContextMenu, IconBtn, PromptModal, type MenuItem } from "@/components/ui";

interface Node { name: string; path: string; is_dir: boolean; size: number; children: Node[] }
const SECTION: Record<string, string> = { rtl: "RTL sources", tb: "Testbenches", constraints: "Constraints", sim: "Simulation", docs: "Documentation" };

function build(entries: TreeEntry[]): Node[] {
  const root: Node = { name: "", path: "", is_dir: true, size: 0, children: [] };
  const map = new Map<string, Node>([["", root]]);
  for (const e of [...entries].sort((a, b) => a.path.localeCompare(b.path))) {
    const parts = e.path.split("/");
    let parent = root;
    parts.forEach((part, i) => {
      const p = parts.slice(0, i + 1).join("/");
      let n = map.get(p);
      if (!n) { n = { name: part, path: p, is_dir: i < parts.length - 1 || e.is_dir, size: e.size, children: [] }; map.set(p, n); parent.children.push(n); }
      parent = n;
    });
  }
  const sort = (n: Node) => { n.children.sort((a, b) => Number(b.is_dir) - Number(a.is_dir) || a.name.localeCompare(b.name)); n.children.forEach(sort); };
  sort(root);
  return root.children;
}
function fileIcon(name: string) {
  if (/\.(v|sv|vh|svh)$/.test(name)) return <FileCode2 size={13} className={/(^|_)tb|testbench/.test(name) ? "text-info" : "text-accent"} />;
  if (/\.(xdc|pcf|lpf|sdc|cst)$/.test(name)) return <Settings2 size={13} className="text-warn" />;
  if (/\.(md|txt)$/.test(name)) return <ScrollText size={13} className="text-mute" />;
  return <FileText size={13} className="text-mute" />;
}

export function Explorer() {
  const { pid, tree, active, openFile, refreshTree, tabs, closeTab, runs } = useStudio();
  const openVirtual = useStudio((s) => s.openVirtual);
  const [open, setOpen] = useState<Record<string, boolean>>({ "": true });
  const [filter, setFilter] = useState("");
  const [content, setContent] = useState(false);
  const [hits, setHits] = useState<{ path: string; line: number; text: string }[] | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; node: Node | null } | null>(null);
  const [prompt, setPrompt] = useState<null | { kind: "file" | "folder" | "rename"; base: string; node?: Node }>(null);
  const [del, setDel] = useState<Node | null>(null);
  const [artifacts, setArtifacts] = useState<{ run_id: string; name: string; kind: string; size: number; at: number; label: string }[]>([]);
  const nodes = useMemo(() => build(tree), [tree]);
  const nonce = useStudio((s) => s.stateNonce);

  useEffect(() => { if (pid) api.get<typeof artifacts>(`/api/projects/${pid}/artifacts`).then(setArtifacts).catch(() => {}); }, [pid, runs.simulate?.id, runs.synthesize?.id]);
  useEffect(() => {
    if (!content || !filter.trim() || !pid) { setHits(null); return; }
    const t = setTimeout(() => api.get<typeof hits>(`/api/projects/${pid}/search?q=${encodeURIComponent(filter)}`).then(setHits).catch(() => setHits([])), 250);
    return () => clearTimeout(t);
  }, [filter, content, pid, nonce]);

  const toggle = (p: string) => setOpen((o) => ({ ...o, [p]: !(o[p] ?? true) }));
  const matches = (n: Node): boolean => !filter || content || n.name.toLowerCase().includes(filter.toLowerCase()) || n.children.some(matches);

  const items = (n: Node | null): (MenuItem | "sep")[] => {
    const dir = n ? (n.is_dir ? n.path : n.path.split("/").slice(0, -1).join("/")) : "";
    const base = dir ? dir + "/" : "";
    return [
      { label: "New file…", onClick: () => setPrompt({ kind: "file", base }) },
      { label: "New folder…", onClick: () => setPrompt({ kind: "folder", base }) },
      ...(n ? ["sep" as const, { label: "Rename…", onClick: () => setPrompt({ kind: "rename", base: n.path, node: n }) }, { label: "Copy path", onClick: () => navigator.clipboard?.writeText(n.path) }, "sep" as const, { label: "Delete", danger: true, onClick: () => setDel(n) }] : []),
    ];
  };

  const row = (n: Node, depth: number): React.ReactNode => {
    if (!matches(n)) return null;
    const isOpen = filter ? true : (open[n.path] ?? true);
    return (
      <div key={n.path}>
        <div
          onClick={() => (n.is_dir ? toggle(n.path) : openFile(n.path))}
          onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, node: n }); }}
          className={cn("group flex h-[22px] cursor-pointer items-center gap-1 pr-2 text-[12.5px] hover:bg-bg3", active === n.path && "bg-bg3 text-fg", !n.is_dir && active !== n.path && "text-mute")}
          style={{ paddingLeft: 8 + depth * 12 }}
        >
          {n.is_dir ? (isOpen ? <ChevronDown size={12} className="shrink-0 text-dim" /> : <ChevronRight size={12} className="shrink-0 text-dim" />) : <span className="w-3 shrink-0" />}
          {n.is_dir ? (isOpen ? <FolderOpen size={13} className="shrink-0 text-dim" /> : <Folder size={13} className="shrink-0 text-dim" />) : fileIcon(n.name)}
          <span className="truncate">{n.name}</span>
          {n.is_dir && depth === 0 && SECTION[n.name] && <span className="ml-1 truncate text-[10.5px] text-dim">{SECTION[n.name]}</span>}
          {!n.is_dir && <span className="ml-auto hidden text-[10.5px] text-dim group-hover:block">{bytes(n.size)}</span>}
        </div>
        {n.is_dir && isOpen && n.children.map((c) => row(c, depth + 1))}
      </div>
    );
  };

  const submit = async (v: string) => {
    if (!prompt) return;
    if (prompt.kind === "file") { const path = prompt.base + v; await api.put(`/api/projects/${pid}/files`, { path, content: "" }); await refreshTree(); await openFile(path); }
    else if (prompt.kind === "folder") { await api.post(`/api/projects/${pid}/mkdir`, { path: prompt.base + v }); await refreshTree(); }
    else if (prompt.node) {
      const old = prompt.node.path; await api.post(`/api/projects/${pid}/rename`, { old, new: v });
      // close tabs of renamed paths; they reopen from the new location
      tabs.filter((t) => t.path === old || t.path.startsWith(old + "/")).forEach((t) => closeTab(t.path));
      await refreshTree(); if (!prompt.node.is_dir) await openFile(v);
    }
  };

  return (
    <div className="flex h-full flex-col bg-bg1" onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, node: null }); }}>
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-line px-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-mute">Explorer</span>
        <div className="flex gap-0.5">
          <IconBtn title="New file" aria-label="New file" onClick={() => setPrompt({ kind: "file", base: "rtl/" })}><FilePlus size={13} /></IconBtn>
          <IconBtn title="New folder" aria-label="New folder" onClick={() => setPrompt({ kind: "folder", base: "" })}><FolderPlus size={13} /></IconBtn>
        </div>
      </div>
      <div className="relative border-b border-line p-2">
        <Search size={12} className="absolute left-4 top-[15px] text-dim" />
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={content ? "Search in files…" : "Filter files…"} className="h-6 w-full rounded border border-line2 bg-bg0 pl-6 pr-14 text-[12px] outline-none focus:border-accent" />
        <div className="absolute right-3 top-[11px] flex items-center gap-1">
          {filter && <button onClick={() => setFilter("")} className="text-dim hover:text-fg" aria-label="Clear"><X size={11} /></button>}
          <button onClick={() => setContent(!content)} title="Search file contents" className={cn("rounded px-1 text-[10px]", content ? "bg-accent text-black" : "text-dim hover:text-fg")}>Aa</button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto py-1">
        {content && filter ? (
          hits === null ? null : hits.length === 0 ? <div className="px-3 py-3 text-[12px] text-mute">No matches.</div> :
          hits.map((h, i) => (<button key={i} onClick={() => openFile(h.path, { line: h.line || 1 })} className="block w-full px-3 py-1 text-left hover:bg-bg3"><div className="truncate text-[11.5px] text-fg">{h.path}{h.line ? <span className="text-dim">:{h.line}</span> : null}</div><div className="mono truncate text-[11px] text-mute">{h.text}</div></button>))
        ) : tree.length === 0 ? (
          <div className="px-3 py-6 text-center text-[12px] leading-5 text-mute">Empty project.<br />Create a file with <FilePlus size={11} className="inline" /> or ask the AI engineer to generate a design.</div>
        ) : nodes.map((n) => row(n, 0))}

        {!filter && artifacts.length > 0 && (
          <div className="mt-2 border-t border-line pt-1">
            <div className="flex h-6 items-center gap-1 px-3 text-[10.5px] font-semibold uppercase tracking-wider text-dim">Generated artifacts</div>
            {artifacts.slice(0, 8).map((a) => (
              <div key={a.run_id + a.name} onClick={async () => {
                if (a.kind === "waveform") { useStudio.setState({ waveRun: a.run_id, bottomOpen: true, bottom: "waveforms" }); return; }
                const r = await fetch(`${(await import("@/lib/api")).API}/api/runs/${a.run_id}/artifact/${a.name}`); openVirtual(`artifact:${a.run_id}/${a.name}`, `netlist (${a.label})`, await r.text());
              }} className="flex h-[22px] cursor-pointer items-center gap-1.5 px-3 text-[12px] text-mute hover:bg-bg3 hover:text-fg">
                {a.kind === "waveform" ? <Waves size={13} className="text-info" /> : <Cpu size={13} className="text-warn" />}
                <span className="truncate">{a.kind === "waveform" ? `wave · ${(a.label ?? "").split("/").pop()}` : `netlist · ${a.label}`}</span>
                <span className="ml-auto text-[10.5px] text-dim">{bytes(a.size)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={items(menu.node)} onClose={() => setMenu(null)} />}
      {prompt && <PromptModal title={prompt.kind === "rename" ? "Rename" : prompt.kind === "file" ? "New file" : "New folder"} label={prompt.kind === "rename" ? "New path" : `Name (relative to ${prompt.base || "project root"})`} initial={prompt.kind === "rename" ? prompt.base : ""} confirm={prompt.kind === "rename" ? "Rename" : "Create"} onSubmit={submit} onClose={() => setPrompt(null)} />}
      {del && <ConfirmModal title={`Delete ${del.is_dir ? "folder" : "file"}`} onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/api/projects/${pid}/files?path=${encodeURIComponent(del.path)}`); tabs.filter((t) => t.path === del.path || t.path.startsWith(del.path + "/")).forEach((t) => closeTab(t.path)); await refreshTree(); }}>Delete <span className="mono text-fg">{del.path}</span>{del.is_dir ? " and everything inside it" : ""}? The deletion is recorded in version history and can be restored.</ConfirmModal>}
    </div>
  );
}
