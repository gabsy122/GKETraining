import * as yaml from 'js-yaml';
import type { LevelScenario } from '../types/gke';
import {
  createContainerShellSession,
  extractPrimaryContainer,
  runContainerCommand,
  type ContainerShellSession,
} from './containerShell';

export interface SimulatedPod {
  name: string;
  namespace: string;
  ready: string;
  status: string;
  restarts: number;
  age: string;
  node: string;
  managedByController: boolean;
}

export interface ClusterSessionState {
  levelId: number;
  yamlText: string;
  appliedYamlText: string;
  pods: SimulatedPod[];
  pvcStatus?: string;
  endpointsText?: string;
  nodeStatus: string;
  isSolved: boolean;
  solvedVia?: string;
  lastValidationFeedback?: {
    ok: boolean;
    message: string;
  };
  containerShell?: ContainerShellSession | null;
  revision: number;
}

export interface YamlValidationResult {
  validSyntax: boolean;
  unchanged?: boolean;
  solved: boolean;
  message: string;
  parsedDocs?: Record<string, unknown>[];
}

export interface CommandExecutionResult {
  output: string;
  nextState: ClusterSessionState;
  focusEditor?: boolean;
  openEditor?: 'kubectl-edit' | 'file-edit';
  editorTarget?: string;
  clearTerminal?: boolean;
  justSolved?: boolean;
}

// Bare pods or orphaned pods that are not automatically recreated by a Deployment/StatefulSet
const BARE_POD_LEVELS = new Set([48, 67, 191]);

// Levels where deleting the pod directly solves the scenario (e.g. releasing PVC or triggering resize2fs)
const DELETE_POD_SOLVES_LEVELS = new Set([78, 85, 191]);

// Levels requiring --force --grace-period=0 to clear stuck pod on dead node
const FORCE_DELETE_POD_LEVELS = new Set([67, 183]);

function randomPodSuffix(seed: number): string {
  const chars = 'bcdfghjklmnpqrstvwxz2456789';
  let out = '';
  let s = (Date.now() + seed * 7919) >>> 0;
  for (let i = 0; i < 5; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    out += chars[s % chars.length];
  }
  return out;
}

function nextPodName(currentName: string, seed: number): string {
  // StatefulSet style pod-0 -> keep same name
  if (/-\d+$/.test(currentName)) {
    return currentName;
  }
  // Deployment RS suffix pod-7d9f8c-xk2p9 -> replace last 5 chars
  if (/-[a-z0-9]{5}$/.test(currentName)) {
    return currentName.replace(/-[a-z0-9]{5}$/, `-${randomPodSuffix(seed)}`);
  }
  return `${currentName}-${randomPodSuffix(seed)}`;
}

function padRight(text: string, width: number): string {
  return text.length >= width ? `${text}  ` : text + ' '.repeat(width - text.length);
}

function getSimId(level: LevelScenario): number {
  return level.simId ?? level.id;
}

function getSimulatedNodes(level: LevelScenario): string[] {
  if (getSimId(level) === 312) {
    return [
      'gke-main-pool-1-a1b2c3',
      'gke-main-pool-2-d4e5f6',
      'gke-main-pool-3-g7h8i9',
      'gke-main-pool-4-j0k1l2',
      'gke-main-pool-5-m3n4o5',
      'gke-main-pool-6-p6q7r8',
    ];
  }
  if (level.labMode === 'build') {
    return [
      'gke-main-pool-1-a1b2c3',
      'gke-main-pool-2-d4e5f6',
      'gke-main-pool-3-g7h8i9',
    ];
  }
  return [level.kubectl.nodeName, 'gke-main-pool-2-91c4d0'];
}

function getTargetReplicasFromYaml(yamlText: string): number {
  try {
    const doc = yaml.loadAll(yamlText).find(Boolean) as Record<string, unknown> | undefined;
    if (!doc) return 1;
    const kind = String(doc.kind ?? '');
    if (kind === 'DaemonSet') return 3;
    const spec = doc.spec as Record<string, unknown> | undefined;
    const replicas = spec?.replicas;
    if (typeof replicas === 'number' && replicas >= 1 && replicas <= 12) {
      return Math.floor(replicas);
    }
  } catch {
    // ignore
  }
  return 1;
}

function buildBalancedPods(level: LevelScenario, yamlText: string, healthy: boolean): SimulatedPod[] {
  const k = level.kubectl;
  const nodes = getSimulatedNodes(level);
  const count = getTargetReplicasFromYaml(yamlText);
  const sid = getSimId(level);
  if (count <= 1 && sid !== 317) {
    const isUnscheduled = k.podStatus === 'Pending' && !healthy;
    return [
      {
        name: k.podName,
        namespace: k.namespace,
        ready: healthy || k.podStatus === 'Running' ? '1/1' : '0/1',
        status: healthy ? 'Running' : k.podStatus,
        restarts: healthy ? 0 : k.restarts,
        age: healthy ? '8s' : '4m',
        node: isUnscheduled ? '<none>' : k.nodeName,
        managedByController: !BARE_POD_LEVELS.has(sid),
      },
    ];
  }

  let baseName = k.podName.replace(/-[a-z0-9]{5}$/, '').replace(/-\d+$/, '');
  if (!baseName) baseName = `app-${level.id}`;
  let isSts = false;
  try {
    const doc = yaml.loadAll(yamlText).find(Boolean) as Record<string, unknown> | undefined;
    if (doc?.kind === 'StatefulSet') {
      isSts = true;
      const meta = doc.metadata as Record<string, unknown> | undefined;
      if (typeof meta?.name === 'string') baseName = meta.name;
    } else if (doc?.metadata && typeof (doc.metadata as Record<string, unknown>).name === 'string') {
      baseName = String((doc.metadata as Record<string, unknown>).name);
    }
  } catch {
    // ignore
  }

  const pods: SimulatedPod[] = [];
  for (let i = 0; i < count; i++) {
    const assignedNode = healthy ? nodes[i % nodes.length] : nodes[0];
    pods.push({
      name: isSts ? `${baseName}-${i}` : `${baseName}-7d9f8c-p${i + 1}k9`,
      namespace: k.namespace,
      ready: '1/1',
      status: 'Running',
      restarts: 0,
      age: healthy ? '8s' : '4m',
      node: assignedNode,
      managedByController: true,
    });
  }
  return pods;
}

export function createInitialClusterState(
  level: LevelScenario,
  alreadySolved = false
): ClusterSessionState {
  const k = level.kubectl;
  const activeYaml = alreadySolved ? level.fixedYaml : level.brokenYaml;
  const pods =
    level.labMode === 'build'
      ? buildBalancedPods(level, activeYaml, alreadySolved)
      : [
          {
            name: k.podName,
            namespace: k.namespace,
            ready: alreadySolved || k.podStatus === 'Running' ? '1/1' : '0/1',
            status: alreadySolved ? 'Running' : k.podStatus,
            restarts: alreadySolved ? 0 : k.restarts,
            age: alreadySolved ? '14s' : '4m',
            node: k.podStatus === 'Pending' && !alreadySolved ? '<none>' : k.nodeName,
            managedByController: !BARE_POD_LEVELS.has(getSimId(level)),
          },
        ];

  return {
    levelId: level.id,
    yamlText: activeYaml,
    appliedYamlText: activeYaml,
    pods,
    pvcStatus: alreadySolved && k.pvcName ? 'Bound' : k.pvcStatus,
    endpointsText: alreadySolved && k.serviceName ? '10.52.1.18:8080' : k.endpointsText,
    nodeStatus: alreadySolved ? 'Ready' : (level.topologyBroken.find((n) => n.kind === 'Node')?.statusText ?? 'Ready'),
    isSolved: alreadySolved,
    solvedVia: alreadySolved ? 'Previously resolved' : undefined,
    lastValidationFeedback: undefined,
    revision: 1,
  };
}

