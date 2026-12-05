// Added for Mistwarden on 2026-12-05.
// ============================================
// LibraryTabs: the Library tab's sub-tabs, under its header
//
// Tokens · Creatures · Spells · Items, and under Tokens a second row for the Token
// Manager and the Token Templates. Each opens its Library panel
// (tableChromeStore's `library`); the header above is the panel's own
// (SlideOver's PanelTabsContext). A player's Library holds the Spells alone,
// so a player gets no row. The first row is the character sheet's tab bar
// (SheetTabs, underline variant): text tabs, the open one underlined, here
// sharing the row's width so it ends flush, each as wide as its label and
// an equal share of what is left: four equal ones would cut "Creatures" in
// the 288 px a 1024 px screen's panel gives them. The
// second is smaller, a compact segmented control set in under it, 32 px tall
// with a 44 px touch area (touch-hit).
// ============================================

import { type KeyboardEvent } from 'react';
import { openLibrary, useTableChrome, type LibraryTabPanel } from '@/stores/tableChromeStore';
import { cn } from '@/utils/cn';
import { tabKeyTarget } from '@/utils/tabKeys';

interface SubTab {
  panel: LibraryTabPanel;
  label: string;
  tour?: string;
}

const MAIN: readonly SubTab[] = [
  { panel: 'tokens', label: 'Tokens', tour: 'tool-tokens' },
  { panel: 'creatures', label: 'Creatures', tour: 'tool-creatures' },
  { panel: 'spells', label: 'Spells', tour: 'spells' },
  { panel: 'items', label: 'Items', tour: 'items' },
];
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
      className={sub ? 'grid grid-flow-col auto-cols-fr gap-0.5 rounded-lg bg-ink/5 p-0.5' : 'flex gap-1 border-b-2 border-ink/10 bg-ink/5 px-u16'}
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
                ? cn('touch-hit h-7 justify-center rounded-md px-3 text-xs focus-visible:outline-offset-1', on ? 'bg-brand/20 font-semibold text-brand-ink ring-1 ring-inset ring-brand/50' : 'font-medium text-ink-secondary hover:text-ink')
                : cn('flex-auto justify-center px-1.5 py-3 font-medium focus-visible:-outline-offset-2', on ? '-mb-0.5 border-b-2 border-brand bg-paper text-ink' : 'text-ink-secondary hover:bg-ink/10 hover:text-ink'),
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export default function LibraryTabs({ isGM }: { isGM: boolean }) {
  const library = useTableChrome((s) => s.library);
  if (!isGM) return null;
  const main = library === 'templates' ? 'tokens' : library;
  return (
    <div className="shrink-0">
      <Strip label="Library" tabs={MAIN} current={main} />
      {main === 'tokens' && (
        <div className="border-b border-ink/10 px-u16 py-u8">
          <Strip label="Tokens" tabs={TOKENS} current={library} sub />
        </div>
      )}
    </div>
  );
}
