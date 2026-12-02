export const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8787";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API + path, { method, headers: body !== undefined ? { "Content-Type": "application/json" } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, `Cannot reach the backend at ${API}. Start it with: cd backend && .venv/bin/uvicorn app.main:app --port 8787`);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try { const j = await res.json(); detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail); } catch {}
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}
export const api = {
  get: <T,>(p: string) => req<T>("GET", p),
  post: <T,>(p: string, b?: unknown) => req<T>("POST", p, b ?? {}),
  put: <T,>(p: string, b: unknown) => req<T>("PUT", p, b),
  patch: <T,>(p: string, b: unknown) => req<T>("PATCH", p, b),
  del: <T,>(p: string) => req<T>("DELETE", p),
};

// ---------- types ----------
export type Verification = { status: string; current: boolean; at: number; testbench?: string | null } | null;
export interface Project {
  id: string; name: string; description: string; language: string; board: string; template: string | null;
  config: Record<string, any>; created_at: number; updated_at: number;
  file_count?: number; modules?: string[]; tops?: string[];
  verification?: Verification; synthesis?: { status: string; current: boolean } | null;
  activity?: { label: string; source: string; at: number } | null;
}
export interface TreeEntry { path: string; is_dir: boolean; size: number; updated_at: number }
export interface Diagnostic { file: string | null; line: number; col: number; severity: "error" | "warning" | "note"; message: string }
export interface Run {
  id: string; project_id: string; kind: "compile" | "simulate" | "synthesize"; state_hash: string; status: string;
  summary: Record<string, any>; params: Record<string, any>; created_at: number; finished_at: number | null;
  log?: string; diagnostics?: Diagnostic[]; result?: Record<string, any>;
}
export interface Health {
  tools: Record<string, { installed: boolean; path: string | null }>; runner: string; isolation: string;
  ai: { configured: boolean; model: string; base_url: string }; limits: Record<string, number>;
}
export interface Template { id: string; name: string; description: string; language: string; difficulty: string; tags: string[]; files: string[] }
export interface Version { id: string; state_hash: string; source: string; label: string; changed: string[]; created_at: number; runs: { id: string; kind: string; status: string; summary: any }[] }
export interface Change { op: "create" | "modify" | "delete"; path: string; before: string | null; after: string | null; diff: string }
export interface Proposal { id: string; project_id: string; status: "pending" | "applied" | "rejected"; summary: string; changes: Change[]; verification: Record<string, { status: string; run_id: string; current: boolean; summary: any }>; created_at: number }
export interface Port { name: string; direction: string; width: string; role: string }
export interface Inst { module: string; name: string; line: number; conns: Record<string, string> }
export interface Mod { name: string; file: string; line: number; ports: Port[]; instances: Inst[]; params: Record<string, string>; is_testbench: boolean }
export interface Hierarchy { modules: Mod[]; tops: string[] }
export interface Wave {
  timescale: string; end_time: number; truncated: boolean; change_count: number;
  signals: { code: string; name: string; path: string; width: number; kind: string }[];
  changes: Record<string, [number, string][]>;
}
export type AgentEvent =
  | { type: "text" | "note"; text: string }
  | { type: "tool_start"; id: string; name: string; args: Record<string, unknown> }
  | { type: "tool_result"; id: string; name: string; ok: boolean; ms: number; output: string }
  | { type: "proposal"; proposal: Proposal }
  | { type: "error"; text: string }
  | { type: "done"; text: string; elapsed: number };
export interface ChatMessage { id: number; role: "user" | "assistant"; content: { text: string; events?: AgentEvent[] }; created_at: number }

export async function streamAgent(pid: string, message: string, onEvent: (e: AgentEvent) => void, signal: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(`${API}/api/projects/${pid}/agent`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message }), signal });
  } catch (e: any) {
    if (e?.name === "AbortError") return;
    throw new ApiError(0, `Cannot reach the backend at ${API}`);
  }
  if (!res.ok) {
    let d = res.statusText; try { d = (await res.json()).detail; } catch {}
    throw new ApiError(res.status, d);
  }
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (line) onEvent(JSON.parse(line));
      }
    }
  } catch (e: any) { if (e?.name !== "AbortError") throw e; }
}
