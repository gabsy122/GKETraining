import React, { useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { TIER_METADATA } from '../data/levelBuilder';
import type { LevelScenario } from '../types/gke';

interface ProgressViewProps {
  levels: LevelScenario[];
  solvedIds: Set<number>;
  onSelectLevel: (id: number) => void;
  onResetProgress: () => void;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  levels,
  solvedIds,
  onSelectLevel,
  onResetProgress,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  const totalSolved = solvedIds.size;
  const pct = Math.round((totalSolved / levels.length) * 100);

  return (
    <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#DFE5DF] pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1F2933]">
            Your Troubleshooting Mastery
          </h1>
          <p className="mt-1 text-sm text-[#52606D]">
            Progress is saved automatically in your browser across all {levels.length} GKE levels.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {!confirmReset ? (
            <button
              type="button"
              disabled={totalSolved === 0}
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCD4] bg-white px-3.5 py-2 text-xs font-medium text-[#52606D] transition-colors hover:text-[#1F2933] disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Progress</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-[#E6B8B8] bg-[#FDF3F3] px-3 py-1.5 text-xs">
              <span className="text-[#872929]">Clear all {totalSolved} solved levels?</span>
              <button
                type="button"
                onClick={() => {
                  onResetProgress();
                  setConfirmReset(false);
                }}
                className="font-semibold text-[#9B2C2C] underline cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="text-[#52606D] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Overall Progress Summary */}
      <div className="mb-6 rounded-xl border border-[#DCE2DC] bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-[#52606D]">
              Overall Curriculum Completion
            </div>
            <div className="mt-1 font-display text-3xl font-bold text-[#1F2933] tabular-nums">
              {totalSolved} <span className="text-lg font-normal text-[#52606D]">/ {levels.length} levels ({pct}%)</span>
            </div>
          </div>
        </div>

        <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#E9EEE9]">
          <div
            className="h-full bg-[#2F6B5D] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Tier Breakdown */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {TIER_METADATA.map((tier) => {
          const tierLevels = levels.filter((l) => l.tier === tier.id);
          const solvedInTier = tierLevels.filter((l) => solvedIds.has(l.id)).length;
          const tierPct = Math.round((solvedInTier / tierLevels.length) * 100);
          const firstUnsolved =
            tierLevels.find((l) => !solvedIds.has(l.id))?.id ?? tier.range[0];

          return (
            <div
              key={tier.id}
              className="flex flex-col justify-between rounded-xl border border-[#DCE2DC] bg-white p-5"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-[#52606D] tabular-nums">
                  <span>Tier {tier.id} · Levels {tier.range[0]}–{tier.range[1]}</span>
                  <span>{tier.difficulty}</span>
                </div>

                <h2 className="mt-1.5 font-display text-base font-semibold text-[#1F2933]">
                  {tier.name}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#52606D]">
                  {tier.summary}
                </p>

                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between text-xs tabular-nums">
                    <span className="font-medium text-[#1F2933]">
                      {solvedInTier} / {tierLevels.length} solved
                    </span>
                    <span className="text-[#52606D]">{tierPct}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#E9EEE9]">
                    <div
                      className="h-full bg-[#2F6B5D] transition-all duration-300"
                      style={{ width: `${tierPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-2">
                <button
                  type="button"
                  onClick={() => onSelectLevel(firstUnsolved)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2F6B5D] hover:underline underline-offset-4 cursor-pointer"
                >
                  <span>
                    {solvedInTier === tierLevels.length
                      ? `Review Tier ${tier.id} (Level ${tier.range[0]})`
                      : `Continue at Level ${firstUnsolved}`}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
};
