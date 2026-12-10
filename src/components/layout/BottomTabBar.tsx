import * as React from 'react';
import { Backpack, BookOpen, Sparkles, Swords, User, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AppTab } from '@/store/appStore';

interface TabConfig {
  id: AppTab;
  label: string;
  Icon: LucideIcon;
}

const TABS: TabConfig[] = [
  { id: 'overview', label: 'Sheet', Icon: User },
  { id: 'actions', label: 'Actions', Icon: Swords },
  { id: 'spells', label: 'Spells', Icon: Sparkles },
  { id: 'inventory', label: 'Gear', Icon: Backpack },
  { id: 'compendium', label: 'Lore', Icon: BookOpen },
];

export interface BottomTabBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
}

export function BottomTabBar({
  activeTab,
  onSelectTab,
}: BottomTabBarProps): React.JSX.Element {
  const buttonRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = TABS.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = TABS[nextIndex];
      if (targetTab) {
        onSelectTab(targetTab.id);
        buttonRefs.current[nextIndex]?.focus();
      }
    }
  };

  return (
    <nav
      aria-label="Primary Navigation"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-30 px-3 pb-[max(0.5rem,calc(env(safe-area-inset-bottom)-10px))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] lg:pointer-events-auto lg:static lg:order-2 lg:z-auto lg:shrink-0 lg:border-b lg:border-[var(--fantasy-border-outer)] lg:bg-[#171412]/95 lg:px-0 lg:pb-0 lg:pl-[env(safe-area-inset-left)] lg:pr-[env(safe-area-inset-right)] lg:shadow-[0_4px_14px_rgba(0,0,0,0.4)]"
    >
      <div
        role="tablist"
        aria-orientation="horizontal"
        aria-label="App Sections"
        className="pointer-events-auto mx-auto grid max-w-md grid-cols-5 gap-1 rounded-[3px] border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)]/95 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.85),0_0_0_1px_rgba(0,0,0,0.85),inset_0_1px_0_var(--fantasy-border-inner)] backdrop-blur-md md:max-w-xl lg:flex lg:max-w-6xl lg:items-center lg:gap-1.5 lg:rounded-none lg:border-0 lg:bg-transparent lg:px-6 lg:py-1.5 lg:shadow-none lg:backdrop-blur-none"
      >
        {TABS.map(({ id, label, Icon }, index) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              id={`app-tab-${id}`}
              type="button"
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              aria-controls={`app-tabpanel-${id}`}
              aria-label={label}
              onClick={() => onSelectTab(id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={cn(
                'relative flex min-h-[48px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-[2px] border px-1 py-1.5 text-[11px] font-semibold tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation lg:min-h-[40px] lg:flex-row lg:gap-2 lg:px-4 lg:py-1.5',
                isActive
                  ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)] shadow-[inset_0_1px_0_rgba(255,244,214,0.16),inset_0_-1px_0_rgba(0,0,0,0.75)]'
                  : 'border-transparent text-[var(--fantasy-muted)] hover:border-[var(--fantasy-border-outer)]/50 hover:bg-white/5 hover:text-foreground',
              )}
            >
              <Icon className="h-5 w-5 shrink-0 lg:h-4 lg:w-4" strokeWidth={isActive ? 2.25 : 1.75} />
              <span className="font-fantasy truncate text-[10px] font-bold uppercase leading-none lg:text-xs">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
