// ============================================
// Where the wide layout's top bar lets the map put its own controls.
//
// As player and the ⋯ menu's Mapmaker row run on the map's state (MapCanvas:
// the preview, Paint), so the map draws them and portals them into these
// elements, which the top bar (DesktopTable.tsx) registers while it shows
// them. Null: nowhere to draw them, as on the compact layout.
// ============================================

import { create } from 'zustand';
import { optionalStorage } from '@/utils/optionalStorage';

/**
 * A Library panel, shown in the panel slot (wide) or a sheet (compact): Scenes, the Library tab's five, Options and Tables.
 * 'documents' is only read from an earlier visit's storage: DesktopTable shows the Handouts tab for it.
 */
export type LibraryPanel = 'scenes' | 'tokens' | 'creatures' | 'templates' | 'spells' | 'items' | 'options' | 'tables' | 'documents';

/** The Library tab's panels; Token Templates sits under Tokens. */
export type LibraryTabPanel = Extract<LibraryPanel, 'tokens' | 'creatures' | 'templates' | 'spells' | 'items' | 'options' | 'tables'>;

/** What lies over each side of the map (top cards, rail and open panel, tools, the dock, safe areas), in CSS px. */
export interface MapCover { top: number; right: number; bottom: number; left: number }
export const NO_COVER: MapCover = { top: 0, right: 0, bottom: 0, left: 0 };

/** Said where something that would act as the DM is off while the DM looks through a player's eyes. */
export const PREVIEW_OFF = 'Off while you look as a player.';