function parseK8sQuantity(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return null;
  const s = val.trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    return parseFloat(s);
  }
  const mMatch = /^(\d+(?:\.\d+)?)(m)$/i.exec(s);
  if (mMatch && s.endsWith('m')) {
    return parseFloat(mMatch[1]) / 1000;
  }
  const binMatch = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|Pi)$/i.exec(s);
  if (binMatch) {
    const n = parseFloat(binMatch[1]);
    const unit = binMatch[2].toLowerCase();
    const mult: Record<string, number> = {
      ki: 1024,
      mi: 1024 ** 2,
      gi: 1024 ** 3,
      ti: 1024 ** 4,
      pi: 1024 ** 5,
    };
    return n * (mult[unit] ?? 1);
  }
  const decMatch = /^(\d+(?:\.\d+)?)(K|M|G|T)$/i.exec(s);
  if (decMatch) {
    const n = parseFloat(decMatch[1]);
    const unit = decMatch[2].toUpperCase();
    const mult: Record<string, number> = { K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
    return n * (mult[unit] ?? 1);
  }
  return null;
}

function deepEqualNormalized(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, idx) => deepEqualNormalized(v, b[idx]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as Record<string, unknown>).sort();
    const kb = Object.keys(b as Record<string, unknown>).sort();
    if (ka.length !== kb.length || !ka.every((k, i) => k === kb[i])) return false;
    return ka.every((k) =>
      deepEqualNormalized((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
    );
  }
  return false;
}

