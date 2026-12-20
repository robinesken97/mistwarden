// ============================================
// Desktop Table: the campaign table, in each of its four arrangements
//
// A slim top bar (back · title · connection · Live · from tablet width the
// GM's Atmosphere, a pill naming the track that plays, and Settings, on the
// wide layout everyone's Shortcuts, then AI · As player ▾ · ⋯, framed icon
// buttons from tablet width) over the map, and the panel tabs in groups (Party, Initiative, Dice,
// Chat │ Notes, Gallery │ the GM's Scenes, Library │ Documents │ Table; on a
// phone Scenes, Library and Documents stay in ⋯), placed by `layout`:
//
// - wide (from 1,024 px): a labelled tab column on the left and the chosen
//   tab's panel beside it. Tapping the open tab folds the panel to the
//   column: folded by default below 1,280 px, open from there, the choice
//   kept per device (useWidePanel).
// - tablet (an iPad upright) and phone (a phone upright): a dock at the
//   foot, folded to its tab row by default. A tab opens its panel at 40 %
//   of the screen over the map's foot (on a phone tall, as 40 % showed little
//   under the header; 2026-12-06), tapping it again folds it, and its
//   grip drags it between folded, 40 % and tall (60 % on a tablet, up to the
//   top bar on a phone), kept per device (useDockPanel). The map keeps its
//   size and view under an open dock; its controls move above it
//   (tableChromeStore's mapCover).
// - phone-landscape (a phone on its side): the tabs in the top bar, a
//   panel opening on the left as on the wide layout.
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

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronLeft, Cloud, Ellipsis, Info, Keyboard, Map as MapIcon, MonitorCog, Music,
  PanelLeftClose, PauseCircle, ScrollText, Settings, Signpost, Skull, Sparkles, Sun, Wand, type LucideIcon,
} from 'lucide-react';
import { useLeavePage } from '@/hooks/useLeaveGuard';
import { nearestDockSnap, useDockPanel, useWidePanel } from '@/hooks/useWidePanel';
import type { TableLayout } from '@/constants/layout';
import { useServerConfigQuery } from '@/hooks/queries';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { closeLibrary, fitLibraryToRole, libraryTabPanel, openLibrary, useTableChrome } from '@/stores/tableChromeStore';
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

/** The session status chip after the title: Live, Paused or Inactive; on a phone a dot, named for screen readers. */
function StatusChip({ status, dot = false }: { status: CampaignStatus; dot?: boolean }) {
  const label = SESSION_STATUS_LABELS[status];
  if (!label) return null;
  if (dot) {
    const fill = status === CampaignStatus.ACTIVE ? 'bg-success' : status === CampaignStatus.PAUSED ? 'bg-warm-amber' : 'bg-stone-gray/50';
    return <span role="img" aria-label={label} title={label} className={cn('mx-1 size-2 shrink-0 rounded-full', fill)} />;
  }
  const look = status === CampaignStatus.ACTIVE
    ? 'bg-success/10 text-success-ink'
    : status === CampaignStatus.PAUSED ? 'bg-warm-amber/10 text-accent-ink' : 'bg-stone-gray/10 text-stone-gray';
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', look)}>
      {status === CampaignStatus.PAUSED
        ? <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
        : <span className={cn('w-2 h-2 rounded-full', status === CampaignStatus.ACTIVE ? 'bg-success animate-pulse' : 'bg-stone-gray/50')} />}
      {label}
    </span>
  );
}

/** The level beside a playing track's name: four bars, their heights the still picture (reduced motion). */
const LEVEL_BARS = [6, 11, 8, 12];

