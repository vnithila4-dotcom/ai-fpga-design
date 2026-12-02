"use client";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { CheckCircle2, CircleDashed, Loader2, TriangleAlert, XCircle, X } from "lucide-react";
import { cn, statusTone } from "@/lib/utils";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "outline" | "danger"; size?: "sm" | "md" };
export function Button({ variant = "outline", size = "md", className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-[5px] font-medium transition-colors disabled:opacity-40 select-none whitespace-nowrap",
        size === "sm" ? "h-6 px-2 text-[11.5px]" : "h-7 px-2.5 text-[12px]",
        variant === "primary" && "bg-accent text-black hover:bg-[#52e8a8]",
        variant === "outline" && "border border-line2 bg-bg2 text-fg hover:bg-bg3 hover:border-[#3a3f48]",
        variant === "ghost" && "text-mute hover:text-fg hover:bg-bg3",
        variant === "danger" && "border border-[#5a2a2d] bg-[#2a1517] text-err hover:bg-[#35191c]",
        className,
      )}
    />
  );
}
export function IconBtn({ className, active, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return <button {...p} className={cn("inline-flex h-6 w-6 items-center justify-center rounded text-mute hover:bg-bg3 hover:text-fg disabled:opacity-30", active && "bg-bg3 text-fg", className)} />;
}

export function StatusIcon({ status, size = 13 }: { status?: string | null; size?: number }) {
  const t = statusTone(status);
  if (t === "ok") return <CheckCircle2 size={size} className="text-accent" />;
  if (t === "bad") return <XCircle size={size} className="text-err" />;
  if (t === "warn") return <TriangleAlert size={size} className="text-warn" />;
  if (t === "run") return <Loader2 size={size} className="spin text-info" />;
  return <CircleDashed size={size} className="text-dim" />;
}
const LABELS: Record<string, string> = { passed: "Passed", failed: "Failed", compile_error: "Compile error", completed: "No verdict", running: "Running", stopped: "Stopped", timeout: "Timeout", error: "Error" };
export function StatusPill({ status, stale, label }: { status?: string | null; stale?: boolean; label?: string }) {
  const t = statusTone(status);
  return (
    <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-[1px] text-[11px] leading-4",
      t === "ok" && "border-[#1f4a37] bg-[#10261d] text-accent", t === "bad" && "border-[#55292c] bg-[#2a1517] text-err",
      t === "warn" && "border-[#53401c] bg-[#2a2010] text-warn", t === "run" && "border-[#233f63] bg-[#101e2f] text-info", t === "idle" && "border-line2 bg-bg2 text-mute")}>
      <StatusIcon status={status} size={11} />
      {label ?? (status ? LABELS[status] ?? status : "Not run")}
      {stale && <span className="text-dim" title="Code changed since this run">· stale</span>}
    </span>
  );
}
export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center rounded border border-line2 bg-bg2 px-1.5 py-[1px] text-[10.5px] leading-4 text-mute", className)}>{children}</span>;
}
export function Spinner({ className }: { className?: string }) { return <Loader2 size={14} className={cn("spin text-mute", className)} />; }

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-1.5 px-6 py-6 text-center">
      {icon && <div className="mb-1 text-dim">{icon}</div>}
      <div className="text-[12.5px] font-medium text-fg">{title}</div>
      {children && <div className="max-w-md text-[12px] leading-5 text-mute">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
export function ErrorBox({ children }: { children: ReactNode }) {
  return <div className="flex items-start gap-2 rounded border border-[#55292c] bg-[#2a1517] px-3 py-2 text-[12px] text-[#ffb3b6]"><XCircle size={14} className="mt-0.5 shrink-0 text-err" /><div className="min-w-0 break-words [overflow-wrap:anywhere]">{children}</div></div>;
}

export function Modal({ title, onClose, children, width = 480 }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="max-h-[80vh] overflow-auto rounded-lg border border-line2 bg-bg1 shadow-2xl" style={{ width }} role="dialog" aria-label={title}>
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <div className="text-[13px] font-medium">{title}</div>
          <IconBtn onClick={onClose} aria-label="Close"><X size={14} /></IconBtn>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
export function PromptModal({ title, label, initial = "", confirm = "OK", onSubmit, onClose }: { title: string; label: string; initial?: string; confirm?: string; onSubmit: (v: string) => Promise<void> | void; onClose: () => void }) {
  const [v, setV] = useState(initial); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.setSelectionRange(initial.length, initial.length); }, [initial]);
  const go = async () => { if (!v.trim()) return; setBusy(true); setErr(""); try { await onSubmit(v.trim()); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return (
    <Modal title={title} onClose={onClose} width={420}>
      <label className="mb-1 block text-[11.5px] text-mute">{label}</label>
      <input ref={ref} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} className="mono h-8 w-full rounded border border-line2 bg-bg0 px-2 text-[12.5px] outline-none focus:border-accent" />
      {err && <div className="mt-2 text-[12px] text-err">{err}</div>}
      <div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={go} disabled={busy || !v.trim()}>{confirm}</Button></div>
    </Modal>
  );
}
export function ConfirmModal({ title, children, confirm = "Delete", danger = true, onConfirm, onClose }: { title: string; children: ReactNode; confirm?: string; danger?: boolean; onConfirm: () => Promise<void> | void; onClose: () => void }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  return (
    <Modal title={title} onClose={onClose} width={420}>
      <div className="text-[12.5px] leading-5 text-mute">{children}</div>
      {err && <div className="mt-2 text-[12px] text-err">{err}</div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant={danger ? "danger" : "primary"} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } }}>{confirm}</Button>
      </div>
    </Modal>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="inline-flex rounded-[5px] border border-line2 bg-bg1 p-0.5">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} className={cn("flex h-5 items-center gap-1 rounded-[3px] px-2 text-[11.5px]", value === o.value ? "bg-bg3 text-fg" : "text-mute hover:text-fg")}>{o.label}</button>
      ))}
    </div>
  );
}