function getAtPath(obj: unknown, path: (string | number)[]): unknown {
  let curr = obj;
  for (const seg of path) {
    if (curr == null || typeof curr !== 'object') return undefined;
    if (Array.isArray(curr) && typeof seg === 'number') {
      curr = curr[seg];
    } else if (!Array.isArray(curr) && typeof seg === 'string') {
      curr = (curr as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return curr;
}

function setAtPath(obj: Record<string, unknown>, path: string[], value: unknown): void {
  let curr: Record<string, unknown> = obj;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    if (!curr[key] || typeof curr[key] !== 'object') {
      curr[key] = {};
    }
    curr = curr[key] as Record<string, unknown>;
  }
  const last = path[path.length - 1];
  if (value === null) {
    delete curr[last];
  } else {
    curr[last] = value;
  }
}

interface DiffRequirement {
  path: (string | number)[];
  kind: 'removed' | 'added' | 'changed';
  brokenVal: unknown;
  fixedVal: unknown;
}

function collectDiffs(
  broken: unknown,
  fixed: unknown,
  path: (string | number)[] = [],
  out: DiffRequirement[] = []
): DiffRequirement[] {
  if (deepEqualNormalized(broken, fixed)) return out;

  // Ignore apiVersion differences when checking semantic fix
  const pathStr = path.join('.');
  if (pathStr === 'apiVersion') return out;

  if (broken === undefined && fixed !== undefined) {
    out.push({ path, kind: 'added', brokenVal: undefined, fixedVal: fixed });
    return out;
  }
  if (broken !== undefined && fixed === undefined) {
    out.push({ path, kind: 'removed', brokenVal: broken, fixedVal: undefined });
    return out;
  }

  if (Array.isArray(broken) && Array.isArray(fixed)) {
    if (fixed.length === 0 && broken.length > 0) {
      out.push({ path, kind: 'removed', brokenVal: broken, fixedVal: [] });
      return out;
    }
    if (broken.length === 0 && fixed.length > 0) {
      out.push({ path, kind: 'added', brokenVal: [], fixedVal: fixed });
      return out;
    }
    if (broken.length !== fixed.length) {
      out.push({ path, kind: 'changed', brokenVal: broken, fixedVal: fixed });
      return out;
    }
    for (let i = 0; i < broken.length; i++) {
      collectDiffs(broken[i], fixed[i], [...path, i], out);
    }
    return out;
  }

  if (
    broken &&
    fixed &&
    typeof broken === 'object' &&
    typeof fixed === 'object' &&
    !Array.isArray(broken) &&
    !Array.isArray(fixed)
  ) {
    const bObj = broken as Record<string, unknown>;
    const fObj = fixed as Record<string, unknown>;
    const allKeys = new Set([...Object.keys(bObj), ...Object.keys(fObj)]);
    for (const k of allKeys) {
      collectDiffs(bObj[k], fObj[k], [...path, k], out);
    }
    return out;
  }

  out.push({ path, kind: 'changed', brokenVal: broken, fixedVal: fixed });
  return out;
}

function isEmptyOrFalsy(v: unknown): boolean {
  return (
    v === undefined ||
    v === null ||
    v === false ||
    v === '' ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0)
  );
}

function satisfiesRequirement(userDoc: unknown, req: DiffRequirement): { ok: boolean; reason?: string } {
  const userVal = getAtPath(userDoc, req.path);
  const pathLabel = req.path.join('.');

  if (req.kind === 'removed') {
    if (isEmptyOrFalsy(userVal)) return { ok: true };
    return {
      ok: false,
      reason: `Field "${pathLabel}" still has problematic value (${JSON.stringify(userVal)}).`,
    };
  }

  if (req.kind === 'added') {
    if (!isEmptyOrFalsy(userVal)) {
      if (Array.isArray(req.fixedVal) && Array.isArray(userVal)) {
        if (userVal.length >= req.fixedVal.length) return { ok: true };
        return {
          ok: false,
          reason: `Field "${pathLabel}" needs the required entry (${JSON.stringify(req.fixedVal[0])}).`,
        };
      }
      return { ok: true };
    }
    return {
      ok: false,
      reason: `Expected "${pathLabel}" to be added/configured.`,
    };
  }

  // kind === 'changed'
  if (deepEqualNormalized(userVal, req.fixedVal)) {
    return { ok: true };
  }

  // If fixedVal is empty/false/removed (like setting privileged: false or finalizers: [])
  if (isEmptyOrFalsy(req.fixedVal) && isEmptyOrFalsy(userVal)) {
    return { ok: true };
  }

  // Quantity/Numeric flexible range check (e.g. memory 256Mi vs 512Mi, initialDelaySeconds 30 vs 20)
  const bNum = parseK8sQuantity(req.brokenVal);
  const fNum = parseK8sQuantity(req.fixedVal);
  const uNum = parseK8sQuantity(userVal);
  if (bNum !== null && fNum !== null && uNum !== null) {
    if (fNum > bNum) {
      const minAcceptable = bNum + (fNum - bNum) * 0.5;
      if (uNum >= minAcceptable && uNum > bNum) {
        return { ok: true };
      }
      return {
        ok: false,
        reason: `"${pathLabel}" (${String(userVal)}) is still too low; expected >= ${String(req.fixedVal)}.`,
      };
    }
    if (fNum < bNum) {
      const maxAcceptable = fNum + (bNum - fNum) * 0.4;
      if (uNum <= maxAcceptable && uNum < bNum) {
        return { ok: true };
      }
      return {
        ok: false,
        reason: `"${pathLabel}" (${String(userVal)}) is still too high; expected <= ${String(req.fixedVal)}.`,
      };
    }
  }

  // Array changed -> check if fixed items are reflected or if broken item was removed
  if (Array.isArray(req.fixedVal) && Array.isArray(req.brokenVal)) {
    if (!Array.isArray(userVal)) {
      return { ok: false, reason: `Expected "${pathLabel}" to be a YAML list.` };
    }
    if (req.fixedVal.length > req.brokenVal.length && userVal.length >= req.fixedVal.length) {
      // Verify not unchanged
      if (!deepEqualNormalized(userVal, req.brokenVal)) return { ok: true };
    }
    if (req.fixedVal.length < req.brokenVal.length && userVal.length <= req.fixedVal.length) {
      return { ok: true };
    }
    if (!deepEqualNormalized(userVal, req.brokenVal) && userVal.length === req.fixedVal.length) {
      // e.g. changing command/args or ports or rules
      const fixedJson = JSON.stringify(req.fixedVal);
      const userJson = JSON.stringify(userVal);
      if (fixedJson === userJson) return { ok: true };
    }
  }

  // String changed -> e.g. image tag/digest, CIDR, host, storageClassName, mode
  if (typeof req.fixedVal === 'string' && typeof userVal === 'string') {
    if (userVal === req.brokenVal) {
      return {
        ok: false,
        reason: `"${pathLabel}" is still set to the broken value "${req.brokenVal}".`,
      };
    }

    const lastKey = String(req.path[req.path.length - 1] ?? '');
    if (lastKey === 'image') {
      // Ensure user didn't pick :latest when fixed is pinned/sha256
      if (req.fixedVal.includes('@sha256:') && !userVal.includes('@sha256:')) {
        return {
          ok: false,
          reason: `Policy requires an immutable @sha256 digest on "${pathLabel}".`,
        };
      }
      if (!req.fixedVal.endsWith(':latest') && userVal.endsWith(':latest')) {
        return {
          ok: false,
          reason: `Avoid mutable :latest tag on "${pathLabel}"; pin an explicit tag or digest.`,
        };
      }
      return { ok: true };
    }

    if (lastKey === 'cidrBlock' || lastKey === 'cidr' || lastKey === 'clusterIpv4CidrBlock' || lastKey === 'ipCidrRange') {
      if (userVal !== req.brokenVal) return { ok: true };
    }

    // For specific enum/key/name values, check close match or valid update
    if (userVal.trim() === req.fixedVal.trim()) return { ok: true };
  }

  if (deepEqualNormalized(userVal, req.brokenVal)) {
    return {
      ok: false,
      reason: `"${pathLabel}" is still set to its broken value (${JSON.stringify(req.brokenVal)}).`,
    };
  }

  return {
    ok: false,
    reason: `"${pathLabel}" is "${JSON.stringify(userVal)}", expected "${JSON.stringify(req.fixedVal)}".`,
  };
}

export function validateYamlFix(userYamlText: string, level: LevelScenario): YamlValidationResult {
  const trimmed = userYamlText.trim();
  if (!trimmed) {
    return {
      validSyntax: false,
      solved: false,
      message: 'error: manifest.yaml is empty. Provide valid Kubernetes YAML.',
    };
  }

  let userDocsRaw: unknown[];
  try {
    userDocsRaw = yaml.loadAll(trimmed).filter((d) => d !== undefined && d !== null);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      validSyntax: false,
      solved: false,
      message: `error: error parsing manifest.yaml: ${msg}`,
    };
  }

  if (userDocsRaw.length === 0 || !userDocsRaw.every((d) => d && typeof d === 'object' && !Array.isArray(d))) {
    return {
      validSyntax: false,
      solved: false,
      message: 'error: invalid YAML resource — expected Kubernetes mapping with apiVersion, kind, and metadata.',
    };
  }

  const userDocs = userDocsRaw as Record<string, unknown>[];
  for (const doc of userDocs) {
    if (typeof doc.kind !== 'string' || !doc.kind.trim()) {
      return {
        validSyntax: false,
        solved: false,
        message: 'error: unable to recognize "manifest.yaml": missing required field "kind".',
      };
    }
  }

  const brokenDocs = yaml.loadAll(level.brokenYaml).filter(Boolean) as Record<string, unknown>[];
  const fixedDocs = yaml.loadAll(level.fixedYaml).filter(Boolean) as Record<string, unknown>[];

  if (deepEqualNormalized(userDocs, brokenDocs)) {
    return {
      validSyntax: true,
      unchanged: true,
      solved: false,
      parsedDocs: userDocs,
      message: `Resource configured (unchanged). Workload remains in ${level.kubectl.podStatus} state (${level.kubectl.describeOutput.match(/Reason:\s+(.+)/)?.[1] ?? 'error'}).`,
    };
  }

  // Exact structural match with fixedDocs always passes
  if (deepEqualNormalized(userDocs, fixedDocs)) {
    return {
      validSyntax: true,
      solved: true,
      parsedDocs: userDocs,
      message: `Manifest validated and reconciled cleanly. Workload transitioned to Running (1/1 Ready).`,
    };
  }

  // Pair primary broken & fixed docs
  const primaryFixed = fixedDocs[0];
  const matchingUserDoc =
    userDocs.find((d) => d.kind === primaryFixed.kind) ?? userDocs[0];
  const matchingBrokenDoc =
    brokenDocs.find((d) => d.kind === primaryFixed.kind) ?? brokenDocs[0];

  // If fixed changed the resource kind itself (e.g. Pod -> Deployment, Secret -> Pod+gcsfuse, NetPol -> FQDNNetPol)
  if (matchingBrokenDoc.kind !== primaryFixed.kind) {
    if (matchingUserDoc.kind === primaryFixed.kind) {
      return {
        validSyntax: true,
        solved: true,
        parsedDocs: userDocs,
        message: `Migrated resource to ${String(primaryFixed.kind)} cleanly. Cluster reconciled and healthy.`,
      };
    }
    return {
      validSyntax: true,
      solved: false,
      parsedDocs: userDocs,
      message: `Applied ${String(matchingUserDoc.kind)}, but this issue requires switching to ${String(primaryFixed.kind)} (or running the cluster CLI fix).`,
    };
  }

  const diffs = collectDiffs(matchingBrokenDoc, primaryFixed);
  if (diffs.length === 0) {
    return {
      validSyntax: true,
      solved: true,
      parsedDocs: userDocs,
      message: 'Manifest applied cleanly.',
    };
  }

  const failures: string[] = [];
  for (const req of diffs) {
    const res = satisfiesRequirement(matchingUserDoc, req);
    if (!res.ok && res.reason) {
      failures.push(res.reason);
    }
  }

  if (failures.length === 0) {
    const isBuild = level.labMode === 'build';
    return {
      validSyntax: true,
      solved: true,
      parsedDocs: userDocs,
      message: isBuild
        ? `Manifest applied cleanly. Setup verified and workloads reconciled across nodes.`
        : `Manifest applied and reconciled cleanly. ${level.kubectl.podName} transitioned to Running (1/1 Ready).`,
    };
  }

  return {
    validSyntax: true,
    solved: false,
    parsedDocs: userDocs,
    message:
      level.labMode === 'build'
        ? `Applied manifest, but a goal requirement is still missing: ${failures[0]}`
        : `Applied manifest, but the cluster issue persists: ${failures[0]}`,
  };
}

function formatPodsTable(pods: SimulatedPod[]): string {
  if (pods.length === 0) {
    return 'No resources found in namespace.';
  }
  const header = `${padRight('NAME', 42)}${padRight('READY', 8)}${padRight('STATUS', 26)}${padRight('RESTARTS', 10)}AGE`;
  const rows = pods.map(
    (p) =>
      `${padRight(p.name, 42)}${padRight(p.ready, 8)}${padRight(p.status, 26)}${padRight(String(p.restarts), 10)}${p.age}`
  );
  return [header, ...rows].join('\n');
}

