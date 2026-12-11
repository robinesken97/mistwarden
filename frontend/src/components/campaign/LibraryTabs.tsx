// Added for Mistwarden on 2026-12-05.
// ============================================
// LibraryTabs: the Library tab's sub-tabs, under its header
//
// Tokens · Creatures · Spells · Items · Options, and under Tokens a second row for the Token
// Manager and the Token Templates. Each opens its Library panel
// (tableChromeStore's `library`); the header above is the panel's own
// (SlideOver's PanelTabsContext). A player's Library holds the Spells and the
// Options, so a player gets the row with those two. The first row is equal
// tiles (five for the GM), 62 px tall, an icon over its label, the open one
// in the brand tint. The second is underlined text tabs on a
// line across the panel, 20 px apart, each with a 44 px touch area (touch-hit).
// Without the second row the line stays, 14 px under the tiles.
// ============================================

import { type KeyboardEvent } from 'react';
import { CircleUserRound, ScrollText, ShoppingBag, Skull, Sparkles, type LucideIcon } from 'lucide-react';
import { openLibrary, useTableChrome, type LibraryTabPanel } from '@/stores/tableChromeStore';
import { cn } from '@/utils/cn';
import { tabKeyTarget } from '@/utils/tabKeys';

interface SubTab {
  panel: LibraryTabPanel;
  label: string;
  tour?: string;
  icon?: LucideIcon;
}

const MAIN: readonly SubTab[] = [
  { panel: 'tokens', label: 'Tokens', tour: 'tool-tokens', icon: CircleUserRound },
  { panel: 'creatures', label: 'Creatures', tour: 'tool-creatures', icon: Skull },
  { panel: 'spells', label: 'Spells', tour: 'spells', icon: Sparkles },
  { panel: 'items', label: 'Items', tour: 'items', icon: ShoppingBag },
  { panel: 'options', label: 'Options', tour: 'options', icon: ScrollText },
];
/** What a player's Library holds. */
const PLAYER_PANELS: readonly LibraryTabPanel[] = ['spells', 'options'];
const TOKENS: readonly SubTab[] = [
  { panel: 'tokens', label: 'Manager' },
  { panel: 'templates', label: 'Templates', tour: 'tool-templates' },
];

const tabId = (strip: string, panel: LibraryTabPanel) => `library-tab-${strip}-${panel}`;

/**
 * Opens `panel` and keeps the focus on its sub-tab: each panel draws its own
 * header, so the row the focus was in is gone once the next panel shows.
 */
function show(strip: string, panel: LibraryTabPanel) {
  openLibrary(panel);
  requestAnimationFrame(() => document.getElementById(tabId(strip, panel))?.focus());
}

function Strip({ label, tabs, current, sub = false }: { label: string; tabs: readonly SubTab[]; current: string | null; sub?: boolean }) {
  // The arrows, Home and End move along the row and open the tab reached.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = tabKeyTarget(e.key, tabs.findIndex((t) => t.panel === current), tabs.length);
    if (next === null) return;
    e.preventDefault();
    show(label, tabs[next].panel);
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={sub ? 'flex gap-5 px-u16' : 'mx-4 grid gap-2'}
      style={sub ? undefined : { gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
    >
      {tabs.map((tab) => {
        const on = tab.panel === current;
        return (
          <button
            key={tab.panel}
            id={tabId(label, tab.panel)}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            data-tour={tab.tour}
            onClick={() => show(label, tab.panel)}
            className={cn(
              'flex items-center whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-brand',
              sub
                ? cn('touch-hit -mb-px border-b-2 pb-[9px] text-[13.5px] focus-visible:outline-offset-2', on ? 'border-brand font-semibold text-ink' : 'border-transparent font-medium text-ink-secondary hover:text-ink')
                : cn(
                    'h-[62px] min-w-0 flex-col justify-center gap-[5px] rounded-[14px] border text-[11px] @min-[360px]:text-xs focus-visible:outline-offset-2',
                    on ? 'border-brand bg-brand/18 font-semibold text-brand-ink' : 'border-ink/14 bg-ink/4 font-medium text-ink-secondary hover:bg-ink/8 hover:text-ink',
                  ),
            )}
          >
            {tab.icon && <tab.icon className="w-5 h-5 shrink-0" aria-hidden="true" />}
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export default function LibraryTabs({ isGM }: { isGM: boolean }) {
  const library = useTableChrome((s) => s.library);
  const main = library === 'templates' ? 'tokens' : library;
  const tabs = isGM ? MAIN : MAIN.filter((t) => PLAYER_PANELS.includes(t.panel));
  return (
    <div className="@container shrink-0 pb-1.5">
      <Strip label="Library" tabs={tabs} current={main} />
      <div className="mt-3.5 border-b border-moss-green/10">
        {main === 'tokens' && <Strip label="Tokens" tabs={TOKENS} current={library} sub />}
      </div>
    </div>
  );
}
