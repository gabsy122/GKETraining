import React from 'react';
import { ArrowRight } from 'lucide-react';

interface FieldGuideProps {
  onOpenLevel: (levelId: number) => void;
}

const GUIDE_SECTIONS = [
  {
    title: '01. Pod Lifecycle & Container Crashes',
    levelsLabel: 'Levels 1–50 · Easy',
    starterLevel: 1,
    commands: [
      'kubectl get pods -A',
      'kubectl describe pod <name>',
      'kubectl logs <name> --previous',
    ],
    points: [
      'ImagePullBackOff / ErrImagePull: Verify image tag spelling, Artifact Registry IAM (roles/artifactregistry.reader), or imagePullSecrets type kubernetes.io/dockerconfigjson.',
      'CrashLoopBackOff: Check exit codes in describe output—127 (missing binary), 137 (OOMKilled or SIGKILL), 1 (app config/env failure), 0 (process exited instead of foreground).',
      'Pending vs ContainerCreating: Pending means kube-scheduler cannot place the pod (CPU/memory/taints/WaitForFirstConsumer); ContainerCreating means kubelet is pulling images or mounting volumes.',
    ],
  },
  {
    title: '02. Core Storage, Services, DNS & Starter RBAC',
    levelsLabel: 'Levels 51–100 · Easy-Medium',
    starterLevel: 51,
    commands: [
      'kubectl get pvc -A',
      'kubectl get endpoints <svc>',
      'kubectl auth can-i --list --as=system:serviceaccount:<ns>:<sa>',
    ],
    points: [
      'PVCs & StorageClasses: Prefer WaitForFirstConsumer so GKE creates disks in the Pod zone. ReadWriteOnce (RWO) disks attach to only one node at a time.',
      'Zero Service Endpoints: Check that Service spec.selector matches Pod labels and that the Pod readinessProbe is passing.',
      'DNS & Starter RBAC: Egress NetworkPolicies block DNS unless port 53 is allowed. Pods, Secrets, and ConfigMaps live in core apiGroup "".',
    ],
  },
  {
    title: '03. Fundamentals+: Node Pools, Balancing & Ops',
    levelsLabel: 'Levels 101–150 · Medium',
    starterLevel: 101,
    commands: [
      'kubectl get nodes -o wide',
      'kubectl get pods -o wide',
      'gcloud container node-pools list --cluster=<name>',
    ],
    points: [
      'Node Pools & Balancing: Use topologySpreadConstraints with maxSkew: 1 and doNotSchedule (or podAntiAffinity) to spread 6 replicas evenly across nodes and zones.',
      'Taints, PDBs & Rollouts: Taints repel workloads from specialized pools, PDBs protect uptime during drains, and RollingUpdate maxUnavailable/maxSurge keeps deployments available.',
      'Autoscaling & Operations: Pair accurate CPU requests with HPA, add preStop sleep for graceful shutdown, and isolate workloads with NetworkPolicies.',
    ],
  },
  {
    title: '04. Scheduling, Spot VMs, Autopilot & Workload Identity',
    levelsLabel: 'Levels 151–200 · Medium-Hard',
    starterLevel: 151,
    commands: [
      'kubectl get nodes -o wide',
      'kubectl describe node <node>',
      'kubectl get pdb -A',
    ],
    points: [
      'Taints vs Labels: nodeSelector/nodeAffinity attract pods; only Node Taints repel unwanted pods from GPU/HPC pools.',
      'Workload Identity Federation: Requires matching KSA annotation (iam.gke.io/gcp-service-account), GKE_METADATA enabled on the node pool, and GCP IAM binding roles/iam.workloadIdentityUser.',
      'PDB Deadlocks: Never leave minAvailable == replicas on production Deployments, or GKE node upgrades and Cluster Autoscaler scale-down will stall.',
    ],
  },
  {
    title: '05. Security, RBAC, PSS & Admission Webhooks',
    levelsLabel: 'Levels 201–250 · Hard',
    starterLevel: 201,
    commands: [
      'kubectl auth can-i --list --as=system:serviceaccount:<ns>:<sa>',
      'kubectl get validatingwebhookconfigurations',
      'kubectl get networkpolicies -A',
    ],
    points: [
      'Core API Group & Subresources: Pods/Secrets/ConfigMaps belong to core apiGroup "". Commands like kubectl logs/exec require subresources pods/log and pods/exec.',
      'Pod Security Standards (restricted): Requires runAsNonRoot: true, allowPrivilegeEscalation: false, capabilities.drop: ["ALL"], and seccompProfile: RuntimeDefault.',
      'Webhook Safety: Always exclude kube-system and the webhook namespace from failurePolicy: Fail webhooks to prevent cluster-wide deadlocks.',
    ],
  },
  {
    title: '06. Cluster Operations, Autoscaling & Fleet Reliability',
    levelsLabel: 'Levels 251–300 · Expert',
    starterLevel: 251,
    commands: [
      'kubectl top pods -A',
      'kubectl get hpa -A',
      'kubectl get serviceexport -A',
    ],
    points: [
      'HPA + VPA Coexistence: Never let VPA Auto mode mutate CPU requests while CPU-utilization HPA targets the same pods; use MultidimPodAutoscaler or split Memory (VPA) / QPS (HPA).',
      'Conntrack & DNS Scale: Enable NodeLocal DNSCache and Dataplane V2 (eBPF) to eliminate netfilter conntrack saturation and ndots:5 amplification.',
      'Graceful Draining: Combine preStop sleep (10–15s) with SIGTERM handling and BackendConfig connectionDraining for zero-502 rolling deploys.',
    ],
  },
  {
    title: '07. Deep-Dive Storage & Networking',
    levelsLabel: 'Levels 301–330 · Hard',
    starterLevel: 301,
    commands: [
      'kubectl get endpointslices -A',
      'kubectl describe ingress <name>',
      'kubectl get storageclass',
    ],
    points: [
      'Cloud NAT & MTU: Exhausted SNAT ports cause intermittent outbound failures; mismatched pod/VPC MTU silently drops large TLS packets.',
      'GKE NEG & HTTP 502: Align BackendConfig / HealthCheckPolicy with the Pod containerPort and /healthz path for GoogleHC probes (35.191.0.0/16 & 130.211.0.0/22).',
      'Advanced Storage: Watch for Hyperdisk/Regional PD topology constraints, Filestore VPC peering, and Dual-Stack networking quirks.',
    ],
  },
];

