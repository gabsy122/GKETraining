import * as yaml from 'js-yaml';
import type {
  DifficultyLabel,
  DiagnosticOption,
  FixPatchOption,
  LevelBlueprintInput,
  LevelCategory,
  LevelScenario,
  SimpleExplanation,
  TierId,
  TierMeta,
  TopologyNode,
} from '../types/gke';

export const TIER_METADATA: TierMeta[] = [
  {
    id: 1,
    name: 'Fundamentals: Pods & Deployments',
    range: [1, 50],
    difficulty: 'Easy',
    category: 'Pods & Containers',
    summary: 'Core basics: image tags, crashes, exit codes, probes, env vars, ConfigMaps, Secrets, resources, and selectors.',
  },
  {
    id: 2,
    name: 'Fundamentals: Storage, Services & DNS',
    range: [51, 100],
    difficulty: 'Easy-Medium',
    category: 'Storage & PVC',
    summary: 'Core PVCs, volumes, fsGroup, Services, Endpoints, DNS, Ingress basics, NetworkPolicy basics, and starter RBAC.',
  },
  {
    id: 3,
    name: 'Fundamentals+: Node Pools, Balancing & Ops',
    range: [101, 150],
    difficulty: 'Medium',
    category: 'Deploy & Architecture',
    summary: 'Slightly harder basics in practice: GKE node pools, balancing 6 replicas across nodes/zones, taints, PDBs, HPA, RollingUpdate, and CronJobs.',
  },
  {
    id: 4,
    name: 'Scheduling, Nodes & GKE Modes',
    range: [151, 200],
    difficulty: 'Medium-Hard',
    category: 'Scheduling & GKE',
    summary: 'Autopilot rules, Spot VMs, Workload Identity, node pressure evictions, surge upgrades, and affinity edge cases.',
  },
  {
    id: 5,
    name: 'Security, RBAC & Admission',
    range: [201, 250],
    difficulty: 'Hard',
    category: 'Security & RBAC',
    summary: 'RBAC hardening, Pod Security Standards, webhooks, VPC Service Controls, Dataplane V2, and CEL policies.',
  },
  {
    id: 6,
    name: 'Cluster Ops & Production Incidents',
    range: [251, 300],
    difficulty: 'Expert',
    category: 'Cluster Operations',
    summary: 'HPA/VPA conflicts, etcd bloat, GPU MIG slicing, CoreDNS loops, Config Sync, and multi-region failover.',
  },
  {
    id: 7,
    name: 'Deep-Dive Storage & Networking',
    range: [301, 330],
    difficulty: 'Hard',
    category: 'Networking & Ingress',
    summary: 'Advanced GKE edge cases: Cloud NAT SNAT, MTU fragmentation, Hyperdisk, Filestore VPC, Dual-Stack, and Gateway API.',
  },
];

export function getTierForLevel(id: number): TierMeta {
  const found = TIER_METADATA.find((t) => id >= t.range[0] && id <= t.range[1]);
  return found ?? TIER_METADATA[0];
}

// Deterministic shuffle so the correct answer moves around cleanly per level ID
function deterministicOrder<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = seed * 9301 + 49297;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = s % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function padRight(text: string, width: number): string {
  return text.length >= width ? `${text}  ` : text + ' '.repeat(width - text.length);
}

