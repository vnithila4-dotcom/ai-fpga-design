"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, type Project, type Template } from "@/lib/api";
import { BOARDS, BOARD_FAMILY } from "@/lib/utils";
import { Button, Modal } from "@/components/ui";

export function NewProjectModal({ templates, initialTemplate, onClose }: { templates: Template[]; initialTemplate?: string; onClose: () => void }) {
  const r = useRouter();
  const t0 = templates.find((t) => t.id === initialTemplate);
  const [name, setName] = useState(t0?.name ?? "");
  const [desc, setDesc] = useState("");
  const [tpl, setTpl] = useState(initialTemplate ?? "");
  const [board, setBoard] = useState(BOARDS[0]);
  const [lang, setLang] = useState("SystemVerilog");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const field = "h-8 w-full rounded border border-line2 bg-bg0 px-2 text-[12.5px] outline-none focus:border-accent";
  const go = async () => {
    setBusy(true); setErr("");
    try {
      const p = await api.post<Project>("/api/projects", { name, description: desc, template: tpl || null, board, language: lang });
      const fam = BOARD_FAMILY[board];
      if (fam !== "generic") await api.patch(`/api/projects/${p.id}`, { config: { synth_target: fam } });
      r.push(`/p/${p.id}`);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  return (
    <Modal title="New project" onClose={onClose} width={520}>
      <div className="space-y-3">
        <div><label className="mb-1 block text-[11.5px] text-mute">Name</label><input autoFocus className={field} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && go()} placeholder="uart_receiver" /></div>
        <div><label className="mb-1 block text-[11.5px] text-mute">Description <span className="text-dim">(shared with the AI as project context)</span></label><textarea className={field + " h-16 py-1.5"} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="UART receiver, 115200 baud, 50 MHz clock" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="mb-1 block text-[11.5px] text-mute">Start from</label>
            <select className={field} value={tpl} onChange={(e) => { setTpl(e.target.value); const t = templates.find((x) => x.id === e.target.value); if (t && !name) setName(t.name); }}>
              <option value="">Empty project</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select></div>
          <div><label className="mb-1 block text-[11.5px] text-mute">HDL language</label>
            <select className={field} value={lang} onChange={(e) => setLang(e.target.value)}><option>SystemVerilog</option><option>Verilog</option></select></div>
        </div>
        <div><label className="mb-1 block text-[11.5px] text-mute">Target board / family <span className="text-dim">(selects the default synthesis target)</span></label>
          <select className={field} value={board} onChange={(e) => setBoard(e.target.value)}>{BOARDS.map((b) => <option key={b}>{b}</option>)}</select></div>
        {tpl && <div className="rounded border border-line bg-bg0 p-2 text-[11.5px] text-mute">Includes: {templates.find((t) => t.id === tpl)?.files.join(", ")}</div>}
        {err && <div className="text-[12px] text-err">{err}</div>}
      </div>
      <div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim() || busy} onClick={go}>Create project</Button></div>
    </Modal>
  );
}