export const FieldGuide: React.FC<FieldGuideProps> = ({ onOpenLevel }) => {
  return (
    <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6">
      <div className="mb-6 border-b border-[#DFE5DF] pb-5">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1F2933]">
          GKE & Kubernetes Troubleshooting Field Guide
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[#52606D]">
          Quick diagnostic runbooks mapped directly to all seven curriculum tiers — start with Fundamentals (Levels 1–150), then advance into production edge cases (Levels 151–330).
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {GUIDE_SECTIONS.map((sec) => (
          <article
            key={sec.title}
            className="flex flex-col justify-between rounded-xl border border-[#DCE2DC] bg-white p-5"
          >
            <div>
              <div className="text-xs font-medium text-[#52606D]">
                {sec.levelsLabel}
              </div>
              <h2 className="mt-1 font-display text-lg font-semibold text-[#1F2933]">
                {sec.title}
              </h2>

              <div className="mt-3 rounded-lg bg-[#1E252B] px-3.5 py-2.5 font-mono text-xs text-[#DCE5EE]">
                {sec.commands.map((c) => (
                  <div key={c} className="leading-relaxed">
                    <span className="text-[#68B09A]">$</span> {c}
                  </div>
                ))}
              </div>

              <ul className="mt-4 space-y-2.5 text-xs leading-relaxed text-[#3E4C59]">
                {sec.points.map((pt) => (
                  <li key={pt} className="border-b border-[#F1F4F1] pb-2 last:border-b-0 last:pb-0">
                    {pt}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-4 pt-2">
              <button
                type="button"
                onClick={() => onOpenLevel(sec.starterLevel)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2F6B5D] hover:underline underline-offset-4 cursor-pointer"
              >
                <span>Practice from Level {sec.starterLevel}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
};
