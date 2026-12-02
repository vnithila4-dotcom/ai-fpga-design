import clsx, { type ClassValue } from "clsx";
export const cn = (...a: ClassValue[]) => clsx(a);

export function timeAgo(t: number | null | undefined): string {
  if (!t) return "—";
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 14) return `${Math.round(s / 86400)}d ago`;
  return new Date(t * 1000).toLocaleDateString();
}
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function statusTone(s: string | undefined | null): "ok" | "bad" | "warn" | "run" | "idle" {
  if (!s) return "idle";
  if (s === "passed") return "ok";
  if (s === "running") return "run";
  if (s === "completed") return "warn";
  if (["failed", "compile_error", "error", "timeout"].includes(s)) return "bad";
  if (s === "stopped") return "warn";
  return "idle";
}
export const BOARD_FAMILY: Record<string, "ice40" | "xilinx" | "generic"> = {
  "Generic": "generic", "Lattice iCE40 HX8K": "ice40", "iCEBreaker (iCE40UP5K)": "ice40", "Digilent Arty A7 (Artix-7)": "xilinx", "Digilent Basys 3 (Artix-7)": "xilinx", "Xilinx Zynq-7000": "xilinx",
};
export const BOARDS = Object.keys(BOARD_FAMILY);
