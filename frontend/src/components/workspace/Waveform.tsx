"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Download, Maximize2, Minus, Plus, Search, Waves, X, ZoomIn } from "lucide-react";
import { API, api, type Run, type Wave } from "@/lib/api";
import { useStudio } from "@/lib/store";
import { cn, timeAgo } from "@/lib/utils";
import { Empty, ErrorBox, IconBtn, Segmented, Spinner } from "@/components/ui";

const ROW = 28, RULER = 26;
type Radix = "hex" | "bin" | "dec";

function unitSeconds(ts: string): number {
  const m = ts.match(/([\d.]+)\s*(s|ms|us|ns|ps|fs)/);
  if (!m) return 1e-9;
  return parseFloat(m[1]) * ({ s: 1, ms: 1e-3, us: 1e-6, ns: 1e-9, ps: 1e-12, fs: 1e-15 } as any)[m[2]];
}
function fmtTime(t: number, unit: number): string {
  const s = t * unit; const a = Math.abs(s);
  const [v, u] = a >= 1 ? [s, "s"] : a >= 1e-3 ? [s * 1e3, "ms"] : a >= 1e-6 ? [s * 1e6, "µs"] : a >= 1e-9 || a === 0 ? [s * 1e9, "ns"] : a >= 1e-12 ? [s * 1e12, "ps"] : [s * 1e15, "fs"];
  return `${parseFloat(v.toFixed(3))} ${u}`;
}
function fmtVal(v: string | null | undefined, width: number, radix: Radix): string {
  if (v == null) return "—";
  if (width === 1) return v;
  let b = v.length < width ? (/^[xz]/.test(v) ? v[0] : "0").repeat(width - v.length) + v : v;
  if (radix === "bin") return b;
  if (radix === "dec") return /[xz]/.test(b) ? (b.includes("x") ? "x" : "z") : (BigInt("0b" + b)).toString();
  const pad = (4 - (b.length % 4)) % 4; b = (/^[xz]/.test(b) ? b[0] : "0").repeat(pad) + b;
  let out = "";
  for (let i = 0; i < b.length; i += 4) { const n = b.slice(i, i + 4); out += /x/.test(n) ? "x" : /z/.test(n) ? "z" : parseInt(n, 2).toString(16); }
  return out;
}
function valueAt(ch: [number, string][], t: number): string | null {
  let lo = 0, hi = ch.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (ch[mid][0] <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans < 0 ? null : ch[ans][1];
}
function firstIdx(ch: [number, string][], t: number): number {
  let lo = 0, hi = ch.length - 1, ans = 0;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (ch[mid][0] <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}

export function WaveformPanel() {
  const { pid, waveRun, runs } = useStudio();
  const [list, setList] = useState<Run[]>([]);
  useEffect(() => { if (pid) api.get<Run[]>(`/api/projects/${pid}/runs?kind=simulate`).then((r) => setList(r.filter((x) => x.summary?.vcd))).catch(() => {}); }, [pid, runs.simulate?.id]);
  const [wave, setWave] = useState<Wave | null>(null);
  const [err, setErr] = useState(""); const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!waveRun) { setWave(null); return; }
    setLoading(true); setErr(""); setWave(null);
    api.get<Wave>(`/api/runs/${waveRun}/waveform`).then(setWave).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  }, [waveRun]);

  if (!waveRun && !loading) return <Empty icon={<Waves size={22} />} title="No waveform yet">Run a simulation. Waveforms come from the VCD file the testbench dumps (<span className="mono">$dumpfile/$dumpvars</span> — added automatically if the testbench has none).</Empty>;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-7 shrink-0 items-center gap-2 border-b border-line px-2 text-[11.5px] text-mute">
        <select value={waveRun ?? ""} onChange={(e) => useStudio.setState({ waveRun: e.target.value })} className="h-5 rounded border border-line2 bg-bg0 px-1 text-[11.5px] text-fg outline-none">
          {list.map((r) => <option key={r.id} value={r.id}>{(r.summary.testbench ?? "").split("/").pop()} · {r.status} · {timeAgo(r.created_at)}</option>)}
          {waveRun && !list.find((r) => r.id === waveRun) && <option value={waveRun}>current run</option>}
        </select>
        {wave && <span className="mono text-dim">{wave.signals.length} signals · {wave.change_count.toLocaleString()} changes · timescale {wave.timescale || "?"}{wave.truncated && <span className="text-warn"> · truncated at 2M changes</span>}</span>}
        <a className="ml-auto flex items-center gap-1 hover:text-fg" href={`${API}/api/runs/${waveRun}/artifact/wave.vcd`} download><Download size={12} />VCD</a>
      </div>
      <div className="min-h-0 flex-1">
        {loading ? <div className="flex h-full items-center justify-center"><Spinner /></div> : err ? <div className="p-3"><ErrorBox>{err}</ErrorBox></div> : wave ? <Viewer key={waveRun} wave={wave} /> : null}
      </div>
    </div>
  );
}

