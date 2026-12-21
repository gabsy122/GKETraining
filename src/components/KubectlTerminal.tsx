import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Terminal, Trash2 } from 'lucide-react';

export interface TerminalEntry {
  id: string;
  command: string;
  output: string;
  isSystem?: boolean;
}

interface KubectlTerminalProps {
  namespace: string;
  podLabel: string;
  quickCommands: Array<{ label: string; cmd: string }>;
  entries: TerminalEntry[];
  onRunCommand: (cmd: string) => void;
  onClear: () => void;
  onRestartTerminal: () => void;
}

export const KubectlTerminal: React.FC<KubectlTerminalProps> = ({
  namespace,
  podLabel,
  quickCommands,
  entries,
  onRunCommand,
  onClear,
  onRestartTerminal,
}) => {
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries]);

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

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-[#2C363F] bg-[#1E252B] text-[#E6EDF3]">
      {/* Terminal Header with Restart Terminal + Clear */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2C363F] bg-[#192025] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#CBD5E1]">
          <Terminal className="h-3.5 w-3.5 text-[#68B09A]" aria-hidden="true" />
          <span>Cluster Shell</span>
          <span aria-hidden="true" className="text-[#64748B]">·</span>
          <span className="font-mono text-[#94A3B8]">ns/{namespace}</span>
          <span aria-hidden="true" className="text-[#64748B]">·</span>
          <span className="font-mono text-[11px] text-[#94A3B8]">{podLabel}</span>
        </div>

        <div className="flex items-center gap-1.5">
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
        </div>
      </div>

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
        className="soft-scroll h-[280px] overflow-y-auto px-4 py-3 font-mono text-xs leading-relaxed cursor-text"
      >
        {entries.length === 0 ? (
          <div className="text-[#94A3B8]">
            Terminal cleared. Type <span className="text-[#68B09A]">help</span> for available{' '}
            <span className="text-[#E6EDF3]">kubectl</span> / <span className="text-[#E6EDF3]">gcloud</span> commands, or click a shortcut above.
          </div>
        ) : (
          <div className="space-y-3">
            {entries.map((entry) => (
              <div key={entry.id}>
                {!entry.isSystem && (
                  <div className="flex items-center gap-2 text-[#7CC4AE]">
                    <span aria-hidden="true">$</span>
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
        className="flex items-center gap-2 border-t border-[#2C363F] bg-[#192025] px-4 py-2.5"
      >
        <span className="font-mono text-xs font-semibold text-[#68B09A]" aria-hidden="true">
          $
        </span>
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="kubectl get pods | kubectl edit | kubectl delete pod ... | kubectl apply -f manifest.yaml"
          aria-label="Enter kubectl or gcloud command"
          className="w-full bg-transparent font-mono text-xs text-[#F1F5F9] placeholder-[#64748B] focus:outline-none"
        />
        <button
          type="submit"
          className="rounded bg-[#2F6B5D] px-3 py-1 text-[11px] font-medium text-white transition-colors hover:bg-[#25574B] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Run
        </button>
      </form>
    </div>
  );
};