interface TableChromeState {
  /** The top bar's place for As player ▾, between AI and ⋯. */
  asPlayerSlot: HTMLElement | null;
  /** The ⋯ menu's place for the Mapmaker row, its first row, while the menu is open. */
  mapmakerSlot: HTMLElement | null;
  /** The open panel's header, where its count and actions go (Chat, Dice), and which tab it shows. */
  panelHeader: { tab: string; el: HTMLElement } | null;
  /** The middle of what the screen shows of the map, in map pixels, for what is placed on it (map/placeSpot.ts); null: no map on screen. */
  mapCentre: (() => { x: number; y: number } | null) | null;
  /** Where the tokens of these names stand in the map's view, each with its hit points and its name, in CSS px from its corner (map/placeSpot.ts); null: no map on screen. */
  tokenBoxes: ((names: readonly string[]) => Array<{ x: number; y: number; width: number; height: number }>) | null;
  /** How much of the map is covered: it keeps its size and view under the cover, fits and follows in what is left, and its controls stand clear of it. */
  mapCover: MapCover;
  /** How far down the window the map begins: under a line over the whole page (two-factor, backup codes). For what is placed on the window and not on the map. */
  mapTop: number;
  /** The height a banner floating under the top cards takes, its gap included; 0: none. Part of the map's cover on top. */
  banner: number;
  /** The same for the travel pace's card under it (PaceCard). */
  pace: number;
  /** How far up from the window's foot the floating notices reach (TableNoticeHost); 0: none. */
  notices: number;
  /** How far down from the window's top the notices reach while they stand under the top cards, over what is held open below them; 0: at the foot. */
  stackFoot: number;
  /** The height a notice (ToastContainer) takes at the top of the card column, its gap included; 0: none, or it stands in the top cards' row. */
  toastRoom: number;
  /** Where it begins from the window's left, for what gives way only where it stands under it. */
  toastLeft: number;
  /** A notice that stays until it is answered is up (ToastContainer), wherever it stands. */
  toastWaits: boolean;
  /** On a phone away from the table, the place under the page's top cards (FrameTop) where a notice that stays stands and pushes the page down. */
  toastSlot: HTMLElement | null;
  /** The height the strip of an encounter in sight (SpottedStrip) takes under the top cards, its gap included; 0: none. */
  stripRoom: number;
  /** An upright phone's video player, its gap included: kept free under the top cards, so it stays on screen above any number of cards. */
  videoRoom: number;
  /** An upright phone's panel while it is its head alone on the waiting cards: the cards' foot above the tabs, and the height the head takes over them. */
  sheetHead: { foot: number; height: number } | null;
  /** The free width between the two top cards, in window px, where a notice stands in their row; null: no such room. */
  headerRoom: { top: number; left: number; right: number } | null;
  /** How many prompt cards are up (TableNotice): while any waits, a stat block is its head alone. */
  waiting: number;
  /** A phone's place for that head, over the cards in the stack. */
  noticeHeadSlot: HTMLElement | null;
  /** A phone's or tablet's dock panel is open: its sheet lies over the map from below, the map tools too. */
  sheetUp: boolean;
  /** An open sheet that leaves the map tools' strip free: the cover from below in that strip (the tabs); else null. */
  toolbarFoot: number | null;
  /** The DM looks at the map as a player (MapCanvas): what is told to the DM alone steps aside. */
  playerPreview: boolean;
  /** The wide layout's tab rail: its left edge, its width and the height left under it, for the square under the pointer; null: no tab rail. */
  tabCorner: { left: number; width: number; room: number } | null;
  /** The map rail's width while it stands (MapCanvas); 0: none. */
  rail: number;
  /** The Library panel shown in the panel slot or the sheet, in place of the tab panels; null: none. */
  library: LibraryPanel | null;
  /** The Library panel just closed, still drawn while its card or sheet goes (DesktopTable); null: none. */
  libraryLeaving: LibraryPanel | null;
  /** The Library tab's panel last shown, which the tab opens again; null: none yet this visit. */
  libraryTab: LibraryTabPanel | null;
  /** What a Library panel's close does on the wide layout: back to the tab under it, or fold the panel; null: an X (compact sheet). */
  libraryClose: { back: string } | 'fold' | null;
  /** The Party tab is on screen. Off it, it lives on (tableHosts.tsx), but a number typed there and never applied goes. */
  partyShown: boolean;
  /** The character sheet is on screen. Off it, it lives on too, and its death saves are the table's notice again. */
  sheetShown: boolean;
  /** The sheet's place for the panel's fold button, in its head; null: no sheet drawn, so the panel has a head of its own. */
  sheetFoldSlot: HTMLElement | null;
  /** The place for the sheet's target bar where the sheet itself does not show (TargetFoot); null: it stands in the sheet's foot. */
  targetFootSlot: HTMLElement | null;
  /** The same at the foot of a creature's block, set by the block whose action is under way (CreatureFoot); null: none shows. */
  creatureFoot: HTMLElement | null;
  /** Counts the presses on a phone's bottom tabs: the token editor, which lies over them, closes on one. */
  tabPresses: number;
  /** The top bar's Atmosphere card is open (TimeOfDayMenu): on the wide layout it stands where a tab's panel does. */
  atmosphere: boolean;
}

/**
 * Where this browser remembers the Library panel and the Library tab's last
 * one, as it remembers the session tab: iPad Safari reloads a page it pushed
 * out of memory, and the table should come back as it was.
 */
export const LIBRARY_KEY = 'mistwarden.library';

const LIBRARY_PANELS: readonly LibraryPanel[] = ['scenes', 'tokens', 'creatures', 'templates', 'spells', 'items', 'options', 'tables', 'documents'];
const isLibraryPanel = (value: unknown): value is LibraryPanel => LIBRARY_PANELS.includes(value as LibraryPanel);
const isLibraryTabPanel = (value: unknown): value is LibraryTabPanel => isLibraryPanel(value) && value !== 'scenes' && value !== 'documents';

/** The remembered Library panels; whatever cannot be read, or names no panel, is none. */
export function storedLibrary(): Pick<TableChromeState, 'library' | 'libraryTab'> {
  try {
    const saved: unknown = JSON.parse(optionalStorage.getItem(LIBRARY_KEY) ?? 'null');
    const { library, libraryTab } = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<string, unknown>;
    return { library: isLibraryPanel(library) ? library : null, libraryTab: isLibraryTabPanel(libraryTab) ? libraryTab : null };
  } catch {
    return { library: null, libraryTab: null };
  }
}