function Viewer({ wave }: { wave: Wave }) {
  const unit = useMemo(() => unitSeconds(wave.timescale), [wave.timescale]);
  const end = Math.max(wave.end_time, 1);
  const sigs = wave.signals;
  const [sel, setSel] = useState<number[]>(() => {
    const scopes = [...new Set(sigs.map((s) => s.path))].sort((a, b) => a.split(".").length - b.split(".").length);
    const first = sigs.map((s, i) => [s, i] as const).filter(([s]) => s.path === scopes[0] && !s.name.startsWith("_"));
    return first.slice(0, 16).map(([, i]) => i);
  });
  const [view, setView] = useState<[number, number]>([0, end]);
  const [cur, setCur] = useState<number | null>(null);
  const [mark, setMark] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [radix, setRadix] = useState<Radix>("hex");
  const [filter, setFilter] = useState("");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const wrap = useRef<HTMLDivElement>(null); const cv = useRef<HTMLCanvasElement>(null);
  const [W, setW] = useState(600);
  const drag = useRef<{ x: number; v: [number, number]; moved: boolean } | null>(null);

  useEffect(() => { const ro = new ResizeObserver(([e]) => setW(Math.max(100, e.contentRect.width))); if (wrap.current) ro.observe(wrap.current); return () => ro.disconnect(); }, []);
  const H = RULER + Math.max(sel.length, 1) * ROW;
  const t2x = useCallback((t: number) => ((t - view[0]) / (view[1] - view[0])) * W, [view, W]);
  const x2t = useCallback((x: number) => view[0] + (x / W) * (view[1] - view[0]), [view, W]);

  const zoom = useCallback((f: number, anchor?: number) => {
    setView(([a, b]) => {
      const span = b - a; const ns = Math.min(Math.max(span * f, 4), end * 1.2);
      const c = anchor ?? (a + b) / 2; const r = (c - a) / span;
      let na = c - ns * r; let nb = na + ns;
      if (na < -end * 0.02) { nb -= na + end * 0.02; na = -end * 0.02; }
      if (nb > end * 1.02) { na -= nb - end * 1.02; nb = end * 1.02; }
      return [Math.max(na, -end * 0.02), nb];
    });
  }, [end]);
  const pan = useCallback((dt: number) => setView(([a, b]) => { let na = a + dt, nb = b + dt; if (na < -end * 0.02) { nb -= na + end * 0.02; na = -end * 0.02; } if (nb > end * 1.02) { na -= nb - end * 1.02; nb = end * 1.02; } return [na, nb]; }), [end]);

  // ---- draw ----
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1; c.width = W * dpr; c.height = H * dpr; c.style.width = W + "px"; c.style.height = H + "px";
    const g = c.getContext("2d")!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    g.font = "10.5px var(--font-jb), monospace"; g.textBaseline = "middle";
    // ruler + grid
    const span = view[1] - view[0]; const raw = (span / W) * 90; const p10 = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 5, 10].map((m) => m * p10).find((s) => s >= raw) ?? raw;
    g.fillStyle = "#0f1013"; g.fillRect(0, 0, W, RULER); g.strokeStyle = "#22252b"; g.fillStyle = "#7d8591"; g.lineWidth = 1;
    for (let t = Math.ceil(view[0] / step) * step; t <= view[1]; t += step) {
      const x = Math.round(t2x(t)) + 0.5; g.beginPath(); g.moveTo(x, RULER - 6); g.lineTo(x, H); g.stroke(); g.fillText(fmtTime(t, unit), x + 4, 11);
    }
    g.strokeStyle = "#2d3139"; g.beginPath(); g.moveTo(0, RULER - 0.5); g.lineTo(W, RULER - 0.5); g.stroke();
    // rows
    sel.forEach((si, row) => {
      const s = sigs[si]; const ch = wave.changes[s.code] ?? []; const y0 = RULER + row * ROW; const top = y0 + 6, bot = y0 + ROW - 6, mid = y0 + ROW / 2;
      g.strokeStyle = "#171a1e"; g.beginPath(); g.moveTo(0, y0 + ROW - 0.5); g.lineTo(W, y0 + ROW - 0.5); g.stroke();
      if (!ch.length) return;
      const i0 = firstIdx(ch, view[0]);
      if (s.width === 1) {
        let lastV: string | null = null; let px = 0; let py = bot;
        const yOf = (v: string) => (v === "1" ? top : v === "0" ? bot : mid);
        const col = (v: string) => (v === "x" ? "#f4585e" : v === "z" ? "#f2a93b" : "#3ddc97");
        for (let i = i0; i < ch.length && ch[i][0] <= view[1] * 1 + span; i++) {
          const [t, v] = ch[i]; const x = Math.max(t2x(t), -2);
          if (lastV !== null) { g.strokeStyle = col(lastV); g.lineWidth = 1.4; g.beginPath(); g.moveTo(px, py); g.lineTo(x, py); g.stroke(); g.strokeStyle = col(v); g.beginPath(); g.moveTo(x, py); g.lineTo(x, yOf(v)); g.stroke(); }
          lastV = v; px = x; py = yOf(v);
          if (x > W) break;
        }
        if (lastV !== null && px < W) { g.strokeStyle = col(lastV); g.lineWidth = 1.4; g.beginPath(); g.moveTo(px, py); g.lineTo(Math.min(W, t2x(end)), py); g.stroke(); }
      } else {
        for (let i = i0; i < ch.length; i++) {
          const [t, v] = ch[i]; const x1 = Math.max(t2x(t), -1); const x2 = Math.min(i + 1 < ch.length ? t2x(ch[i + 1][0]) : t2x(end), W + 1);
          if (x1 > W) break;
          if (x2 - x1 < 0.6) { g.fillStyle = "#3ddc97"; g.fillRect(x1, top, 1, bot - top); continue; }
          const bad = /[xz]/.test(v); const c1 = bad ? (v.includes("x") ? "#f4585e" : "#f2a93b") : "#3ddc97"; const sl = Math.min(4, (x2 - x1) / 3);
          g.beginPath(); g.moveTo(x1 + sl, top); g.lineTo(x2 - sl, top); g.lineTo(x2, mid); g.lineTo(x2 - sl, bot); g.lineTo(x1 + sl, bot); g.lineTo(x1, mid); g.closePath();
          g.fillStyle = bad ? "rgba(244,88,94,.10)" : "rgba(61,220,151,.07)"; g.fill(); g.strokeStyle = c1; g.lineWidth = 1.2; g.stroke();
          const label = fmtVal(v, s.width, radix); const tw = g.measureText(label).width;
          if (x2 - x1 > tw + 12) { g.fillStyle = "#dfe3e8"; g.fillText(label, Math.max(x1, 0) + (Math.min(x2, W) - Math.max(x1, 0)) / 2 - tw / 2, mid + 0.5); }
        }
      }
    });
    // cursors
    const line = (t: number | null, color: string, dash = false) => { if (t === null) return; const x = Math.round(t2x(t)) + 0.5; if (x < 0 || x > W) return; g.strokeStyle = color; g.lineWidth = 1; g.setLineDash(dash ? [3, 3] : []); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); g.setLineDash([]); };
    line(hover, "rgba(154,161,172,.35)", true); line(mark, "#f2a93b"); line(cur, "#5aa9ff");
  }, [W, H, view, sel, sigs, wave, radix, cur, mark, hover, unit, end, t2x]);

  const onDown = (e: React.MouseEvent) => { drag.current = { x: e.clientX, v: view, moved: false }; };
  const onMove = (e: React.MouseEvent) => {
    const r = cv.current!.getBoundingClientRect(); setHover(x2t(e.clientX - r.left));
    const d = drag.current; if (!d) return;
    const dx = e.clientX - d.x; if (Math.abs(dx) > 3) d.moved = true;
    if (d.moved) { const dt = -(dx / W) * (d.v[1] - d.v[0]); let na = d.v[0] + dt, nb = d.v[1] + dt; if (na < -end * 0.02) { nb -= na + end * 0.02; na = -end * 0.02; } if (nb > end * 1.02) { na -= nb - end * 1.02; nb = end * 1.02; } setView([na, nb]); }
  };
  const onUp = (e: React.MouseEvent) => {
    const d = drag.current; drag.current = null; if (!d || d.moved) return;
    const r = cv.current!.getBoundingClientRect(); const t = Math.max(0, Math.round(x2t(e.clientX - r.left)));
    if (e.shiftKey) setMark(t); else setCur(t);
  };
  useEffect(() => {
    const el = cv.current; if (!el) return;
    const h = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); const r = el.getBoundingClientRect(); zoom(e.deltaY > 0 ? 1.25 : 0.8, view[0] + ((e.clientX - r.left) / W) * (view[1] - view[0])); }
      else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); pan(((e.deltaX || e.deltaY) / W) * (view[1] - view[0])); }
    };
    el.addEventListener("wheel", h, { passive: false }); return () => el.removeEventListener("wheel", h);
  }, [zoom, pan, view, W]);

  const toggle = (i: number) => setSel((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]));
  const scopes = useMemo(() => {
    const m = new Map<string, number[]>();
    sigs.forEach((s, i) => { if (filter && !(s.path + "." + s.name).toLowerCase().includes(filter.toLowerCase())) return; (m.get(s.path) ?? m.set(s.path, []).get(s.path)!).push(i); });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [sigs, filter]);
  const thumbL = ((view[0] / end) * 100), thumbW = Math.min(100, ((view[1] - view[0]) / end) * 100);

  return (
    <div className="flex h-full min-h-0">
      {/* signal browser */}
      <div className="flex w-[190px] shrink-0 flex-col border-r border-line bg-bg1">
        <div className="relative border-b border-line p-1.5"><Search size={11} className="absolute left-3 top-[11px] text-dim" /><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter signals" className="h-5 w-full rounded border border-line2 bg-bg0 pl-5 text-[11.5px] outline-none focus:border-accent" /></div>
        <div className="min-h-0 flex-1 overflow-auto text-[11.5px]">
          {scopes.map(([path, idx]) => (
            <div key={path}>
              <div className="flex h-5 cursor-pointer items-center gap-1 px-1.5 text-mute hover:bg-bg3" onClick={() => setClosed((c) => ({ ...c, [path]: !c[path] }))}>
                {closed[path] ? <ChevronRight size={11} /> : <ChevronDown size={11} />}<span className="mono truncate">{path || "(root)"}</span>
                <button className="ml-auto text-[10px] text-dim hover:text-accent" onClick={(e) => { e.stopPropagation(); setSel((s) => [...new Set([...s, ...idx])]); }}>add all</button>
              </div>
              {!closed[path] && idx.map((i) => (
                <div key={i} onClick={() => toggle(i)} className={cn("mono flex h-5 cursor-pointer items-center gap-1 pl-5 pr-1.5 hover:bg-bg3", sel.includes(i) ? "text-accent" : "text-mute")}>
                  <span className="truncate">{sigs[i].name}</span>{sigs[i].width > 1 && <span className="text-dim">[{sigs[i].width - 1}:0]</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      {/* viewer */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-7 shrink-0 items-center gap-1 overflow-hidden whitespace-nowrap border-b border-line px-2 text-[11.5px] text-mute">
          <IconBtn onClick={() => zoom(0.5)} title="Zoom in" aria-label="Zoom in"><Plus size={13} /></IconBtn>
          <IconBtn onClick={() => zoom(2)} title="Zoom out" aria-label="Zoom out"><Minus size={13} /></IconBtn>
          <IconBtn onClick={() => setView([0, end])} title="Fit all" aria-label="Fit all"><Maximize2 size={12} /></IconBtn>
          <IconBtn onClick={() => cur !== null && mark !== null && setView([Math.min(cur, mark), Math.max(cur, mark)])} disabled={cur === null || mark === null} title="Zoom to cursors" aria-label="Zoom to cursors"><ZoomIn size={13} /></IconBtn>
          <Segmented value={radix} onChange={setRadix} options={[{ value: "hex", label: "hex" }, { value: "bin", label: "bin" }, { value: "dec", label: "dec" }]} />
          <span className="mono ml-2 hidden whitespace-nowrap text-dim xl:inline">view {fmtTime(view[0], unit)} → {fmtTime(view[1], unit)}</span>
          {cur !== null && <span className="mono text-info">C1 {fmtTime(cur, unit)}</span>}
          {mark !== null && <span className="mono text-warn">C2 {fmtTime(mark, unit)}</span>}
          {cur !== null && mark !== null && <span className="mono text-mute">Δ {fmtTime(Math.abs(mark - cur), unit)}</span>}
          <span className="ml-auto hidden whitespace-nowrap text-[10.5px] text-dim 2xl:block">click: cursor · shift+click: 2nd cursor · drag: pan · ⌘/ctrl+wheel: zoom</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {sel.length === 0 ? <Empty title="No signals selected">Pick signals in the list on the left.</Empty> : (
            <div className="flex" style={{ height: H }}>
              <div className="sticky left-0 z-10 w-[230px] shrink-0 border-r border-line bg-bg1">
                <div style={{ height: RULER }} className="flex items-center justify-between border-b border-line px-2 text-[10.5px] uppercase tracking-wider text-dim"><span>Signal</span><span>{cur !== null ? "@ C1" : "value"}</span></div>
                {sel.map((si) => {
                  const s = sigs[si]; const v = cur !== null ? valueAt(wave.changes[s.code] ?? [], cur) : hover !== null ? valueAt(wave.changes[s.code] ?? [], hover) : null;
                  return (
                    <div key={si} style={{ height: ROW }} className="group flex items-center justify-between gap-2 border-b border-[#171a1e] px-2">
                      <div className="min-w-0"><div className="mono truncate text-[12px]" title={`${s.path}.${s.name}`}>{s.name}{s.width > 1 && <span className="text-dim">[{s.width - 1}:0]</span>}</div></div>
                      <div className="flex items-center gap-1"><span className={cn("mono text-[11.5px]", /[xz]/.test(v ?? "") ? "text-err" : cur !== null ? "text-info" : "text-mute")}>{fmtVal(v, s.width, radix)}</span>
                        <button aria-label="Remove signal" className="hidden text-dim hover:text-err group-hover:block" onClick={() => toggle(si)}><X size={11} /></button></div>
                    </div>
                  );
                })}
              </div>
              <div ref={wrap} className="min-w-0 flex-1"><canvas ref={cv} onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={() => { setHover(null); drag.current = null; }} className="block cursor-crosshair" /></div>
            </div>
          )}
        </div>
        <div className="relative h-3 shrink-0 border-t border-line bg-bg1"
          onMouseDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); const mv = (ev: MouseEvent) => { const t = ((ev.clientX - r.left) / r.width) * end; const sp = view[1] - view[0]; setView([Math.max(0, t - sp / 2), Math.max(0, t - sp / 2) + sp]); }; mv(e.nativeEvent); const up = () => { window.removeEventListener("mousemove", mv); window.removeEventListener("mouseup", up); }; window.addEventListener("mousemove", mv); window.addEventListener("mouseup", up); }}>
          <div className="absolute top-[3px] h-1.5 rounded bg-accent/40" style={{ left: `${thumbL}%`, width: `${thumbW}%` }} />
          {cur !== null && <div className="absolute top-0 h-full w-px bg-info" style={{ left: `${(cur / end) * 100}%` }} />}
        </div>
      </div>
    </div>
  );
}
