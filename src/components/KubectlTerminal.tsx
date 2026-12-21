import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  FileCode2,
  RotateCcw,
  Save,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';

export interface TerminalEntry {
  id: string;
  command: string;
  output: string;
  isSystem?: boolean;
}

export type InlineEditorMode = 'kubectl-edit' | 'file-edit';

interface KubectlTerminalProps {
  namespace: string;
  podLabel: string;
  editTargetLabel: string;
  quickCommands: Array<{ label: string; cmd: string }>;
  entries: TerminalEntry[];
  yamlText: string;
  initialYaml: string;
  editorMode: InlineEditorMode | null;
  editorTargetLabel: string;
  shellPrompt?: string | null;
  onRunCommand: (cmd: string) => void;
  onClear: () => void;
  onRestartTerminal: () => void;
  onExitShell?: () => void;
  onSaveEditor: (nextYaml: string, applyNow: boolean) => void;
  onCloseEditor: (discarded: boolean) => void;
}

export const KubectlTerminal: React.FC<KubectlTerminalProps> = ({
  namespace,
  podLabel,
  editTargetLabel,
  quickCommands,
  entries,
  yamlText,
  initialYaml,
  editorMode,
  editorTargetLabel,
  shellPrompt,
  onRunCommand,
  onClear,
  onRestartTerminal,
  onExitShell,
  onSaveEditor,
  onCloseEditor,
}) => {
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  // Inline vim/nano buffer state
  const [draftYaml, setDraftYaml] = useState(yamlText);
  const [vimCmd, setVimCmd] = useState('');
  const [vimStatus, setVimStatus] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const vimCmdRef = useRef<HTMLInputElement>(null);

  // Sync draft when editor opens
  useEffect(() => {
    if (editorMode) {
      setDraftYaml(yamlText);
      setVimCmd('');
      setVimStatus(null);
      requestAnimationFrame(() => editorRef.current?.focus());
    } else {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorMode]);

  useEffect(() => {
    if (!editorMode && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, editorMode]);

  const isDraftModified = draftYaml !== yamlText;
  const isModifiedFromInitial = draftYaml.trim() !== initialYaml.trim();
  const lines = draftYaml.split('\n');
  const lineCount = Math.max(lines.length, 18);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    if (trimmed.toLowerCase() === 'clear') {
      onClear();
      setInput('');
      return;
    }
    setHistory((prev) => [trimmed, ...prev.slice(0, 39)]);
    setHistoryIdx(-1);
    onRunCommand(trimmed);
    setInput('');
  };

  const handleRestart = () => {
    setInput('');
    setHistory([]);
    setHistoryIdx(-1);
    if (editorMode) {
      onCloseEditor(true);
    }
    onRestartTerminal();
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length > 0) {
        const nextIdx = Math.min(historyIdx + 1, history.length - 1);
        setHistoryIdx(nextIdx);
        setInput(history[nextIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx > 0) {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setInput(history[nextIdx]);
      } else {
        setHistoryIdx(-1);
        setInput('');
      }
    }
  };

  const syncEditorScroll = () => {
    if (editorRef.current && gutterRef.current) {
      gutterRef.current.scrollTop = editorRef.current.scrollTop;
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = draftYaml.slice(0, start) + '  ' + draftYaml.slice(end);
      setDraftYaml(next);
      setVimStatus(null);
      requestAnimationFrame(() => {
        if (editorRef.current) {
          editorRef.current.selectionStart = start + 2;
          editorRef.current.selectionEnd = start + 2;
        }
      });
    } else if ((e.metaKey || e.ctrlKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) {
      e.preventDefault();
      onSaveEditor(draftYaml, editorMode === 'kubectl-edit');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      vimCmdRef.current?.focus();
    }
  };

  const handleVimCmdSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = vimCmd.trim();
    if (!cmd) {
      editorRef.current?.focus();
      return;
    }
    if (cmd === 'wq' || cmd === 'wq!' || cmd === 'x' || cmd === ':wq' || cmd === ':x') {
      onSaveEditor(draftYaml, editorMode === 'kubectl-edit');
      return;
    }
    if (cmd === 'w' || cmd === ':w') {
      onSaveEditor(draftYaml, false);
      return;
    }
    if (cmd === 'q!' || cmd === ':q!') {
      onCloseEditor(true);
      return;
    }
    if (cmd === 'q' || cmd === ':q') {
      if (isDraftModified) {
        setVimStatus('Unsaved changes — use :wq to save & exit, or :q! to discard.');
        setVimCmd('');
        return;
      }
      onCloseEditor(false);
      return;
    }
    setVimStatus(`Unknown editor command ":${cmd}" — try :wq, :w, or :q!`);
    setVimCmd('');
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-[#2C363F] bg-[#1E252B] text-[#E6EDF3]">
      {/* Terminal Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2C363F] bg-[#192025] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#CBD5E1]">
          {editorMode ? (
            <>
              <FileCode2 className="h-3.5 w-3.5 text-[#68B09A]" aria-hidden="true" />
              <span className="font-mono text-[#E6EDF3]">
                {editorMode === 'kubectl-edit'
                  ? `kubectl edit ${editorTargetLabel || editTargetLabel}`
                  : 'vi manifest.yaml'}
              </span>
              <span aria-hidden="true" className="text-[#64748B]">·</span>
              <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                {lines.length} lines
              </span>
              {isDraftModified && (
                <>
                  <span aria-hidden="true" className="text-[#64748B]">·</span>
                  <span className="text-[11px] font-medium text-[#E9B96E]">[Modified]</span>
                </>
              )}
            </>
          ) : (
            <>
              <Terminal className="h-3.5 w-3.5 text-[#68B09A]" aria-hidden="true" />
              <span>{shellPrompt ? 'Container Shell' : 'Cloud Shell'}</span>
              <span aria-hidden="true" className="text-[#64748B]">·</span>
              <span className="font-mono text-[#94A3B8]">
                {shellPrompt ? shellPrompt : `ns/${namespace}`}
              </span>
              {!shellPrompt && (
                <>
                  <span aria-hidden="true" className="text-[#64748B]">·</span>
                  <span className="font-mono text-[11px] text-[#94A3B8]">{podLabel}</span>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {editorMode ? (
            <>
              <button
                type="button"
                disabled={!isModifiedFromInitial}
                onClick={() => {
                  setDraftYaml(initialYaml);
                  setVimStatus('Reverted buffer to original manifest.');
                }}
                className="inline-flex items-center gap-1 rounded border border-[#36424D] bg-[#242D35] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#68B09A] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Revert</span>
              </button>

              <button
                type="button"
                onClick={() => onCloseEditor(true)}
                className="inline-flex items-center gap-1 rounded border border-[#36424D] bg-[#242D35] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#9B3B3B] hover:text-white cursor-pointer"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                <span>Cancel (:q!)</span>
              </button>

              {editorMode === 'file-edit' && (
                <button
                  type="button"
                  onClick={() => onSaveEditor(draftYaml, false)}
                  className="inline-flex items-center gap-1 rounded border border-[#3F6B5D] bg-[#223932] px-2.5 py-1 text-[11px] font-medium text-[#B9EAD8] transition-colors hover:bg-[#2A473E] cursor-pointer"
                >
                  <Save className="h-3 w-3" aria-hidden="true" />
                  <span>Save Only</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onSaveEditor(draftYaml, true)}
                className="inline-flex items-center gap-1 rounded bg-[#2F6B5D] px-3 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#25574B] cursor-pointer"
              >
                <Check className="h-3 w-3" aria-hidden="true" />
                <span>Save &amp; Apply (:wq)</span>
              </button>
            </>
          ) : (
            <>
              {shellPrompt && onExitShell && (
                <button
                  type="button"
                  onClick={onExitShell}
                  className="inline-flex items-center gap-1 rounded border border-[#5B7068] bg-[#21332D] px-2.5 py-1 text-xs font-medium text-[#AEE4CF] transition-colors hover:bg-[#2A423A] cursor-pointer"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  <span>Exit Shell</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleRestart}
                title="Restart terminal session and clear command history"
                className="inline-flex items-center gap-1 rounded border border-[#36424D] bg-[#242D35] px-2.5 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#68B09A] hover:bg-[#2C3741] hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3 w-3 text-[#68B09A]" aria-hidden="true" />
                <span>Restart Terminal</span>
              </button>

              <button
                type="button"
                onClick={onClear}
                title="Clear terminal output"
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#94A3B8] transition-colors hover:bg-[#28323B] hover:text-white cursor-pointer"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Editor Buffer OR Shell Output */}
      {editorMode ? (
        <>
          <div className="relative flex h-[430px] bg-[#1A2026] font-mono text-xs leading-6">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-11 shrink-0 select-none overflow-hidden border-r border-[#2A333C] bg-[#151A1F] py-3 pr-2.5 text-right text-[#5B6875] tabular-nums"
            >
              {Array.from({ length: lineCount }, (_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>

            <textarea
              ref={editorRef}
              value={draftYaml}
              onChange={(e) => {
                setDraftYaml(e.target.value);
                setVimStatus(null);
              }}
              onScroll={syncEditorScroll}
              onKeyDown={handleEditorKeyDown}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              wrap="off"
              aria-label={`Edit ${editorTargetLabel || editTargetLabel} YAML inside terminal`}
              className="soft-scroll h-full w-full resize-none overflow-auto bg-transparent px-4 py-3 font-mono text-xs leading-6 text-[#E6EDF3] focus:outline-none"
            />
          </div>

          <form
            onSubmit={handleVimCmdSubmit}
            className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2C363F] bg-[#192025] px-4 py-2 font-mono text-xs"
          >
            <div className="flex min-w-[200px] flex-1 items-center gap-1.5">
              <span className="font-semibold text-[#68B09A]" aria-hidden="true">
                :
              </span>
              <input
                ref={vimCmdRef}
                type="text"
                value={vimCmd}
                onChange={(e) => setVimCmd(e.target.value)}
                placeholder="wq to save & apply · w to save · q! to discard"
                aria-label="Editor command"
                className="w-full bg-transparent text-xs text-[#F1F5F9] placeholder-[#64748B] focus:outline-none"
              />
            </div>

            <span className="text-[11px] text-[#94A3B8]">
              {vimStatus ?? 'Tab = 2 spaces · Ctrl+S / Ctrl+Enter to save & apply · Esc for :cmd'}
            </span>
          </form>
        </>
      ) : (
        <>
          {/* Quick command toolbar */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#2C363F] bg-[#222A31] px-3 py-2">
            {quickCommands.map((qc) => (
              <button
                key={qc.label + qc.cmd}
                type="button"
                onClick={() => onRunCommand(qc.cmd)}
                className="rounded-md border border-[#36424D] bg-[#29333C] px-2.5 py-1 font-mono text-[11px] text-[#DCE5EE] transition-colors hover:border-[#68B09A] hover:bg-[#303C47] whitespace-nowrap cursor-pointer"
              >
                {qc.label}
              </button>
            ))}
          </div>

          {/* Output area */}
          <div
            ref={scrollRef}
            onClick={() => inputRef.current?.focus()}
            className="soft-scroll h-[410px] overflow-y-auto px-4 py-3.5 font-mono text-xs leading-relaxed cursor-text"
          >
            {entries.length === 0 ? (
              <div className="text-[#94A3B8]">
                Terminal cleared. Type <span className="text-[#68B09A]">help</span> for commands, or run{' '}
                <span className="text-[#E6EDF3]">kubectl edit {editTargetLabel}</span> to open the manifest right inside this terminal.
              </div>
            ) : (
              <div className="space-y-3">
                {entries.map((entry) => (
                  <div key={entry.id}>
                    {!entry.isSystem && (
                      <div className="flex items-center gap-2 text-[#7CC4AE]">
                        <span aria-hidden="true">{entry.command.startsWith('ssh ') || entry.command.startsWith('kubectl ') ? '$' : '›'}</span>
                        <span>{entry.command}</span>
                      </div>
                    )}
                    <pre
                      className={`whitespace-pre-wrap break-words ${
                        entry.isSystem
                          ? 'text-[#94A3B8]'
                          : 'mt-1 text-[#DCE5EE]'
                      }`}
                    >
                      {entry.output}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Prompt input */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-[#2C363F] bg-[#192025] px-4 py-3"
          >
            <span className="font-mono text-xs font-semibold text-[#68B09A] whitespace-nowrap" aria-hidden="true">
              {shellPrompt ?? '$'}
            </span>
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                shellPrompt
                  ? 'ls /app | find / -name "*..." | which <bin> | cat /var/log/app.log | env | exit'
                  : `kubectl describe pod ... | kubectl logs ... | ssh <pod> | kubectl debug -it <pod> | kubectl edit ${editTargetLabel}`
              }
              aria-label="Enter kubectl, gcloud, or container shell command"
              className="w-full bg-transparent font-mono text-xs text-[#F1F5F9] placeholder-[#64748B] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded bg-[#2F6B5D] px-3.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-[#25574B] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Run
            </button>
          </form>
        </>
      )}
    </div>
  );
};
