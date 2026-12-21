/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import { CurriculumBrowser } from './components/CurriculumBrowser';
import { FieldGuide } from './components/FieldGuide';
import { LabBench } from './components/LabBench';
import { ProgressView } from './components/ProgressView';
import { TopBar, type ActiveView } from './components/TopBar';
import { ALL_LEVELS, getLevelById } from './data/allLevels';

const SOLVED_STORAGE_KEY = 'kubequest_gke_solved_v1';
const CURRENT_LEVEL_KEY = 'kubequest_gke_current_level_v1';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('lab');

  const [solvedIds, setSolvedIds] = useState<Set<number>>(() => {
    try {
      const raw = localStorage.getItem(SOLVED_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set<number>(parsed.filter((n) => typeof n === 'number'));
        }
      }
    } catch {
      // Ignore storage errors in sandboxed contexts
    }
    return new Set<number>();
  });

  const [currentLevelId, setCurrentLevelId] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(CURRENT_LEVEL_KEY);
      if (raw) {
        const parsed = parseInt(raw, 10);
        if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= ALL_LEVELS.length) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage errors
    }
    return 1;
  });

  useEffect(() => {
    try {
      localStorage.setItem(SOLVED_STORAGE_KEY, JSON.stringify([...solvedIds]));
    } catch {
      // Ignore storage errors
    }
  }, [solvedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(CURRENT_LEVEL_KEY, String(currentLevelId));
    } catch {
      // Ignore storage errors
    }
  }, [currentLevelId]);

  const nextUnsolvedId = useMemo(() => {
    const found = ALL_LEVELS.find((l) => !solvedIds.has(l.id));
    return found ? found.id : ALL_LEVELS[ALL_LEVELS.length - 1].id;
  }, [solvedIds]);

  const currentLevel = useMemo(() => getLevelById(currentLevelId), [currentLevelId]);

  const handleSelectLevel = (id: number) => {
    setCurrentLevelId(id);
    setActiveView('lab');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleMarkSolved = (id: number) => {
    setSolvedIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const handleResetProgress = () => {
    setSolvedIds(new Set<number>());
    setCurrentLevelId(1);
  };

  return (
    <div className="min-h-screen bg-[#F4F6F4] text-[#1F2933] flex flex-col">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        nextUnsolvedId={nextUnsolvedId}
        onJumpToLevel={handleSelectLevel}
      />

      <div className="flex-1">
        {activeView === 'lab' && (
          <LabBench
            level={currentLevel}
            isSolved={solvedIds.has(currentLevel.id)}
            totalLevels={ALL_LEVELS.length}
            solvedCount={solvedIds.size}
            onMarkSolved={handleMarkSolved}
            onSelectLevel={handleSelectLevel}
            onBrowseAll={() => setActiveView('curriculum')}
          />
        )}

        {activeView === 'curriculum' && (
          <CurriculumBrowser
            levels={ALL_LEVELS}
            solvedIds={solvedIds}
            currentLevelId={currentLevelId}
            onSelectLevel={handleSelectLevel}
          />
        )}

        {activeView === 'guide' && (
          <FieldGuide onOpenLevel={handleSelectLevel} />
        )}

        {activeView === 'progress' && (
          <ProgressView
            levels={ALL_LEVELS}
            solvedIds={solvedIds}
            onSelectLevel={handleSelectLevel}
            onResetProgress={handleResetProgress}
          />
        )}
      </div>

      <footer className="border-t border-[#DFE5DF] bg-[#F4F6F4] py-4 text-center text-xs text-[#52606D]">
        KubeQuest GKE · {ALL_LEVELS.length} Hands-On Kubernetes &amp; GKE Troubleshooting, Build, and Node Pool Labs
      </footer>
    </div>
  );
}