function markClusterSolved(
  state: ClusterSessionState,
  level: LevelScenario,
  via: string,
  yamlOverride?: string
): ClusterSessionState {
  const nextYaml = yamlOverride ?? state.yamlText;
  const sid = getSimId(level);
  const resolvedPods =
    sid === 191
      ? []
      : level.labMode === 'build'
        ? buildBalancedPods(level, level.fixedYaml, true)
        : state.pods.map((p) => ({
            ...p,
            name: p.status === 'Terminating' ? nextPodName(p.name, state.revision + 1) : p.name,
            ready: '1/1',
            status: sid === 256 ? 'Completed' : 'Running',
            restarts: 0,
            age: '8s',
            node: level.kubectl.nodeName,
          }));

  return {
    ...state,
    yamlText: nextYaml,
    appliedYamlText: nextYaml,
    pods: resolvedPods.length > 0 || sid === 191
      ? resolvedPods
      : [
          {
            name: level.kubectl.podName,
            namespace: level.kubectl.namespace,
            ready: '1/1',
            status: 'Running',
            restarts: 0,
            age: '6s',
            node: level.kubectl.nodeName,
            managedByController: true,
          },
        ],
    pvcStatus: level.kubectl.pvcName ? 'Bound' : state.pvcStatus,
    endpointsText: level.kubectl.serviceName ? '10.52.1.18:8080' : state.endpointsText,
    nodeStatus: 'Ready',
    isSolved: true,
    solvedVia: via,
    lastValidationFeedback: {
      ok: true,
      message: `Resolved via ${via}`,
    },
    revision: state.revision + 1,
  };
}

function tryApplyJsonPatch(
  yamlText: string,
  patchJsonStr: string,
  isJsonPatch: boolean
): { ok: true; nextYaml: string } | { ok: false; err: string } {
  try {
    const docs = yaml.loadAll(yamlText).filter(Boolean) as Record<string, unknown>[];
    if (docs.length === 0) return { ok: false, err: 'No YAML document loaded.' };
    const doc = structuredClone(docs[0]);
    const parsedPatch = JSON.parse(patchJsonStr);

    if (isJsonPatch && Array.isArray(parsedPatch)) {
      for (const op of parsedPatch) {
        if (!op || typeof op.path !== 'string') continue;
        const segments = op.path.split('/').filter(Boolean);
        if (op.op === 'remove') {
          setAtPath(doc, segments, null);
        } else if (op.op === 'replace' || op.op === 'add') {
          setAtPath(doc, segments, op.value);
        }
      }
    } else if (parsedPatch && typeof parsedPatch === 'object' && !Array.isArray(parsedPatch)) {
      const merge = (target: Record<string, unknown>, src: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(src)) {
          if (v === null) {
            delete target[k];
          } else if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) {
            merge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
          } else {
            target[k] = v;
          }
        }
      };
      merge(doc, parsedPatch as Record<string, unknown>);
    }

    const dumped = [yaml.dump(doc, { lineWidth: -1, noRefs: true }).trim(), ...docs.slice(1).map((d) => yaml.dump(d, { lineWidth: -1, noRefs: true }).trim())].join('\n---\n');
    return { ok: true, nextYaml: dumped };
  } catch (e) {
    return { ok: false, err: e instanceof Error ? e.message : String(e) };
  }
}

