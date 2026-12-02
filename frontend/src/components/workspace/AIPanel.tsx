"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bot, Check, ChevronRight, FileDiff, FilePlus2, FileX2, Gauge, Loader2, Play, Send, Sparkles, Square, TestTube2, Trash2, X, Wrench } from "lucide-react";
import { ApiError, api, streamAgent, type AgentEvent, type ChatMessage, type Proposal } from "@/lib/api";
import { allProblems, useStudio } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Badge, Button, ErrorBox, IconBtn, Modal, StatusIcon, StatusPill } from "@/components/ui";
import { Diff, diffOptions } from "./History";
import { defineTheme } from "./EditorArea";

const TOOL_LABEL: Record<string, string> = { get_project_context: "Read project context", list_files: "List files", read_file: "Read file", write_file: "Write file", edit_file: "Edit file", delete_file: "Delete file", scaffold_testbench: "Scaffold testbench", compile: "Compile", simulate: "Simulate", inspect_waveform: "Inspect waveform", synthesize: "Synthesize" };
const argSummary = (a: Record<string, unknown>) => String(a.path ?? a.testbench ?? a.module ?? a.run_id ?? a.target ?? "").slice(0, 60);

type Item = { kind: "note" | "text" | "error"; text: string } | { kind: "tool"; id: string; name: string; args: Record<string, unknown>; result?: { ok: boolean; ms: number; output: string } } | { kind: "proposal"; proposal: Proposal };
function toItems(events: AgentEvent[]): Item[] {
  const items: Item[] = []; const tools = new Map<string, Extract<Item, { kind: "tool" }>>();
  for (const e of events) {
    if (e.type === "note" || e.type === "text") items.push({ kind: e.type, text: e.text });
    else if (e.type === "error") items.push({ kind: "error", text: e.text });
    else if (e.type === "tool_start") { const it = { kind: "tool" as const, id: e.id, name: e.name, args: e.args }; tools.set(e.id, it); items.push(it); }
    else if (e.type === "tool_result") { const t = tools.get(e.id); if (t) t.result = { ok: e.ok, ms: e.ms, output: e.output }; }
    else if (e.type === "proposal") items.push({ kind: "proposal", proposal: e.proposal });
  }
  return items;
}

function ToolCard({ it }: { it: Extract<Item, { kind: "tool" }> }) {
  const [open, setOpen] = useState(false); const r = it.result;
  return (
    <div className="rounded-md border border-line bg-bg0">
      <button onClick={() => r && setOpen(!open)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px]">
        {!r ? <Loader2 size={12} className="spin text-info" /> : r.ok ? <Check size={12} className="text-accent" /> : <X size={12} className="text-err" />}
        <span className="font-medium">{TOOL_LABEL[it.name] ?? it.name}</span><span className="mono truncate text-[11px] text-dim">{argSummary(it.args)}</span>
        {r && <span className="mono ml-auto shrink-0 text-[10.5px] text-dim">{r.ms < 1000 ? `${r.ms}ms` : `${(r.ms / 1000).toFixed(1)}s`}</span>}
        {r && <ChevronRight size={11} className={cn("shrink-0 text-dim transition-transform", open && "rotate-90")} />}
      </button>
      {open && r && <pre className="mono m-0 max-h-56 overflow-auto whitespace-pre-wrap break-words border-t border-line px-2.5 py-2 text-[11px] leading-4 text-mute">{r.output}</pre>}
    </div>
  );
}

