import { MessageCircle, Dices, ListOrdered, PlayCircle, NotebookPen, Images, Users, Map as MapIcon, LibraryBig, BookOpen, type LucideIcon } from 'lucide-react';
import type { LibraryPanel } from '@/stores/tableChromeStore';

/**
 * The session panels (`SessionPanels.tsx`), in the order their tabs show
 * them. The rail's tab bar takes its tabs from here and the game store keeps
 * the open one (`sessionTab`), so a list of tabs is written once.
 */
export const SESSION_TABS = ['chat', 'dice', 'initiative', 'notes', 'gallery', 'session'] as const;

export type SessionTab = (typeof SESSION_TABS)[number];

/**
 * Each panel's name and icon, as the rail's tabs show them; the compact
 * layout's bar and its More list name them the same.
 */
export const SESSION_TAB_LOOKS: Record<SessionTab, { label: string; icon: LucideIcon }> = {
  chat: { label: 'Chat', icon: MessageCircle },
  dice: { label: 'Dice', icon: Dices },
  initiative: { label: 'Initiative', icon: ListOrdered },
  // Its own tab rather than a widget under Session: long-form writing needs the
  // full height of the rail, and people come back to it constantly during play.
  notes: { label: 'Notes', icon: NotebookPen },
  // Mistwarden, 2026-11-27: pictures the GM shows to players.
  gallery: { label: 'Gallery', icon: Images },
  session: { label: 'Session', icon: PlayCircle },
};

/**
 * The wide layout's tab column (DesktopTable.tsx), top to bottom, and the
 * dock's row, left to right, in groups with a thin line between them: play
 * (Party, Initiative, Dice, Chat), reading (Notes, Gallery), the GM's prep
 * (Scenes, Library), reference (Documents), and last the Table. Session is
 * named Table there. Scenes, Library and Documents are not session panels:
 * each shows a Library panel (tableChromeStore's `library`), so none is
 * stored as the open tab, and a phone keeps them in ⋯ (seven tabs fill its row).
 */
export const WIDE_TABS = ['party', 'initiative', 'dice', 'chat', 'notes', 'gallery', 'scenes', 'library', 'documents', 'session'] as const;

export type WideTab = (typeof WIDE_TABS)[number];

/** Each tab's group; a line is drawn where the group changes. */
export const WIDE_TAB_GROUP: Record<WideTab, number> = {
  party: 0, initiative: 0, dice: 0, chat: 0, notes: 1, gallery: 1, scenes: 2, library: 2, documents: 3, session: 4,
};

export const WIDE_TAB_LOOKS: Record<WideTab, { label: string; icon: LucideIcon }> = {
  ...SESSION_TAB_LOOKS,
  party: { label: 'Party', icon: Users },
  session: { label: 'Table', icon: PlayCircle },
  scenes: { label: 'Scenes', icon: MapIcon },
  library: { label: 'Library', icon: LibraryBig },
  documents: { label: 'Documents', icon: BookOpen },
};

/**
 * The line under each tab panel's title (PanelHeader's tall header): one for
 * everyone, or the GM's and a player's where what they see differs.
 */
const WIDE_TAB_SUBTITLES: Record<WideTab, string | { gm: string; player: string }> = {
  party: 'Players and their characters',
  initiative: 'Turn order of the encounter',
  dice: 'Rolls and the roll log',
  chat: 'Messages at the table',
  // PersonalNotes: private to their writer. What everyone reads, the GM's lore included, is on the Documents tab.
  notes: 'Your notes and sessions',
  gallery: { gm: 'Pictures to show the table', player: 'Pictures the DM shows you' },
  scenes: 'Maps of this campaign',
  library: "Your campaign's collection",
  documents: { gm: 'Lore, handouts and rules', player: 'What the DM shares with the table' },
  // The time of day for everyone, the session controls the GM's alone, the recaps everyone's.
  session: { gm: 'Time of day, sessions and recaps', player: 'Time of day and session recaps' },
};

export function wideTabSubtitle(tab: WideTab, isGM: boolean): string {
  const line = WIDE_TAB_SUBTITLES[tab];
  return typeof line === 'string' ? line : isGM ? line.gm : line.player;
}

/** The tabs that show a Library panel rather than a session panel. */
export const LIBRARY_TABS: readonly WideTab[] = ['scenes', 'library', 'documents'];

/**
 * The tabs `layout` shows: Scenes only for the GM; a player's Library holds
 * the Spells and Options. On a phone the Library tabs stay in ⋯.
 */
export function wideTabsFor(isGM: boolean, phone: boolean): readonly WideTab[] {
  return WIDE_TABS.filter((tab) => (phone ? !LIBRARY_TABS.includes(tab) : isGM || tab !== 'scenes'));
}

/** The tab that shows `library`: Scenes, Documents, or Library for the rest (a template under Tokens). */
export function tabOfLibrary(library: LibraryPanel | null): WideTab | null {
  if (library === null) return null;
  return library === 'scenes' || library === 'documents' ? library : 'library';
}

/**
 * The Chat tab's badge for `count` unread messages: what it shows, at most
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