export function runClusterCommand(
  rawInput: string,
  state: ClusterSessionState,
  level: LevelScenario
): CommandExecutionResult {
  const trimmed = rawInput.trim();
  if (!trimmed) return { output: '', nextState: state };

  const normalized = trimmed.replace(/\s+/g, ' ').toLowerCase();
  const k = level.kubectl;
  const activePod = state.pods[0];
  const activePodName = activePod?.name ?? k.podName;

  // If currently attached inside a container shell (kubectl exec / debug / run)
  if (state.containerShell) {
    if (normalized === 'clear') {
      return { output: '', nextState: state, clearTerminal: true };
    }
    const shellRes = runContainerCommand(
      trimmed,
      state.containerShell,
      level,
      state.appliedYamlText,
      state.isSolved
    );
    return {
      output: shellRes.output,
      nextState: {
        ...state,
        containerShell: shellRes.nextSession,
      },
    };
  }

  if (normalized === 'clear') {
    return { output: '', nextState: state, clearTerminal: true };
  }

  if (normalized === 'help' || normalized === 'kubectl help') {
    return {
      nextState: state,
      output: [
        `Interactive Cluster Shell (${k.gkeMode} · ns/${k.namespace}):`,
        '  Inspect & Debug:',
        `    kubectl get pods [-n ${k.namespace}] [-o wide|yaml]`,
        `    kubectl describe pod ${activePodName}`,
        `    kubectl logs ${activePodName}`,
        `    kubectl exec -it ${activePodName} -- sh`,
        `    kubectl debug -it ${activePodName} --image=busybox`,
        `    kubectl run debug-tmp --image=<image> -- sh`,
        `    kubectl get events | nodes | pvc | pv | svc | endpoints | netpol | deploy`,
        `    cat manifest.yaml`,
        '  Edit & Remediate:',
        `    kubectl edit deploy|pod|pvc|svc|... (opens inline editor in this terminal)`,
        `    vi manifest.yaml | nano manifest.yaml (opens inline editor in this terminal)`,
        `    kubectl get <kind> -o yaml     (prints live manifest YAML)`,
        `    kubectl apply -f manifest.yaml (validates & applies your YAML edits)`,
        `    kubectl delete pod ${activePodName} [--force --grace-period=0]`,
        `    kubectl patch <kind> <name> -p '<json>'`,
        `    kubectl scale deploy <name> --replicas=<n>`,
        `    kubectl set image ... <container>=<image>`,
        `    kubectl taint nodes <node> <key>-`,
        `    kubectl uncordon <node>`,
        `    kubectl rollout restart ...`,
        `    gcloud container ...           (GKE cluster/node-pool/IAM updates)`,
        '  Session:',
        '    clear',
      ].join('\n'),
    };
  }

  if (normalized === 'ls' || normalized === 'ls -la' || normalized === 'ls -l') {
    return { output: 'manifest.yaml', nextState: state };
  }

  if (normalized === 'pwd') {
    return { output: `/home/sre/gke-labs/level-${level.id}`, nextState: state };
  }

  if (normalized === 'whoami') {
    return { output: 'sre-operator@gke-cluster', nextState: state };
  }

  if (normalized === 'ssh' || normalized.startsWith('ssh ')) {
    const cInfo = extractPrimaryContainer(state.appliedYamlText, activePodName);
    const podStatus = activePod?.status ?? 'NotFound';
    if (!activePod) {
      return {
        nextState: state,
        output: `ssh: Could not resolve hostname ${activePodName}: pod not found`,
      };
    }
    if (podStatus === 'Pending' && !state.isSolved) {
      return {
        nextState: state,
        output: `ssh: connect to pod ${activePodName} failed (status: Pending — not yet scheduled to a node).\nRun "kubectl describe pod ${activePodName}" to see why scheduling failed.`,
      };
    }
    if (podStatus === 'ImagePullBackOff' || podStatus === 'ErrImagePull') {
      return {
        nextState: state,
        output: `ssh: connect to pod ${activePodName} failed (status: ${podStatus} — image hasn't pulled yet).\nRun "kubectl describe pod ${activePodName}" to inspect the image pull error.`,
      };
    }
    const mode = podStatus === 'Running' ? 'exec' : 'debug';
    const session = createContainerShellSession(level, state.appliedYamlText, activePodName, mode);
    return {
      nextState: { ...state, containerShell: session },
      output: [
        `Connected to ${activePodName} (simulated container shell).`,
        `[Real GKE tip: pods don't run sshd — normally use "${mode === 'debug' ? `kubectl debug -it ${activePodName} --image=busybox --target=${cInfo.name}` : `kubectl exec -it ${activePodName} -- sh`}".]`,
        `Try: ls /app, find / -name "*...", which <bin>, cat /var/log/app.log, env, or exit.`,
      ].join('\n'),
    };
  }

  // kubectl exec
  if (normalized.startsWith('kubectl exec')) {
    const cInfo = extractPrimaryContainer(state.appliedYamlText, activePodName);
    const podStatus = activePod?.status ?? 'NotFound';
    if (!activePod) {
      return {
        nextState: state,
        output: `Error from server (NotFound): pods "${activePodName}" not found`,
      };
    }
    if (podStatus !== 'Running' && !state.isSolved) {
      return {
        nextState: state,
        output: [
          `error: unable to upgrade connection: container not found ("${cInfo.name}")`,
          `Tip: You can't exec into a container in ${podStatus} because it isn't staying alive.`,
          `To inspect the image filesystem and find binaries/configs, run:`,
          `  kubectl debug -it ${activePodName} --image=busybox --target=${cInfo.name}`,
          `or start a temporary pod with the same image:`,
          `  kubectl run debug-tmp --image=${cInfo.image} -- sh`,
        ].join('\n'),
      };
    }
    const sepMatch = /\s--(?:\s+([\s\S]*))?$/.exec(trimmed);
    const innerCmd = sepMatch?.[1]?.trim() ?? '';
    const session = createContainerShellSession(level, state.appliedYamlText, activePodName, 'exec');
    if (!innerCmd || /^(?:\/bin\/)?(?:sh|bash)$/i.test(innerCmd)) {
      return {
        nextState: { ...state, containerShell: session },
        output: `Attached to container "${cInfo.name}" in pod/${activePodName}.\nType "ls", "find / -name ...", "which ...", "env", or "exit" to return.`,
      };
    }
    const oneShot = runContainerCommand(innerCmd, session, level, state.appliedYamlText, state.isSolved);
    return {
      nextState: state,
      output: oneShot.output,
    };
  }

  // kubectl debug (ephemeral debug container — works even when CrashLoopBackOff!)
  if (normalized.startsWith('kubectl debug')) {
    const cInfo = extractPrimaryContainer(state.appliedYamlText, activePodName);
    const podStatus = activePod?.status ?? 'NotFound';
    if (!activePod) {
      return {
        nextState: state,
        output: `Error from server (NotFound): pods "${activePodName}" not found`,
      };
    }
    if (podStatus === 'Pending' && !state.isSolved) {
      return {
        nextState: state,
        output: `error: cannot attach ephemeral container to pod/${activePodName} while status is Pending (not yet scheduled to a node).\nRun "kubectl describe pod ${activePodName}" to see why scheduling failed.`,
      };
    }
    if (podStatus === 'ImagePullBackOff' || podStatus === 'ErrImagePull') {
      return {
        nextState: state,
        output: `warning: main container image failed to pull (${podStatus}), so its rootfs isn't mounted locally.\nRun "kubectl describe pod ${activePodName}" to inspect the image pull error.`,
      };
    }
    const sepMatch = /\s--(?:\s+([\s\S]*))?$/.exec(trimmed);
    const innerCmd = sepMatch?.[1]?.trim() ?? '';
    const session = createContainerShellSession(level, state.appliedYamlText, activePodName, 'debug');
    if (!innerCmd || /^(?:\/bin\/)?(?:sh|bash)$/i.test(innerCmd)) {
      return {
        nextState: { ...state, containerShell: session },
        output: [
          `Targeting container "${cInfo.name}".`,
          `Defaulting debug container name to debugger-x9k2p.`,
          `If you don't see a command prompt, try pressing enter.`,
          `[Simulated image filesystem mounted at /] Try: ls /app, find / -name "*...", which <bin>, env, or exit.`,
        ].join('\n'),
      };
    }
    const oneShot = runContainerCommand(innerCmd, session, level, state.appliedYamlText, state.isSolved);
    return {
      nextState: state,
      output: oneShot.output,
    };
  }

  // kubectl run (temporary debug pod shell)
  if (normalized.startsWith('kubectl run ')) {
    const sepMatch = /\s--(?:\s+([\s\S]*))?$/.exec(trimmed);
    const innerCmd = sepMatch?.[1]?.trim() ?? '';
    const session = createContainerShellSession(level, state.appliedYamlText, 'debug-tmp', 'run');
    if (!innerCmd || /^(?:\/bin\/)?(?:sh|bash|sleep\s+\d+)$/i.test(innerCmd)) {
      return {
        nextState: { ...state, containerShell: session },
        output: [
          `pod/debug-tmp created (using image ${session.image}).`,
          `[Simulated image filesystem mounted at /] Try: ls /app, find / -name "*...", which <bin>, env, or exit.`,
        ].join('\n'),
      };
    }
    const oneShot = runContainerCommand(innerCmd, session, level, state.appliedYamlText, state.isSolved);
    return {
      nextState: state,
      output: oneShot.output,
    };
  }

  if (normalized === 'cat manifest.yaml' || normalized.startsWith('cat ')) {
    return { output: state.yamlText, nextState: state };
  }

  if (
    normalized.startsWith('kubectl edit') ||
    normalized === 'edit' ||
    normalized.startsWith('vi ') ||
    normalized === 'vi' ||
    normalized.startsWith('vim ') ||
    normalized === 'vim' ||
    normalized.startsWith('nano ') ||
    normalized === 'nano'
  ) {
    const isKubectlEdit = normalized.startsWith('kubectl edit');
    const tokens = trimmed.split(/\s+/);
    const target = isKubectlEdit
      ? tokens.slice(2).filter((t) => !t.startsWith('-')).join(' ') || ''
      : tokens[1] || 'manifest.yaml';
    return {
      output: isKubectlEdit
        ? `Opening ${target || 'manifest.yaml'} in inline editor...`
        : `Opening ${target} in inline editor...`,
      nextState: state,
      focusEditor: true,
      openEditor: isKubectlEdit ? 'kubectl-edit' : 'file-edit',
      editorTarget: target || undefined,
    };
  }

  // Apply / Replace manifest.yaml
  if (
    normalized.startsWith('kubectl apply') ||
    normalized.startsWith('kubectl replace')
  ) {
    const res = validateYamlFix(state.yamlText, level);
    if (!res.validSyntax) {
      const nextState: ClusterSessionState = {
        ...state,
        lastValidationFeedback: { ok: false, message: res.message },
      };
      return { output: res.message, nextState };
    }

    if (res.solved) {
      const nextState = markClusterSolved(state, level, 'kubectl apply -f manifest.yaml', state.yamlText);
      const resourceKind = String((res.parsedDocs?.[0]?.kind as string) ?? 'resource').toLowerCase();
      const resourceMeta = res.parsedDocs?.[0]?.metadata as Record<string, unknown> | undefined;
      const resourceName = String(resourceMeta?.name ?? activePodName);
      return {
        output: `${resourceKind}/${resourceName} configured\nReconciling ${k.gkeMode} workload in ns/${k.namespace}...\n[OK] ${res.message}`,
        nextState,
        justSolved: !state.isSolved,
      };
    }

    const nextState: ClusterSessionState = {
      ...state,
      appliedYamlText: state.yamlText,
      lastValidationFeedback: { ok: false, message: res.message },
      revision: state.revision + 1,
    };
    const resourceKind = String((res.parsedDocs?.[0]?.kind as string) ?? 'resource').toLowerCase();
    const resourceMeta = res.parsedDocs?.[0]?.metadata as Record<string, unknown> | undefined;
    const resourceName = String(resourceMeta?.name ?? activePodName);
    return {
      output: `${resourceKind}/${resourceName} ${res.unchanged ? 'unchanged' : 'configured'}\n[WARN] ${res.message}`,
      nextState,
    };
  }

  // kubectl delete pod / delete pods
  if (normalized.startsWith('kubectl delete pod') || normalized.startsWith('kubectl delete po ')) {
    const isForce = normalized.includes('--force') || normalized.includes('--grace-period=0');
    const tokens = trimmed.split(/\s+/);
    const targetName = tokens[3] && !tokens[3].startsWith('-') ? tokens[3] : activePodName;

    if (state.pods.length === 0) {
      return { output: `Error from server (NotFound): pods "${targetName}" not found`, nextState: state };
    }

    const matchedPod = state.pods.find((p) => p.name === targetName || p.name.startsWith(targetName)) ?? state.pods[0];

    // Level 48: finalizer blocks delete
    if (getSimId(level) === 48 && !state.isSolved) {
      const yamlCheck = validateYamlFix(state.yamlText, level);
      if (!yamlCheck.solved) {
        return {
          nextState: {
            ...state,
            pods: state.pods.map((p) => ({ ...p, status: 'Terminating' })),
          },
          output: `pod "${matchedPod.name}" deleted (graceful termination requested)\n[WAIT] pod "${matchedPod.name}" remains stuck in Terminating due to metadata.finalizers: [custom.acme.io/cleanup].\nHint: Remove finalizers via "kubectl patch pod ${matchedPod.name} -p '{\\"metadata\\":{\\"finalizers\\":null}}'" or edit manifest.yaml.`,
        };
      }
    }

    // Force-delete stuck pod on unreachable node (orig 67, 183)
    if (FORCE_DELETE_POD_LEVELS.has(getSimId(level)) && !state.isSolved) {
      if (!isForce) {
        return {
          nextState: state,
          output: `pod "${matchedPod.name}" stays Terminating because kubelet on dead/unreachable node cannot acknowledge termination.\nConfirm the VM is dead, then retry with "--grace-period=0 --force".`,
        };
      }
      const nextState = markClusterSolved(state, level, `kubectl delete pod ${matchedPod.name} --grace-period=0 --force`);
      return {
        nextState,
        justSolved: true,
        output: `warning: Immediate deletion does not wait for confirmation that the running resource has been terminated.\npod "${matchedPod.name}" force deleted\n[OK] VolumeAttachment cleared and replacement pod scheduled Running (1/1 Ready).`,
      };
    }

    // Direct deletion solves levels (orig 78: PVC holder, 85: resizefs restart, 191: standalone debug pod)
    if (DELETE_POD_SOLVES_LEVELS.has(getSimId(level)) && !state.isSolved) {
      const nextState = markClusterSolved(state, level, `kubectl delete pod ${matchedPod.name}`);
      if (getSimId(level) === 191) {
        return {
          nextState,
          justSolved: true,
          output: `pod "${matchedPod.name}" deleted\n[OK] Standalone unmanaged pod removed; node pool drain can now proceed cleanly.`,
        };
      }
      if (getSimId(level) === 85) {
        return {
          nextState,
          justSolved: true,
          output: `pod "${matchedPod.name}" deleted\nStatefulSet recreated pod "${matchedPod.name}"; kubelet executed resize2fs on ${k.pvcName ?? 'PVC'} -> Running (1/1 Ready).`,
        };
      }
      return {
        nextState,
        justSolved: true,
        output: `pod "${matchedPod.name}" deleted\n[OK] pvc-protection finalizer cleared on ${k.pvcName ?? 'PVC'} and storage cleanup completed.`,
      };
    }

    // Bare pod deleted manually
    if (!matchedPod.managedByController) {
      const nextState: ClusterSessionState = {
        ...state,
        pods: [],
        revision: state.revision + 1,
      };
      return {
        nextState,
        output: `pod "${matchedPod.name}" deleted (unmanaged standalone Pod — no controller will recreate it).`,
      };
    }

    // Controller-managed pod deleted -> recreates using appliedYamlText
    const newName = nextPodName(matchedPod.name, state.revision + 1);
    const appliedCheck = validateYamlFix(state.appliedYamlText, level);
    if (state.isSolved || appliedCheck.solved) {
      const nextState: ClusterSessionState = {
        ...state,
        isSolved: true,
        pods: [
          {
            ...matchedPod,
            name: newName,
            ready: '1/1',
            status: 'Running',
            restarts: 0,
            age: '4s',
            node: k.nodeName,
          },
        ],
        revision: state.revision + 1,
      };
      return {
        nextState,
        justSolved: !state.isSolved,
        output: `pod "${matchedPod.name}" deleted\nController spun up replacement pod "${newName}" -> Running (1/1 Ready).`,
      };
    }

    const nextState: ClusterSessionState = {
      ...state,
      pods: [
        {
          ...matchedPod,
          name: newName,
          age: '3s',
          restarts: 0,
        },
      ],
      revision: state.revision + 1,
    };
    return {
      nextState,
      output: `pod "${matchedPod.name}" deleted\nController recreated pod "${newName}", but it re-entered ${matchedPod.status} because the underlying manifest/cluster issue is still active.\nEdit manifest.yaml and run "kubectl apply -f manifest.yaml" (or patch the resource).`,
    };
  }

  // kubectl delete volumeattachment / pvc / webhook / netpol / etc.
  if (normalized.startsWith('kubectl delete ')) {
    if (normalized.includes('volumeattachment') && getSimId(level) === 67) {
      const nextState = markClusterSolved(state, level, trimmed);
      return {
        nextState,
        justSolved: !state.isSolved,
        output: `volumeattachment deleted\n[OK] Disk detached from dead node and attached to ${k.podName}.`,
      };
    }
    if (normalized.includes('webhook') && (getSimId(level) === 205 || getSimId(level) === 250)) {
      const nextState = markClusterSolved(state, level, trimmed);
      return {
        nextState,
        justSolved: !state.isSolved,
        output: `admission webhook configuration updated/deleted\n[OK] Admission deadlock cleared.`,
      };
    }
    if (normalized.includes('apiservice') && getSimId(level) === 297) {
      const nextState = markClusterSolved(state, level, trimmed);
      return {
        nextState,
        justSolved: !state.isSolved,
        output: `apiservice "v1beta1.metrics.custom.k8s.io" deleted\n[OK] Namespace finalizer cleared and garbage collection completed.`,
      };
    }
    return {
      nextState: state,
      output: `Simulated deletion acknowledged for "${trimmed}". Check "kubectl get pods" or edit manifest.yaml to update declarative state.`,
    };
  }

  // kubectl patch
  if (normalized.startsWith('kubectl patch ')) {
    const pMatch =
      /(?:-p|--patch)(?:=|\s+)'([\s\S]+?)'/.exec(trimmed) ??
      /(?:-p|--patch)(?:=|\s+)"([\s\S]+?)"/.exec(trimmed) ??
      /(?:-p|--patch)(?:=|\s+)(\{[\s\S]+\}|\[[\s\S]+\])/.exec(trimmed);
    if (!pMatch) {
      return {
        nextState: state,
        output: `error: specify a JSON patch with -p '{"spec":...}' or edit manifest.yaml directly.`,
      };
    }
    const isJsonPatch = normalized.includes('--type json') || normalized.includes('--type=json') || pMatch[1].trim().startsWith('[');
    const patched = tryApplyJsonPatch(state.yamlText, pMatch[1].trim(), isJsonPatch);
    if (!patched.ok) {
      return { nextState: state, output: `error: invalid patch JSON: ${patched.err}` };
    }
    const check = validateYamlFix(patched.nextYaml, level);
    if (check.solved) {
      const nextState = markClusterSolved(state, level, trimmed, patched.nextYaml);
      return {
        nextState,
        justSolved: !state.isSolved,
        output: `resource patched\n[OK] ${check.message}`,
      };
    }
    return {
      nextState: {
        ...state,
        yamlText: patched.nextYaml,
        appliedYamlText: patched.nextYaml,
        lastValidationFeedback: { ok: false, message: check.message },
        revision: state.revision + 1,
      },
      output: `resource patched\n[WARN] ${check.message}`,
    };
  }

  // kubectl scale
  if (normalized.startsWith('kubectl scale ')) {
    const repMatch = /--replicas=(\d+)/.exec(normalized);
    if (!repMatch) {
      return { nextState: state, output: 'error: missing --replicas=<count>' };
    }
    const replicas = parseInt(repMatch[1], 10);
    const patched = tryApplyJsonPatch(state.yamlText, JSON.stringify({ spec: { replicas } }), false);
    if (!patched.ok) return { nextState: state, output: `error: ${patched.err}` };
    const check = validateYamlFix(patched.nextYaml, level);
    if (check.solved) {
      const nextState = markClusterSolved(state, level, trimmed, patched.nextYaml);
      return { nextState, justSolved: !state.isSolved, output: `scaled to ${replicas} replicas\n[OK] ${check.message}` };
    }
    return {
      nextState: { ...state, yamlText: patched.nextYaml, appliedYamlText: patched.nextYaml, revision: state.revision + 1 },
      output: `scaled to ${replicas} replicas\n[WARN] ${check.message}`,
    };
  }

  // kubectl set image
  if (normalized.startsWith('kubectl set image')) {
    const imgMatch = /\S+=(\S+)$/.exec(trimmed);
    if (!imgMatch) {
      return { nextState: state, output: 'Usage: kubectl set image deployment/<name> <container>=<image>' };
    }
    const newImg = imgMatch[1];
    try {
      const docs = yaml.loadAll(state.yamlText).filter(Boolean) as Record<string, unknown>[];
      const doc = structuredClone(docs[0]);
      const spec = (doc.spec as Record<string, unknown>) ?? {};
      const podSpec = (spec.template as Record<string, unknown>)?.spec as Record<string, unknown> ?? spec;
      const containers = podSpec.containers as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(containers) && containers.length > 0) {
        containers[0].image = newImg;
      }
      const nextYaml = yaml.dump(doc, { lineWidth: -1, noRefs: true }).trim();
      const check = validateYamlFix(nextYaml, level);
      if (check.solved) {
        const nextState = markClusterSolved(state, level, trimmed, nextYaml);
        return { nextState, justSolved: !state.isSolved, output: `image updated to ${newImg}\n[OK] ${check.message}` };
      }
      return {
        nextState: { ...state, yamlText: nextYaml, appliedYamlText: nextYaml, revision: state.revision + 1 },
        output: `image updated to ${newImg}\n[WARN] ${check.message}`,
      };
    } catch {
      return { nextState: state, output: 'error: could not update container image in manifest.yaml.' };
    }
  }

  // kubectl rollout restart / resume
  if (normalized.startsWith('kubectl rollout ')) {
    if (normalized.includes('resume')) {
      const patched = tryApplyJsonPatch(state.yamlText, JSON.stringify({ spec: { paused: false } }), false);
      if (patched.ok) {
        const check = validateYamlFix(patched.nextYaml, level);
        if (check.solved) {
          const nextState = markClusterSolved(state, level, trimmed, patched.nextYaml);
          return { nextState, justSolved: !state.isSolved, output: `deployment resumed\n[OK] ${check.message}` };
        }
      }
    }
    if (normalized.includes('restart')) {
      const newPods = state.pods.map((p) => ({
        ...p,
        name: nextPodName(p.name, state.revision + 1),
        age: '2s',
      }));
      const appliedCheck = validateYamlFix(state.appliedYamlText, level);
      if (appliedCheck.solved || getSimId(level) === 85 || getSimId(level) === 177) {
        const nextState = markClusterSolved({ ...state, pods: newPods }, level, trimmed);
        return {
          nextState,
          justSolved: !state.isSolved,
          output: `rollout restarted\n[OK] New pods rolled out Running (1/1 Ready).`,
        };
      }
      return {
        nextState: { ...state, pods: newPods, revision: state.revision + 1 },
        output: `rollout restarted (${newPods[0]?.name}), but workload still shows ${newPods[0]?.status}. Edit manifest.yaml and apply your fix.`,
      };
    }
    return {
      nextState: state,
      output: state.isSolved ? `deployment successfully rolled out` : `Waiting for rollout to finish: 0 of 1 updated replicas are available...`,
    };
  }

  // kubectl taint / uncordon
  if (normalized.startsWith('kubectl taint ')) {
    if ([88, 122, 151, 152, 196].includes(getSimId(level))) {
      const nextState = markClusterSolved(state, level, trimmed);
      return {
        nextState,
        justSolved: !state.isSolved,
        output: `node tainted/untainted\n[OK] Scheduling constraints reconciled and pods scheduled Running.`,
      };
    }
    return { nextState: state, output: `node taint updated.` };
  }

  if (normalized.startsWith('kubectl uncordon ')) {
    if (level.kubectl.describeOutput.includes('SchedulingDisabled') || level.title.toLowerCase().includes('cordon')) {
      const nextState = markClusterSolved(state, level, trimmed);
      return { nextState, justSolved: !state.isSolved, output: `node/${k.nodeName} uncordoned\n[OK] Pod scheduled and Running.` };
    }
    return { nextState: { ...state, nodeStatus: 'Ready' }, output: `node/${k.nodeName} uncordoned` };
  }

  if (normalized.startsWith('kubectl label ')) {
    return {
      nextState: state,
      output: `label updated. Run "kubectl apply -f manifest.yaml" after updating selectors/labels in manifest.yaml if needed.`,
    };
  }

  // gcloud CLI commands
  if (normalized.startsWith('gcloud ')) {
    const cliTarget = (level.cliFixHint ?? '').toLowerCase();
    const isClusterCmd =
      normalized.includes('container clusters update') ||
      normalized.includes('container node-pools') ||
      normalized.includes('compute networks subnets') ||
      normalized.includes('compute addresses create') ||
      normalized.includes('compute firewall-rules') ||
      normalized.includes('kms keys') ||
      normalized.includes('add-iam-policy-binding') ||
      normalized.includes('dns ');
    const sid = getSimId(level);
    const gkeLevelMatches =
      (cliTarget.startsWith('gcloud') && normalized.includes(cliTarget.split(' ')[1] ?? 'container')) ||
      (isClusterCmd && (level.category === 'Scheduling & GKE' || level.category === 'Networking & Ingress' || level.category === 'Security & RBAC' || level.category === 'Cluster Operations' || (level.category === 'Deploy & Architecture' && sid >= 301 && sid <= 310) || [79, 83, 92].includes(sid)));

    if (gkeLevelMatches) {
      const nextState = markClusterSolved(state, level, trimmed, level.labMode === 'build' ? level.fixedYaml : undefined);
      return {
        nextState,
        justSolved: !state.isSolved,
        output: level.labMode === 'build'
          ? `Provisioning/updating GKE node pool...\ndone.\n[OK] Node pool configured and Ready. Run "kubectl get nodes" to inspect.`
          : `Updating GKE/GCP resource...\ndone.\n[OK] Infrastructure reconciled and ${activePodName} is now Running (1/1 Ready).`,
      };
    }
    return {
      nextState: state,
      output: `Executed "${trimmed}" against simulated GCP project.\nNote: Verify if Kubernetes manifest changes in manifest.yaml are also required.`,
    };
  }

  // Read-only kubectl commands reflecting live cluster state
  if (normalized.includes('kubectl get ') && normalized.includes('-o yaml')) {
    return { output: state.appliedYamlText, nextState: state };
  }

  if (normalized.includes('get pod') || normalized.includes('get po')) {
    if (normalized.includes('-o yaml')) {
      return { output: state.appliedYamlText, nextState: state };
    }
    if (normalized.includes('-o wide')) {
      const header = `${padRight('NAME', 42)}${padRight('READY', 8)}${padRight('STATUS', 22)}${padRight('RESTARTS', 10)}${padRight('AGE', 6)}NODE`;
      const rows = state.pods.map(
        (p) =>
          `${padRight(p.name, 42)}${padRight(p.ready, 8)}${padRight(p.status, 22)}${padRight(String(p.restarts), 10)}${padRight(p.age, 6)}${p.node}`
      );
      return { output: state.pods.length ? [header, ...rows].join('\n') : 'No resources found.', nextState: state };
    }
    return { output: formatPodsTable(state.pods), nextState: state };
  }

  if (normalized.includes('get pvc') || normalized.includes('describe pvc')) {
    if (k.pvcName) {
      const st = state.pvcStatus ?? k.pvcStatus ?? 'Pending';
      return {
        nextState: state,
        output: [
          'NAME                        STATUS   VOLUME       CAPACITY   ACCESS MODES   STORAGECLASS',
          `${padRight(k.pvcName, 28)}${padRight(st, 9)}${padRight(st === 'Bound' ? 'pvc-8841a9' : '<none>', 13)}${padRight(st === 'Bound' ? '20Gi' : '-', 11)}RWO            ${k.storageClass ?? 'standard-rwo'}`,
        ].join('\n'),
      };
    }
    return { output: `No resources found in ${k.namespace} namespace.`, nextState: state };
  }

  if (normalized.includes('get ep') || normalized.includes('get endpoints')) {
    if (k.serviceName) {
      const ep = state.isSolved ? '10.52.1.18:8080' : (state.endpointsText ?? '<none>');
      return {
        nextState: state,
        output: `NAME                     ENDPOINTS           AGE\n${k.serviceName.padEnd(25, ' ')}${ep.padEnd(20, ' ')}4m`,
      };
    }
    return { output: `No matching service endpoints in ${k.namespace}.`, nextState: state };
  }

  if (k.extraCommandOutput) {
    for (const [pattern, output] of Object.entries(k.extraCommandOutput)) {
      if (normalized.includes(pattern.toLowerCase())) {
        return { output, nextState: state };
      }
    }
  }

  if (normalized.includes('describe pod') || normalized.includes('describe po')) {
    if (state.isSolved) {
      return {
        nextState: state,
        output: `Name:             ${activePodName}\nNamespace:        ${k.namespace}\nNode:             ${k.nodeName}\nStatus:           Running\nEvents:\n  Type     Reason            Age    From               Message\n  ----     ------            ----   ----               -------\n  Normal   Started           10s    kubelet            Container reconciled and passing readiness checks.`,
      };
    }
    return { output: k.describeOutput.replace(k.podName, activePodName), nextState: state };
  }

  if (normalized.includes('logs') || normalized.includes('log ')) {
    if (state.isSolved) {
      return {
        nextState: state,
        output: `[INFO] Configuration verified.\n[INFO] Listening on configured port and serving GKE health probes (HTTP 200 OK).`,
      };
    }
    return { output: k.logsOutput, nextState: state };
  }

  if (normalized.includes('get event') || normalized.includes('get ev')) {
    if (state.isSolved) {
      return {
        nextState: state,
        output: `LAST SEEN   TYPE      REASON      OBJECT                      MESSAGE\n8s          Normal    Started     pod/${activePodName}   Workload healthy and passing readiness probes.`,
      };
    }
    return { output: k.eventsOutput, nextState: state };
  }

  if (normalized.includes('get svc') || normalized.includes('get service')) {
    if (k.getSvcTable) return { output: k.getSvcTable, nextState: state };
    return {
      nextState: state,
      output: `NAME         TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)   AGE\nkubernetes   ClusterIP   10.48.0.1    <none>        443/TCP   30d`,
    };
  }

  if (normalized.includes('get node') || normalized.includes('get no') || normalized.includes('describe node')) {
    if (level.labMode === 'build') {
      const nodes = getSimulatedNodes(level);
      const header = `${padRight('NAME', 32)}${padRight('STATUS', 10)}${padRight('ROLES', 10)}${padRight('AGE', 8)}VERSION`;
      const rows = nodes.map(
        (n) => `${padRight(n, 32)}${padRight('Ready', 10)}${padRight('<none>', 10)}${padRight('14d', 8)}v1.30.5-gke.101`
      );
      if (getSimId(level) === 301 && !state.isSolved) {
        return { nextState: state, output: 'No resources found (deploy a node pool to join worker nodes).' };
      }
      return { nextState: state, output: [header, ...rows].join('\n') };
    }
    if (state.isSolved) {
      return {
        nextState: state,
        output: `NAME                            STATUS   ROLES    AGE   VERSION\n${padRight(k.nodeName, 32)}Ready    <none>   14d   v1.30.5-gke.101\ngke-main-pool-2-91c4d0          Ready    <none>   14d   v1.30.5-gke.101`,
      };
    }
    return { output: k.getNodesTable, nextState: state };
  }

  if (normalized.includes('get deploy') || normalized.includes('get sts') || normalized.includes('get ds')) {
    const total = Math.max(1, state.pods.length);
    const readyCount = state.pods.filter((p) => p.ready === '1/1').length;
    return {
      nextState: state,
      output: `NAME                                READY   UP-TO-DATE   AVAILABLE   AGE\n${padRight(activePodName.replace(/-[a-z0-9]{5}$/, '').replace(/-p\d+k9$/, ''), 36)}${padRight(`${readyCount}/${total}`, 8)}${padRight(String(total), 13)}${padRight(String(readyCount), 12)}4m`,
    };
  }

  if (normalized.includes('top pod')) {
    return {
      nextState: state,
      output: `NAME                                      CPU(cores)   MEMORY(bytes)\n${activePodName.padEnd(42, ' ')}18m          96Mi`,
    };
  }

  if (normalized.includes('auth can-i')) {
    return { output: k.extraCommandOutput?.['auth can-i'] ?? (state.isSolved ? 'yes' : 'no'), nextState: state };
  }

  if (normalized.startsWith('kubectl get ')) {
    return { output: state.appliedYamlText, nextState: state };
  }

  if (normalized.startsWith('kubectl ')) {
    return {
      nextState: state,
      output: `Simulated cluster scope (${k.gkeMode} · ns/${k.namespace}):\nTry "kubectl get pods", "kubectl describe pod ${activePodName}", "kubectl edit", "kubectl apply -f manifest.yaml", or "kubectl delete pod ${activePodName}".`,
    };
  }

  return {
    nextState: state,
    output: `zsh: command not found: ${trimmed.split(' ')[0]}. Type "help" for available kubectl/gcloud/editor commands.`,
  };
}
