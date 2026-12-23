// ============================================
// Desktop Table: the campaign table, in each of its four arrangements
//
// The title (back · campaign · connection · Live · time of day), the bar's
// buttons (the GM's Atmosphere, naming the track that plays, and Settings, on
// the wide layout everyone's Shortcuts, then AI · As player ▾ · ⋯) and the
// panel tabs in groups (Party, Initiative, Dice, Chat │ Notes, Gallery │ the
// GM's Scenes, Library │ Documents │ Table; on a phone Scenes, Library and
// Documents stay in ⋯), placed by `layout`:
//
// - wide (from 1,024 px) and tablet (an iPad upright): everything floats over
//   the map, which runs to every edge: opaque cards of one family
//   (TABLE_CARD) 8 px from the edge and from each other. Two cards at the
//   top, the title and the buttons.
// - wide: the tabs are a rail on the left, as tall as its entries, and the
//   chosen tab's panel a card beside it. Tapping the open tab folds the panel
//   to the rail: folded by default below 1,280 px, open from there, the
//   choice kept per device (useWidePanel).
// - tablet: the tabs are a card at the foot, and a tab opens its panel as a
//   sheet over it, centred, 480 px at most.
// - phone (a phone upright): a slim top bar and a dock at the foot, folded to
//   its tab row by default.
// - phone-landscape (a phone on its side): the tabs in the top bar, a
//   panel opening on the left.
//
// A docked panel opens tall (a tablet's sheet 662 px as the sketch draws it,
// or as much as the top cards leave; a phone's up to the screen's top, as 40 %
// showed little under the header, 2026-12-06), tapping its tab again folds it,
// and a tablet's grip drags it between folded, 40 % and tall, kept per device
// (useDockPanel). The map keeps its size and view under whatever opens over
// it; its controls stand clear (tableChromeStore's mapCover).
//
// On a phone the bar is slimmer: the session's state is a dot, AI and
// As player are icons, and the Library tabs are tiles at the top of ⋯,
// which rises as a sheet. The map's own tools are a rail on its right edge (MapCanvas).
//
// The map, the session panels and the Party content are the page's, drawn
// once and moved into this arrangement's slots (tableHosts.tsx), so they
// outlive it. A folded panel stays laid out, clipped to nothing and inert,
// so the chat keeps scrolling to its newest message and the roster keeps
// filling the hit points the map's bars read. The windows the bar opens are
// the page's too, so its buttons only ask the page to open them.
// ============================================

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type UIEvent } from 'react';
import {
  BookOpen, ChevronDown, ChevronLeft, Cloud, Ellipsis, Info, Keyboard, Map as MapIcon, MonitorCog, Music,
  PanelLeftClose, PauseCircle, ScrollText, Settings, Signpost, Skull, Sparkles, Sun, Wand, type LucideIcon,
} from 'lucide-react';
import { useLeavePage } from '@/hooks/useLeaveGuard';
import { nearestDockSnap, useDockPanel, useWidePanel } from '@/hooks/useWidePanel';
import { ABOVE_PHONE_TABS_CLASS, DOCK_TABS, DOCK_TABS_CLASS, TABLE_CARD, TABLET_SHEET_FOOT, type TableLayout } from '@/constants/layout';
import { useServerConfigQuery } from '@/hooks/queries';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { closeLibrary, fitLibraryToRole, libraryTabPanel, openLibrary, useTableChrome, NO_COVER, floatingBanner } from '@/stores/tableChromeStore';
import { setDeathSaveNoticeSlot } from '@/components/campaign/DeathSaveTurnNotice';
import { SHEET_WIDTH, useSheet } from '@/components/campaign/compact/BottomSheet';
import { DisplaySettings, DISPLAY_SETTINGS_LABEL } from '@/components/campaign/DisplaySettings';
import { startTour } from '@/components/campaign/tour/tourSteps';
import { type SessionToolKey } from '@/components/campaign/SessionToolbar';
import { partHoldingFocus, useTableSlot } from '@/components/campaign/tableHosts';
import { LIBRARY_ICONS } from '@/components/campaign/libraryIcons';
import { LIBRARY_TABS, WIDE_TAB_GROUP, WIDE_TAB_LOOKS, isSessionTab, tabOfLibrary, unreadBadge, wideTabSubtitle, wideTabsFor, type WideTab } from '@/components/campaign/sessionTabs';
import CampaignInfo from '@/components/campaign/CampaignInfo';
import AiWriteCard from '@/components/campaign/AiWriteCard';
import TopBarMenu, { BAR_BUTTON, BAR_BUTTON_ON, BAR_ICON, MenuRow, MenuSeparator } from '@/components/campaign/TopBarMenu';
import ConnectionStatus from '@/components/ConnectionStatus';
import { SESSION_STATUS_LABELS, SessionPausedBanner } from '@/components/campaign/sessionStatus';
import Modal from '@/components/ui/Modal';
import { PanelHeader } from '@/components/ui';
import { CampaignStatus } from '@/types';
import type { AccessRevoked, Campaign } from '@/types';
import { cn } from '@/utils/cn';

interface DesktopTableProps {
  /** Which arrangement to draw; the wide one by default. */
  layout?: TableLayout;
  campaign: Campaign;
  /** Whether the viewer owns the campaign, which may differ from running it. */
  isOwner: boolean;
  /** Open one of the GM's slide-overs; `settings` is also an owner's way to the settings. */
  onOpenTool: (key: SessionToolKey) => void;
  onOpenShortcuts: () => void;
  /** Told when the member has left the campaign from Campaign info. */
  onLeft: (revoked: AccessRevoked) => void;
}

// Where the map draws its controls into the bar; stable, so they are registered once.
const asPlayerSlot = (el: HTMLElement | null) => { useTableChrome.setState({ asPlayerSlot: el }); };
const mapmakerSlot = (el: HTMLElement | null) => { useTableChrome.setState({ mapmakerSlot: el }); };

