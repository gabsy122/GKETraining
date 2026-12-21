import React from 'react';
import {
  AlertOctagon,
  ArrowRight,
  Box,
  CheckCircle2,
  Clock,
  Cloud,
  Database,
  Globe,
  HardDrive,
  Server,
  Shield,
} from 'lucide-react';
import type { ResourceHealth, TopologyNode } from '../types/gke';

interface ClusterTopologyProps {
  nodes: TopologyNode[];
  isSolved: boolean;
  onInspectNode: (node: TopologyNode) => void;
}

function getKindIcon(kind: TopologyNode['kind']) {
  switch (kind) {
    case 'GKE Cluster':
      return Cloud;
    case 'Node':
      return Server;
    case 'Pod':
      return Box;
    case 'PVC':
    case 'StorageClass':
      return HardDrive;
    case 'Service':
    case 'Ingress':
      return Globe;
    case 'RBAC':
      return Shield;
    default:
      return Database;
  }
}

function getHealthPresentation(health: ResourceHealth) {
  switch (health) {
    case 'healthy':
      return {
        border: 'border-[#B8D8C2]',
        bg: 'bg-[#F2F8F4]',
        labelColor: 'text-[#1E5E3A]',
        Icon: CheckCircle2,
      };
    case 'warning':
    case 'pending':
      return {
        border: 'border-[#E6CE9E]',
        bg: 'bg-[#FDF8EE]',
        labelColor: 'text-[#8C5311]',
        Icon: Clock,
      };
    case 'error':
    default:
      return {
        border: 'border-[#E6B8B8]',
        bg: 'bg-[#FDF3F3]',
        labelColor: 'text-[#9B2C2C]',
        Icon: AlertOctagon,
      };
  }
}

export const ClusterTopology: React.FC<ClusterTopologyProps> = ({
  nodes,
  isSolved,
  onInspectNode,
}) => {
  return (
    <div className="rounded-xl border border-[#DCE2DC] bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#1F2933]">
            Live GKE Resource Topology
          </h3>
          <p className="text-xs text-[#52606D]">
            Click any resource node to run its diagnostic check in the terminal below.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
            isSolved ? 'text-[#1E5E3A]' : 'text-[#8C5311]'
          }`}
        >
          {isSolved ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cluster Reconciled</span>
            </>
          ) : (
            <>
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fault Active</span>
            </>
          )}
        </span>
      </div>

      <div className="flex flex-wrap items-stretch gap-2.5">
        {nodes.map((node, index) => {
          const KindIcon = getKindIcon(node.kind);
          const style = getHealthPresentation(node.health);
          const StatusIcon = style.Icon;

          return (
            <React.Fragment key={node.id}>
              <button
                type="button"
                onClick={() => onInspectNode(node)}
                className={`group flex min-w-[148px] flex-1 flex-col justify-between rounded-lg border p-3 text-left transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F6B5D] ${style.border} ${style.bg}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#52606D]">
                    <KindIcon className="h-3.5 w-3.5 text-[#52606D]" aria-hidden="true" />
                    <span>{node.kind}</span>
                  </span>
                </div>

                <div className="my-1.5 font-mono text-xs font-medium text-[#1F2933] truncate" title={node.name}>
                  {node.name}
                </div>

                <div className={`flex items-center gap-1 text-xs font-semibold ${style.labelColor}`}>
                  <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{node.statusText}</span>
                </div>

                <div className="mt-1 text-[11px] text-[#52606D] truncate" title={node.detail}>
                  {node.detail}
                </div>
              </button>

              {index < nodes.length - 1 && (
                <div className="hidden sm:flex items-center justify-center text-[#9AA5B1]" aria-hidden="true">
                  <ArrowRight className="h-4 w-4" />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
