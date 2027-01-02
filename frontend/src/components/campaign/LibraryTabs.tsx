// Added for Mistwarden on 2026-12-05.
// ============================================
// LibraryTabs: the Library tab's sub-tabs, under its header
//
// Tokens · Creatures · Spells · Items · Options · Tables as the sheet's tab bar
// (HeadTabs), and under Tokens a segment switch for the Token Manager and the
// saved tokens (token templates). Each opens its Library panel (tableChromeStore's
// `library`); the header above is the panel's own (SlideOver's
// PanelTabsContext). A player's Library holds the Spells and the Options.
// ============================================

import { Dices, ScrollText, Skull, Sparkles, type LucideIcon } from 'lucide-react';
import { useLayoutEffect } from 'react';
import HeadTabs from '@/components/sheet-head/HeadTabs';
import { LibrarySegments } from './LibraryControls';
import { LIBRARY_ICONS } from './libraryIcons';
import { openLibrary, useTableChrome, type LibraryTabPanel } from '@/stores/tableChromeStore';

interface SubTab {
  id: LibraryTabPanel;
  label: string;
  tour: string;
  icon: LucideIcon;
}

const MAIN: SubTab[] = [
  { id: 'tokens', label: 'Tokens', tour: 'tool-tokens', icon: LIBRARY_ICONS.tokens },
  { id: 'creatures', label: 'Creatures', tour: 'tool-creatures', icon: Skull },
  { id: 'spells', label: 'Spells', tour: 'spells', icon: Sparkles },
  { id: 'items', label: 'Items', tour: 'items', icon: LIBRARY_ICONS.items },
  { id: 'options', label: 'Options', tour: 'options', icon: ScrollText },
  { id: 'tables', label: 'Tables', tour: 'tables', icon: Dices },
];
/** What a player's Library holds. */
const PLAYER_PANELS: readonly LibraryTabPanel[] = ['spells', 'options'];

/** The tab the focus goes to once its panel shows; null: none was pressed. */
let focusNext: LibraryTabPanel | null = null;
// Closed before that panel came: what opens it later has the focus elsewhere.
useTableChrome.subscribe((s) => { if (!s.library) focusNext = null; });

/**
 * Opens `panel` and keeps the focus on its tab: each panel draws its own
 * header, so the row the focus was in is gone once the next panel shows,
 * which may take longer than a frame.
 */
function show(panel: LibraryTabPanel) {
  if (useTableChrome.getState().library !== panel) focusNext = panel;
  openLibrary(panel);
}

export default function LibraryTabs({ isGM }: { isGM: boolean }) {
  const library = useTableChrome((s) => s.library ?? s.libraryLeaving);
  // The strip is drawn in the Library tab alone, never over Scenes or Documents.
  const main = (library === 'templates' ? 'tokens' : library) as LibraryTabPanel;
  // The row of the panel that now shows, not the one whose tab was pressed.
  useLayoutEffect(() => {
    const next = focusNext;
    focusNext = null;
    // Lost with the row it was in, unless it has gone on to another place meanwhile.
    if (next && (!document.activeElement || document.activeElement === document.body)) document.getElementById(`library-tab-${next}`)?.focus();
  }, []);
  const tabs = isGM ? MAIN : MAIN.filter((t) => PLAYER_PANELS.includes(t.id));
  return (
    <div className="shrink-0">
      <HeadTabs id="library" label="Library" tabs={tabs} active={main} onSelect={show} flush controls={null}
        // Six equal parts are narrower than "Creatures" on a phone: each tab takes its word's width and a share of the rest.
        className={isGM ? 'grid-cols-[repeat(6,auto)]!' : undefined} />
      {main === 'tokens' && (
        // Until the Scenes panel lists the map's tokens (approved sketch), the Token Manager stays here beside the saved tokens.
        <LibrarySegments label="Tokens" id="library-tokens" value={library === 'templates' ? 'templates' : 'tokens'}
          options={[['tokens', 'Manager'], ['templates', 'Saved tokens']]} onChange={openLibrary} />
      )}
    </div>
  );
}
