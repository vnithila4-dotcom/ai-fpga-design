"use client";
import { useEffect, useMemo, useState } from "react";
import { Background, BackgroundVariant, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowRight, ChevronRight, Network } from "lucide-react";
import { api, type Hierarchy, type Mod, type Port } from "@/lib/api";
import { useStudio } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Badge, Button, Empty, ErrorBox, Spinner } from "@/components/ui";

const KW = new Set(["begin", "end", "if", "else", "assign"]);
const idents = (e: string) => [...e.matchAll(/(?<![\w$'.])([A-Za-z_][\w$]*)/g)].map((m) => m[1]).filter((x) => !KW.has(x));
const roleColor = (r: string) => (r === "clock" ? "#f2a93b" : r === "reset" ? "#f4585e" : "#5f6875");

interface BlockData extends Record<string, unknown> { title: string; subtitle: string; ins: Port[]; outs: Port[]; kind: "inst" | "io-in" | "io-out" | "leaf"; selected?: boolean; module?: string }
function Block({ data }: NodeProps<Node<BlockData>>) {
  const d = data; const rows = Math.max(d.ins.length, d.outs.length, 1);
  const tone = d.kind === "inst" || d.kind === "leaf" ? "border-line2 bg-bg2" : "border-line bg-bg1";
  return (
    <div className={cn("min-w-[170px] rounded-md border text-[11.5px] shadow-lg", tone, d.selected && "!border-accent ring-1 ring-accent/50")}>
      <div className="border-b border-line px-2.5 py-1.5"><div className="mono font-medium">{d.title}</div>{d.subtitle && <div className="mono text-[10.5px] text-dim">{d.subtitle}</div>}</div>
      <div className="relative" style={{ height: rows * 18 + 8 }}>
        {d.ins.map((p, i) => (<div key={p.name} className="absolute left-0 flex items-center" style={{ top: 6 + i * 18, height: 18 }}><Handle id={`in:${p.name}`} type="target" position={Position.Left} style={{ background: roleColor(p.role), width: 7, height: 7, border: 0, left: -4 }} /><span className="mono pl-2.5 text-[10.5px] text-mute">{p.name}<span className="text-dim">{p.width}</span></span></div>))}
        {d.outs.map((p, i) => (<div key={p.name} className="absolute right-0 flex items-center justify-end" style={{ top: 6 + i * 18, height: 18 }}><span className="mono pr-2.5 text-[10.5px] text-mute">{p.name}<span className="text-dim">{p.width}</span></span><Handle id={`out:${p.name}`} type="source" position={Position.Right} style={{ background: roleColor(p.role), width: 7, height: 7, border: 0, right: -4 }} /></div>))}
      </div>
    </div>
  );
}
const nodeTypes = { block: Block };

function buildGraph(scope: Mod, mods: Mod[], selected: string | null): { nodes: Node<BlockData>[]; edges: Edge[] } {
  const byName = new Map(mods.map((m) => [m.name, m]));
  const ins = scope.ports.filter((p) => p.direction !== "output"); const outs = scope.ports.filter((p) => p.direction !== "input");
  if (scope.instances.length === 0) {
    return { nodes: [{ id: "leaf", type: "block", position: { x: 0, y: 0 }, data: { title: scope.name, subtitle: `${scope.file}:${scope.line}`, ins, outs, kind: "leaf", selected: selected === "leaf", module: scope.name } }], edges: [] };
  }
  type End = { node: string; handle: string; role: string };
  const drivers = new Map<string, End[]>(); const loads = new Map<string, End[]>();
  const add = (m: Map<string, End[]>, k: string, e: End) => m.set(k, [...(m.get(k) ?? []), e]);
  const portNames = new Map(scope.ports.map((p) => [p.name, p]));
  for (const p of ins) add(drivers, p.name, { node: "io-in", handle: `out:${p.name}`, role: p.role });
  for (const p of outs) add(loads, p.name, { node: "io-out", handle: `in:${p.name}`, role: p.role });
  const instPorts = new Map<string, { ins: Port[]; outs: Port[] }>();
  for (const inst of scope.instances) {
    const def = byName.get(inst.module); const pi: Port[] = [], po: Port[] = [];
    const defPorts = def?.ports ?? Object.keys(inst.conns).map((n) => ({ name: n, direction: "input", width: "", role: "" }));
    for (const p of defPorts) (p.direction === "output" ? po : p.direction === "inout" ? (pi.push(p), po.push(p)) : pi.push(p));
    instPorts.set(inst.name, { ins: pi, outs: po });
    for (const p of defPorts) {
      const expr = inst.conns[p.name]; if (!expr) continue;
      for (const id of idents(expr)) {
        if (p.direction !== "output") add(loads, id, { node: inst.name, handle: `in:${p.name}`, role: p.role });
        if (p.direction !== "input") add(drivers, id, { node: inst.name, handle: `out:${p.name}`, role: p.role });
      }
    }
  }
  const edges: Edge[] = []; const seen = new Set<string>();
  for (const [net, ds] of drivers) for (const d of ds) for (const l of loads.get(net) ?? []) {
    if (d.node === l.node && d.handle.slice(4) === l.handle.slice(3)) continue;
    if (d.node === "io-in" && l.node === "io-out") continue;
    const id = `${d.node}.${d.handle}->${l.node}.${l.handle}:${net}`; if (seen.has(id)) continue; seen.add(id);
    const role = d.role || l.role; const color = roleColor(role);
    edges.push({ id, source: d.node, sourceHandle: d.handle, target: l.node, targetHandle: l.handle, label: portNames.has(net) && (d.node === "io-in" || l.node === "io-out") ? undefined : net,
      style: { stroke: color, strokeWidth: role ? 1.4 : 1.2, strokeDasharray: role ? "5 4" : undefined }, labelStyle: { fill: "#8b93a1", fontSize: 10, fontFamily: "var(--font-jb)" }, labelBgStyle: { fill: "#0f1013" },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 } });
  }
  // layering: instance depth = 1 + max depth of driving instances
  const depth = new Map<string, number>(scope.instances.map((i) => [i.name, 1]));
  for (let it = 0; it < scope.instances.length; it++) for (const e of edges) if (depth.has(e.source) && depth.has(e.target) && e.source !== e.target) depth.set(e.target, Math.min(scope.instances.length, Math.max(depth.get(e.target)!, depth.get(e.source)! + 1)));
  const maxD = Math.max(...depth.values());
  const colCount = new Map<number, number>(); const nodes: Node<BlockData>[] = [];
  const h = (n: number) => 40 + Math.max(n, 1) * 18 + 8;
  nodes.push({ id: "io-in", type: "block", position: { x: 0, y: 0 }, data: { title: "inputs", subtitle: scope.name, ins: [], outs: ins, kind: "io-in" }, draggable: true });
  for (const inst of scope.instances) {
    const d = depth.get(inst.name)!; const row = colCount.get(d) ?? 0; colCount.set(d, row + 1); const ip = instPorts.get(inst.name)!;
    nodes.push({ id: inst.name, type: "block", position: { x: d * 300, y: row * (h(Math.max(ip.ins.length, ip.outs.length)) + 40) }, data: { title: inst.name, subtitle: inst.module, ins: ip.ins, outs: ip.outs, kind: "inst", selected: selected === inst.name, module: inst.module } });
  }
  nodes.push({ id: "io-out", type: "block", position: { x: (maxD + 1) * 300, y: 0 }, data: { title: "outputs", subtitle: scope.name, ins: outs, outs: [], kind: "io-out" } });
  return { nodes, edges };
}

export function ArchitectureView() {
  const { pid, stateNonce, openFile, set } = useStudio();
  const [h, setH] = useState<Hierarchy | null>(null); const [err, setErr] = useState(""); const [stack, setStack] = useState<string[]>([]); const [sel, setSel] = useState<string | null>(null);
  const [showTb, setShowTb] = useState(false);
  useEffect(() => { if (!pid) return; api.get<Hierarchy>(`/api/projects/${pid}/hierarchy`).then((x) => { setH(x); setErr(""); setStack((s) => (s.length && x.modules.find((m) => m.name === s[s.length - 1]) ? s : [])); }).catch((e) => setErr(e.message)); }, [pid, stateNonce]);
  const mods = h?.modules ?? [];
  const visible = mods.filter((m) => showTb || !m.is_testbench);
  const instantiated = new Set(visible.flatMap((m) => m.instances.map((i) => i.module)));
  const roots = visible.filter((m) => !instantiated.has(m.name)).map((m) => m.name);
  const scopeName = stack[stack.length - 1] ?? roots[0] ?? visible[0]?.name;
  const scope = mods.find((m) => m.name === scopeName);
  const graph = useMemo(() => (scope ? buildGraph(scope, mods, sel) : null), [scope, mods, sel]);
  const selMod = useMemo(() => {
    if (!scope) return null;
    if (sel === "leaf") return { mod: scope, inst: null };
    const inst = scope.instances.find((i) => i.name === sel); if (inst) return { mod: mods.find((m) => m.name === inst.module) ?? null, inst };
    return { mod: scope, inst: null };
  }, [sel, scope, mods]);

  if (err) return <div className="p-4"><ErrorBox>{err}</ErrorBox></div>;
  if (!h) return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  if (visible.length === 0) return <Empty icon={<Network size={24} />} title="No modules found">Add Verilog/SystemVerilog sources under rtl/. The architecture view is generated from your actual module declarations and instances.</Empty>;

  const tree = (name: string, depth: number, seen: string[]): React.ReactNode => {
    const m = mods.find((x) => x.name === name); if (!m) return <div key={name + depth} className="mono text-dim" style={{ paddingLeft: 10 + depth * 12 }}>{name} <span className="text-[10px]">(not defined)</span></div>;
    return (<div key={name + depth + seen.join()}>
      <button onClick={() => { setStack(seen.length ? [...seen.slice(0, 0), name] : [name]); setSel(null); }} className={cn("mono flex h-[22px] w-full items-center gap-1 pr-2 text-left text-[11.5px] hover:bg-bg3", scopeName === name ? "text-accent" : "text-mute")} style={{ paddingLeft: 8 + depth * 12 }}>{m.instances.length ? <ChevronRight size={10} className="rotate-90 text-dim" /> : <span className="w-2.5" />}{name}</button>
      {!seen.includes(name) && m.instances.map((i) => <div key={i.name}>{tree(i.module, depth + 1, [...seen, name])}</div>)}
    </div>);
  };

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[210px] shrink-0 flex-col border-r border-line bg-bg1">
        <div className="flex h-8 items-center justify-between border-b border-line px-3 text-[11px] font-semibold uppercase tracking-wider text-mute">Hierarchy</div>
        <div className="min-h-0 flex-1 overflow-auto py-1">{roots.map((r) => tree(r, 0, []))}</div>
        <label className="flex items-center gap-1.5 border-t border-line px-3 py-1.5 text-[11.5px] text-mute"><input type="checkbox" checked={showTb} onChange={(e) => setShowTb(e.target.checked)} />Show testbenches</label>
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="absolute left-3 top-2 z-10 flex items-center gap-2 text-[11.5px]">
          <Badge className="mono">{scope?.name}</Badge>{scope && scope.instances.length > 0 && <span className="text-dim">{scope.instances.length} instance{scope.instances.length > 1 ? "s" : ""}</span>}
          <span className="flex items-center gap-2 text-dim"><span className="inline-block h-0 w-4 border-t border-dashed border-warn" />clock <span className="inline-block h-0 w-4 border-t border-dashed border-err" />reset</span>
          <span className="text-dim">(roles inferred from port names · macros / generate blocks not expanded)</span>
        </div>
        {graph && <ReactFlow key={scope?.name + String(stateNonce)} nodes={graph.nodes} edges={graph.edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.25 }} minZoom={0.2} maxZoom={2} nodesConnectable={false} onNodeClick={(_, n) => setSel(n.id)} onPaneClick={() => setSel(null)} proOptions={{ hideAttribution: true }}>
          <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#22252b" /><Controls showInteractive={false} /><MiniMap pannable zoomable nodeColor="#2d3139" maskColor="rgba(0,0,0,.6)" />
        </ReactFlow>}
      </div>
      <div className="w-[270px] shrink-0 overflow-auto border-l border-line bg-bg1 p-3 text-[12px]">
        {selMod?.mod ? (<>
          <div className="mono text-[13px] font-medium">{selMod.inst ? `${selMod.inst.name} : ` : ""}{selMod.mod.name}</div>
          <div className="mono mt-0.5 text-[11px] text-dim">{selMod.mod.file}:{selMod.mod.line}</div>
          <div className="mt-2 flex gap-1.5"><Button size="sm" onClick={() => { set({ view: "editor" }); openFile(selMod.mod!.file, { line: selMod.mod!.line }); }}>Open source</Button>
            {selMod.inst && selMod.mod.instances.length > 0 && <Button size="sm" onClick={() => { setStack([...stack.slice(0, 0), selMod.mod!.name]); setSel(null); }}>Drill in <ArrowRight size={11} /></Button>}</div>
          {Object.keys(selMod.mod.params).length > 0 && (<><div className="mb-1 mt-4 text-[10.5px] font-semibold uppercase tracking-wider text-dim">Parameters</div>{Object.entries(selMod.mod.params).map(([k, v]) => <div key={k} className="mono flex justify-between text-[11.5px]"><span className="text-mute">{k}</span><span>{v}</span></div>)}</>)}
          <div className="mb-1 mt-4 text-[10.5px] font-semibold uppercase tracking-wider text-dim">Ports</div>
          {selMod.mod.ports.length === 0 ? <div className="text-mute">No ports (testbench or empty module).</div> : selMod.mod.ports.map((p) => (
            <div key={p.name} className="mono flex items-center gap-2 py-0.5 text-[11.5px]"><span className={cn("w-7 text-[10px]", p.direction === "input" ? "text-info" : p.direction === "output" ? "text-accent" : "text-warn")}>{p.direction === "input" ? "in" : p.direction === "output" ? "out" : "io"}</span><span>{p.name}</span><span className="text-dim">{p.width}</span>{p.role && <span className="ml-auto text-[10px]" style={{ color: roleColor(p.role) }}>{p.role}</span>}</div>
          ))}
          {selMod.inst && (<><div className="mb-1 mt-4 text-[10.5px] font-semibold uppercase tracking-wider text-dim">Connections</div>{Object.entries(selMod.inst.conns).map(([k, v]) => <div key={k} className="mono flex justify-between gap-2 text-[11.5px]"><span className="text-mute">.{k}</span><span className="truncate text-right">{v}</span></div>)}</>)}
          {selMod.mod.instances.length > 0 && !selMod.inst && (<><div className="mb-1 mt-4 text-[10.5px] font-semibold uppercase tracking-wider text-dim">Instances</div>{selMod.mod.instances.map((i) => <div key={i.name} className="mono text-[11.5px]"><span className="text-mute">{i.name}</span> : {i.module}</div>)}</>)}
        </>) : <div className="text-mute">Select a block to inspect its ports and jump to the source.</div>}
      </div>
    </div>
  );
}