function inferApiVersion(kind: string): string {
  switch (kind) {
    case 'Deployment':
    case 'StatefulSet':
    case 'DaemonSet':
      return 'apps/v1';
    case 'Job':
    case 'CronJob':
      return 'batch/v1';
    case 'Ingress':
    case 'NetworkPolicy':
      return 'networking.k8s.io/v1';
    case 'StorageClass':
    case 'VolumeAttachment':
      return 'storage.k8s.io/v1';
    case 'HorizontalPodAutoscaler':
      return 'autoscaling/v2';
    case 'VerticalPodAutoscaler':
      return 'autoscaling.k8s.io/v1';
    case 'PodDisruptionBudget':
      return 'policy/v1';
    case 'Role':
    case 'RoleBinding':
    case 'ClusterRole':
    case 'ClusterRoleBinding':
      return 'rbac.authorization.k8s.io/v1';
    case 'ValidatingWebhookConfiguration':
    case 'MutatingWebhookConfiguration':
    case 'ValidatingAdmissionPolicy':
      return 'admissionregistration.k8s.io/v1';
    case 'BackendConfig':
      return 'cloud.google.com/v1';
    case 'FrontendConfig':
    case 'ManagedCertificate':
      return 'networking.gke.io/v1beta1';
    case 'NetworkLogging':
    case 'FQDNNetworkPolicy':
      return 'networking.gke.io/v1alpha1';
    case 'HealthCheckPolicy':
      return 'networking.gke.io/v1';
    case 'HTTPRoute':
    case 'Gateway':
      return 'gateway.networking.k8s.io/v1';
    case 'ContainerCluster':
    case 'ContainerNodePool':
      return 'container.cnrm.cloud.google.com/v1beta1';
    default:
      return 'v1';
  }
}

const CONTAINER_LEVEL_KEYS = new Set([
  'resources',
  'livenessProbe',
  'readinessProbe',
  'startupProbe',
  'env',
  'envFrom',
  'ports',
  'volumeMounts',
  'lifecycle',
  'command',
  'args',
]);

const POD_SPEC_KEYS = new Set([
  'containers',
  'initContainers',
  'volumes',
  'nodeSelector',
  'tolerations',
  'affinity',
  'topologySpreadConstraints',
  'terminationGracePeriodSeconds',
  'securityContext',
  'schedulingGates',
  'runtimeClassName',
  'dnsConfig',
  'dnsPolicy',
  'serviceAccountName',
  'automountServiceAccountToken',
]);

function normalizeSingleObject(
  parsed: unknown,
  meta: { pod: string; ns: string; pvcName?: string; svcName?: string }
): string {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return '';
  }
  const obj = { ...(parsed as Record<string, unknown>) };
  const keys = Object.keys(obj);

  // Already has kind -> ensure apiVersion & metadata exist
  if (typeof obj.kind === 'string') {
    const kind = obj.kind;
    const defaultName =
      kind === 'PersistentVolumeClaim'
        ? meta.pvcName ?? `${meta.pod}-pvc`
        : kind === 'Service'
          ? meta.svcName ?? `${meta.pod}-svc`
          : meta.pod;
    const existingMeta =
      obj.metadata && typeof obj.metadata === 'object' ? (obj.metadata as Record<string, unknown>) : {};
    const clusterScoped = ['Node', 'PersistentVolume', 'StorageClass', 'ClusterRole', 'ClusterRoleBinding', 'ValidatingWebhookConfiguration', 'MutatingWebhookConfiguration', 'ValidatingAdmissionPolicy', 'VolumeAttachment', 'VolumeSnapshotClass', 'Namespace'].includes(kind);

    const finalDoc: Record<string, unknown> = {
      apiVersion: obj.apiVersion ?? inferApiVersion(kind),
      kind,
      metadata: {
        name: existingMeta.name ?? defaultName,
        ...(clusterScoped ? {} : { namespace: existingMeta.namespace ?? meta.ns }),
        ...existingMeta,
      },
    };
    for (const k of keys) {
      if (k !== 'apiVersion' && k !== 'kind' && k !== 'metadata') {
        finalDoc[k] = obj[k];
      }
    }
    return yaml.dump(finalDoc, { lineWidth: -1, noRefs: true }).trim();
  }

  return normalizeManifestYaml(yaml.dump(obj, { lineWidth: -1, noRefs: true }), meta);
}