// The floating cards' side edges, clear of a notch.
const EDGE_LEFT = 'left-[max(0.5rem,env(safe-area-inset-left))]';
const EDGE_RIGHT = 'right-[max(0.5rem,env(safe-area-inset-right))]';
/** A tablet's sheet from below: a card of its own over the tab card, centred, the map in sight beside it. */
/** A tablet's tall sheet, as the upright sketch draws it: 662 px. */
const TABLET_TALL_REM = 41.375;
const TABLET_SHEET = cn(TABLE_CARD, 'absolute mx-auto flex max-w-[30rem] flex-col overflow-hidden', EDGE_LEFT, EDGE_RIGHT);
const COVER_SIDES = ['top', 'right', 'bottom', 'left'] as const;

/**
 * A panel list scrolled off its start fades out under the panel's head (24 px);
 * at rest it stays whole. Only a list that starts right under the head, and not
 * one with a fade of its own (ScrollCue).
 */
function fadeUnderHead(e: UIEvent<HTMLDivElement>) {
  const list = e.target as HTMLElement;
  if (list.getBoundingClientRect().top - e.currentTarget.getBoundingClientRect().top > 1 || list.className.includes('mask-image')) return;
  list.style.maskImage = list.scrollTop > 0 ? 'linear-gradient(transparent, black 1.5rem)' : '';
}

/**
 * The session status chip after the title: Live, Paused or Inactive; on a phone
 * a dot, named for screen readers; in a floating title card the dot and word alone.
 */
function StatusChip({ status, dot = false, plain = false }: { status: CampaignStatus; dot?: boolean; plain?: boolean }) {
  const label = SESSION_STATUS_LABELS[status];
  if (!label) return null;
  if (dot) {
    const fill = status === CampaignStatus.ACTIVE ? 'bg-success' : status === CampaignStatus.PAUSED ? 'bg-warm-amber' : 'bg-stone-gray/50';
    return <span role="img" aria-label={label} title={label} className={cn('mx-1 size-2 shrink-0 rounded-full', fill)} />;
  }
  const [ink, wash] = status === CampaignStatus.ACTIVE
    ? ['text-success-ink', 'bg-success/10']
    : status === CampaignStatus.PAUSED ? ['text-accent-ink', 'bg-warm-amber/10'] : ['text-stone-gray', 'bg-stone-gray/10'];
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 font-semibold', ink, plain ? 'text-sm' : cn('rounded-full px-2.5 py-1 text-xs', wash))}>
      {status === CampaignStatus.PAUSED
        ? <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
        : <span className={cn('w-2 h-2 rounded-full', status === CampaignStatus.ACTIVE ? 'bg-success animate-pulse' : 'bg-stone-gray/50')} />}
      {plain ? <span className="[text-box:trim-both_cap_alphabetic]">{label}</span> : label}
    </span>
  );
}

/** The level beside a playing track's name: four bars, their heights the still picture (reduced motion). */
const LEVEL_BARS = [6, 11, 8, 12];

/**
 * The Atmosphere button from tablet width (Mistwarden, 2026-12-05; a player's
 * reads "Music" and opens what plays and the queue): a ghost button
 * with a music note, then the track that plays and a level
 * moving gently, or "Atmosphere" while nothing plays. It reads the server's
 * now-playing state (stores/atmosphereStore); while the table is paused the
 * name stays and the level goes.
 */
function AtmospherePill({ onOpen, label = 'Atmosphere' }: { onOpen: () => void; label?: string }) {
  const nowPlaying = useAtmosphereStore((s) => s.nowPlaying);
  const name = nowPlaying?.assetId ? nowPlaying.title || null : null;
  const playing = !!nowPlaying?.assetId && nowPlaying.pausedAt === null;
  return (
    <button
      type="button"
      data-tour={label === 'Atmosphere' ? 'tool-atmosphere' : undefined}
      onClick={onOpen}
      aria-label={label}
      title={name ? `${label}: ${name}` : label}
      className="inline-flex h-11 min-w-0 shrink items-center gap-2 rounded-xl px-3 text-sm font-semibold text-ink-secondary transition-colors hover:bg-fill hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
    >
      <Music className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="max-w-[180px] min-w-0 truncate py-1.5 [text-box:trim-both_cap_alphabetic]">{name ?? label}</span>
      {playing && (
        <span aria-hidden="true" data-testid="atmosphere-level" className="inline-flex h-3 shrink-0 items-end gap-0.5">
          {LEVEL_BARS.map((h, i) => (
            <i key={i} style={{ height: h, animationDelay: `${i * -0.3}s` }} className="block w-[2.5px] origin-bottom rounded-[2px] bg-brand motion-safe:animate-level" />
          ))}
        </span>
      )}
    </button>
  );
}

/** A Library tile at the top of the phone's ⋯ sheet: its icon over a 12 px label, 64 px tall. */
function LibraryTile({ icon: Icon, label, tour, onSelect }: { icon: LucideIcon; label: string; tour: string; onSelect: () => void }) {
  return (
    <button
      type="button"
      data-tour={tour}
      onClick={onSelect}
      className="flex h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-ink/5 px-1 text-xs font-medium text-ink hover:bg-brand/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span className="max-w-full text-center leading-tight">{label}</span>
    </button>
  );
}

