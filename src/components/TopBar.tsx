import React from 'react';

export type ActiveView = 'lab' | 'curriculum' | 'guide' | 'progress';

interface TopBarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  nextUnsolvedId: number;
  onJumpToLevel: (id: number) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onSelectView,
  nextUnsolvedId,
  onJumpToLevel,
}) => {
  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: 'lab', label: 'Lab Bench' },
    { id: 'curriculum', label: 'All 330 Levels' },
    { id: 'guide', label: 'Field Guide' },
    { id: 'progress', label: 'Progress' },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[#DFE5DF] bg-[#F4F6F4]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-8 px-6 py-3.5">
        <button
          type="button"
          onClick={() => onSelectView('lab')}
          className="font-display text-lg font-bold tracking-tight text-[#1F2933] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2F6B5D] cursor-pointer"
        >
          KubeQuest GKE
        </button>

        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2F6B5D] ${
                  isActive
                    ? 'text-[#1F2933]'
                    : 'text-[#52606D] hover:text-[#1F2933]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[15px] h-[2px] bg-[#2F6B5D]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => {
            onJumpToLevel(nextUnsolvedId);
            onSelectView('lab');
          }}
          className="rounded-lg bg-[#2F6B5D] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#25574B] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F6B5D]"
        >
          Continue Level {nextUnsolvedId}
        </button>
      </div>

      {/* Compact mobile nav row */}
      <div className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-[#E6EBE6] px-6 py-2">
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`text-xs font-medium whitespace-nowrap shrink-0 pb-0.5 cursor-pointer ${
                isActive ? 'text-[#2F6B5D] underline underline-offset-4' : 'text-[#52606D]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </header>
  );
};
