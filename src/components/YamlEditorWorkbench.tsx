import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileCode2, Play, RotateCcw } from 'lucide-react';

interface YamlEditorWorkbenchProps {
  yamlText: string;
  initialYaml: string;
  highlightHint: string;
  isSolved: boolean;
  focusSignal: number;
  feedback?: {
    ok: boolean;
    message: string;
  };
  onChangeYaml: (next: string) => void;
  onApplyYaml: () => void;
  onRevertYaml: () => void;
}

export const YamlEditorWorkbench: React.FC<YamlEditorWorkbenchProps> = ({
  yamlText,
  initialYaml,
  highlightHint,
  isSolved,
  focusSignal,
  feedback,
  onChangeYaml,
  onApplyYaml,
  onRevertYaml,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const [pulseFocus, setPulseFocus] = useState(false);

  const isDirty = yamlText.trim() !== initialYaml.trim();
  const lines = yamlText.split('\n');
  const lineCount = Math.max(lines.length, 14);

  useEffect(() => {
    if (focusSignal > 0 && textareaRef.current) {
      textareaRef.current.focus();
      setPulseFocus(true);
      const timer = setTimeout(() => setPulseFocus(false), 900);
      return () => clearTimeout(timer);
    }
  }, [focusSignal]);

  const syncScroll = () => {
    if (textareaRef.current && gutterRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = yamlText.slice(0, start) + '  ' + yamlText.slice(end);
      onChangeYaml(next);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 2;
          textareaRef.current.selectionEnd = start + 2;
        }
      });
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      onApplyYaml();
    }
  };

  return (
    <div
      className={`overflow-hidden rounded-xl border bg-[#1E252B] text-[#E6EDF3] transition-shadow duration-200 ${
        pulseFocus
          ? 'border-[#68B09A] ring-2 ring-[#68B09A]/35'
          : 'border-[#2C363F]'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2C363F] bg-[#192025] px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-medium text-[#CBD5E1]">
          <FileCode2 className="h-3.5 w-3.5 text-[#68B09A]" aria-hidden="true" />
          <span className="font-mono text-[#E6EDF3]">manifest.yaml</span>
          {isDirty && (
            <>
              <span aria-hidden="true" className="text-[#64748B]">·</span>
              <span className="text-[11px] font-medium text-[#E9B96E]">Modified</span>
            </>
          )}
          <span aria-hidden="true" className="text-[#64748B]">·</span>
          <span className="text-[11px] text-[#94A3B8] tabular-nums">{lines.length} lines</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!isDirty}
            onClick={onRevertYaml}
            title="Revert manifest.yaml back to original broken YAML"
            className="inline-flex items-center gap-1 rounded border border-[#36424D] bg-[#242D35] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:bg-[#2F3B45] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Revert</span>
          </button>

          <button
            type="button"
            onClick={onApplyYaml}
            title="Apply manifest.yaml (Ctrl/Cmd + Enter)"
            className="inline-flex items-center gap-1.5 rounded bg-[#2F6B5D] px-3 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#25574B] cursor-pointer"
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            <span>Apply YAML</span>
          </button>
        </div>
      </div>

      {/* Editable YAML Code Area */}
      <div className="relative flex h-[320px] bg-[#1E252B] font-mono text-xs leading-6">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-10 shrink-0 select-none overflow-hidden border-r border-[#2A333C] bg-[#1A2026] py-3 pr-2.5 text-right text-[#64748B] tabular-nums"
        >
          {Array.from({ length: lineCount }, (_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>

        <textarea
          ref={textareaRef}
          value={yamlText}
          onChange={(e) => onChangeYaml(e.target.value)}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
          aria-label="Edit Kubernetes manifest.yaml"
          className="soft-scroll h-full w-full resize-none overflow-auto bg-transparent px-3.5 py-3 font-mono text-xs leading-6 text-[#E2E8F0] focus:outline-none"
        />
      </div>

      {/* Live Validation Feedback */}
      {feedback && (
        <div
          className={`flex items-start gap-2 border-t px-4 py-2.5 text-xs ${
            feedback.ok
              ? 'border-[#2B5942] bg-[#183126] text-[#9BE0B8]'
              : 'border-[#5C2D2D] bg-[#2C1D1F] text-[#F2B8B8]'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="leading-relaxed">{feedback.message}</span>
        </div>
      )}

      {/* Focus Area Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2C363F] bg-[#192025] px-4 py-2 text-[11px] text-[#94A3B8]">
        <span>
          Inspect: <span className="font-mono text-[#E2E8F0]">{highlightHint}</span>
        </span>
        <span className="text-[#64748B]">
          {isSolved ? 'Cluster healthy' : 'Ctrl+Enter to apply'}
        </span>
      </div>
    </div>
  );
};