export interface MenuItem { label: string; onClick: () => void; danger?: boolean; disabled?: boolean }
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: (MenuItem | "sep")[]; onClose: () => void }) {
  useEffect(() => {
    const c = () => onClose();
    window.addEventListener("mousedown", c); window.addEventListener("blur", c); window.addEventListener("keydown", c);
    return () => { window.removeEventListener("mousedown", c); window.removeEventListener("blur", c); window.removeEventListener("keydown", c); };
  }, [onClose]);
  return (
    <div className="fixed z-50 min-w-[160px] rounded-md border border-line2 bg-bg2 py-1 shadow-xl" style={{ left: Math.min(x, window.innerWidth - 180), top: Math.min(y, window.innerHeight - items.length * 28 - 10) }} onMouseDown={(e) => e.stopPropagation()}>
      {items.map((it, i) => it === "sep" ? <div key={i} className="my-1 h-px bg-line" /> : (
        <button key={i} disabled={it.disabled} onClick={() => { it.onClick(); onClose(); }} className={cn("block w-full px-3 py-1 text-left text-[12px] hover:bg-bg3 disabled:opacity-40", it.danger ? "text-err" : "text-fg")}>{it.label}</button>
      ))}
    </div>
  );
}

/** Vertical/horizontal drag handle. `onDrag` receives pixel delta since drag start. */
export function Resizer({ dir, onDrag, onEnd }: { dir: "h" | "v"; onDrag: (delta: number) => void; onEnd?: () => void }) {
  const start = (e: React.MouseEvent) => {
    e.preventDefault();
    const s = dir === "h" ? e.clientX : e.clientY;
    const mv = (ev: MouseEvent) => onDrag((dir === "h" ? ev.clientX : ev.clientY) - s);
    const up = () => { window.removeEventListener("mousemove", mv); window.removeEventListener("mouseup", up); document.body.style.cursor = ""; document.body.style.userSelect = ""; onEnd?.(); };
    document.body.style.cursor = dir === "h" ? "col-resize" : "row-resize"; document.body.style.userSelect = "none";
    window.addEventListener("mousemove", mv); window.addEventListener("mouseup", up);
  };
  return <div onMouseDown={start} className={cn("group relative z-10 shrink-0 bg-line hover:bg-accent/60 transition-colors", dir === "h" ? "w-px cursor-col-resize" : "h-px cursor-row-resize")}><div className={cn("absolute", dir === "h" ? "-left-1 -right-1 top-0 bottom-0" : "-top-1 -bottom-1 left-0 right-0")} /></div>;
}
