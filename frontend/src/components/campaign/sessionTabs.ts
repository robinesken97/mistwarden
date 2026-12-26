import { Dices, ListOrdered, PlayCircle, NotebookPen, Images, Users, Map as MapIcon, LibraryBig, UserRound, type LucideIcon } from 'lucide-react';
import type { TableLayout } from '@/constants/layout';
import type { LibraryPanel } from '@/stores/tableChromeStore';

/**
 * The session panels (`SessionPanels.tsx`), in the order their tabs show
 * them. The rail's tab bar takes its tabs from here and the game store keeps
 * the open one (`sessionTab`), so a list of tabs is written once.
 */
export const SESSION_TABS = ['log', 'initiative', 'notes', 'handouts', 'session'] as const;

export type SessionTab = (typeof SESSION_TABS)[number];

/**
 * Each panel's name and icon, as the rail's tabs show them; the compact
 * layout's bar and its More list name them the same.
 */
export const SESSION_TAB_LOOKS: Record<SessionTab, { label: string; icon: LucideIcon }> = {
  // Rolls and messages in one list (log/LogPanel.tsx).
  log: { label: 'Log', icon: Dices },
  initiative: { label: 'Initiative', icon: ListOrdered },
  // Its own tab rather than a widget under Session: long-form writing needs the
  // full height of the rail, and people come back to it constantly during play.
  notes: { label: 'Notes', icon: NotebookPen },
  // Pictures, documents and lore the GM shows to players (HandoutsPanel.tsx).
  handouts: { label: 'Handouts', icon: Images },
  session: { label: 'Session', icon: PlayCircle },
};

/**
 * The wide layout's tab column (DesktopTable.tsx), top to bottom, and the
 * dock's row, left to right, in groups with a thin line between them: Sheet, Party,
 * play (Initiative, Log), reading (Notes, Handouts), the GM's prep (Scenes,
 * Library) and last the Session. Scenes and Library are not session panels:
 * each shows a Library panel (tableChromeStore's `library`), so neither is
 * stored as the open tab, and the GM's phone keeps them in ⋯.
 */
export const WIDE_TABS = ['sheet', 'party', 'initiative', 'log', 'notes', 'handouts', 'scenes', 'library', 'session'] as const;

export type WideTab = (typeof WIDE_TABS)[number];

/** Each tab's group; a line is drawn where the group changes. */
export const WIDE_TAB_GROUP: Record<WideTab, number> = {
  sheet: 0, party: 0, initiative: 1, log: 1, notes: 2, handouts: 2, scenes: 3, library: 3, session: 4,
};

export const WIDE_TAB_LOOKS: Record<WideTab, { label: string; icon: LucideIcon }> = {
  ...SESSION_TAB_LOOKS,
  // The rail draws the shown character's ring in its place (DesktopTable).
  sheet: { label: 'Sheet', icon: UserRound },
  party: { label: 'Party', icon: Users },
  scenes: { label: 'Scenes', icon: MapIcon },
  library: { label: 'Library', icon: LibraryBig },
};

/**
 * The line under each tab panel's title (PanelHeader's tall header): one for
 * everyone, or the GM's and a player's where what they see differs.
 */
const WIDE_TAB_SUBTITLES: Record<WideTab, string | { gm: string; player: string }> = {
  sheet: { gm: 'A character of this campaign', player: 'Your character' },
  party: 'Players and their characters',
  initiative: 'Turn order of the encounter',
  log: 'Rolls and messages',
  // PersonalNotes: private to their writer. What everyone reads, the GM's lore included, is in Handouts.
  notes: 'Your notes and sessions',
  handouts: { gm: 'What you show your players', player: 'What the DM shows you' },
  scenes: 'Maps of this campaign',
  library: "Your campaign's collection",
  // The time of day for everyone, the session controls the GM's alone, the recaps everyone's.
  session: 'Time of day and sessions',
};

export function wideTabSubtitle(tab: WideTab, isGM: boolean, layout?: TableLayout): string | undefined {
  // A phone's sheet keeps its head short: these lines only describe.
  if (layout === 'phone') return undefined;
  const line = WIDE_TAB_SUBTITLES[tab];
  return typeof line === 'string' ? line : isGM ? line.gm : line.player;
}

/** The tabs that show a Library panel rather than a session panel. */
export const LIBRARY_TABS: readonly WideTab[] = ['scenes', 'library'];

/**
 * The tabs `layout` shows: Scenes and Session only for the GM (a player reads
 * the past sessions in Notes and the time of day in the top bar); a player's
 * Library holds the Spells and Options. The GM's phone keeps both Library tabs
 * in ⋯. `sheet`: a player's or the GM's, in a 5E campaign (the other systems open in a window).
 */
export function wideTabsFor(isGM: boolean, phone: boolean, sheet: boolean): readonly WideTab[] {
  return WIDE_TABS.filter((tab) => tab === 'sheet' ? sheet : (isGM ? !phone || !LIBRARY_TABS.includes(tab) : tab !== 'scenes' && tab !== 'session'));
}

/** The tab that shows `library`: Scenes, or Library for the rest (a template under Tokens). */
export function tabOfLibrary(library: LibraryPanel | null): WideTab | null {
  if (library === null || library === 'documents') return null;
  return library === 'scenes' ? library : 'library';
}

/**
 * The Log tab's badge for `count` unread messages: what it shows, at most
 * "9+", and what it is called. The rail's tab and the compact layout's bar
 * both show it.
 */
export function unreadBadge(count: number): { text: string; label: string } {
  return { text: count > 9 ? '9+' : String(count), label: `${count} unread messages` };
}

/** Whether a stored value names a session panel. */
export function isSessionTab(value: unknown): value is SessionTab {
  return SESSION_TABS.some((tab) => tab === value);
}
