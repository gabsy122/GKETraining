import * as yaml from 'js-yaml';
import type { LevelScenario } from '../types/gke';

export interface PrimaryResourceInfo {
  kind: string;
  shortKind: string;
  name: string;
  label: string;
}

// Levels where inspecting an unavailable container image path is too advanced for raw CLI guessing
export const MULTIPLE_CHOICE_SIM_IDS = new Set<number>([3]);

export function isMultipleChoiceLevel(level: LevelScenario): boolean {
  return MULTIPLE_CHOICE_SIM_IDS.has(level.simId ?? level.id);
}

// Simple, hint-free task titles for Build & Deploy levels (keyed by original simId 301–330)
const SIMPLE_BUILD_TITLES: Record<number, string> = {
  301: 'Set Up Your First Node Pool',
  302: 'Add a Low-Cost Batch Node Pool',
  303: 'Add a GPU Node Pool',
  304: 'Add a High-Memory Node Pool',
  305: 'Make the Node Pool Scale Automatically',
  306: 'Create a Private Node Pool',
  307: 'Spread a Node Pool Across 3 Zones',
  308: 'Configure Safer Node Upgrades',
  309: 'Dedicate a Pool for Payments',
  310: 'Keep a Production Pool Maintained',
  311: 'Deploy 6 Replicas Evenly Across Nodes',
  312: 'Run 6 Replicas on 6 Separate Nodes',
  313: 'Spread 6 Replicas Across 3 Zones',
  314: 'Spread 6 Replicas Across 3+ Nodes',
  315: 'Prefer Even Spread for 6 Replicas',
  316: 'Run a 3-Replica Database Across Zones',
  317: 'Run a Monitoring Agent on Every Node',
  318: 'Place Batch Jobs on Spot Nodes',
  319: 'Place Analytics on High-Memory Nodes',
  320: 'Separate Frontend and Backend Pods',
  321: 'Scale Service to 6 Replicas',
  322: 'Set Up Safe Rolling Updates',
  323: 'Keep 6 Replicas Available During Drains',
  324: 'Scale Between 3 and 12 Replicas',
  325: 'Add 50Gi Storage for the Database',
  326: 'Expose a 6-Replica Web App Externally',
  327: 'Ensure Clean Pod Shutdowns',
  328: 'Restrict Access to Payments',
  329: 'Schedule a Nightly 02:00 UTC Backup',
  330: 'Capstone: Production 6-Replica Rollout',
};

function cleanWorkloadName(podName: string): string {
  return (
    podName
      .replace(/-[a-z0-9]{5}$/, '')
      .replace(/-[a-f0-9]{5,6}$/, '')
      .replace(/-app$/, '') || podName
  );
}

/**
 * Returns a simple, hint-free title for every unsolved level.
 * After solving, reveals the full technical title.
 */
export function getDisplayTitle(level: LevelScenario, _isSolved = false): string {
  if (level.labMode === 'build') {
    const sid = level.simId ?? level.id;
    return SIMPLE_BUILD_TITLES[sid] ?? level.title;
  }
  const workload = cleanWorkloadName(level.kubectl.podName);
  return `Investigate ${workload}`;
}

export function getPrimaryResource(yamlText: string, fallbackPodName: string): PrimaryResourceInfo {
  try {
    const doc = yaml.loadAll(yamlText).find(Boolean) as Record<string, unknown> | undefined;
    if (doc && typeof doc.kind === 'string') {
      const kind = doc.kind;
      const meta = doc.metadata as Record<string, unknown> | undefined;
      const name = typeof meta?.name === 'string' && meta.name.trim() ? meta.name.trim() : fallbackPodName;
      const shortKindMap: Record<string, string> = {
        Deployment: 'deployment',
        StatefulSet: 'statefulset',
        DaemonSet: 'daemonset',
        PersistentVolumeClaim: 'pvc',
        PersistentVolume: 'pv',
        StorageClass: 'storageclass',
        Service: 'service',
        Ingress: 'ingress',
        NetworkPolicy: 'networkpolicy',
        ConfigMap: 'configmap',
        Secret: 'secret',
        HorizontalPodAutoscaler: 'hpa',
        PodDisruptionBudget: 'pdb',
        ServiceAccount: 'serviceaccount',
        ClusterRole: 'clusterrole',
        RoleBinding: 'rolebinding',
        Role: 'role',
        CronJob: 'cronjob',
        Job: 'job',
        Pod: 'pod',
        Node: 'node',
        Namespace: 'namespace',
      };
      const shortKind = shortKindMap[kind] ?? kind.toLowerCase();
      return {
        kind,
        shortKind,
        name,
        label: `${shortKind}/${name}`,
      };
    }
  } catch {
    // fallback if YAML is mid-edit with syntax error
  }
  return {
    kind: 'Pod',
    shortKind: 'pod',
    name: fallbackPodName,
    label: `pod/${fallbackPodName}`,
  };
}
