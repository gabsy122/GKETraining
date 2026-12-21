export type TierId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type LevelCategory =
  | 'Pods & Containers'
  | 'Storage & PVC'
  | 'Networking & Ingress'
  | 'Scheduling & GKE'
  | 'Security & RBAC'
  | 'Cluster Operations'
  | 'Deploy & Architecture';

export type LabMode = 'troubleshoot' | 'build';

export type DifficultyLabel =
  | 'Easy'
  | 'Easy-Medium'
  | 'Medium'
  | 'Medium-Hard'
  | 'Hard'
  | 'Expert';

export type ResourceHealth = 'healthy' | 'warning' | 'error' | 'pending';

export interface TopologyNode {
  id: string;
  kind: 'GKE Cluster' | 'Node' | 'Pod' | 'PVC' | 'StorageClass' | 'Service' | 'Ingress' | 'Config' | 'RBAC';
  name: string;
  statusText: string;
  health: ResourceHealth;
  detail: string;
}

export interface DiagnosticOption {
  id: string;
  label: string;
  isCorrect: boolean;
  feedback: string;
}

export interface FixPatchOption {
  id: string;
  title: string;
  commandOrYaml: string;
  isCorrect: boolean;
  feedback: string;
}

export interface KubectlSimulationData {
  namespace: string;
  podName: string;
  podStatus: string;
  restarts: number;
  nodeName: string;
  gkeMode: 'GKE Standard' | 'GKE Autopilot' | 'GKE Private' | 'GKE Regional';
  pvcName?: string;
  pvcStatus?: string;
  storageClass?: string;
  serviceName?: string;
  endpointsText?: string;
  getPodsTable: string;
  getPvcTable?: string;
  getSvcTable?: string;
  getNodesTable: string;
  describeOutput: string;
  logsOutput: string;
  eventsOutput: string;
  extraCommandOutput?: Record<string, string>;
}

export interface SimpleExplanation {
  whatIsTheIssue: string;
  whyItHappens: string;
  whyItWorks: string;
}

export interface LevelScenario {
  id: number; // 1 to 330
  simId?: number; // original blueprint id for simulator rules
  tier: TierId;
  tierName: string;
  category: LevelCategory;
  labMode: LabMode;
  difficulty: DifficultyLabel;
  title: string;
  symptom: string;
  hint: string;
  recommendedCmd: string;
  brokenYaml: string;
  fixedYaml: string;
  cliFixHint?: string;
  highlightLineHint: string;
  topologyBroken: TopologyNode[];
  topologyFixed: TopologyNode[];
  kubectl: KubectlSimulationData;
  rootCauseOptions: DiagnosticOption[];
  fixOptions: FixPatchOption[];
  explanation: string;
  simpleExplanation: SimpleExplanation;
  gkeFieldNote: string;
}

export interface LevelBlueprintInput {
  id: number;
  title: string;
  symptom: string;
  labMode?: LabMode;
  namespace?: string;
  podName?: string;
  podStatus: string;
  restarts?: number;
  nodeName?: string;
  gkeMode?: 'GKE Standard' | 'GKE Autopilot' | 'GKE Private' | 'GKE Regional';
  pvcName?: string;
  pvcStatus?: string;
  storageClass?: string;
  serviceName?: string;
  endpointsText?: string;
  brokenYaml: string;
  fixedYaml: string;
  highlightLineHint: string;
  describeReason: string;
  eventMessage: string;
  logLines: string;
  recommendedCmd: string;
  hint: string;
  correctCause: string;
  wrongCauses: [string, string, string];
  correctFixTitle: string;
  correctFixSnippet: string;
  wrongFixes: Array<{ title: string; snippet: string }>;
  explanation: string;
  whatIsTheIssue?: string;
  whyItHappens?: string;
  whyItWorks?: string;
  gkeFieldNote: string;
  extraDescribeLines?: string;
  extraCommandOutput?: Record<string, string>;
  healthyPodStatus?: string;
  healthyPvcStatus?: string;
  healthySvcDetail?: string;
  rbacResource?: string;
  nodeHealth?: ResourceHealth;
  nodeStatusText?: string;
}

export interface TierMeta {
  id: TierId;
  name: string;
  range: [number, number];
  difficulty: DifficultyLabel;
  category: LevelCategory;
  summary: string;
}
