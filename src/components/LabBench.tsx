import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { FIRST_BUILD_LEVEL_ID } from '../data/allLevels';
import type { LevelScenario, TopologyNode } from '../types/gke';
import {
  createInitialClusterState,
  runClusterCommand,
  type ClusterSessionState,
} from '../utils/clusterSimulator';
import {
  getDisplayTitle,
  getPrimaryResource,
  isMultipleChoiceLevel,
} from '../utils/levelPresentation';
import { ClusterTopology } from './ClusterTopology';
import {
  KubectlTerminal,
  type InlineEditorMode,
  type TerminalEntry,
} from './KubectlTerminal';

interface LabBenchProps {
  level: LevelScenario;
  isSolved: boolean;
  totalLevels: number;
  solvedCount: number;
  onMarkSolved: (levelId: number) => void;
  onSelectLevel: (levelId: number) => void;
  onBrowseAll: () => void;
}

function buildTerminalBootEntries(
  level: LevelScenario,
  state: ClusterSessionState,
  restarted = false
): TerminalEntry[] {
  const bootCmd = `kubectl get pods -n ${level.kubectl.namespace}`;
  const res = runClusterCommand(bootCmd, state, level);

  if (!restarted) {
    return [
      {
        id: `init-${level.id}-${Date.now()}`,
        command: bootCmd,
        output: res.output,
      },
    ];
  }

  return [
    {
      id: `restart-banner-${Date.now()}`,
      command: '',
      isSystem: true,
      output: `[session restarted] Connected to ${level.kubectl.gkeMode} cluster · context: ns/${level.kubectl.namespace}\nType "help" for commands, or run "kubectl edit <resource>" to edit YAML right inside this terminal.`,
    },
    {
      id: `restart-pods-${Date.now()}`,
      command: bootCmd,
      output: res.output,
    },
  ];
}

