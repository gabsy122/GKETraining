import { TIER_1_LEVELS } from './tiers/tier1';
import { TIER_2_LEVELS } from './tiers/tier2';
import { TIER_3_LEVELS } from './tiers/tier3';
import { TIER_4_LEVELS } from './tiers/tier4';
import { TIER_5_LEVELS } from './tiers/tier5';
import { TIER_6_LEVELS } from './tiers/tier6';
import { TIER_7_LEVELS } from './tiers/tier7';
import { getTierForLevel } from './levelBuilder';
import type { LevelScenario } from '../types/gke';

const RAW_LEVELS: LevelScenario[] = [
  ...TIER_1_LEVELS,
  ...TIER_2_LEVELS,
  ...TIER_3_LEVELS,
  ...TIER_4_LEVELS,
  ...TIER_5_LEVELS,
  ...TIER_6_LEVELS,
  ...TIER_7_LEVELS,
];

const byOrigId = new Map<number, LevelScenario>();
for (const lvl of RAW_LEVELS) {
  byOrigId.set(lvl.id, lvl);
}

// Curated Level 1–150 Fundamentals Path (Easy -> Easy-Medium -> Medium)
// Tier 1 (1–50): Core Pods, Containers, Probes, ConfigMaps, Secrets, Resources & Selectors
const TIER_1_ORIG: number[] = Array.from({ length: 50 }, (_, i) => i + 1);

// Tier 2 (51–100): Core Storage/PVCs, Services/Endpoints/DNS, Basic Ingress/NetPol & Starter RBAC
const TIER_2_ORIG: number[] = [
  // Storage & PVC fundamentals (25)
  51, 52, 53, 54, 55, 56, 58, 59, 60, 61, 62, 67, 69, 70, 73, 78, 81, 82, 85, 86, 89, 90, 93, 96, 99,
  // Services, DNS, Ingress & NetworkPolicy fundamentals (22)
  101, 102, 103, 104, 105, 106, 107, 111, 113, 115, 117, 120, 121, 122, 123, 124, 125, 129, 137, 141, 144, 148,
  // Starter RBAC fundamentals (3)
  201, 221, 222,
];

// Tier 3 (101–150): Fundamentals+ (slightly harder core scheduling/RBAC/ops + all 30 Build & Deploy labs)
const TIER_3_ORIG: number[] = [
  // Slightly harder core scheduling, autoscaling, RBAC & ops basics (20)
  151, 152, 153, 154, 157, 158, 160, 162, 163, 164, 173, 175, 176, 177, 191, 202, 203, 226, 227, 251,
  // All 30 situational Build & Deploy labs: Node Pools (121–130), Balancing (131–140), Ops/Capstone (141–150)
  ...Array.from({ length: 30 }, (_, i) => 301 + i),
];

const fundamentalsSet = new Set<number>([
  ...TIER_1_ORIG,
  ...TIER_2_ORIG,
  ...TIER_3_ORIG,
]);

// Remaining 180 intermediate, hard, expert, and deep-dive labs (Levels 151–330)
const REST_ORIG: number[] = RAW_LEVELS
  .map((l) => l.id)
  .filter((id) => !fundamentalsSet.has(id))
  .sort((a, b) => a - b);

const ORDERED_ORIG_IDS: number[] = [
  ...TIER_1_ORIG,
  ...TIER_2_ORIG,
  ...TIER_3_ORIG,
  ...REST_ORIG,
];

export const ALL_LEVELS: LevelScenario[] = ORDERED_ORIG_IDS.map((origId, idx) => {
  const raw = byOrigId.get(origId);
  if (!raw) {
    throw new Error(`Missing level blueprint for original ID ${origId}`);
  }
  const newId = idx + 1;
  const tierMeta = getTierForLevel(newId);
  return {
    ...raw,
    id: newId,
    simId: raw.id,
    tier: tierMeta.id,
    tierName: tierMeta.name,
    difficulty: tierMeta.difficulty,
  };
});

export const FIRST_BUILD_LEVEL_ID: number =
  ALL_LEVELS.find((l) => l.labMode === 'build')?.id ?? 121;

export function getLevelById(id: number): LevelScenario {
  return ALL_LEVELS.find((l) => l.id === id) ?? ALL_LEVELS[0];
}
