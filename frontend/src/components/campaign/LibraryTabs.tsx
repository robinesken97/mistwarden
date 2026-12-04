// Added for Mistwarden on 2026-12-05.
// ============================================
// LibraryTabs: the Library tab's sub-tabs, under its header
//
// Tokens · Creatures · Spells, and under Tokens a second row for the Token
// Manager and the Token Templates. Each opens its Library panel
// (tableChromeStore's `library`); the header above is the panel's own
// (SlideOver's PanelTabsContext). A player's Library holds the Spells alone,
// so a player gets no row. The segments are ChoiceSegments' look: equal
// columns in a tinted track, 32 px with a mouse and 44 on a touch screen.
// ============================================

import { type KeyboardEvent } from 'react';
import { openLibrary, useTableChrome, type LibraryTabPanel } from '@/stores/tableChromeStore';
import { cn } from '@/utils/cn';

interface SubTab {
  panel: LibraryTabPanel;
  label: string;
  tour?: string;
}

const MAIN: readonly SubTab[] = [
  { panel: 'tokens', label: 'Tokens', tour: 'tool-tokens' },
  { panel: 'creatures', label: 'Creatures', tour: 'tool-creatures' },
  { panel: 'spells', label: 'Spells', tour: 'spells' },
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

function Strip({ label, tabs, current }: { label: string; tabs: readonly SubTab[]; current: string | null }) {
  // The arrows, Home and End move along the row and open the tab reached.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex((t) => t.panel === current);
    const next = e.key === 'ArrowLeft' ? (at - 1 + tabs.length) % tabs.length
      : e.key === 'ArrowRight' ? (at + 1) % tabs.length
        : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    show(label, tabs[next].panel);
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="grid grid-flow-col auto-cols-fr gap-1 rounded-xl bg-ink/5 p-1">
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
              'flex h-8 pointer-coarse:h-11 min-w-0 items-center justify-center rounded-lg px-3 text-sm whitespace-nowrap transition-[color,background-color,box-shadow]',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
              on ? 'bg-brand/20 font-semibold text-brand-ink ring-1 ring-inset ring-brand/50 shadow-[0_1px_2px_rgb(0_0_0/0.25)]' : 'font-medium text-ink-muted hover:text-ink',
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
    <div className="flex shrink-0 flex-col gap-u8 border-b border-ink/10 px-u16 py-u8">
      <Strip label="Library" tabs={MAIN} current={main} />
      {main === 'tokens' && <Strip label="Tokens" tabs={TOKENS} current={library} />}
    </div>
  );
}