export const LabBench: React.FC<LabBenchProps> = ({
  level,
  isSolved,
  totalLevels,
  solvedCount,
  onMarkSolved,
  onSelectLevel,
  onBrowseAll,
}) => {
  const [showHint, setShowHint] = useState(false);
  const [showRefInHint, setShowRefInHint] = useState(false);
  const [showRefInSolved, setShowRefInSolved] = useState(false);
  const [jumpInput, setJumpInput] = useState(String(level.id));
  const [editorMode, setEditorMode] = useState<InlineEditorMode | null>(null);
  const [editorTargetLabel, setEditorTargetLabel] = useState('');
  const [selectedCauseId, setSelectedCauseId] = useState<string | null>(null);
  const [selectedFixId, setSelectedFixId] = useState<string | null>(null);
  const solvedCardRef = useRef<HTMLDivElement | null>(null);
  const justSolvedRef = useRef(false);

  const [clusterState, setClusterState] = useState<ClusterSessionState>(() =>
    createInitialClusterState(level, isSolved)
  );
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>(() => {
    const initial = createInitialClusterState(level, isSolved);
    return buildTerminalBootEntries(level, initial, false);
  });

  // Re-initialize sandbox cleanly only when navigating to a different level
  useEffect(() => {
    const initial = createInitialClusterState(level, isSolved);
    setClusterState(initial);
    setTerminalEntries(buildTerminalBootEntries(level, initial, false));
    setShowHint(false);
    setShowRefInHint(false);
    setShowRefInSolved(false);
    setEditorMode(null);
    setEditorTargetLabel('');
    setSelectedCauseId(null);
    setSelectedFixId(null);
    setJumpInput(String(level.id));
    justSolvedRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level.id]);

  useEffect(() => {
    if (clusterState.isSolved && justSolvedRef.current) {
      justSolvedRef.current = false;
      requestAnimationFrame(() => {
        solvedCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  }, [clusterState.isSolved]);

  const activePod = clusterState.pods[0];
  const activePodName = activePod?.name ?? level.kubectl.podName;
  const activePodStatus = activePod?.status ?? 'Deleted';
  const primaryResource = useMemo(
    () => getPrimaryResource(clusterState.yamlText, activePodName),
    [clusterState.yamlText, activePodName]
  );

  const editCommandLabel = `kubectl edit ${primaryResource.shortKind} ${primaryResource.name}`;
  const editShortLabel = `edit ${primaryResource.shortKind}`;

  const quickCommands = useMemo(() => {
    if (clusterState.containerShell) {
      return [
        { label: 'ls /app', cmd: 'ls -la /app' },
        { label: 'find / -name "*.sh"', cmd: 'find / -name "*.sh"' },
        { label: 'ls /usr/local/bin', cmd: 'ls -la /usr/local/bin' },
        { label: 'cat /var/log/app.log', cmd: 'cat /var/log/app.log' },
        { label: 'env', cmd: 'env' },
        { label: 'ps', cmd: 'ps' },
        { label: 'exit', cmd: 'exit' },
      ];
    }
    const cmds = [
      { label: 'get pods', cmd: `kubectl get pods -n ${level.kubectl.namespace}` },
      { label: 'describe pod', cmd: `kubectl describe pod ${activePodName}` },
      { label: 'logs', cmd: `kubectl logs ${activePodName}` },
      { label: 'ssh pod', cmd: `ssh ${activePodName}` },
      { label: 'get events', cmd: 'kubectl get events' },
      { label: 'get nodes', cmd: 'kubectl get nodes' },
    ];
    if (level.kubectl.pvcName) {
      cmds.push({ label: 'get pvc', cmd: 'kubectl get pvc' });
    }
    if (level.kubectl.serviceName) {
      cmds.push({
        label: 'get endpoints',
        cmd: `kubectl get endpoints ${level.kubectl.serviceName}`,
      });
    }
    cmds.push({ label: `get ${primaryResource.shortKind} -o yaml`, cmd: `kubectl get ${primaryResource.label} -o yaml` });
    cmds.push({ label: editShortLabel, cmd: editCommandLabel });
    cmds.push({ label: 'apply -f manifest.yaml', cmd: 'kubectl apply -f manifest.yaml' });
    return cmds;
  }, [clusterState.containerShell, level, activePodName, primaryResource, editShortLabel, editCommandLabel]);

  const runTerminalCommand = (cmd: string) => {
    const result = runClusterCommand(cmd, clusterState, level);
    if (result.clearTerminal) {
      setTerminalEntries([]);
      return;
    }
    if (result.openEditor) {
      setEditorTargetLabel(result.editorTarget || primaryResource.label);
      setEditorMode(result.openEditor);
      return;
    }
    setClusterState(result.nextState);
    setTerminalEntries((prev) => [
      ...prev,
      { id: `${Date.now()}-${Math.random()}`, command: cmd, output: result.output },
    ]);
    if (result.justSolved || (result.nextState.isSolved && !isSolved)) {
      justSolvedRef.current = true;
      onMarkSolved(level.id);
    }
  };

  const handleSaveEditor = (nextYaml: string, applyNow: boolean) => {
    const updatedState: ClusterSessionState = {
      ...clusterState,
      yamlText: nextYaml,
      lastValidationFeedback: undefined,
    };
    const lineCount = nextYaml.split('\n').length;
    const wasMode = editorMode;
    const target = editorTargetLabel || primaryResource.label;
    setEditorMode(null);
    setClusterState(updatedState);

    if (applyNow) {
      const loggedCmd =
        wasMode === 'kubectl-edit'
          ? `kubectl edit ${target}`
          : 'kubectl apply -f manifest.yaml';
      const result = runClusterCommand('kubectl apply -f manifest.yaml', updatedState, level);
      setClusterState(result.nextState);
      setTerminalEntries((prev) => [
        ...prev,
        { id: `${Date.now()}-${Math.random()}`, command: loggedCmd, output: result.output },
      ]);
      if (result.justSolved || (result.nextState.isSolved && !isSolved)) {
        justSolvedRef.current = true;
        onMarkSolved(level.id);
      }
      return;
    }

    setTerminalEntries((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        command: wasMode === 'kubectl-edit' ? `kubectl edit ${target}` : 'vi manifest.yaml',
        output: `"manifest.yaml" ${lineCount}L written.\nRun "kubectl apply -f manifest.yaml" to apply your changes to the cluster.`,
      },
    ]);
  };

  const handleCloseEditor = (discarded: boolean) => {
    const wasMode = editorMode;
    const target = editorTargetLabel || primaryResource.label;
    setEditorMode(null);
    if (!discarded) return;
    setTerminalEntries((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        command: wasMode === 'kubectl-edit' ? `kubectl edit ${target}` : 'vi manifest.yaml',
        output: wasMode === 'kubectl-edit'
          ? `Edit cancelled, no changes made.`
          : `Closed editor without saving changes.`,
      },
    ]);
  };

  const handleRestartTerminal = () => {
    setEditorMode(null);
    const detached = { ...clusterState, containerShell: null };
    setClusterState(detached);
    setTerminalEntries(buildTerminalBootEntries(level, detached, true));
  };

  const handleResetCluster = () => {
    const fresh = createInitialClusterState(level, false);
    setEditorMode(null);
    setSelectedCauseId(null);
    setSelectedFixId(null);
    setClusterState(fresh);
    setTerminalEntries(buildTerminalBootEntries(level, fresh, true));
  };

  const handleChooseFix = (fixId: string) => {
    const option = level.fixOptions.find((o) => o.id === fixId);
    if (!option) return;
    setSelectedFixId(fixId);
    if (!option.isCorrect) {
      setTerminalEntries((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          command: option.commandOrYaml,
          output: `[WARN] ${option.feedback}`,
        },
      ]);
      return;
    }
    const result = runClusterCommand('kubectl apply -f manifest.yaml', {
      ...clusterState,
      yamlText: level.fixedYaml,
      containerShell: null,
    }, level);
    setClusterState(result.nextState);
    setTerminalEntries((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        command: option.commandOrYaml,
        output: `[OK] ${option.feedback}`,
      },
    ]);
    if (result.justSolved || (result.nextState.isSolved && !isSolved)) {
      justSolvedRef.current = true;
      onMarkSolved(level.id);
    }
  };

  const handleExitShell = () => {
    runTerminalCommand('exit');
  };

  const handleInspectTopologyNode = (node: TopologyNode) => {
    setEditorMode(null);
    let cmd = `kubectl describe pod ${activePodName}`;
    if (node.kind === 'Node') cmd = 'kubectl get nodes';
    else if (node.kind === 'PVC' || node.kind === 'StorageClass') cmd = 'kubectl get pvc';
    else if (node.kind === 'Service' || node.kind === 'Ingress')
      cmd = level.kubectl.serviceName
        ? `kubectl get endpoints ${level.kubectl.serviceName}`
        : 'kubectl get svc';
    else if (node.kind === 'GKE Cluster') cmd = 'kubectl get events';
    else if (node.kind === 'RBAC') cmd = 'kubectl auth can-i';
    const nextBase = clusterState.containerShell
      ? { ...clusterState, containerShell: null }
      : clusterState;
    const result = runClusterCommand(cmd, nextBase, level);
    setClusterState(result.nextState);
    setTerminalEntries((prev) => [
      ...prev,
      { id: `${Date.now()}-${Math.random()}`, command: cmd, output: result.output },
    ]);
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(jumpInput, 10);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(1, Math.min(totalLevels, parsed));
      onSelectLevel(clamped);
    }
  };

  const liveSolved = clusterState.isSolved;
  const displayTitle = getDisplayTitle(level, liveSolved || isSolved);
  const multipleChoice = isMultipleChoiceLevel(level);
  const selectedCause = level.rootCauseOptions.find((o) => o.id === selectedCauseId);
  const selectedFix = level.fixOptions.find((o) => o.id === selectedFixId);

  const activeTopology = useMemo<TopologyNode[]>(() => {
    const base = liveSolved ? level.topologyFixed : level.topologyBroken;
    return base.map((node) => {
      if (node.kind === 'Pod') {
        if (clusterState.pods.length === 0) {
          return {
            ...node,
            name: level.kubectl.podName,
            statusText: liveSolved ? 'Deleted Cleanly' : '0 Pods',
            health: liveSolved ? 'healthy' : 'pending',
          };
        }
        return {
          ...node,
          name: activePodName,
          statusText: liveSolved ? 'Running (1/1)' : activePodStatus,
        };
      }
      return node;
    });
  }, [liveSolved, level.topologyFixed, level.topologyBroken, level.kubectl.podName, clusterState.pods.length, activePodName, activePodStatus]);

  return (
    <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6">
      {/* Compact Sub-bar: Level Navigator & Session Controls */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-[#DFE5DF] pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center rounded-lg border border-[#D4DCD4] bg-white">
            <button
              type="button"
              disabled={level.id <= 1}
              onClick={() => onSelectLevel(level.id - 1)}
              aria-label="Previous level"
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#323F4B] transition-colors hover:bg-[#F4F6F4] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Prev</span>
            </button>
            <span className="border-x border-[#E2E7E1] px-3 py-2 font-mono text-xs font-semibold text-[#1F2933] tabular-nums">
              Level {level.id} / {totalLevels}
            </span>
            <button
              type="button"
              disabled={level.id >= totalLevels}
              onClick={() => onSelectLevel(level.id + 1)}
              aria-label="Next level"
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#323F4B] transition-colors hover:bg-[#F4F6F4] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <span>Next</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleJumpSubmit} className="flex items-center gap-1.5">
            <label htmlFor="jump-level-input" className="text-xs text-[#52606D]">
              Go to:
            </label>
            <input
              id="jump-level-input"
              type="number"
              min={1}
              max={totalLevels}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              className="w-16 rounded-lg border border-[#D4DCD4] bg-white px-2.5 py-1.5 font-mono text-xs text-[#1F2933] tabular-nums focus:border-[#2F6B5D] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg border border-[#D4DCD4] bg-white px-3 py-1.5 text-xs font-medium text-[#323F4B] transition-colors hover:bg-[#EDF1ED] cursor-pointer"
            >
              Open
            </button>
          </form>

          <button
            type="button"
            onClick={onBrowseAll}
            className="text-xs font-medium text-[#2F6B5D] underline-offset-4 hover:underline cursor-pointer"
          >
            Browse all {totalLevels} levels
          </button>
          {level.labMode !== 'build' && totalLevels >= FIRST_BUILD_LEVEL_ID && (
            <button
              type="button"
              onClick={() => onSelectLevel(FIRST_BUILD_LEVEL_ID)}
              className="text-xs font-medium text-[#52606D] underline-offset-4 hover:text-[#2F6B5D] hover:underline cursor-pointer"
            >
              Try Build &amp; Deploy Labs (L{FIRST_BUILD_LEVEL_ID}+)
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[#52606D] tabular-nums">
          <span>
            Solved: <strong className="font-semibold text-[#1F2933]">{solvedCount}</strong> / {totalLevels}
          </span>
          <span aria-hidden="true">·</span>

          <button
            type="button"
            onClick={handleResetCluster}
            title="Reset cluster state, pods, manifest.yaml, and restart terminal for this level"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCD4] bg-white px-3 py-1.5 text-xs font-medium text-[#323F4B] transition-colors hover:bg-[#EDF1ED] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#52606D]" aria-hidden="true" />
            <span>Reset Cluster</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHint((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCD4] bg-white px-3 py-1.5 text-xs font-medium text-[#323F4B] transition-colors hover:bg-[#EDF1ED] cursor-pointer"
          >
            <HelpCircle className="h-3.5 w-3.5 text-[#2F6B5D]" aria-hidden="true" />
            <span>{showHint ? 'Hide Hint' : 'Show Hint'}</span>
          </button>
        </div>
      </div>

      {/* Unified Single-Stage Workbench */}
      <div className="space-y-4">
        {/* Scenario Header Card (spoiler-free until solved for troubleshoot labs) */}
        <div className="rounded-xl border border-[#DCE2DC] bg-white p-5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#52606D]">
            <span>Tier {level.tier}: {level.tierName}</span>
            <span aria-hidden="true">·</span>
            <span className={level.labMode === 'build' || multipleChoice ? 'font-semibold text-[#2F6B5D]' : ''}>
              {level.labMode === 'build'
                ? 'Build & Deploy Task'
                : multipleChoice
                  ? 'Multiple Choice'
                  : level.category}
            </span>
            <span aria-hidden="true">·</span>
            <span>Difficulty: {level.difficulty}</span>
            <span aria-hidden="true">·</span>
            <span>{level.kubectl.gkeMode}</span>
          </div>

          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <h1
              className="font-display text-xl font-semibold tracking-tight text-[#1F2933] sm:text-2xl"
              style={{ textWrap: 'balance' }}
            >
              {level.id}. {displayTitle}
            </h1>

            {(liveSolved || isSolved) && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E5E3A] shrink-0">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>{liveSolved ? 'Resolved' : 'Previously Solved'}</span>
              </span>
            )}
          </div>

          <p className="mt-2 text-sm leading-relaxed text-[#3E4C59]">
            {level.symptom}
          </p>

          {showHint && (
            <div className="mt-3 rounded-lg border border-[#D5E3DC] bg-[#F1F7F4] px-3.5 py-3 text-xs text-[#244F44]">
              <div>
                <span className="font-semibold">Hint:</span> {level.hint}{' '}
                <span className="font-mono text-[#1E3A33]">
                  (Inspect: {level.recommendedCmd})
                </span>
              </div>
              {level.cliFixHint && (
                <div className="mt-1.5 font-mono text-[11px] text-[#1E3A33]">
                  CLI clue: {level.cliFixHint}
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowRefInHint((v) => !v)}
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2F6B5D] underline-offset-2 hover:underline cursor-pointer"
              >
                {showRefInHint ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                <span>{showRefInHint ? 'Hide Reference Solution' : 'Reveal Reference Solution'}</span>
              </button>
              {showRefInHint && (
                <pre className="soft-scroll mt-2 max-h-48 overflow-auto rounded bg-[#1E252B] p-2.5 font-mono text-[11px] text-[#DCE5EE]">
                  {level.fixedYaml}
                </pre>
              )}
            </div>
          )}
        </div>

        {/* Interactive Cluster Topology */}
        <ClusterTopology
          nodes={activeTopology}
          isSolved={liveSolved}
          onInspectNode={handleInspectTopologyNode}
        />

        {/* Single Unified Cloud Shell (Terminal + Container Shell + Inline YAML Editor) */}
        <KubectlTerminal
          namespace={level.kubectl.namespace}
          podLabel={`${activePodName} (${activePodStatus})`}
          editTargetLabel={primaryResource.label}
          quickCommands={quickCommands}
          entries={terminalEntries}
          yamlText={clusterState.yamlText}
          initialYaml={level.brokenYaml}
          editorMode={editorMode}
          editorTargetLabel={editorTargetLabel}
          shellPrompt={clusterState.containerShell?.prompt ?? null}
          onRunCommand={(cmd) => runTerminalCommand(cmd)}
          onClear={() => setTerminalEntries([])}
          onRestartTerminal={handleRestartTerminal}
          onExitShell={handleExitShell}
          onSaveEditor={handleSaveEditor}
          onCloseEditor={handleCloseEditor}
        />

        {/* Multiple-Choice Diagnosis & Fix (for labs where hidden image paths would be unfair to guess) */}
        {multipleChoice && (
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-[#DCE2DC] bg-white p-5">
              <div className="mb-3">
                <h2 className="font-display text-sm font-semibold text-[#1F2933]">
                  1. What is causing the issue?
                </h2>
                <p className="mt-0.5 text-xs text-[#52606D]">
                  Inspect <code className="rounded bg-[#EFF3EF] px-1 py-0.5 font-mono text-[11px] text-[#1F2933]">kubectl logs</code> above, then choose the best answer.
                </p>
              </div>
              <div className="space-y-2">
                {level.rootCauseOptions.map((opt) => {
                  const chosen = selectedCauseId === opt.id;
                  const stateCls = chosen
                    ? opt.isCorrect
                      ? 'border-[#2F6B5D] bg-[#EEF6F2] text-[#184334]'
                      : 'border-[#C57B7B] bg-[#FDF3F3] text-[#7D2424]'
                    : 'border-[#DCE2DC] bg-[#FAFBF9] text-[#24323F] hover:border-[#A8B8AC] hover:bg-[#F3F6F3]';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedCauseId(opt.id)}
                      className={`w-full rounded-lg border px-3.5 py-2.5 text-left text-xs leading-relaxed transition-colors cursor-pointer ${stateCls}`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {selectedCause && (
                <p
                  className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
                    selectedCause.isCorrect
                      ? 'border-[#B8D8C2] bg-[#F2F8F4] text-[#1E5E3A]'
                      : 'border-[#E6C2C2] bg-[#FDF4F4] text-[#8B2C2C]'
                  }`}
                >
                  {selectedCause.feedback}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[#DCE2DC] bg-white p-5">
              <div className="mb-3">
                <h2 className="font-display text-sm font-semibold text-[#1F2933]">
                  2. Choose the fix to apply
                </h2>
                <p className="mt-0.5 text-xs text-[#52606D]">
                  Picking the right option applies the fix and updates the cluster.
                </p>
              </div>
              <div className="space-y-2">
                {level.fixOptions.map((opt) => {
                  const chosen = selectedFixId === opt.id;
                  const stateCls = chosen
                    ? opt.isCorrect
                      ? 'border-[#2F6B5D] bg-[#EEF6F2] text-[#184334]'
                      : 'border-[#C57B7B] bg-[#FDF3F3] text-[#7D2424]'
                    : 'border-[#DCE2DC] bg-[#FAFBF9] text-[#24323F] hover:border-[#A8B8AC] hover:bg-[#F3F6F3]';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleChooseFix(opt.id)}
                      className={`w-full rounded-lg border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${stateCls}`}
                    >
                      <div className="text-xs font-medium">{opt.title}</div>
                      <code className="mt-1 block font-mono text-[11px] opacity-80">
                        {opt.commandOrYaml}
                      </code>
                    </button>
                  );
                })}
              </div>
              {selectedFix && (
                <p
                  className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
                    selectedFix.isCorrect
                      ? 'border-[#B8D8C2] bg-[#F2F8F4] text-[#1E5E3A]'
                      : 'border-[#E6C2C2] bg-[#FDF4F4] text-[#8B2C2C]'
                  }`}
                >
                  {selectedFix.feedback}
                </p>
              )}
            </div>
          </section>
        )}

        {/* Compact Pod & Cluster Actions Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE2DC] bg-white px-4 py-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#52606D]">
            <span className="font-mono text-[11px] text-[#323F4B]">
              {clusterState.pods.length > 0 ? `${activePodName} · ${activePodStatus}` : '0 pods running'}
            </span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="text-[11px]">
              Edit right inside the shell with <code className="rounded bg-[#EFF3EF] px-1 py-0.5 font-mono text-[#1F2933]">{editCommandLabel}</code> or <code className="rounded bg-[#EFF3EF] px-1 py-0.5 font-mono text-[#1F2933]">vi manifest.yaml</code>.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={clusterState.pods.length === 0}
              onClick={() => {
                setEditorMode(null);
                runTerminalCommand(`kubectl delete pod ${activePodName}`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCD4] bg-[#FAFBF9] px-3 py-1.5 text-xs font-medium text-[#323F4B] transition-colors hover:border-[#B5C4B9] hover:bg-[#F0F4F0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5 text-[#9B3B3B]" aria-hidden="true" />
              <span>Delete Pod</span>
            </button>

            <button
              type="button"
              disabled={clusterState.pods.length === 0}
              onClick={() => {
                setEditorMode(null);
                runTerminalCommand(`kubectl delete pod ${activePodName} --grace-period=0 --force`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCD4] bg-[#FAFBF9] px-3 py-1.5 text-xs font-medium text-[#323F4B] transition-colors hover:border-[#B5C4B9] hover:bg-[#F0F4F0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <span>Force Delete (--force)</span>
            </button>

            {liveSolved && level.id < totalLevels && (
              <button
                type="button"
                onClick={() => onSelectLevel(level.id + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F6B5D] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#25574B] cursor-pointer"
              >
                <span>Next Level ({level.id + 1})</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Post-solve Simple Summary: Reveals actual issue name + 3-sentence breakdown */}
        {liveSolved && (
          <div
            ref={solvedCardRef}
            className="rounded-xl border border-[#B8D8C2] bg-[#F2F8F4] p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#1E5E3A]">
              <span className="inline-flex items-center gap-2">
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                <span>
                  {level.labMode === 'build'
                    ? 'Level Summary — Simple Breakdown'
                    : `Root Cause Revealed: ${level.title}`}
                </span>
              </span>
              {clusterState.solvedVia && (
                <span className="font-mono text-[11px] font-normal text-[#2D523D]">
                  {clusterState.solvedVia}
                </span>
              )}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 text-xs leading-relaxed text-[#224130] md:grid-cols-3">
              <div className="rounded-lg border border-[#D6E8DC] bg-white/70 p-3">
                <strong className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[#1E5E3A]">
                  {level.labMode === 'build' ? 'What you built' : 'What the issue was'}
                </strong>
                <span>{level.simpleExplanation.whatIsTheIssue}</span>
              </div>

              <div className="rounded-lg border border-[#D6E8DC] bg-white/70 p-3">
                <strong className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[#1E5E3A]">
                  {level.labMode === 'build' ? 'Why this matters' : 'Why that is the issue'}
                </strong>
                <span>{level.simpleExplanation.whyItHappens}</span>
              </div>

              <div className="rounded-lg border border-[#D6E8DC] bg-white/70 p-3">
                <strong className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[#1E5E3A]">
                  {level.labMode === 'build' ? 'Why your setup works' : 'Why the fix works'}
                </strong>
                <span>{level.simpleExplanation.whyItWorks}</span>
              </div>
            </div>

            <p className="mt-3 border-t border-[#D2E6D8] pt-2.5 text-[11px] leading-relaxed text-[#2D523D]">
              <strong className="font-semibold">Quick GKE tip:</strong> {level.gkeFieldNote}
            </p>

            <button
              type="button"
              onClick={() => setShowRefInSolved((v) => !v)}
              className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E5E3A] underline-offset-2 hover:underline cursor-pointer"
            >
              {showRefInSolved ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              <span>{showRefInSolved ? 'Hide Reference Fixed YAML' : 'Compare Reference Fixed YAML'}</span>
            </button>

            {showRefInSolved && (
              <pre className="soft-scroll mt-2 max-h-56 overflow-auto rounded-lg bg-[#1E252B] p-3 font-mono text-[11px] text-[#DCE5EE]">
                {level.fixedYaml}
              </pre>
            )}
          </div>
        )}
      </div>
    </main>
  );
};
