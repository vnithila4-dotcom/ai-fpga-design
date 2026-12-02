"use client";
import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { Circle, FileCode2, X } from "lucide-react";
import { allProblems, useStudio } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Empty, Spinner } from "@/components/ui";
import type { OnMount } from "@monaco-editor/react";

const Monaco = dynamic(() => import("@monaco-editor/react").then((m) => m.default), { ssr: false, loading: () => <div className="flex h-full items-center justify-center"><Spinner /></div> });

export function defineTheme(monaco: any) {
  monaco.editor.defineTheme("studio", {
    base: "vs-dark", inherit: true,
    rules: [{ token: "comment", foreground: "5c6773", fontStyle: "italic" }, { token: "keyword", foreground: "c792ea" }, { token: "number", foreground: "f2a93b" }, { token: "string", foreground: "3ddc97" }, { token: "type", foreground: "5aa9ff" }, { token: "delimiter", foreground: "8b93a1" }],
    colors: {
      "editor.background": "#0f1013", "editor.foreground": "#dfe3e8", "editorLineNumber.foreground": "#4a515c", "editorLineNumber.activeForeground": "#9aa1ac",
      "editor.lineHighlightBackground": "#15171b", "editor.selectionBackground": "#3ddc9733", "editorCursor.foreground": "#3ddc97", "editorWidget.background": "#15171b",
      "editorIndentGuide.background1": "#1b1e23", "editorGutter.background": "#0f1013", "scrollbarSlider.background": "#2d313966", "minimap.background": "#0f1013",
    },
  });
}

export function EditorArea() {
  const { tabs, active, edit, save, closeTab, set, reveal, runs } = useStudio();
  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);
  const tab = tabs.find((t) => t.path === active);

  const onMount: OnMount = (ed, monaco) => {
    editorRef.current = ed; monacoRef.current = monaco;
    ed.onDidChangeCursorPosition((e) => set({ cursor: { line: e.position.lineNumber, col: e.position.column } }));
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => useStudio.getState().save());
  };

  // error markers from the latest tool runs
  useEffect(() => {
    const m = monacoRef.current; const ed = editorRef.current; if (!m || !ed || !tab) return;
    const model = ed.getModel(); if (!model) return;
    const probs = allProblems(runs).filter((p) => p.file === tab.path && p.line > 0);
    m.editor.setModelMarkers(model, "studio", probs.map((p) => ({
      severity: p.severity === "error" ? m.MarkerSeverity.Error : m.MarkerSeverity.Warning,
      message: p.message, startLineNumber: p.line, endLineNumber: p.line, startColumn: Math.max(1, p.col || 1), endColumn: model.getLineMaxColumn(Math.min(p.line, model.getLineCount())),
      source: p.source,
    })));
  }, [runs, tab?.path, active, tabs.length]);

  useEffect(() => {
    if (reveal && reveal.path === active && editorRef.current) {
      const ed = editorRef.current;
      setTimeout(() => { ed.revealLineInCenter(reveal.line); ed.setPosition({ lineNumber: reveal.line, column: reveal.col }); ed.focus(); }, 60);
    }
  }, [reveal, active]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-end overflow-x-auto border-b border-line bg-bg1">
        {tabs.map((t) => {
          const dirty = t.content !== t.saved;
          return (
            <div key={t.path} onClick={() => set({ active: t.path })} onAuxClick={() => closeTab(t.path)}
              className={cn("group flex h-8 shrink-0 cursor-pointer items-center gap-1.5 border-r border-line px-3 text-[12px]", active === t.path ? "bg-bg0 text-fg shadow-[inset_0_1px_0_var(--color-accent)]" : "text-mute hover:bg-bg2")}>
              <FileCode2 size={12} className="text-dim" />
              <span className="mono text-[11.5px]">{t.title ?? t.path.split("/").pop()}</span>
              {t.readOnly && <span className="text-[10px] text-dim">read-only</span>}
              <button aria-label={`Close ${t.path}`} onClick={(e) => { e.stopPropagation(); if (dirty && !confirm(`${t.path} has unsaved changes. Close anyway?`)) return; closeTab(t.path); }} className="flex h-4 w-4 items-center justify-center rounded hover:bg-bg3">
                {dirty ? <Circle size={8} className="fill-accent text-accent group-hover:hidden" /> : null}
                <X size={11} className={cn(dirty ? "hidden group-hover:block" : "opacity-0 group-hover:opacity-100")} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="min-h-0 flex-1 bg-bg0">
        {!tab ? (
          <Empty icon={<FileCode2 size={24} />} title="No file open">Select a file in the explorer, or ask the AI engineer to create one.<div className="mt-3 flex flex-wrap justify-center gap-1.5 text-[11px] text-dim"><span><span className="kbd">⌘S</span> save</span><span><span className="kbd">⌘B</span> compile</span><span><span className="kbd">⌘↵</span> simulate</span><span><span className="kbd">⌘J</span> panel</span><span><span className="kbd">⌘L</span> AI</span></div></Empty>
        ) : (
          <Monaco
            key={undefined}
            path={tab.path}
            value={tab.content}
            language={/\.(v|sv|vh|svh)$/.test(tab.path) ? "systemverilog" : /\.md$/.test(tab.path) ? "markdown" : /\.json$/.test(tab.path) ? "json" : "plaintext"}
            theme="studio"
            beforeMount={defineTheme}
            onMount={onMount}
            onChange={(v) => !tab.readOnly && edit(tab.path, v ?? "")}
            options={{ readOnly: tab.readOnly, fontFamily: "var(--font-jb), ui-monospace, Menlo, monospace", fontSize: 13, lineHeight: 20, minimap: { enabled: true, scale: 1, renderCharacters: false }, folding: true, scrollBeyondLastLine: false, renderWhitespace: "selection", smoothScrolling: true, cursorSmoothCaretAnimation: "on", padding: { top: 8 }, tabSize: 4, insertSpaces: true, automaticLayout: true, bracketPairColorization: { enabled: true }, "semanticHighlighting.enabled": false }}
          />
        )}
      </div>
    </div>
  );
}
