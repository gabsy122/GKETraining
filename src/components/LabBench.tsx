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
import { ClusterTopology } from './ClusterTopology';
import { KubectlTerminal, type TerminalEntry } from './KubectlTerminal';
import { YamlEditorWorkbench } from './YamlEditorWorkbench';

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
      output: `[session restarted] Connected to ${level.kubectl.gkeMode} cluster · context: ns/${level.kubectl.namespace}\nType "help" for commands, "kubectl edit" to edit manifest.yaml, or "kubectl apply -f manifest.yaml".`,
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
  const [editorFocusSignal, setEditorFocusSignal] = useState(0);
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

  const quickCommands = useMemo(() => {
    const cmds = [
      { label: 'get pods', cmd: `kubectl get pods -n ${level.kubectl.namespace}` },
      { label: 'describe pod', cmd: `kubectl describe pod ${activePodName}` },
      { label: 'logs', cmd: `kubectl logs ${activePodName}` },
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
    cmds.push({ label: 'kubectl edit', cmd: `kubectl edit pod ${activePodName}` });
    cmds.push({ label: 'apply -f manifest.yaml', cmd: 'kubectl apply -f manifest.yaml' });
    return cmds;
  }, [level, activePodName]);

  const runTerminalCommand = (cmd: string) => {
    const result = runClusterCommand(cmd, clusterState, level);
    if (result.clearTerminal) {
      setTerminalEntries([]);
      return;
    }
    if (result.focusEditor) {
      setEditorFocusSignal((n) => n + 1);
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

  const handleRestartTerminal = () => {
    setTerminalEntries(buildTerminalBootEntries(level, clusterState, true));
  };

  const handleResetCluster = () => {
    const fresh = createInitialClusterState(level, false);
    setClusterState(fresh);
    setTerminalEntries(buildTerminalBootEntries(level, fresh, true));
  };

  const handleInspectTopologyNode = (node: TopologyNode) => {
    let cmd = `kubectl describe pod ${activePodName}`;
    if (node.kind === 'Node') cmd = 'kubectl get nodes';
    else if (node.kind === 'PVC' || node.kind === 'StorageClass') cmd = 'kubectl get pvc';
    else if (node.kind === 'Service' || node.kind === 'Ingress')
      cmd = level.kubectl.serviceName
        ? `kubectl get endpoints ${level.kubectl.serviceName}`
        : 'kubectl get svc';
    else if (node.kind === 'GKE Cluster') cmd = 'kubectl get events';
    else if (node.kind === 'RBAC') cmd = 'kubectl auth can-i';
    runTerminalCommand(cmd);
  };

  const handleChangeYaml = (nextYaml: string) => {
    setClusterState((prev) => ({
      ...prev,
      yamlText: nextYaml,
      lastValidationFeedback: undefined,
    }));
  };

  const handleRevertYaml = () => {
    setClusterState((prev) => ({
      ...prev,
      yamlText: level.brokenYaml,
      lastValidationFeedback: undefined,
    }));
  };

  const handleApplyYaml = () => {
    runTerminalCommand('kubectl apply -f manifest.yaml');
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

      {/* Main Two-Zone Sandbox Layout */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Zone: Interactive Stage (7 cols ~58%) */}
        <section className="space-y-4 lg:col-span-7">
          {/* Scenario Header Card */}
          <div className="rounded-xl border border-[#DCE2DC] bg-white p-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#52606D]">
              <span>Tier {level.tier}: {level.tierName}</span>
              <span aria-hidden="true">·</span>
              <span className={level.labMode === 'build' ? 'font-semibold text-[#2F6B5D]' : ''}>
                {level.labMode === 'build' ? 'Build & Deploy Task' : level.category}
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
                {level.id}. {level.title}
              </h1>

              {(liveSolved || isSolved) && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E5E3A] shrink-0">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>{liveSolved ? 'Resolved' : 'Previously Solved'}</span>
                </span>
              )}
            </div>

            <p className="mt-2.5 text-sm leading-relaxed text-[#3E4C59]">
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
                  <pre className="soft-scroll mt-2 max-h-40 overflow-auto rounded bg-[#1E252B] p-2.5 font-mono text-[11px] text-[#DCE5EE]">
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

          {/* Interactive Cluster Shell with Restart Terminal */}
          <KubectlTerminal
            namespace={level.kubectl.namespace}
            podLabel={`${activePodName} (${activePodStatus})`}
            quickCommands={quickCommands}
            entries={terminalEntries}
            onRunCommand={runTerminalCommand}
            onClear={() => setTerminalEntries([])}
            onRestartTerminal={handleRestartTerminal}
          />
        </section>

        {/* Right Zone: Editable YAML Workbench & Pod Controls (5 cols ~42%) */}
        <aside className="space-y-4 lg:col-span-5">
          <YamlEditorWorkbench
            yamlText={clusterState.yamlText}
            initialYaml={level.brokenYaml}
            highlightHint={level.highlightLineHint}
            isSolved={liveSolved}
            focusSignal={editorFocusSignal}
            feedback={clusterState.lastValidationFeedback}
            onChangeYaml={handleChangeYaml}
            onApplyYaml={handleApplyYaml}
            onRevertYaml={handleRevertYaml}
          />

          {/* Direct Pod & Cluster Actions (No Multiple-Choice) */}
          <div className="rounded-xl border border-[#DCE2DC] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[#1F2933]">
                Pod &amp; Cluster Controls
              </h2>
              <span className="font-mono text-[11px] text-[#52606D]">
                {clusterState.pods.length > 0 ? `${activePodName} · ${activePodStatus}` : '0 pods running'}
              </span>
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-[#52606D]">
              Edit <code className="rounded bg-[#EFF3EF] px-1 py-0.5 font-mono text-[11px] text-[#1F2933]">manifest.yaml</code> above and apply it, or use the terminal to run{' '}
              <code className="rounded bg-[#EFF3EF] px-1 py-0.5 font-mono text-[11px] text-[#1F2933]">kubectl</code> /{' '}
              <code className="rounded bg-[#EFF3EF] px-1 py-0.5 font-mono text-[11px] text-[#1F2933]">gcloud</code> commands directly.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={clusterState.pods.length === 0}
                onClick={() => runTerminalCommand(`kubectl delete pod ${activePodName}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCD4] bg-[#FAFBF9] px-3 py-1.5 text-xs font-medium text-[#323F4B] transition-colors hover:border-[#B5C4B9] hover:bg-[#F0F4F0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5 text-[#9B3B3B]" aria-hidden="true" />
                <span>Delete Pod</span>
              </button>

              <button
                type="button"
                disabled={clusterState.pods.length === 0}
                onClick={() =>
                  runTerminalCommand(`kubectl delete pod ${activePodName} --grace-period=0 --force`)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCD4] bg-[#FAFBF9] px-3 py-1.5 text-xs font-medium text-[#323F4B] transition-colors hover:border-[#B5C4B9] hover:bg-[#F0F4F0] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>Force Delete (--force)</span>
              </button>

              {liveSolved && level.id < totalLevels && (
                <button
                  type="button"
                  onClick={() => onSelectLevel(level.id + 1)}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[#2F6B5D] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#25574B] cursor-pointer"
                >
                  <span>Next Level ({level.id + 1})</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Post-solve Simple Summary: What, Why, and Why It Works */}
          {liveSolved && (
            <div
              ref={solvedCardRef}
              className="rounded-xl border border-[#B8D8C2] bg-[#F2F8F4] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#1E5E3A]">
                <span className="inline-flex items-center gap-2">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Level Summary — Simple Breakdown</span>
                </span>
                {clusterState.solvedVia && (
                  <span className="font-mono text-[11px] font-normal text-[#2D523D]">
                    {clusterState.solvedVia}
                  </span>
                )}
              </div>

              <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#224130]">
                <p>
                  <strong className="block text-[11px] font-semibold uppercase tracking-wide text-[#1E5E3A]">
                    {level.labMode === 'build' ? 'What you built' : 'What the issue was'}
                  </strong>
                  <span>{level.simpleExplanation.whatIsTheIssue}</span>
                </p>

                <p className="border-t border-[#D6E8DC] pt-2">
                  <strong className="block text-[11px] font-semibold uppercase tracking-wide text-[#1E5E3A]">
                    {level.labMode === 'build' ? 'Why this matters' : 'Why that is the issue'}
                  </strong>
                  <span>{level.simpleExplanation.whyItHappens}</span>
                </p>

                <p className="border-t border-[#D6E8DC] pt-2">
                  <strong className="block text-[11px] font-semibold uppercase tracking-wide text-[#1E5E3A]">
                    {level.labMode === 'build' ? 'Why your setup works' : 'Why the fix works'}
                  </strong>
                  <span>{level.simpleExplanation.whyItWorks}</span>
                </p>
              </div>

              <p className="mt-3 border-t border-[#D2E6D8] pt-2 text-[11px] leading-relaxed text-[#2D523D]">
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
                <pre className="soft-scroll mt-2 max-h-48 overflow-auto rounded-lg bg-[#1E252B] p-3 font-mono text-[11px] text-[#DCE5EE]">
                  {level.fixedYaml}
                </pre>
              )}
            </div>
          )}
        </aside>
      </div>
    </main>
  );
};