/**
 * The Atmosphere button from tablet width (Mistwarden, 2026-12-05; a player's
 * reads "Music" and opens what plays and the queue): a pill
 * with a music note in a brand circle, then the track that plays and a level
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
      className="touch-hit inline-flex h-[38px] min-w-0 shrink items-center gap-2 rounded-full border border-brand/45 bg-brand/12 pr-3 pl-1.5 text-[13px] text-ink transition-colors hover:bg-brand/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-brand-text">
        <Music className="w-3.5 h-3.5" aria-hidden="true" />
      </span>
      <span className="max-w-[180px] min-w-0 truncate">{name ?? label}</span>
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

/** The dock's tab row: 56 px and its border on a phone, 52 and its border on a tablet, above the home indicator. */
const DOCK_TABS_PHONE = 'calc(57px + env(safe-area-inset-bottom))';
const DOCK_TABS_TABLET = 'calc(53px + env(safe-area-inset-bottom))';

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

  /** Show `tab`, or fold the panel when `tab` is the one open; a folded dock opens at 40 %, a phone's tall. */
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
    if (docked && !panel.open) dock.choose({ open: true, party: tab === 'party', size: layout === 'phone' ? 'tall' : 'mid' });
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
  const dockPanel = useRef<HTMLElement>(null);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; height: number; moved: boolean } | null>(null);
  const tabRows = layout === 'phone' ? DOCK_TABS_PHONE : DOCK_TABS_TABLET;
  /** The panel's height at each snap, in px, from the screen's height and the room under the bar. */
  const snapHeights = () => {
    const room = area.current?.clientHeight ?? 0;
    const tabs = room - (dockPanel.current ? dockPanel.current.offsetTop + dockPanel.current.offsetHeight : room);
    const share = (f: number) => Math.min(room - tabs, Math.round(window.innerHeight * f) - tabs);
    return { mid: share(0.4), tall: layout === 'phone' ? room - tabs : share(0.6) };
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
  useLayoutEffect(() => {
    const el = dockPanel.current;
    if (!docked || !el) {
      useTableChrome.setState({ mapCover: 0 });
      return undefined;
    }
    const measure = () => {
      if (!drag.current) useTableChrome.setState({ mapCover: dock.open ? el.offsetHeight : 0 });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      observer?.disconnect();
      useTableChrome.setState({ mapCover: 0 });
    };
  }, [docked, dock.open, dock.size, dragHeight]);
  const dockStyle = (dragged = dockDrag): React.CSSProperties => {
    if (dragged !== null) return { bottom: tabRows, height: dragged };
    // A phone's tall panel covers the header too, up to the screen's top (Robin, 2026-12-07); see phoneFull below.
    // On a phone a panel is always full height, up to the screen's top over the header; no grip, its X closes it (Robin, 2026-12-07).
    if (layout === 'phone') return { bottom: tabRows, top: 'env(safe-area-inset-top)' };
    return { bottom: tabRows, height: `calc(${dock.size === 'tall' ? 60 : 40}dvh - ${tabRows})` };
  };

  const aiOffered = isGM && serverConfig?.ai?.enabled === true;
  const [aiOpen, setAiOpen] = useState(false);
  const aiRoot = useRef<HTMLDivElement>(null);
  const aiButton = useRef<HTMLButtonElement>(null);
  const header = 'bg-[color-mix(in_srgb,var(--color-brand)_10%,var(--color-canvas))]';

  // ── The tabs: a column (wide), a row in the dock, or a row in the bar (phone on its side) ──
  const tabs = (
    <nav
      role="tablist"
      aria-label="Panels"
      aria-orientation={layout === 'wide' ? 'vertical' : 'horizontal'}
      className={cn(
        'flex shrink-0',
        layout === 'wide' && 'w-[5.75rem] flex-col gap-1 overflow-y-auto px-1.5 py-2 bg-surface border-r border-brand/20',
        docked && 'border-t border-brand/20 bg-surface pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]',
        layout === 'tablet' && 'h-[calc(53px+env(safe-area-inset-bottom))]',
        layout === 'phone' && 'h-[calc(57px+env(safe-area-inset-bottom))]',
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
          {newGroup && <span aria-hidden="true" className={cn('shrink-0 bg-brand/20', layout === 'wide' ? 'mx-2 h-px' : 'my-2 w-px')} />}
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
              layout === 'wide' && 'h-14 [@media(max-height:50rem)]:h-12 flex-col gap-0.5 rounded-[10px] px-1 text-xs focus-visible:outline-offset-2',
              layout === 'tablet' && 'h-13 min-w-0 flex-1 flex-col gap-0.5 px-1 text-xs',
              layout === 'phone' && 'h-14 min-w-11 flex-1 flex-col gap-0.5 px-1.5 text-xs',
              layout === 'phone-landscape' && 'h-13 min-w-[3.625rem] flex-col gap-0.5 px-1.5 text-xs',
              // Same weight when chosen: semibold "Documents" overflowed the tab.
              shown ? 'bg-brand/15 text-brand-ink' : 'text-ink-muted hover:text-ink hover:bg-ink/5',
              shown && (layout === 'wide' ? 'shadow-[inset_3px_0_0_var(--color-brand)]'
                : docked ? 'shadow-[inset_0_3px_0_var(--color-brand)]' : 'shadow-[inset_0_-3px_0_var(--color-brand)]'),
            )}
          >
            <Icon className="w-5 h-5" aria-hidden="true" />
            {label}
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
  // in the dock out of sight at its 40 % height.
  const panelBody = (
    <div className="relative min-h-0 flex-1">
      {/* The session panels are the page's, moved in here (tableHosts.tsx). */}
      <div ref={sessionSlot.ref} className={cn('absolute inset-0', layout !== 'wide' && 'finger-controls', panel.party && 'invisible')} />
      {/* The Party content is the page's, moved in here. */}
      <div
        ref={partySlot.ref}
        role="tabpanel"
        aria-labelledby="session-tab-party"
        data-tour="panel-party"
        className={cn('absolute inset-0 overflow-y-auto scroll-py-u8 p-4', layout !== 'wide' && 'finger-controls', !panel.party && 'invisible')}
      />
    </div>
  );
  const foldButton = (
    <button
      type="button"
      onClick={() => panel.choose({ open: false, party: panel.party })}
      aria-label="Fold panel"
      title="Fold panel"
      // 40 px drawn and framed, as the Library header's close; a finger gets 44 (touch-hit).
      className="touch-hit inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-ink/18 text-ink-secondary hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      {docked ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <PanelLeftClose className="w-4 h-4" aria-hidden="true" />}
    </button>
  );
  // The tab's icon, name and line, what its panel puts in the header slot, and the fold button: the Library's tall header.
  const panelHeader = (
    <PanelHeader
      icon={WIDE_TAB_LOOKS[activeTab].icon}
      title={WIDE_TAB_LOOKS[activeTab].label}
      subtitle={wideTabSubtitle(activeTab, isGM)}
      actions={<>
        <div ref={setHeaderSlot} className="flex shrink-0 items-center gap-u4 text-[0.8125rem] text-ink-muted" />
        {foldButton}
      </>}
    />
  );
  // 384 px below 1,280 px wide, 448 from there (in rem, so a 4K screen's larger text widens it too); a phone on its side
  // gets 384 as well, the narrowest the Library's rows fit with their pills.
  const panelWidth = 'w-96 xl:w-112';
  const sidePanel = (
    <section
      id="wide-panel"
      aria-label={WIDE_TAB_LOOKS[libraryTab ?? activeTab].label}
      inert={!sideShown || undefined}
      className={cn(
        'relative shrink-0 overflow-hidden border-brand/20 bg-[color-mix(in_srgb,var(--color-surface)_30%,var(--color-canvas))]',
        sideShown ? cn(panelWidth, 'border-r') : 'w-0',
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
      className="flex h-5 pointer-coarse:h-11 shrink-0 cursor-grab touch-none items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
    >
      <span className="h-1 w-9 rounded-full bg-ink/25" aria-hidden="true" />
    </div>
  );

  const dockSection = (
    <section
      ref={dockPanel}
      id="wide-panel"
      aria-label={WIDE_TAB_LOOKS[activeTab].label}
      inert={!panel.open || undefined}
      data-dock-size={panel.open ? dock.size : 'folded'}
      style={dockStyle()}
      className={cn(
        // As wide as a sheet is drawn (SHEET_WIDTH): on a tablet held upright a full-width panel stretched every button to 800 px. The ground is the side panel's (cards stand lighter on it, as beside the map).
        `inset-x-0 ${SHEET_WIDTH} flex flex-col overflow-hidden rounded-t-2xl border-t border-brand/20 bg-[color-mix(in_srgb,var(--color-surface)_30%,var(--color-canvas))] shadow-[0_-8px_24px_rgb(0_0_0/0.25)]`,
        layout === 'phone' ? 'fixed z-50' : 'absolute z-40',
        'pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]',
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
      {/* Fixed, so it covers the header too; on a tablet under the sheet, which sits in the map's area like the dock. */}
      <div aria-hidden="true" onClick={closeLibrary} style={{ bottom: tabRows }} className={cn('fixed inset-x-0 top-0 bg-black/40', layout === 'phone' ? 'z-50' : 'z-40')} />
      <div
        ref={librarySheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={WIDE_TAB_LOOKS[libraryTab ?? activeTab].label}
        data-dock-size={layout === 'phone' ? undefined : dock.size}
        // On a phone full height up to the screen's top (Robin, 2026-12-07); on a tablet the dock's size and grip.
        style={layout === 'phone' ? { bottom: tabRows } : dockStyle(dragHeight)}
        className={cn(
          `inset-x-0 ${SHEET_WIDTH} flex flex-col overflow-hidden rounded-t-2xl border-t border-brand/20 bg-surface shadow-[0_-8px_24px_rgb(0_0_0/0.25)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]`,
          layout === 'phone' ? 'fixed top-[env(safe-area-inset-top)] z-50' : 'absolute z-40',
        )}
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

  return (
    <>
      <header
        className={cn(
          'relative z-40 flex h-12 pointer-coarse:h-13 shrink-0 items-center gap-1 border-b border-brand/20',
          layout === 'wide' ? 'px-2' : 'pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))]',
          phone && 'h-13',
          header,
        )}
      >
        {layout === 'wide' ? (
          <button
            type="button"
            // Asking first about work the page holds, such as Paint not saved.
            onClick={() => leavePage('/dashboard')}
            className="inline-flex shrink-0 items-center gap-2 h-10 pointer-coarse:h-11 px-4 rounded-xl border border-brand text-base font-medium text-brand-ink hover:bg-brand/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Dashboard
          </button>
        ) : (
          <button
            type="button"
            onClick={() => leavePage('/dashboard')}
            aria-label="Back to the dashboard"
            title="Dashboard"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <ChevronLeft className="w-5.5 h-5.5" aria-hidden="true" />
          </button>
        )}
        {layout === 'wide' && <span className="h-6 w-px shrink-0 bg-brand/20" aria-hidden="true" />}
        <h1
          className={cn('mx-1 min-w-0 truncate font-heading leading-6 font-bold text-brand-ink', phone ? 'text-[17px]' : 'text-lg')}
          title={campaign.name}
        >
          {campaign.name}
        </h1>
        {/* Only while not connected: connecting, offline, or an error with Retry. */}
        {status !== 'connected' && <ConnectionStatus />}
        <StatusChip status={campaign.status} dot={phone} />
        {campaign.currentVibe && !phone && (
          <span className="inline-flex shrink-0 items-center text-accent-ink" title={`Time of Day: ${campaign.currentVibe}`}>
            <Sun className="w-4 h-4" aria-hidden="true" />
            <span className="sr-only">Time of Day: {campaign.currentVibe}</span>
          </span>
        )}
        <span className="min-w-1 flex-1" />
        {layout === 'phone-landscape' && tabs}

        {/* What has room leaves ⋯ for the bar (points 28 and 11: the space before it is a spacer, nothing reserved):
            from tablet width the DM's Atmosphere pill and Settings, and Shortcuts on the wide layout; from tablet width
            the bar's buttons are framed icons, 6 px apart (a phone's keep the header's spacing). */}
        <div className={phone ? 'contents' : 'mr-1 flex shrink-0 items-center gap-1.5'}>
        {isGM && !phone && (
          <>
            <AtmospherePill onOpen={() => onOpenTool('atmosphere')} />
            <span className="mx-1 h-[22px] w-px shrink-0 bg-ink/16" aria-hidden="true" />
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
            ? 'bottom-[calc(57px+env(safe-area-inset-bottom))]'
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
        </div>
      </header>

      {/* Session Paused Banner — visible to players when session is paused */}
      {campaign.status === CampaignStatus.PAUSED && !isGM && <SessionPausedBanner />}

      {/* Relative, so it clips what is absolutely placed inside it. */}
      <div ref={area} className={cn('relative flex min-h-0 flex-1 overflow-hidden', docked && 'flex-col')}>
        {layout === 'wide' && tabs}
        {(layout === 'wide' || layout === 'phone-landscape') && sidePanel}

        {/* The map is the page's, moved in here (tableHosts.tsx). */}
        <main ref={mapSlot.ref} className={cn('relative min-w-0 min-h-0 flex-1 bg-canvas', layout !== 'wide' && 'finger-controls')} />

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
