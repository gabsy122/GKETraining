import React, { useMemo, useState } from 'react';
import { CheckCircle2, Circle, Search } from 'lucide-react';
import { TIER_METADATA } from '../data/levelBuilder';
import { getDisplayTitle, isMultipleChoiceLevel } from '../utils/levelPresentation';
import type { LevelScenario, TierId } from '../types/gke';

interface CurriculumBrowserProps {
  levels: LevelScenario[];
  solvedIds: Set<number>;
  currentLevelId: number;
  onSelectLevel: (levelId: number) => void;
}

export const CurriculumBrowser: React.FC<CurriculumBrowserProps> = ({
  levels,
  solvedIds,
  currentLevelId,
  onSelectLevel,
}) => {
  const [selectedTier, setSelectedTier] = useState<'all' | TierId>('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'troubleshoot' | 'build'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unsolved' | 'solved'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredLevels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return levels.filter((lvl) => {
      if (selectedTier !== 'all' && lvl.tier !== selectedTier) return false;
      if (modeFilter !== 'all' && lvl.labMode !== modeFilter) return false;
      const isSolved = solvedIds.has(lvl.id);
      if (statusFilter === 'solved' && !isSolved) return false;
      if (statusFilter === 'unsolved' && isSolved) return false;
      if (q) {
        const visibleTitle = getDisplayTitle(lvl, isSolved);
        const haystack = `${lvl.id} ${visibleTitle} ${lvl.category} ${lvl.labMode} ${lvl.symptom} ${lvl.kubectl.podStatus} ${lvl.kubectl.gkeMode}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [levels, selectedTier, modeFilter, statusFilter, searchQuery, solvedIds]);

  return (
    <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#DFE5DF] pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1F2933]">
            {levels.length}-Level GKE Hands-On Curriculum
          </h1>
          <p className="mt-1 text-sm text-[#52606D]">
            Levels 1–150 cover core Kubernetes &amp; GKE fundamentals (Easy → Medium), including node pools and multi-node balancing. Levels 151–{levels.length} continue into advanced and deep-dive topics.
          </p>
        </div>

        <div className="text-xs text-[#52606D] tabular-nums">
          Showing <strong className="font-semibold text-[#1F2933]">{filteredLevels.length}</strong> of {levels.length} levels
        </div>
      </div>

      {/* Tier selector cards */}
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {TIER_METADATA.map((tier) => {
          const tierLevels = levels.filter((l) => l.tier === tier.id);
          const tierSolved = tierLevels.filter((l) => solvedIds.has(l.id)).length;
          const active = selectedTier === tier.id;

          return (
            <button
              key={tier.id}
              type="button"
              onClick={() => setSelectedTier(active ? 'all' : tier.id)}
              className={`rounded-xl border p-3.5 text-left transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F6B5D] ${
                active
                  ? 'border-[#2F6B5D] bg-[#EEF5F2]'
                  : 'border-[#DCE2DC] bg-white hover:border-[#B8C4B8]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#52606D] tabular-nums">
                <span>Tier {tier.id} · L{tier.range[0]}–{tier.range[1]}</span>
                <span>{tierSolved}/{tierLevels.length}</span>
              </div>
              <div className="mt-1 font-display text-xs font-semibold text-[#1F2933] truncate">
                {tier.name}
              </div>
              <div className="mt-0.5 text-[11px] text-[#52606D]">
                {tier.difficulty}
              </div>
            </button>
          );
        })}
      </div>

      {/* Search, Mode & Status Filters */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#DCE2DC] bg-white p-1">
            {([
              { id: 'all', label: 'All Types' },
              { id: 'troubleshoot', label: 'Troubleshoot' },
              { id: 'build', label: 'Build & Deploy' },
            ] as const).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setModeFilter(m.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  modeFilter === m.id
                    ? 'bg-[#2F6B5D] text-white'
                    : 'text-[#52606D] hover:text-[#1F2933]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#DCE2DC] bg-white p-1">
            {(['all', 'unsolved', 'solved'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  statusFilter === status
                    ? 'bg-[#2F6B5D] text-white'
                    : 'text-[#52606D] hover:text-[#1F2933]'
                }`}
              >
                {status}
              </button>
            ))}
          </div>

          {selectedTier !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedTier('all')}
              className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[#2F6B5D] hover:bg-[#F2F7F5] cursor-pointer"
            >
              Show All Tiers
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-80">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Pod, PVC, NEG, Autopilot, 137..."
            aria-label="Search levels"
            className="w-full rounded-lg border border-[#DCE2DC] bg-white py-2 pl-9 pr-3 text-xs text-[#1F2933] placeholder-[#7B8794] focus:border-[#2F6B5D] focus:outline-none"
          />
        </div>
      </div>

      {/* Level List */}
      {filteredLevels.length === 0 ? (
        <div className="rounded-xl border border-[#DCE2DC] bg-white p-8 text-center text-sm text-[#52606D]">
          No levels matched your search or filter. Try clearing your filter criteria.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredLevels.map((lvl) => {
            const solved = solvedIds.has(lvl.id);
            const isCurrent = lvl.id === currentLevelId;

            return (
              <button
                key={lvl.id}
                type="button"
                onClick={() => onSelectLevel(lvl.id)}
                className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F6B5D] ${
                  isCurrent
                    ? 'border-[#2F6B5D] bg-[#F2F7F5]'
                    : 'border-[#DCE2DC] bg-white hover:border-[#B5C4B9]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[#52606D]">
                    <span className="font-mono font-medium tabular-nums">
                      Level {lvl.id} · {lvl.difficulty} · {lvl.kubectl.gkeMode}
                    </span>
                    {solved ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#1E5E3A] shrink-0">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Solved</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#64748B] shrink-0">
                        <Circle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Open</span>
                      </span>
                    )}
                  </div>

                  <h2 className="mt-1.5 font-display text-sm font-semibold text-[#1F2933]">
                    {getDisplayTitle(lvl, solved)}
                  </h2>

                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#52606D]">
                    {lvl.symptom}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[#EEF1EE] pt-2.5 text-[11px] text-[#52606D]">
                  <span>{lvl.labMode === 'build' ? 'Build & Deploy' : lvl.category}</span>
                  <span className="font-mono text-[#323F4B]">
                    {lvl.labMode === 'build'
                      ? 'Task'
                      : solved
                        ? lvl.kubectl.podStatus
                        : isMultipleChoiceLevel(lvl)
                          ? 'Multiple Choice'
                          : 'Troubleshoot'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
};