export default function DesktopTable({
  layout = 'wide',
  campaign,
  isOwner,
  onOpenTool,
  onOpenShortcuts,
  onLeft,
}: DesktopTableProps) {
  const leavePage = useLeavePage();
  const { userRole } = useCampaign();
  const { status } = useWebSocket();
  const isGM = userRole === 'GM';
  const { data: serverConfig } = useServerConfigQuery();
  const mapSlot = useTableSlot('map');
  const sessionSlot = useTableSlot('session');
  const partySlot = useTableSlot('party');
  const librarySlot = useTableSlot('library');
  // A Library panel (Scenes, Tokens, ...) shows in the panel slot, or a sheet
  // on the dock, without choosing a tab: closing it shows what was there.
  const library = useTableChrome((s) => s.library);

  const sessionTab = useGameStore((s) => s.sessionTab);
  const setSessionTab = useGameStore((s) => s.setSessionTab);
  const setSessionShown = useGameStore((s) => s.setSessionShown);
  const unreadChat = useGameStore((s) => s.unreadChat);
  const phone = layout === 'phone' || layout === 'phone-landscape';
  const docked = layout === 'tablet' || layout === 'phone';
  /** Wide and tablet: the bar, the tabs and the panel float over the map. */
  const floating = !phone;
  const widePanel = useWidePanel();
  const dock = useDockPanel();
  const panel = docked ? dock : widePanel;
  const activeTab: WideTab = panel.party ? 'party' : sessionTab;
  const tabKeys = wideTabsFor(isGM, phone);
  /** The tab whose Library panel shows (Scenes, Library, Documents), if any. */
  const libraryTab = tabOfLibrary(library);
  /** The tab that takes the keyboard: the Library panel's while one shows (a phone has none for it), else the panel's. */
  const focusTab: WideTab = libraryTab && tabKeys.includes(libraryTab) ? libraryTab : activeTab;
  /** The Library panel a tab opens: its own, or the Library tab's last one. */
  const libraryOf = (tab: WideTab) => (tab === 'scenes' || tab === 'documents' ? tab : libraryTabPanel(isGM));
  /** The panel beside the tabs shows: a tab's, or a Library panel over it. */
  const sideShown = panel.open || library !== null;

  // The chat counts as read only while its panel shows; folded or on Party,
  // what arrives counts on the Chat tab's badge.
  useEffect(() => {
    setSessionShown(panel.open && !panel.party && library === null);
    useTableChrome.setState({ partyShown: panel.open && panel.party && library === null });
  }, [panel.open, panel.party, library, setSessionShown]);
  // Another page shows the panels again; set directly, so a switch to the
  // compact layout, which sets its own value, does not read the chat as seen.
  // A Library panel left open is not open on the next table; a reload,
  // which unmounts nothing, shows it again (tableChromeStore remembers it).
  useEffect(() => () => {
    useGameStore.setState({ sessionShown: true });
    closeLibrary();
  }, []);

  // A Library panel remembered from a GM's visit on this device is fitted to a player's role.
  useEffect(() => {
    if (userRole) fitLibraryToRole(userRole === 'GM');
  }, [userRole]);

  // Turning between a panel beside the tabs and the dock with the keyboard
  // in the session panels or Party shows that part, so the control stays in
  // sight.
  useEffect(() => {
    const part = partHoldingFocus();
    if ((part === 'session' || part === 'party') && !panel.open) panel.choose({ open: true, party: part === 'party' });
    // As the layout mounts, and as the panel moves between the side and the dock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docked]);

  /** Show `tab`, or fold the panel when `tab` is the one open; a folded dock opens at its last size, a phone's tall. */
  const selectTab = (tab: WideTab) => {
    // Scenes, Library and Documents show a Library panel: pressed again it closes and folds, as an open tab folds.
    if (LIBRARY_TABS.includes(tab)) {
      if (libraryTab !== tab) { openLibrary(libraryOf(tab)); return; }
      closeLibrary();
      if (panel.open) panel.choose({ open: false, party: panel.party });
      return;
    }
    // Over a Library panel a tab shows its own panel, never folds it.
    if (library !== null) closeLibrary();
    if (panel.open && tab === activeTab && library === null) {
      panel.choose({ open: false, party: panel.party });
      return;
    }
    if (isSessionTab(tab)) setSessionTab(tab);
    if (docked && !panel.open) dock.choose({ open: true, party: tab === 'party', ...(layout === 'phone' && { size: 'tall' }) });
    else panel.choose({ open: true, party: tab === 'party' });
  };

  // The arrows, Home and End move between the tabs and show the one reached:
  // up and down in the column, left and right in a row.
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = tabKeys.length;
    const back = layout === 'wide' ? 'ArrowUp' : 'ArrowLeft';
    const forward = layout === 'wide' ? 'ArrowDown' : 'ArrowRight';
    const target = e.key === back ? (index - 1 + count) % count
      : e.key === forward ? (index + 1) % count
        : e.key === 'Home' ? 0 : e.key === 'End' ? count - 1 : null;
    if (target === null) return;
    e.preventDefault();
    const next = tabKeys[target];
    if (LIBRARY_TABS.includes(next)) openLibrary(libraryOf(next));
    else {
      if (library !== null) closeLibrary();
      if (isSessionTab(next)) setSessionTab(next);
      panel.choose({ open: true, party: next === 'party' });
    }
    document.getElementById(`session-tab-${next}`)?.focus();
  };

  // The open panel's header takes its count and actions (ChatPanel, DiceRoller).
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    useTableChrome.setState({ panelHeader: headerSlot && panel.open && library === null ? { tab: activeTab, el: headerSlot } : null });
    return () => useTableChrome.setState({ panelHeader: null });
  }, [headerSlot, panel.open, activeTab, library]);

  // A Library panel's close names where it leads: the tab under it, or folding the panel.
  const underLabel = WIDE_TAB_LOOKS[activeTab].label;
  useEffect(() => {
    useTableChrome.setState({ libraryClose: layout !== 'wide' ? null : panel.open ? { back: underLabel } : 'fold' });
    return () => useTableChrome.setState({ libraryClose: null });
  }, [layout, panel.open, underLabel]);

  // The ⋯ menu shows its rows, or Display on this device in their place.
  const [moreView, setMoreView] = useState<'rows' | 'display'>('rows');
  const [infoOpen, setInfoOpen] = useState(false);

  // ── The dock (tablet, phone upright) ──
  // Its panel stands on the tab row, over the map's foot; while the grip is
  // dragged it follows the finger, and on release it snaps to folded, 40 %
  // or tall, whichever is nearest. How much of the map it covers goes to
  // the map (tableChromeStore), which keeps its rail and cards above it.
  const area = useRef<HTMLDivElement>(null);
  const titleBar = useRef<HTMLElement>(null);
  const tabList = useRef<HTMLElement>(null);
  const sideCard = useRef<HTMLElement>(null);
  const dockPanel = useRef<HTMLElement>(null);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; height: number; moved: boolean } | null>(null);
  /** What the docked panel stands on: a phone's tab row, a tablet's tab card and the 8 px round it. */
  const tabRows = layout === 'phone' ? DOCK_TABS.phone : TABLET_SHEET_FOOT;
  /** The top cards and the 8 px under them, which the sheet stays below. */
  const underTopCards = useTableChrome((st) => st.mapCover.top) + 8;
  /** The panel's height at each snap, in px, from the screen's height and the room under the bar. */
  const snapHeights = () => {
    const room = area.current?.clientHeight ?? 0;
    const tabs = room - (dockPanel.current ? dockPanel.current.offsetTop + dockPanel.current.offsetHeight : room);
    const mid = Math.min(room - tabs, Math.round(window.innerHeight * 0.4) - tabs);
    if (layout === 'phone') return { mid, tall: room - tabs };
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return { mid, tall: Math.min(room - underTopCards - tabs, TABLET_TALL_REM * rem) };
  };
  // ── A Library panel on the dock: a sheet over a backdrop; Back, Escape, the
  // backdrop and its × close it, and a tab shows its own panel in its place.
  const libraryShown = docked && library !== null;
  const librarySheetRef = useSheet(libraryShown, true, closeLibrary);
  /** On a tablet the grip resizes the Library sheet while it shows, else the dock; both share the dock's size. */
  const gripTarget = () => (libraryShown ? librarySheetRef.current : dockPanel.current);
  const dockDrag = libraryShown ? null : dragHeight;
  /** Sets the size; over the Library the dock stays folded or open as it was. */
  const setDockSize = (size: 'mid' | 'tall') => dock.choose({ open: libraryShown ? dock.open : true, party: dock.party, size });
  const toggleDockSize = () => setDockSize(dock.size === 'mid' ? 'tall' : 'mid');
  const onGripDown = (e: ReactPointerEvent<HTMLElement>) => {
    const el = gripTarget();
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, height: el.offsetHeight, moved: false };
  };
  const onGripMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientY - d.y) > 4) d.moved = true;
    if (d.moved) setDragHeight(Math.max(0, d.height + d.y - e.clientY));
  };
  const onGripUp = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    setDragHeight(null);
    // A tap switches between 40 % and tall.
    if (!d.moved) { toggleDockSize(); return; }
    const height = Math.max(0, d.height + d.y - e.clientY);
    const { mid, tall } = snapHeights();
    const snap = nearestDockSnap(height, mid, tall);
    if (snap !== 'folded') setDockSize(snap);
    else if (libraryShown) closeLibrary();
    else dock.choose({ open: false, party: dock.party });
  };
  // How much of the map lies under the frame: the top cards, the rail and an
  // open panel, or the sheet and the tab card. The map keeps its size.
  const banner = useTableChrome((st) => st.banner);
  useLayoutEffect(() => {
    const room = area.current;
    if (!room) return undefined;
    const measure = () => {
      if (drag.current) return;
      const next = { ...NO_COVER };
      const sheet = docked && dock.open ? dockPanel.current : null;
      if (!floating) next.bottom = sheet?.offsetHeight ?? 0;
      else {
        const bar = titleBar.current;
        next.top = bar ? bar.offsetTop + bar.offsetHeight + banner : 0;
        const edge = docked ? sheet ?? tabList.current : sideShown ? sideCard.current : tabList.current;
        if (edge && docked) next.bottom = room.clientHeight - edge.offsetTop;
        else if (edge) next.left = edge.offsetLeft + edge.offsetWidth;
      }
      // The same object while the cover stays as it is, so a resize that changes nothing draws nothing.
      const was = useTableChrome.getState().mapCover;
      if (COVER_SIDES.some((side) => was[side] !== next[side])) useTableChrome.setState({ mapCover: next });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    for (const el of [room, titleBar.current, tabList.current, sideCard.current, dockPanel.current]) if (el) observer?.observe(el);
    return () => observer?.disconnect();
  }, [floating, docked, dock.open, dock.size, dragHeight, sideShown, banner]);
  useLayoutEffect(() => () => { useTableChrome.setState({ mapCover: NO_COVER }); }, []);
  const coverLeft = useTableChrome((st) => st.mapCover.left);
  const dockStyle = (dragged = dockDrag): React.CSSProperties => {
    if (dragged !== null) return { bottom: tabRows, height: dragged };
    // A phone's tall panel covers the header too, up to the screen's top (Robin, 2026-12-07); see phoneFull below.
    // On a phone a panel is always full height, up to the screen's top over the header; no grip, its X closes it (Robin, 2026-12-07).
    if (layout === 'phone') return { bottom: tabRows, top: 'env(safe-area-inset-top)' };
    if (dock.size === 'mid') return { bottom: tabRows, height: `calc(40dvh - ${tabRows})` };
    return { bottom: tabRows, height: `${TABLET_TALL_REM}rem`, maxHeight: `calc(100% - ${underTopCards}px - ${tabRows})` };
  };

  const aiOffered = isGM && serverConfig?.ai?.enabled === true;
  const [aiOpen, setAiOpen] = useState(false);
  const aiRoot = useRef<HTMLDivElement>(null);
  const aiButton = useRef<HTMLButtonElement>(null);

  // ── The tabs: a rail (wide), a card or row at the foot (tablet, phone), or a row in the bar (phone on its side) ──
  const tabs = (
    <nav
      ref={tabList}
      data-table-card={floating || undefined}
      role="tablist"
      aria-label="Panels"
      aria-orientation={layout === 'wide' ? 'vertical' : 'horizontal'}
      className={cn(
        'flex shrink-0',
        // Over the panel beside it (z-35): as the sketch, its shadow falls on the panel.
        layout === 'wide' && cn(TABLE_CARD, 'absolute top-17 z-[36] max-h-[calc(100%-4.75rem)] w-[4.875rem] flex-col gap-1 overflow-y-auto overscroll-contain p-1 pr-[0.1875rem]', EDGE_LEFT),
        layout === 'tablet' && cn(TABLE_CARD, 'absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-[43] h-[3.625rem] items-center px-1', EDGE_LEFT, EDGE_RIGHT),
        layout === 'phone' && cn('border-t border-hairline bg-surface pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]', DOCK_TABS_CLASS.phone),
        layout === 'phone-landscape' && 'h-full',
      )}
    >
      {tabKeys.map((key, index) => {
        const { label, icon: Icon } = WIDE_TAB_LOOKS[key];
        const shown = libraryTab === key || (panel.open && library === null && activeTab === key);
        // A thin line where the group changes: play, reading, prep, reference, the table.
        const newGroup = index > 0 && WIDE_TAB_GROUP[key] !== WIDE_TAB_GROUP[tabKeys[index - 1]];
        return (
          <Fragment key={key}>
          {/* On a tablet's tab card the groups stand apart by their gap alone. */}
          {newGroup && <span aria-hidden="true" className={cn('shrink-0', layout === 'wide' ? 'mx-2 my-1 h-px bg-ink/20' : layout === 'tablet' ? 'mx-1 w-px' : 'my-2 w-px bg-hairline')} />}
          <button
            type="button"
            id={`session-tab-${key}`}
            data-tour={`tab-${key}`}
            role="tab"
            aria-selected={shown}
            aria-controls="wide-panel"
            tabIndex={focusTab === key ? 0 : -1}
            onClick={() => selectTab(key)}
            onKeyDown={(e) => onTabKey(e, index)}
            className={cn(
              'relative flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-colors',
              'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
              // Ten tabs fit a column 768 px tall (an iPad on its side) at 56 px tall, at 48 (still a finger's size) up to 800 px tall.
              layout === 'wide' && 'h-14 [@media(max-height:50rem)]:h-12 flex-col gap-1.5 rounded-xl px-1 text-xs',
              layout === 'tablet' && 'h-12 min-w-0 flex-1 flex-col gap-1.5 rounded-xl px-1 text-xs',
              layout === 'phone' && 'h-14 min-w-11 flex-1 flex-col gap-0.5 px-1.5 text-xs',
              layout === 'phone-landscape' && 'h-13 min-w-[3.625rem] flex-col gap-0.5 px-1.5 text-xs',
              // Same weight when chosen: semibold "Documents" overflowed the tab.
              floating ? (shown ? 'bg-fill-on text-brand-ink' : 'text-ink-muted hover:text-ink hover:bg-fill')
                : shown ? 'bg-brand/15 text-brand-ink' : 'text-ink-muted hover:text-ink hover:bg-ink/5',
              shown && !floating && (docked ? 'shadow-[inset_0_3px_0_var(--color-brand)]' : 'shadow-[inset_0_-3px_0_var(--color-brand)]'),
            )}
          >
            {floating ? (
              <>
                <span className="flex h-[1.0625rem] w-5 shrink-0 items-center justify-center"><Icon className="size-5 shrink-0" aria-hidden="true" /></span>
                <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>
              </>
            ) : (
              <>
                <Icon className="w-5 h-5" aria-hidden="true" />
                {label}
              </>
            )}
            {key === 'chat' && unreadChat > 0 && (
              <span
                className="absolute top-1 right-2 min-w-5 h-5 px-1 rounded-full bg-brand text-brand-text text-xs font-bold flex items-center justify-center"
                aria-label={unreadBadge(unreadChat).label}
              >
                {unreadBadge(unreadChat).text}
              </span>
            )}
          </button>
          </Fragment>
        );
      })}
    </nav>
  );

  // ── The panel: beside the tabs (wide, phone on its side) or in the dock ──
  // Folded it stays laid out and inert: beside the tabs clipped to nothing,
  // in the dock out of sight at its last height.
  const panelBody = (
    <div className="relative min-h-0 flex-1" onScrollCapture={floating ? fadeUnderHead : undefined}>
      {/* The session panels are the page's, moved in here (tableHosts.tsx). */}
      <div ref={sessionSlot.ref} className={cn('absolute inset-0', layout !== 'wide' && 'finger-controls', panel.party && 'invisible')} />
      {/* The Party content is the page's, moved in here. */}
      <div
        ref={partySlot.ref}
        role="tabpanel"
        aria-labelledby="session-tab-party"
        data-tour="panel-party"
        // A floating panel's first entry stands 24 px under the head's line (app-rahmen).
        className={cn('absolute inset-0 overflow-y-auto scroll-py-u8 p-4', floating && 'pt-6', layout !== 'wide' && 'finger-controls', !panel.party && 'invisible')}
      />
    </div>
  );
  const foldButton = (
    <button
      type="button"
      onClick={() => panel.choose({ open: false, party: panel.party })}
      aria-label="Fold panel"
      title="Fold panel"
      // A floating panel's is a ghost button; on a phone 40 px drawn and framed, as the Library header's close, a finger getting 44 (touch-hit).
      className={cn(
        'inline-flex shrink-0 items-center justify-center text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        floating ? 'ml-1 size-11 rounded-xl hover:bg-fill' : 'touch-hit size-10 rounded-[12px] border border-ink/18 hover:bg-ink/5',
      )}
    >
      {docked ? <ChevronDown className={floating ? 'size-[18px]' : 'w-4 h-4'} aria-hidden="true" /> : <PanelLeftClose className={floating ? 'size-[18px]' : 'w-4 h-4'} aria-hidden="true" />}
    </button>
  );
  // The tab's icon, name and line, what its panel puts in the header slot, and the fold button: the Library's tall header.
  const panelHeader = (
    <PanelHeader
      className={floating ? 'border-ink/20' : undefined}
      icon={WIDE_TAB_LOOKS[activeTab].icon}
      title={WIDE_TAB_LOOKS[activeTab].label}
      subtitle={wideTabSubtitle(activeTab, isGM)}
      actions={<>
        <div ref={setHeaderSlot} className="flex shrink-0 items-center gap-u4 text-[0.8125rem] text-ink-muted" />
        {foldButton}
      </>}
    />
  );
  // 384 px at every width (in rem, so a 4K screen's larger text widens it too), the narrowest the Library's rows fit with
  // their pills; a floating panel's content is that less its 1 px edges.
  const panelWidth = floating ? 'w-[23.875rem]' : 'w-96';
  const sidePanel = (
    <section
      ref={sideCard}
      id="wide-panel"
      aria-label={WIDE_TAB_LOOKS[libraryTab ?? activeTab].label}
      inert={!sideShown || undefined}
      data-table-card={(floating && sideShown) || undefined}
      className={floating
        ? cn(
          'absolute bottom-2 left-[calc(max(0.5rem,env(safe-area-inset-left))+5.375rem)] top-17 z-[35] overflow-hidden [&_.overflow-y-auto]:overscroll-contain',
          sideShown ? cn(TABLE_CARD, 'w-96') : 'w-0',
        )
        : cn(
          'relative shrink-0 overflow-hidden border-hairline bg-[color-mix(in_srgb,var(--color-surface)_30%,var(--color-canvas))]',
          sideShown ? 'w-96 border-r' : 'w-0',
        )}
    >
      {/* A Library panel over the tab's, which stays laid out under it. */}
      {library && <div ref={librarySlot.ref} className={cn('absolute inset-y-0 left-0 z-10 flex flex-col overflow-y-auto bg-inherit', panelWidth, layout !== 'wide' && 'finger-controls')} />}
      <div className={cn('flex h-full flex-col', panelWidth, library && 'invisible')} inert={library !== null || undefined}>
        {panelHeader}
        {panelBody}
      </div>
    </section>
  );
  /** The grip: drag between folded, 40 % and tall; a tap switches 40 % and tall. 44 px tall for a finger. Not on a phone. */
  const grip = layout !== 'phone' && (
    <div
      role="button"
      tabIndex={0}
      aria-label="Panel height"
      title="Drag to resize, tap to switch heights."
      onPointerDown={onGripDown}
      onPointerMove={onGripMove}
      onPointerUp={onGripUp}
      onPointerCancel={() => { drag.current = null; setDragHeight(null); }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        toggleDockSize();
      }}
      // 20 px in the sheet; a finger's 44 reach down over the header's middle, clear of its buttons.
      className="relative z-10 mx-auto flex h-5 w-32 pointer-coarse:-mb-6 pointer-coarse:h-11 shrink-0 cursor-grab touch-none items-start justify-center pt-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
    >
      <span className="h-1 w-9 rounded-full bg-ink/30" aria-hidden="true" />
    </div>
  );

  const dockSection = (
    <section
      ref={dockPanel}
      id="wide-panel"
      aria-label={WIDE_TAB_LOOKS[activeTab].label}
      inert={!panel.open || undefined}
      data-dock-size={panel.open ? dock.size : 'folded'}
      data-table-card={(floating && panel.open) || undefined}
      style={dockStyle()}
      className={cn(
        layout === 'phone'
          // As wide as a sheet is drawn (SHEET_WIDTH).
          ? `fixed inset-x-0 z-50 ${SHEET_WIDTH} flex flex-col overflow-hidden rounded-t-2xl border-t border-float-edge bg-surface shadow-[0_-8px_24px_rgb(0_0_0/0.25)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]`
          : cn(TABLET_SHEET, 'z-40'),
        !panel.open && dockDrag === null && 'invisible',
      )}
    >
      {grip}
      {panelHeader}
      {/* The death save prompt's place while the panel is open (DeathSaveTurnNotice): in flow, so it covers nothing; a card taller than the panel scrolls. */}
      <div ref={panel.open ? setDeathSaveNoticeSlot : undefined} className="max-h-[80%] shrink-0 overflow-y-auto overscroll-contain empty:hidden" />
      {panelBody}
    </section>
  );

  const librarySheet = libraryShown && (
    <>
      {/* Fixed, so it covers the header too, under the sheet; the tabs stay in sight (on a tablet their card lies over it). */}
      <div aria-hidden="true" onClick={closeLibrary} style={layout === 'phone' ? { bottom: tabRows } : undefined} className={cn('fixed inset-x-0 top-0 bg-black/40', layout === 'phone' ? 'z-50' : 'bottom-0 z-[42]')} />
      <div
        ref={librarySheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={WIDE_TAB_LOOKS[libraryTab ?? activeTab].label}
        data-dock-size={layout === 'phone' ? undefined : dock.size}
        // On a phone full height up to the screen's top (Robin, 2026-12-07); on a tablet the dock's size and grip.
        style={layout === 'phone' ? { bottom: tabRows } : dockStyle(dragHeight)}
        className={layout === 'phone'
          ? `fixed inset-x-0 top-[env(safe-area-inset-top)] z-50 ${SHEET_WIDTH} flex flex-col overflow-hidden rounded-t-2xl border-t border-float-edge bg-surface shadow-[0_-8px_24px_rgb(0_0_0/0.25)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]`
          : cn(TABLET_SHEET, 'z-[42]')}
      >
        {grip}
        <div ref={librarySlot.ref} className="finger-controls flex min-h-0 flex-1 flex-col overflow-y-auto" />
      </div>
    </>
  );

  // ── On a phone the Library tabs are tiles at the top of ⋯ ──
  const libraryTiles = (
    <div role="group" aria-label="Library" className="px-4 pt-1 pb-2">
      <div className="pb-2 text-xs font-medium text-ink-muted">Library</div>
      <div className="grid grid-cols-3 gap-2">
        {isGM && (
          <>
            <LibraryTile icon={MapIcon} label="Scenes" tour="tool-maps" onSelect={() => onOpenTool('maps')} />
            <LibraryTile icon={LIBRARY_ICONS.tokens} label="Tokens" tour="tool-tokens" onSelect={() => onOpenTool('tokens')} />
            <LibraryTile icon={Skull} label="Creatures" tour="tool-creatures" onSelect={() => onOpenTool('creatures')} />
          </>
        )}
        <LibraryTile icon={Sparkles} label="Spells" tour="spells" onSelect={() => openLibrary('spells')} />
        {isGM && <LibraryTile icon={LIBRARY_ICONS.items} label="Items" tour="items" onSelect={() => openLibrary('items')} />}
        <LibraryTile icon={ScrollText} label="Options" tour="options" onSelect={() => openLibrary('options')} />
        <LibraryTile icon={BookOpen} label="Documents" tour="documents" onSelect={() => openLibrary('documents')} />
      </div>
    </div>
  );

  // What has room leaves ⋯ for the bar: from tablet width the DM's Atmosphere and Settings, and Shortcuts on the wide layout.
  const barButtons = (
    <>
      {isGM && !phone && (
        <>
          <AtmospherePill onOpen={() => onOpenTool('atmosphere')} />
          <button type="button" data-tour="tool-settings" onClick={() => onOpenTool('settings')} aria-label="Campaign Settings" title="Campaign Settings" className={BAR_ICON}>
            <Settings className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </>
      )}
      {!isGM && !phone && <AtmospherePill label="Music" onOpen={() => onOpenTool('atmosphere')} />}
      {layout === 'wide' && (
        <button type="button" onClick={onOpenShortcuts} aria-label="Keyboard shortcuts" title="Keyboard shortcuts" className={BAR_ICON}>
          <Keyboard className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
      )}

      {aiOffered && (
        <div ref={aiRoot} className="relative shrink-0">
          <button
            ref={aiButton}
            type="button"
            onClick={() => setAiOpen((shown) => !shown)}
            aria-label="AI writing help"
            aria-expanded={aiOpen}
            title="AI writing help"
            className={phone ? cn(BAR_BUTTON, 'border border-brand text-brand-ink font-semibold px-0', aiOpen && BAR_BUTTON_ON) : cn(BAR_ICON, aiOpen && BAR_BUTTON_ON)}
          >
            <Wand className={phone ? 'w-4 h-4' : 'w-[18px] h-[18px]'} aria-hidden="true" />
          </button>
          <AiWriteCard open={aiOpen} onClose={() => setAiOpen(false)} campaignId={campaign.id} phone={phone} root={aiRoot} button={aiButton} />
        </div>
      )}

      {/* As player ▾ runs on the map's preview, so the map draws it here (MapCanvas). */}
      <span ref={asPlayerSlot} className="contents" />

      <TopBarMenu
        label="More"
        icon={Ellipsis}
        align="right"
        tour="more-menu"
        sheet={layout === 'phone'}
        framed={!phone}
        onOpenChange={(open) => { if (!open) setMoreView('rows'); }}
        listClassName={layout === 'phone'
          ? ABOVE_PHONE_TABS_CLASS
          : moreView === 'display' || layout === 'phone-landscape' ? 'w-72' : undefined}
      >
        {moreView === 'display' ? (
          <div data-tour="display-panel" role="group" aria-label={DISPLAY_SETTINGS_LABEL} className="px-3 pb-3">
            <button
              type="button"
              data-keep-open
              onClick={() => setMoreView('rows')}
              className="-ml-1 mb-1 inline-flex min-h-10 pointer-coarse:min-h-11 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-ink hover:bg-brand/10"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              {DISPLAY_SETTINGS_LABEL}
            </button>
            <DisplaySettings />
          </div>
        ) : (
          <>
            {/* On a phone Library is the top of ⋯, as tiles. */}
            {phone && libraryTiles}
            {!isGM && phone && <MenuRow icon={Music} label="Music" onSelect={() => onOpenTool('atmosphere')} />}
            {isOwner && !isGM && (
              <MenuRow icon={Settings} label="Owner Settings" title="Owner settings — delete, or take back the DM role" onSelect={() => onOpenTool('settings')} />
            )}
            {isGM && (
              <>
                {/* Mapmaker, where the map offers it, is the map's own row (MapCanvas). */}
                <span ref={mapmakerSlot} className="contents" />
                {phone && (
                  <>
                    <MenuRow icon={Cloud} label="Atmosphere" tour="tool-atmosphere" onSelect={() => onOpenTool('atmosphere')} />
                    <MenuRow icon={Settings} label="Campaign Settings" tour="tool-settings" onSelect={() => onOpenTool('settings')} />
                  </>
                )}
              </>
            )}
            {(isOwner && !isGM || phone) && <MenuSeparator />}
            {layout !== 'wide' && <MenuRow icon={Keyboard} label={phone ? 'Shortcuts' : 'Keyboard shortcuts'} onSelect={onOpenShortcuts} />}
            <MenuRow icon={Signpost} label="Tour" tour="tour-button" onSelect={startTour} />
            <MenuRow icon={MonitorCog} label={DISPLAY_SETTINGS_LABEL} tour="display" more keepOpen expanded={false} onSelect={() => setMoreView('display')} />
            <MenuRow icon={Info} label="Campaign info" more onSelect={() => setInfoOpen(true)} />
          </>
        )}
      </TopBarMenu>
    </>
  );

  // Asking first about work the page holds, such as Paint not saved.
  const toDashboard = () => leavePage('/dashboard');
  // The name adds only an ellipsis' room to its card's narrowest width (the
  // grid's column), so it is the first thing a crowded top bar shortens.
  const title = (box: string, look: string) => (
    <h1 className={cn('grid min-w-0 grid-cols-[minmax(1.75rem,1fr)]', box)} title={campaign.name}>
      <span className={cn('truncate font-bold', look)}>{campaign.name}</span>
    </h1>
  );
  // Only while not connected: connecting, offline, or an error with Retry.
  const connection = status !== 'connected' && <ConnectionStatus />;

  const topCards = (
    <header ref={titleBar} className={cn('pointer-events-none absolute top-2 z-[41] flex justify-between gap-2', EDGE_LEFT, EDGE_RIGHT)}>
      {/* On the wide layout the title card ends where the panel does, open or not.
          Short of room, the name gives way first, then the buttons' track. Under
          768 px a lost connection is its symbol and Retry, without the word. */}
      <div data-table-card className={cn(TABLE_CARD, 'pointer-events-auto flex h-13 min-w-min shrink-[1000] items-center gap-2 pl-[0.1875rem] pr-4 max-md:[&_[role=status]_span]:sr-only', layout === 'wide' && 'w-[29.375rem]')}>
        <button
          type="button"
          onClick={toDashboard}
          aria-label={layout === 'wide' ? undefined : 'Back to the dashboard'}
          title="Dashboard"
          className={cn(
            'inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl text-base font-semibold text-ink-secondary hover:bg-fill hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
            layout === 'wide' && 'pl-2 pr-3',
          )}
        >
          <ChevronLeft className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {layout === 'wide' && <span className="[text-box:trim-both_cap_alphabetic]">Dashboard</span>}
        </button>
        {layout === 'wide' && <span className="h-5 w-px shrink-0 bg-ink/20" aria-hidden="true" />}
        {title('ml-1', 'py-1.5 font-body text-base text-ink [text-box:trim-both_cap_alphabetic]')}
        {connection}
        {/* At the card's right end where the card is wider than its content. */}
        <span className="ml-auto flex shrink-0 items-center gap-2 pl-1">
          <StatusChip status={campaign.status} plain />
          {campaign.currentVibe && (
            <span className="ml-1 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-secondary" title={`Time of Day: ${campaign.currentVibe}`}>
              <Sun className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="sr-only">Time of Day: </span>
              <span className="capitalize [text-box:trim-both_cap_alphabetic]">{campaign.currentVibe}</span>
            </span>
          )}
        </span>
      </div>
      <div data-table-card className={cn(TABLE_CARD, 'pointer-events-auto flex h-13 min-w-0 items-center gap-1 px-[0.1875rem]')}>
        {barButtons}
      </div>
    </header>
  );

  const phoneBar = (
    <header
      className="relative z-40 flex h-13 shrink-0 items-center gap-1 border-b border-hairline bg-[color-mix(in_srgb,var(--color-brand)_10%,var(--color-canvas))] pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))]"
    >
      <button
        type="button"
        onClick={toDashboard}
        aria-label="Back to the dashboard"
        title="Dashboard"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <ChevronLeft className="w-5.5 h-5.5" aria-hidden="true" />
      </button>
      {title('mx-1', 'font-heading text-[17px] leading-6 text-brand-ink')}
      {connection}
      <StatusChip status={campaign.status} dot />
      <span className="min-w-1 flex-1" />
      {layout === 'phone-landscape' && tabs}
      {barButtons}
    </header>
  );

  // Seen by players while the session is paused.
  const paused = campaign.status === CampaignStatus.PAUSED && !isGM;

  return (
    <>
      {!floating && phoneBar}
      {!floating && paused && <SessionPausedBanner />}

      {/* Relative, so it clips what is absolutely placed inside it. */}
      <div ref={area} className={cn('relative flex min-h-0 flex-1 overflow-hidden', docked && 'flex-col')}>
        {floating && topCards}
        {/* Under the top cards, between the panel and the map's tools. */}
        {floating && paused && (
          <div ref={floatingBanner} data-table-card className={cn(TABLE_CARD, 'absolute top-17 z-[31] overflow-hidden', EDGE_RIGHT)} style={{ left: coverLeft + 8 }}>
            <SessionPausedBanner />
          </div>
        )}
        {layout === 'wide' && tabs}
        {(layout === 'wide' || layout === 'phone-landscape') && sidePanel}

        {/* The map is the page's, moved in here (tableHosts.tsx). Floating, it fills the screen under the cards. */}
        <main ref={mapSlot.ref} className={cn('bg-canvas', floating ? 'absolute inset-0' : 'relative min-w-0 min-h-0 flex-1', layout !== 'wide' && 'finger-controls')} />

        {docked && dockSection}
        {librarySheet}
        {docked && tabs}
      </div>

      <Modal icon={Info} open={infoOpen} onClose={() => setInfoOpen(false)} title="Campaign info" size="sm">
        <CampaignInfo onLeft={onLeft} />
      </Modal>
    </>
  );
}