export const useTableChrome = create<TableChromeState>(() => ({
  asPlayerSlot: null,
  mapmakerSlot: null,
  panelHeader: null,
  mapCentre: null,
  tokenBoxes: null,
  mapCover: NO_COVER,
  mapTop: 0,
  banner: 0,
  pace: 0,
  notices: 0,
  stackFoot: 0,
  toastRoom: 0, toastLeft: 0,
  toastWaits: false,
  toastSlot: null,
  stripRoom: 0,
  videoRoom: 0,
  sheetHead: null,
  headerRoom: null,
  waiting: 0,
  noticeHeadSlot: null,
  sheetUp: false,
  toolbarFoot: null,
  playerPreview: false,
  tabCorner: null,
  rail: 0,
  libraryClose: null,
  libraryLeaving: null,
  partyShown: true,
  sheetShown: false,
  sheetFoldSlot: null,
  targetFootSlot: null,
  creatureFoot: null,
  tabPresses: 0,
  atmosphere: false,
  ...storedLibrary(),
}));

/** The ref of a banner floating under the top cards: the map's own controls stand under it. */
export const floatingBanner = (el: HTMLElement | null) => roomUnderTopCards('banner', el);
/** The same for the travel pace's card, which stands under that banner. */
export const floatingPace = (el: HTMLElement | null) => roomUnderTopCards('pace', el);

function roomUnderTopCards(key: 'banner' | 'pace', el: HTMLElement | null) {
  if (!el) return undefined;
  const measure = () => useTableChrome.setState({ [key]: el.offsetHeight + 8 });
  measure();
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
  observer?.observe(el);
  return () => {
    observer?.disconnect();
    useTableChrome.setState({ [key]: 0 });
  };
}

/** Set the Library panels and remember them. */
function setLibrary(next: Partial<Pick<TableChromeState, 'library' | 'libraryTab' | 'libraryLeaving'>>) {
  useTableChrome.setState({ libraryLeaving: null, ...next });
  const { library, libraryTab } = useTableChrome.getState();
  optionalStorage.setItem(LIBRARY_KEY, JSON.stringify({ library, libraryTab }));
}

/** Show `library` in the panel slot, or the sheet on a compact layout. */
export const openLibrary = (library: LibraryPanel) => setLibrary(
  library === 'scenes' || library === 'documents' ? { library } : { library, libraryTab: library },
);

/**
 * Keep the Library panels to what the role may open, once it is known: on a
 * device a GM used before, a player gets the Spells (Options are everyone's) for the GM's Library
 * panels and the session tab for Scenes. Documents are everyone's.
 */
export function fitLibraryToRole(isGM: boolean) {
  if (isGM) return;
  const { library, libraryTab } = useTableChrome.getState();
  const fitted = {
    library: library === 'scenes' ? null : library === null || library === 'documents' || library === 'options' ? library : 'spells' as const,
    libraryTab: libraryTab && (libraryTab === 'options' ? libraryTab : 'spells' as const),
  };
  if (fitted.library !== library || fitted.libraryTab !== libraryTab) setLibrary(fitted);
}

/**
 * What the Library tab opens: the panel it showed last, else Tokens for the
 * GM and Spells for a player, who has no other (the GM's last one is never
 * a player's, after a change of role).
 */
export function libraryTabPanel(isGM: boolean): LibraryTabPanel {
  const last = useTableChrome.getState().libraryTab;
  if (!isGM) return last === 'options' ? 'options' : 'spells';
  return last ?? 'tokens';
}
/** Close the Library panel: the tab that was open shows again. */
export const closeLibrary = () => {
  const { library, libraryLeaving } = useTableChrome.getState();
  setLibrary({ library: null, libraryLeaving: library ?? libraryLeaving });
};