function normalizeManifestYaml(
  raw: string,
  meta: { pod: string; ns: string; pvcName?: string; svcName?: string }
): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  try {
    const docs = yaml.loadAll(trimmed);
    if (docs.length > 1) {
      return docs
        .map((d) => normalizeSingleObject(d, meta))
        .filter(Boolean)
        .join('\n---\n')
        .trim();
    }

    const parsed = docs[0];
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return trimmed;
    }

    const obj = { ...(parsed as Record<string, unknown>) };
    const keys = Object.keys(obj);

    // Already has kind -> ensure apiVersion & metadata exist
    if (typeof obj.kind === 'string') {
      const kind = obj.kind;
      const defaultName =
        kind === 'PersistentVolumeClaim'
          ? meta.pvcName ?? `${meta.pod}-pvc`
          : kind === 'Service'
            ? meta.svcName ?? `${meta.pod}-svc`
            : meta.pod;
      const existingMeta =
        obj.metadata && typeof obj.metadata === 'object' ? (obj.metadata as Record<string, unknown>) : {};
      const clusterScoped = ['Node', 'PersistentVolume', 'StorageClass', 'ClusterRole', 'ClusterRoleBinding', 'ValidatingWebhookConfiguration', 'MutatingWebhookConfiguration', 'ValidatingAdmissionPolicy', 'VolumeAttachment', 'VolumeSnapshotClass', 'Namespace'].includes(kind);

      const finalDoc: Record<string, unknown> = {
        apiVersion: obj.apiVersion ?? inferApiVersion(kind),
        kind,
        metadata: {
          name: existingMeta.name ?? defaultName,
          ...(clusterScoped ? {} : { namespace: existingMeta.namespace ?? meta.ns }),
          ...existingMeta,
        },
      };
      for (const k of keys) {
        if (k !== 'apiVersion' && k !== 'kind' && k !== 'metadata') {
          finalDoc[k] = obj[k];
        }
      }
      return yaml.dump(finalDoc, { lineWidth: -1, noRefs: true }).trim();
    }

    // Has nodePool -> ContainerNodePool
    if ('nodePool' in obj) {
      const np = obj.nodePool as Record<string, unknown>;
      return yaml
        .dump(
          {
            apiVersion: 'container.cnrm.cloud.google.com/v1beta1',
            kind: 'ContainerNodePool',
            metadata: { name: 'gke-main-pool' },
            spec: np,
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }

    // Has webhooks -> ValidatingWebhookConfiguration
    if ('webhooks' in obj) {
      return yaml
        .dump(
          {
            apiVersion: 'admissionregistration.k8s.io/v1',
            kind: 'ValidatingWebhookConfiguration',
            metadata: { name: 'acme-admission-webhook' },
            webhooks: obj.webhooks,
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }

    // Has rules -> Ingress or ClusterRole
    if ('rules' in obj) {
      const rules = obj.rules;
      const isIngress = Array.isArray(rules) && rules.some((r) => r && typeof r === 'object' && ('http' in r || 'host' in r));
      if (isIngress) {
        return yaml
          .dump(
            {
              apiVersion: 'networking.k8s.io/v1',
              kind: 'Ingress',
              metadata: { name: meta.svcName ?? `${meta.pod}-ingress`, namespace: meta.ns },
              spec: { rules },
            },
            { lineWidth: -1, noRefs: true }
          )
          .trim();
      }
      return yaml
        .dump(
          {
            apiVersion: 'rbac.authorization.k8s.io/v1',
            kind: 'ClusterRole',
            metadata: { name: `${meta.pod}-role` },
            rules,
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }

    // Has spec -> infer Pod, Deployment, StatefulSet, PVC, or Ingress
    if ('spec' in obj && obj.spec && typeof obj.spec === 'object') {
      const specObj = obj.spec as Record<string, unknown>;
      let kind = 'Pod';
      if ('template' in specObj || 'strategy' in specObj || ('replicas' in specObj && !('containers' in specObj))) {
        kind = 'volumeClaimTemplates' in specObj ? 'StatefulSet' : 'Deployment';
      } else if ('accessModes' in specObj || 'storageClassName' in specObj || 'dataSource' in specObj) {
        kind = 'PersistentVolumeClaim';
      } else if ('ingressClassName' in specObj || 'defaultBackend' in specObj) {
        kind = 'Ingress';
      }
      const existingMeta =
        obj.metadata && typeof obj.metadata === 'object' ? (obj.metadata as Record<string, unknown>) : {};
      return yaml
        .dump(
          {
            apiVersion: inferApiVersion(kind),
            kind,
            metadata: {
              name: existingMeta.name ?? (kind === 'PersistentVolumeClaim' ? meta.pvcName ?? `${meta.pod}-pvc` : meta.pod),
              namespace: existingMeta.namespace ?? meta.ns,
              ...existingMeta,
            },
            spec: specObj,
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }

    // Has metadata only (e.g. finalizers level 48)
    if ('metadata' in obj && keys.length === 1) {
      const existingMeta = obj.metadata as Record<string, unknown>;
      return yaml
        .dump(
          {
            apiVersion: 'v1',
            kind: 'Pod',
            metadata: { name: existingMeta.name ?? meta.pod, namespace: meta.ns, ...existingMeta },
            spec: {
              containers: [{ name: 'app', image: 'us-docker.pkg.dev/acme/app:v1.0' }],
            },
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }

    // Has volumeClaimTemplates / strategy / replicas -> StatefulSet or Deployment
    if ('volumeClaimTemplates' in obj) {
      return yaml
        .dump(
          {
            apiVersion: 'apps/v1',
            kind: 'StatefulSet',
            metadata: { name: meta.pod.replace(/-\d+$/, ''), namespace: meta.ns },
            spec: obj,
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }
    if ('strategy' in obj) {
      return yaml
        .dump(
          {
            apiVersion: 'apps/v1',
            kind: 'Deployment',
            metadata: { name: meta.pod, namespace: meta.ns },
            spec: obj,
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }
    if ('dataSource' in obj) {
      return yaml
        .dump(
          {
            apiVersion: 'v1',
            kind: 'PersistentVolumeClaim',
            metadata: { name: meta.pvcName ?? `${meta.pod}-pvc`, namespace: meta.ns },
            spec: {
              accessModes: ['ReadWriteOnce'],
              storageClassName: 'standard-rwo',
              ...obj,
            },
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }
    if ('projected' in obj) {
      return yaml
        .dump(
          {
            apiVersion: 'v1',
            kind: 'Pod',
            metadata: { name: meta.pod, namespace: meta.ns },
            spec: {
              volumes: [{ name: 'projected-vol', ...obj }],
              containers: [{ name: 'app', image: 'us-docker.pkg.dev/acme/app:v1.0' }],
            },
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }
    if ('ingress' in obj) {
      return yaml
        .dump(
          {
            apiVersion: 'networking.k8s.io/v1',
            kind: 'NetworkPolicy',
            metadata: { name: `${meta.pod}-netpol`, namespace: meta.ns },
            spec: {
              podSelector: { matchLabels: { app: meta.pod } },
              policyTypes: ['Ingress'],
              ...obj,
            },
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }
    if ('nodeAffinity' in obj || 'podAffinity' in obj || 'nodeSelectorTerms' in obj || 'preferredDuringSchedulingIgnoredDuringExecution' in obj) {
      const affinitySpec =
        'nodeAffinity' in obj || 'podAffinity' in obj
          ? obj
          : 'nodeSelectorTerms' in obj
            ? { nodeAffinity: { requiredDuringSchedulingIgnoredDuringExecution: obj } }
            : { nodeAffinity: { preferredDuringSchedulingIgnoredDuringExecution: obj.preferredDuringSchedulingIgnoredDuringExecution } };
      return yaml
        .dump(
          {
            apiVersion: 'v1',
            kind: 'Pod',
            metadata: { name: meta.pod, namespace: meta.ns },
            spec: {
              affinity: affinitySpec,
              containers: [{ name: 'app', image: 'us-docker.pkg.dev/acme/app:v1.0' }],
            },
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }

    // Container-level vs Pod-spec keys
    const hasContainerKeys = keys.some((k) => CONTAINER_LEVEL_KEYS.has(k));
    const hasPodSpecKeys = keys.some((k) => POD_SPEC_KEYS.has(k));

    if (hasContainerKeys && !('containers' in obj)) {
      const containerPatch: Record<string, unknown> = {
        name: 'app',
        image: 'us-docker.pkg.dev/acme/app:v1.0',
      };
      const extraPodSpec: Record<string, unknown> = {};
      for (const k of keys) {
        if (k === 'securityContext' && hasPodSpecKeys && !('privileged' in (obj[k] as object))) {
          extraPodSpec[k] = obj[k];
        } else if (CONTAINER_LEVEL_KEYS.has(k) || k === 'securityContext') {
          containerPatch[k] = obj[k];
        } else {
          extraPodSpec[k] = obj[k];
        }
      }
      return yaml
        .dump(
          {
            apiVersion: 'v1',
            kind: 'Pod',
            metadata: { name: meta.pod, namespace: meta.ns },
            spec: {
              ...extraPodSpec,
              containers: [containerPatch],
            },
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }

    if (hasPodSpecKeys) {
      const podSpec: Record<string, unknown> = { ...obj };
      if (!('containers' in podSpec)) {
        podSpec.containers = [{ name: 'app', image: 'us-docker.pkg.dev/acme/app:v1.0' }];
      }
      return yaml
        .dump(
          {
            apiVersion: 'v1',
            kind: 'Pod',
            metadata: { name: meta.pod, namespace: meta.ns },
            spec: podSpec,
          },
          { lineWidth: -1, noRefs: true }
        )
        .trim();
    }

    // Fallback: wrap in Pod spec
    return yaml
      .dump(
        {
          apiVersion: 'v1',
          kind: 'Pod',
          metadata: { name: meta.pod, namespace: meta.ns },
          spec: obj,
        },
        { lineWidth: -1, noRefs: true }
      )
      .trim();
  } catch {
    return trimmed;
  }
}

function ensureSentence(text: string): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const withCap = /^[a-z]/.test(cleaned)
    ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    : cleaned;
  return /[.!?]$/.test(withCap) ? withCap : `${withCap}.`;
}

const LOWERCASE_VERBS = new Set([
  'add', 'adjust', 'align', 'allow', 'allowlist', 'annotate', 'apply', 'assign',
  'attach', 'avoid', 'bake', 'bind', 'cap', 'change', 'clear', 'combine',
  'configure', 'confirm', 'convert', 'correct', 'create', 'declare', 'decrease',
  'define', 'delete', 'deploy', 'disable', 'double', 'drop', 'enable',
  'enforce', 'ensure', 'exclude', 'expand', 'explicitly', 'fix', 'give',
  'grant', 'guard', 'include', 'increase', 'inspect', 'invoke', 'keep', 'label',
  'lower', 'maintain', 'match', 'merge', 'migrate', 'mirror/push', 'mount',
  'move', 'pair', 'patch', 'perform', 'permit', 'pin', 'point', 'protect',
  'provision', 'query', 'quote', 'raise', 're-enable', 'recreate', 'reference',
  'relax', 'rely', 'remove', 'rename', 'replace', 'request', 'reserve',
  'restart', 'restore', 'resume', 'right-size', 'roll', 'run', 'scale',
  'schedule', 'select', 'set', 'sign', 'sign/attest', 'size', 'specify',
  'split', 'switch', 'taint', 'target', 'terminate', 'tighten', 'uncordon',
  'update', 'upgrade', 'use', 'verify', 'widen', 'wrap',
]);

function formatFixClause(fixTitle: string): { clause: string; isVerb: boolean } {
  const cleaned = fixTitle.trim().replace(/\.+$/, '');
  if (!cleaned) return { clause: 'apply the updated configuration', isVerb: true };
  const noBackticks = cleaned.replace(/`/g, '');
  const parts = noBackticks.split(' ');
  const firstLower = parts[0].toLowerCase();
  if (LOWERCASE_VERBS.has(firstLower)) {
    parts[0] = firstLower;
    return { clause: parts.join(' '), isVerb: true };
  }
  return { clause: noBackticks, isVerb: false };
}

function getCategoryOutcome(category: LevelCategory): string {
  switch (category) {
    case 'Pods & Containers':
      return 'the container has what it needs to start up and stay healthy';
    case 'Storage & PVC':
      return 'the volume can bind and mount properly so the pod can use its data';
    case 'Networking & Ingress':
      return 'traffic and DNS requests can reach healthy pods without errors';
    case 'Scheduling & GKE':
      return 'Kubernetes can place the pod on a matching node and keep it running';
    case 'Security & RBAC':
      return 'the workload gets only the access it needs while passing security checks';
    case 'Cluster Operations':
      return 'the cluster stays stable and handles updates and traffic spikes smoothly';
    case 'Deploy & Architecture':
      return 'your cluster and workloads are deployed, balanced, and ready for real traffic';
  }
}

function buildSimpleExplanation(
  input: LevelBlueprintInput,
  category: LevelCategory
): SimpleExplanation {
  const whatIsTheIssue = ensureSentence(input.whatIsTheIssue ?? input.correctCause);
  const rawWhy = (input.whyItHappens ?? input.explanation)
    .replace(/\s*(Resolution|Remediation):[\s\S]*$/i, '')
    .trim();
  const whyItHappens = ensureSentence(rawWhy || input.symptom);

  let whyItWorks: string;
  if (input.whyItWorks?.trim()) {
    whyItWorks = ensureSentence(input.whyItWorks);
  } else {
    const { clause, isVerb } = formatFixClause(input.correctFixTitle);
    const outcome = getCategoryOutcome(category);
    whyItWorks = isVerb
      ? `If you ${clause}, ${outcome}.`
      : `This works because it applies: ${clause}. That way, ${outcome}.`;
  }

  return {
    whatIsTheIssue,
    whyItHappens,
    whyItWorks,
  };
}

export function buildLevel(input: LevelBlueprintInput): LevelScenario {
  const tierMeta = getTierForLevel(input.id);
  const tier: TierId = tierMeta.id;
  const category: LevelCategory = tierMeta.category;
  const difficulty: DifficultyLabel = tierMeta.difficulty;

  const ns = input.namespace ?? 'prod-app';
  const pod = input.podName ?? `workload-${String(input.id).padStart(3, '0')}-7d9f8c-xk2p9`;
  const node = input.nodeName ?? `gke-main-pool-${(input.id % 3) + 1}-b8f2a9`;
  const gkeMode = input.gkeMode ?? (tier >= 4 && input.id % 4 === 0 ? 'GKE Autopilot' : 'GKE Standard');
  const restarts = input.restarts ?? (input.podStatus.includes('CrashLoop') || input.podStatus.includes('OOM') ? (input.id % 7) + 2 : 0);
  const readyCol = input.podStatus === 'Running' ? '1/1' : '0/1';
  const normalizedBrokenYaml = normalizeManifestYaml(input.brokenYaml, {
    pod,
    ns,
    pvcName: input.pvcName,
    svcName: input.serviceName,
  });
  const normalizedFixedYaml = normalizeManifestYaml(input.fixedYaml, {
    pod,
    ns,
    pvcName: input.pvcName,
    svcName: input.serviceName,
  });
  const cliFixHint = /^(kubectl|gcloud)\s+/i.test(input.correctFixSnippet.trim())
    ? input.correctFixSnippet.trim()
    : undefined;

  const getPodsTable = [
    `${padRight('NAME', 42)}${padRight('READY', 8)}${padRight('STATUS', 26)}${padRight('RESTARTS', 10)}AGE`,
    `${padRight(pod, 42)}${padRight(readyCol, 8)}${padRight(input.podStatus, 26)}${padRight(String(restarts), 10)}4m`,
  ].join('\n');

  const getPvcTable = input.pvcName
    ? [
        `${padRight('NAME', 28)}${padRight('STATUS', 12)}${padRight('VOLUME', 16)}${padRight('CAPACITY', 10)}${padRight('ACCESS MODES', 14)}STORAGECLASS`,
        `${padRight(input.pvcName, 28)}${padRight(input.pvcStatus ?? 'Pending', 12)}${padRight(input.pvcStatus === 'Bound' ? 'pvc-8841a9' : '<none>', 16)}${padRight(input.pvcStatus === 'Bound' ? '20Gi' : '-', 10)}${padRight('RWO', 14)}${input.storageClass ?? 'standard-rwo'}`,
      ].join('\n')
    : undefined;

  const getSvcTable = input.serviceName
    ? [
        `${padRight('NAME', 24)}${padRight('TYPE', 16)}${padRight('CLUSTER-IP', 16)}${padRight('EXTERNAL-IP', 16)}PORT(S)`,
        `${padRight(input.serviceName, 24)}${padRight('ClusterIP', 16)}${padRight('10.48.14.22', 16)}${padRight('<none>', 16)}80/TCP`,
      ].join('\n')
    : undefined;

  const nodeStatusCol = input.nodeHealth === 'error' || input.nodeHealth === 'warning'
    ? (input.nodeStatusText ?? 'NotReady')
    : 'Ready';

  const getNodesTable = [
    `${padRight('NAME', 32)}${padRight('STATUS', 16)}${padRight('ROLES', 10)}${padRight('AGE', 8)}VERSION`,
    `${padRight(node, 32)}${padRight(nodeStatusCol, 16)}${padRight('<none>', 10)}${padRight('14d', 8)}v1.30.5-gke.101`,
    `${padRight('gke-main-pool-2-91c4d0', 32)}${padRight('Ready', 16)}${padRight('<none>', 10)}${padRight('14d', 8)}v1.30.5-gke.101`,
  ].join('\n');

  const describeOutput = [
    `Name:             ${pod}`,
    `Namespace:        ${ns}`,
    `Node:             ${input.podStatus === 'Pending' ? '<none>' : `${node}/10.128.0.${10 + (input.id % 40)}`}`,
    `Status:           ${input.podStatus === 'Running' ? 'Running' : input.podStatus}`,
    `Reason:           ${input.describeReason}`,
    ...(input.pvcName ? [`Volumes:\n  data:\n    Type:       PersistentVolumeClaim\n    ClaimName:  ${input.pvcName}`] : []),
    ...(input.extraDescribeLines ? [input.extraDescribeLines] : []),
    `Events:`,
    `  Type     Reason            Age    From               Message`,
    `  ----     ------            ----   ----               -------`,
    `  Warning  ${padRight(input.describeReason, 18)}2m     kubelet            ${input.eventMessage}`,
  ].join('\n');

  const eventsOutput = [
    `LAST SEEN   TYPE      REASON             OBJECT                         MESSAGE`,
    `2m          Warning   ${padRight(input.describeReason, 19)}${padRight(`pod/${pod}`, 31)}${input.eventMessage}`,
    ...(input.pvcName
      ? [`3m          Warning   ProvisioningFailed ${padRight(`pvc/${input.pvcName}`, 31)}${input.eventMessage}`]
      : []),
  ].join('\n');

  // Build topology nodes
  const podHealth =
    input.podStatus === 'Running'
      ? 'warning'
      : input.podStatus === 'Pending' || input.podStatus === 'ContainerCreating'
        ? 'pending'
        : 'error';

  const topologyBroken: TopologyNode[] = [
    {
      id: 'cluster',
      kind: 'GKE Cluster',
      name: `gke-cluster-${ns}`,
      statusText: gkeMode,
      health: 'healthy',
      detail: `${gkeMode} control plane v1.30`,
    },
    {
      id: 'node',
      kind: 'Node',
      name: input.podStatus === 'Pending' ? 'Node Pool (Unscheduled)' : node,
      statusText: input.nodeStatusText ?? (input.podStatus === 'Pending' ? 'Insufficient Match' : 'Ready'),
      health: input.nodeHealth ?? (input.podStatus === 'Pending' ? 'warning' : 'healthy'),
      detail: `us-central1-a · e2-standard-4`,
    },
    {
      id: 'pod',
      kind: 'Pod',
      name: pod,
      statusText: input.podStatus,
      health: podHealth,
      detail: input.describeReason,
    },
  ];

  if (input.pvcName) {
    topologyBroken.push({
      id: 'pvc',
      kind: 'PVC',
      name: input.pvcName,
      statusText: input.pvcStatus ?? 'Pending',
      health: input.pvcStatus === 'Bound' ? 'warning' : 'error',
      detail: `StorageClass: ${input.storageClass ?? 'standard-rwo'}`,
    });
  }

  if (input.serviceName) {
    topologyBroken.push({
      id: 'svc',
      kind: 'Service',
      name: input.serviceName,
      statusText: input.endpointsText ? `Endpoints: ${input.endpointsText}` : '0 Endpoints',
      health: 'error',
      detail: `Namespace: ${ns}`,
    });
  }

  if (input.rbacResource) {
    topologyBroken.push({
      id: 'rbac',
      kind: 'RBAC',
      name: input.rbacResource,
      statusText: '403 Forbidden',
      health: 'error',
      detail: 'Permission denied by API server',
    });
  }

  const topologyFixed: TopologyNode[] = topologyBroken.map((item) => {
    if (item.kind === 'Pod') {
      return {
        ...item,
        statusText: input.healthyPodStatus ?? 'Running (1/1)',
        health: 'healthy',
        detail: 'All containers ready and passing probes',
      };
    }
    if (item.kind === 'Node') {
      return {
        ...item,
        name: node,
        statusText: 'Ready',
        health: 'healthy',
        detail: 'Scheduled & healthy on GKE node',
      };
    }
    if (item.kind === 'PVC') {
      return {
        ...item,
        statusText: input.healthyPvcStatus ?? 'Bound (20Gi)',
        health: 'healthy',
        detail: `Bound to GKE Persistent Disk`,
      };
    }
    if (item.kind === 'Service') {
      return {
        ...item,
        statusText: input.healthySvcDetail ?? 'Endpoints Ready',
        health: 'healthy',
        detail: 'Traffic routing nominally',
      };
    }
    if (item.kind === 'RBAC') {
      return {
        ...item,
        statusText: 'Authorized',
        health: 'healthy',
        detail: 'Least-privilege binding verified',
      };
    }
    return { ...item, health: 'healthy' };
  });

  const rawCauses: DiagnosticOption[] = [
    {
      id: 'correct',
      label: input.correctCause,
      isCorrect: true,
      feedback: `Spot on. ${input.explanation}`,
    },
    ...input.wrongCauses.map((wc, idx) => ({
      id: `wrong-${idx}`,
      label: wc,
      isCorrect: false,
      feedback: `Not quite — inspect the kubectl describe events and container logs closely. Notice "${input.describeReason}" in the cluster output.`,
    })),
  ];

  const rawFixes: FixPatchOption[] = [
    {
      id: 'fix-correct',
      title: input.correctFixTitle,
      commandOrYaml: input.correctFixSnippet,
      isCorrect: true,
      feedback: `Patch applied cleanly. GKE reconciled the resource and the workload is now healthy.`,
    },
    ...input.wrongFixes.map((wf, idx) => ({
      id: `fix-wrong-${idx}`,
      title: wf.title,
      commandOrYaml: wf.snippet,
      isCorrect: false,
      feedback: `Applying "${wf.title}" does not resolve "${input.describeReason}". Re-check the YAML lines and cluster constraints.`,
    })),
  ];

  const simpleExplanation = buildSimpleExplanation(input, category);

  return {
    id: input.id,
    tier,
    tierName: tierMeta.name,
    category,
    labMode: input.labMode ?? 'troubleshoot',
    difficulty,
    title: input.title,
    symptom: input.symptom,
    hint: input.hint,
    recommendedCmd: input.recommendedCmd,
    brokenYaml: normalizedBrokenYaml,
    fixedYaml: normalizedFixedYaml,
    cliFixHint,
    highlightLineHint: input.highlightLineHint,
    topologyBroken,
    topologyFixed,
    kubectl: {
      namespace: ns,
      podName: pod,
      podStatus: input.podStatus,
      restarts,
      nodeName: node,
      gkeMode,
      pvcName: input.pvcName,
      pvcStatus: input.pvcStatus,
      storageClass: input.storageClass,
      serviceName: input.serviceName,
      endpointsText: input.endpointsText,
      getPodsTable,
      getPvcTable,
      getSvcTable,
      getNodesTable,
      describeOutput,
      logsOutput: input.logLines,
      eventsOutput,
      extraCommandOutput: input.extraCommandOutput,
    },
    rootCauseOptions: deterministicOrder(rawCauses, input.id),
    fixOptions: deterministicOrder(rawFixes, input.id + 17),
    explanation: input.explanation,
    simpleExplanation,
    gkeFieldNote: input.gkeFieldNote,
  };
}