export function ProposalCard({ initial }: { initial: Proposal }) {
  const { reloadFromDisk, log } = useStudio(); const [p, setP] = useState(initial); const [err, setErr] = useState(""); const [conflict, setConflict] = useState(false); const [review, setReview] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { api.get<Proposal>(`/api/proposals/${initial.id}`).then(setP).catch(() => {}); }, [initial.id]);
  const act = async (kind: "apply" | "reject", force = false) => {
    setBusy(true); setErr(""); setConflict(false);
    try { const r = await api.post<any>(`/api/proposals/${p.id}/${kind}${force ? "?force=true" : ""}`); setP(r.proposal ?? r); if (kind === "apply") { await reloadFromDisk(); log("ok", `Applied AI changes: ${p.summary}`); } }
    catch (e) { const m = e instanceof ApiError ? e.message : String(e); setErr(m); setConflict(m.startsWith("CONFLICT")); }
    setBusy(false);
  };
  const stat = (c: Proposal["changes"][number]) => { let a = 0, d = 0; c.diff.split("\n").forEach((l) => { if (l.startsWith("+") && !l.startsWith("+++")) a++; else if (l.startsWith("-") && !l.startsWith("---")) d++; }); return { a, d }; };
  const ver = Object.entries(p.verification ?? {});
  return (
    <div className="rounded-md border border-line2 bg-bg2">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2"><FileDiff size={13} className="text-accent" /><span className="text-[12px] font-medium">Proposed changes</span>
        <Badge className={p.status === "applied" ? "text-accent" : p.status === "rejected" ? "text-err" : "text-warn"}>{p.status}</Badge></div>
      <div className="px-3 py-2">
        <div className="mb-2 text-[12px] leading-[18px]">{p.summary}</div>
        {p.changes.map((c) => { const s = stat(c); return (
          <div key={c.path} className="flex items-center gap-2 py-0.5 text-[11.5px]">{c.op === "create" ? <FilePlus2 size={12} className="text-accent" /> : c.op === "delete" ? <FileX2 size={12} className="text-err" /> : <FileDiff size={12} className="text-info" />}
            <span className="mono truncate">{c.path}</span><span className="mono ml-auto shrink-0 text-[10.5px]"><span className="text-accent">+{s.a}</span> <span className="text-err">−{s.d}</span></span></div>); })}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ver.length === 0 && <span className="flex items-center gap-1 text-[11px] text-warn"><AlertTriangle size={11} />Not verified — the agent ran no compile or simulation on these changes.</span>}
          {ver.map(([k, v]) => <span key={k} className="flex items-center gap-1 text-[11px] text-dim">{k}<StatusPill status={v.status} stale={!v.current} /></span>)}
        </div>
        {err && <div className="mt-2"><ErrorBox>{err}{conflict && <div className="mt-1.5"><Button size="sm" variant="danger" onClick={() => act("apply", true)}>Overwrite my changes</Button></div>}</ErrorBox></div>}
        {p.status === "pending" && (
          <div className="mt-3 flex gap-1.5"><Button size="sm" variant="primary" disabled={busy} onClick={() => act("apply")}><Check size={11} />Apply changes</Button><Button size="sm" onClick={() => setReview(true)}><FileDiff size={11} />Review</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => act("reject")}>Reject</Button></div>
        )}
        {p.status === "applied" && <div className="mt-2 text-[11px] text-dim">Applied and recorded as an AI version in History. The previous state was saved first.</div>}
      </div>
      {review && <DiffModal p={p} onClose={() => setReview(false)} />}
    </div>
  );
}
function DiffModal({ p, onClose }: { p: Proposal; onClose: () => void }) {
  const [f, setF] = useState(p.changes[0]?.path); const c = p.changes.find((x) => x.path === f);
  return (
    <Modal title={`Review: ${p.summary.slice(0, 80)}`} onClose={onClose} width={1000}>
      <div className="flex h-[60vh] gap-3"><div className="w-[200px] shrink-0 overflow-auto border-r border-line pr-2">{p.changes.map((x) => <button key={x.path} onClick={() => setF(x.path)} className={cn("mono block w-full truncate rounded px-2 py-1 text-left text-[11.5px] hover:bg-bg3", f === x.path && "bg-bg3")}>{x.op === "create" ? "+ " : x.op === "delete" ? "− " : "~ "}{x.path}</button>)}</div>
        <div className="min-w-0 flex-1">{c && <Diff original={c.before ?? ""} modified={c.after ?? ""} language="systemverilog" theme="studio" beforeMount={defineTheme} options={diffOptions} />}</div></div>
    </Modal>
  );
}

