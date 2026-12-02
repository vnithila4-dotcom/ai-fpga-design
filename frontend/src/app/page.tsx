"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, Cpu, FlaskConical, Plus, Search, Sparkles, Trash2, Layers, CornerDownLeft } from "lucide-react";
import { api, type Health, type Project, type Template, type Run } from "@/lib/api";
import { timeAgo, cn } from "@/lib/utils";
import { Badge, Button, Empty, ErrorBox, Spinner, StatusPill, ConfirmModal, IconBtn } from "@/components/ui";
import { Logo } from "@/components/Logo";
import { NewProjectModal } from "@/components/dashboard/NewProjectModal";

type RecentRun = Run & { project_name: string };
type Recent = { id: string; label: string; at: number; files: string[]; project_id: string; project_name: string };

export default function Dashboard() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [runs, setRuns] = useState<RecentRun[]>([]);
  const [changes, setChanges] = useState<Recent[]>([]);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [modal, setModal] = useState<{ tpl?: string } | null>(null);
  const [del, setDel] = useState<Project | null>(null);
  const [prompt, setPrompt] = useState("");

  const load = useCallback(async () => {
    try {
      const [p, t, h, r, c] = await Promise.all([api.get<Project[]>("/api/projects"), api.get<Template[]>("/api/templates"), api.get<Health>("/api/health"), api.get<RecentRun[]>("/api/recent-runs"), api.get<Recent[]>("/api/recent-changes")]);
      setProjects(p); setTemplates(t); setHealth(h); setRuns(r); setChanges(c); setErr("");
    } catch (e: any) { setErr(e.message); setProjects([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => (projects ?? []).filter((p) => !q || (p.name + p.description + (p.modules ?? []).join(" ")).toLowerCase().includes(q.toLowerCase())), [projects, q]);

  const startFromPrompt = async () => {
    if (!prompt.trim()) return;
    try {
      const name = prompt.trim().split(/\s+/).slice(0, 4).join(" ").replace(/[^\w ]/g, "").slice(0, 40) || "New design";
      const p = await api.post<Project>("/api/projects", { name, description: prompt.trim() });
      router.push(`/p/${p.id}?prompt=${encodeURIComponent(prompt.trim())}`);
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <div className="flex h-full min-h-screen flex-col">
      <header className="flex h-11 items-center justify-between border-b border-line bg-bg1 px-4">
        <div className="flex items-center gap-2"><Logo /><span className="text-[13px] font-semibold tracking-tight">AI FPGA Studio</span><Badge className="ml-1">alpha</Badge></div>
        <div className="flex items-center gap-3 text-[11.5px] text-mute">
          {health && (<>
            {["iverilog", "vvp", "yosys"].map((t) => <span key={t} className="flex items-center gap-1" title={health.tools[t]?.path ?? "not installed"}><span className={cn("h-1.5 w-1.5 rounded-full", health.tools[t]?.installed ? "bg-accent" : "bg-err")} />{t}</span>)}
            <span className="flex items-center gap-1" title={health.isolation}><span className={cn("h-1.5 w-1.5 rounded-full", health.runner === "local" ? "bg-warn" : "bg-accent")} />sandbox: {health.runner}</span>
            <span className="flex items-center gap-1" title={health.ai.base_url}><span className={cn("h-1.5 w-1.5 rounded-full", health.ai.configured ? "bg-accent" : "bg-warn")} />{health.ai.configured ? health.ai.model : "AI not configured"}</span>
          </>)}
          <Button variant="primary" onClick={() => setModal({})}><Plus size={13} />New project</Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-6 py-6">
        {err && <div className="mb-4"><ErrorBox>{err}</ErrorBox></div>}
        {health && Object.values(health.tools).some((t) => !t.installed) && (
          <div className="mb-4"><ErrorBox>Missing tools: {Object.entries(health.tools).filter(([, v]) => !v.installed).map(([k]) => k).join(", ")}. Install with <span className="mono">brew install icarus-verilog yosys</span> (macOS) or <span className="mono">apt install iverilog yosys</span>. Compile / simulate / synthesize are disabled until then.</ErrorBox></div>
        )}

        <section className="mb-8 rounded-lg border border-line bg-bg1 p-3">
          <div className="mb-2 flex items-center gap-2 text-[12px] text-mute"><Bot size={14} className="text-accent" />Describe a design — the AI engineer creates a project, writes RTL + testbench, runs the simulation, and proposes the result for your review.</div>
          <div className="flex gap-2">
            <input value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => e.key === "Enter" && startFromPrompt()} placeholder="UART receiver at 115200 baud with a 50 MHz clock…" className="h-9 flex-1 rounded border border-line2 bg-bg0 px-3 text-[13px] outline-none focus:border-accent" />
            <Button variant="primary" className="h-9 px-3" disabled={!prompt.trim()} onClick={startFromPrompt}><Sparkles size={13} />Start<CornerDownLeft size={11} className="opacity-60" /></Button>
          </div>
          {health && !health.ai.configured && <div className="mt-2 text-[11.5px] text-warn">AI provider not configured — the project will be created, but you must set AI_API_KEY in backend/.env before the engineer can respond.</div>}
        </section>

        <div className="grid grid-cols-[1fr_340px] gap-8">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[12px] font-semibold uppercase tracking-wider text-mute">Projects {projects && <span className="text-dim">· {projects.length}</span>}</h2>
              <div className="relative"><Search size={13} className="absolute left-2 top-2 text-dim" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects, modules…" className="h-7 w-64 rounded border border-line2 bg-bg1 pl-7 pr-2 text-[12px] outline-none focus:border-accent" /></div>
            </div>
            {projects === null ? <div className="flex justify-center py-16"><Spinner /></div> : filtered.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line2"><Empty icon={<Cpu size={22} />} title={q ? "No matching projects" : "No projects yet"} action={!q && <Button variant="primary" onClick={() => setModal({})}><Plus size={13} />New project</Button>}>{q ? "Try a different search." : "Create a project from scratch, pick a template below, or describe a design to the AI engineer above."}</Empty></div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {filtered.map((p) => (
                  <Link key={p.id} href={`/p/${p.id}`} className="group relative rounded-lg border border-line bg-bg1 p-3 transition-colors hover:border-line2 hover:bg-bg2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0"><div className="truncate text-[13px] font-medium">{p.name}</div><div className="mt-0.5 line-clamp-2 min-h-[30px] text-[11.5px] leading-[15px] text-mute">{p.description || "No description"}</div></div>
                      <IconBtn className="opacity-0 group-hover:opacity-100" aria-label="Delete project" onClick={(e) => { e.preventDefault(); setDel(p); }}><Trash2 size={13} /></IconBtn>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1"><Badge>{p.language}</Badge><Badge>{p.board}</Badge><Badge>{p.file_count ?? 0} files</Badge>{p.tops?.[0] && <Badge className="mono">top: {p.tops[0]}</Badge>}</div>
                    <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2 text-[11px] text-dim">
                      <div className="flex items-center gap-2">
                        {p.verification ? <StatusPill status={p.verification.status} stale={!p.verification.current} /> : <StatusPill status={null} label="Not simulated" />}
                      </div>
                      <div className="truncate pl-2 text-right" title={p.activity?.label}>{p.activity ? <>{p.activity.source === "ai" && <Bot size={10} className="mr-1 inline text-accent" />}{timeAgo(p.activity.at)}</> : timeAgo(p.updated_at)}</div>
                    </div>
                    {p.activity && <div className="mt-1 truncate text-[11px] text-mute">{p.activity.label}</div>}
                  </Link>
                ))}
              </div>
            )}

            <h2 className="mb-3 mt-9 text-[12px] font-semibold uppercase tracking-wider text-mute">Templates</h2>
            <div className="grid grid-cols-3 gap-2">
              {templates.map((t) => (
                <button key={t.id} onClick={() => setModal({ tpl: t.id })} className="rounded-lg border border-line bg-bg1 p-2.5 text-left transition-colors hover:border-line2 hover:bg-bg2">
                  <div className="flex items-center justify-between"><span className="text-[12.5px] font-medium">{t.name}</span><span className="text-[10.5px] text-dim">{t.difficulty}</span></div>
                  <div className="mt-1 line-clamp-2 text-[11.5px] leading-4 text-mute">{t.description}</div>
                  <div className="mono mt-1.5 truncate text-[10.5px] text-dim">{t.files.filter((f) => !f.startsWith("docs")).map((f) => f.split("/").pop()).join(" · ")}</div>
                </button>
              ))}
            </div>
          </div>

          <aside className="space-y-7">
            <div>
              <h2 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-mute"><FlaskConical size={12} />Recent simulations &amp; synthesis</h2>
              {runs.length === 0 ? <div className="rounded-lg border border-dashed border-line2 px-3 py-4 text-[12px] text-mute">No runs yet. Open a project and press Simulate.</div> : (
                <div className="divide-y divide-line rounded-lg border border-line bg-bg1">
                  {runs.map((r) => (
                    <Link key={r.id} href={`/p/${r.project_id}`} className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-bg2">
                      <div className="min-w-0"><div className="truncate text-[12px]">{r.project_name}</div><div className="mono truncate text-[10.5px] text-dim">{r.kind === "simulate" ? (r.summary.testbench ?? "").split("/").pop() : `synth · ${r.summary.target ?? ""}`} · {timeAgo(r.created_at)}</div></div>
                      <StatusPill status={r.status} />
                    </Link>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h2 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-mute"><Layers size={12} />Recently generated designs</h2>
              {changes.length === 0 ? <div className="rounded-lg border border-dashed border-line2 px-3 py-4 text-[12px] text-mute">Applied AI changes appear here, each traceable in the project history.</div> : (
                <div className="divide-y divide-line rounded-lg border border-line bg-bg1">
                  {changes.map((c) => (
                    <Link key={c.id} href={`/p/${c.project_id}`} className="block px-3 py-2 hover:bg-bg2">
                      <div className="truncate text-[12px]">{c.label.replace(/^AI: /, "")}</div>
                      <div className="mono truncate text-[10.5px] text-dim">{c.project_name} · {c.files.length} file{c.files.length === 1 ? "" : "s"} · {timeAgo(c.at)}</div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      {modal && <NewProjectModal templates={templates} initialTemplate={modal.tpl} onClose={() => setModal(null)} />}
      {del && <ConfirmModal title="Delete project" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/api/projects/${del.id}`); load(); }}>Permanently delete <b className="text-fg">{del.name}</b>, its files, version history and run results? This cannot be undone.</ConfirmModal>}
    </div>
  );
}