export function AIPanel({ autoPrompt }: { autoPrompt?: string }) {
  const { pid, health, runs, run, project, tree } = useStudio();
  const [msgs, setMsgs] = useState<ChatMessage[]>([]); const [live, setLive] = useState<AgentEvent[]>([]); const [liveUser, setLiveUser] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [input, setInput] = useState(""); const [err, setErr] = useState(""); const ctl = useRef<AbortController | null>(null); const end = useRef<HTMLDivElement>(null);
  const sentAuto = useRef(false);
  const load = useCallback(async () => { if (pid) setMsgs((await api.get<{ messages: ChatMessage[] }>(`/api/projects/${pid}/messages`)).messages); }, [pid]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs.length, live.length]);

  const send = useCallback(async (text: string) => {
    if (!pid || !text.trim() || busy) return;
    setErr(""); setBusy(true); setLive([]); setLiveUser(text.trim()); setInput("");
    ctl.current = new AbortController();
    try {
      await streamAgent(pid, text.trim(), (e) => setLive((l) => [...l, e]), ctl.current.signal);
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
    setBusy(false); await load(); setLive([]); setLiveUser(null);
    useStudio.setState((s) => ({ stateNonce: s.stateNonce + 1 })); useStudio.getState().refreshProject();
  }, [pid, busy, load]);
  useEffect(() => { if (autoPrompt && !sentAuto.current && health?.ai.configured && pid && msgs.length === 0) { sentAuto.current = true; send(autoPrompt); } }, [autoPrompt, health, pid, msgs.length, send]);

  const problems = allProblems(runs);
  const top = project?.tops?.[0];
  const chips = [
    { icon: <Wrench size={12} />, label: "Explain error", disabled: problems.length === 0, tip: problems.length ? "" : "No errors to explain",
      go: () => send(`Explain these errors and fix them, then re-run compile and simulation to verify:\n${problems.slice(0, 8).map((p) => `${p.severity} ${p.file}:${p.line}: ${p.message}`).join("\n")}`) },
    { icon: <Play size={12} />, label: "Run simulation", disabled: false, tip: "", go: () => run("simulate") },
    { icon: <TestTube2 size={12} />, label: "Generate testbench", disabled: tree.every((t) => t.is_dir), tip: "", go: () => send(`Generate a thorough self-checking testbench for ${top ?? "the top module"} (reset behaviour, normal operation, and edge cases), simulate it, and report the result.`) },
    { icon: <Gauge size={12} />, label: "Optimize design", disabled: tree.every((t) => t.is_dir), tip: "", go: () => send(`Synthesize the design for the project's target, analyse the real resource report, and if there are worthwhile area or logic-depth improvements, apply them and prove behaviour is unchanged by re-running the testbench.`) },
  ];
  const configured = health?.ai.configured;
  const history = useMemo(() => msgs, [msgs]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg1">
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-line px-3">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-mute"><Bot size={13} className="text-accent" />AI Hardware Engineer</div>
        <div className="flex items-center gap-2">{health && <span className="mono text-[10.5px] text-dim" title={health.ai.base_url}>{configured ? health.ai.model : "not configured"}</span>}
          <IconBtn title="Clear conversation" aria-label="Clear conversation" disabled={busy || !msgs.length} onClick={async () => { await api.del(`/api/projects/${pid}/messages`); setMsgs([]); }}><Trash2 size={12} /></IconBtn></div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-auto px-3 py-3">
        {!configured && health && (
          <div className="rounded-md border border-[#53401c] bg-[#2a2010] p-3 text-[12px] leading-5 text-[#f2d9a8]"><div className="mb-1 flex items-center gap-1.5 font-medium text-warn"><AlertTriangle size={13} />AI provider not configured</div>
            Copy <span className="mono">backend/.env.example</span> to <span className="mono">backend/.env</span>, set <span className="mono">AI_API_KEY</span> (and optionally <span className="mono">AI_BASE_URL</span>, <span className="mono">AI_MODEL</span>), then restart the backend. Any OpenAI-compatible endpoint with tool calling works. All non-AI features work without it.</div>
        )}
        {history.length === 0 && !busy && configured && (
          <div className="px-1 py-6 text-center text-[12px] leading-5 text-mute"><Sparkles size={18} className="mx-auto mb-2 text-accent" />Describe a design or a change.<br />The engineer reads your project, writes RTL and testbenches, runs real compile / simulation / synthesis, and proposes verified changes for you to approve.
            <div className="mx-auto mt-3 max-w-[300px] space-y-1 text-left text-[11.5px] text-dim"><div>“Create a UART receiver at 115200 baud, 50 MHz clock.”</div><div>“Add a second UART receiver and update the testbench.”</div><div>“The simulation fails at the stop bit — find out why.”</div></div></div>
        )}
        {history.map((m) => m.role === "user" ? <UserBubble key={m.id} text={m.content.text} /> : (
          <div key={m.id} className="space-y-1.5">{toItems(m.content.events ?? []).map((it, i) => <ItemView key={i} it={it} />)}</div>
        ))}
        {liveUser && <UserBubble text={liveUser} />}
        {busy && <div className="space-y-1.5">{toItems(live).map((it, i) => <ItemView key={i} it={it} />)}<div className="flex items-center gap-2 text-[11.5px] text-mute"><Loader2 size={12} className="spin" />Working…</div></div>}
        {err && <ErrorBox>{err}</ErrorBox>}
        <div ref={end} />
      </div>
      <div className="shrink-0 border-t border-line p-2">
        <div className="mb-1.5 flex flex-wrap gap-1">{chips.map((c) => <button key={c.label} disabled={c.disabled || (busy && c.label !== "Run simulation")} title={c.tip} onClick={c.go} className="flex h-6 items-center gap-1 rounded border border-line2 bg-bg2 px-2 text-[11px] text-mute hover:bg-bg3 hover:text-fg disabled:opacity-35">{c.icon}{c.label}</button>)}</div>
        <div className="flex items-end gap-1.5 rounded-md border border-line2 bg-bg0 p-1.5 focus-within:border-accent">
          <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={Math.min(5, Math.max(1, input.split("\n").length))} disabled={!configured}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
            placeholder={configured ? "Ask the hardware engineer…" : "Configure an AI provider to chat"} className="max-h-32 min-h-[22px] flex-1 resize-none bg-transparent px-1 text-[12.5px] leading-[18px] outline-none placeholder:text-dim" />
          {busy ? <Button size="sm" variant="danger" onClick={() => ctl.current?.abort()}><Square size={10} />Stop</Button> : <Button size="sm" variant="primary" disabled={!input.trim() || !configured} onClick={() => send(input)} aria-label="Send"><Send size={11} /></Button>}
        </div>
        <div className="mt-1 px-1 text-[10.5px] text-dim">AI output can be wrong. Changes are staged and verified in the sandbox; nothing is saved until you apply it.</div>
      </div>
    </div>
  );
}
function UserBubble({ text }: { text: string }) { return <div className="ml-6 rounded-md border border-line2 bg-bg3 px-3 py-2 text-[12.5px] leading-[19px] whitespace-pre-wrap">{text}</div>; }
function ItemView({ it }: { it: Item }) {
  if (it.kind === "tool") return <ToolCard it={it} />;
  if (it.kind === "proposal") return <ProposalCard initial={it.proposal} />;
  if (it.kind === "error") return <ErrorBox>{it.text}</ErrorBox>;
  return <div className={cn("whitespace-pre-wrap px-0.5 text-[12.5px] leading-[19px]", it.kind === "note" ? "text-mute" : "text-fg")}>{it.text}</div>;
}
