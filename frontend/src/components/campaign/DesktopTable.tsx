// ============================================
// Desktop Table: the campaign table, in each of its four arrangements
//
// The title (back · campaign · connection · Live · time of day), the bar's
// buttons (Music, naming the track that plays, As player ▾, on the wide
// layout everyone's Shortcuts, the GM's Settings and AI, then ⋯) and the
// panel tabs in groups (Party │ Initiative, Log │ Notes, Handouts │ the
// GM's Scenes, a Library │ Session; on a phone the GM's Scenes and Library
// stay in ⋯), placed by `layout`:
//
// Everything floats over the map, which runs to every edge: opaque cards of
// one family (TABLE_CARD) 8 px from the edge, the safe areas and each other.
// Two cards at the top, the title and the buttons.
//
// - wide: the tabs are a rail on the left, as tall as its entries, and the
//   chosen tab's panel a card beside it. Tapping the open tab folds the panel
//   to the rail: folded by default below 1,280 px, open from there, the
//   choice kept per device (useWidePanel).
// - tablet: the tabs are a card at the foot, and a tab opens its panel as a
//   sheet over it, centred, 480 px at most.
// - phone (a phone upright): a tablet's arrangement, the sheet as wide as the
//   screen leaves.
// - phone-landscape (a phone on its side): the tabs a card between the two at
//   the top, the panel a card opening on the left.
//
// A tablet's sheet opens at its last size, at first tall (662 px as the sketch
// draws it, or as much as the top cards leave), and its grip drags it between
// folded, 40 % and tall. A phone's opens at rest, from y 185 with the top
// cards in sight, and the grip pulls it up to 8 px under them; it rises that
// far by itself where the screen is too short for the rest position, and it
// stands on an on-screen keyboard. Tapping the open tab folds a sheet; the
// size is kept per device (useDockPanel), and on a phone the browser's Back
// closes the panel before it leaves. The map keeps its size and view under
// whatever opens over it; its controls stand clear (tableChromeStore's
// mapCover).
//
// On a phone the session's state is a dot, and the GM's Library tabs are tiles
// at the top of ⋯, which rises as a sheet. The map's own tools are a rail on its
// right edge (MapCanvas).
//
// The map, the session panels and the Party content are the page's, drawn
// once and moved into this arrangement's slots (tableHosts.tsx), so they
// outlive it. A folded panel stays laid out, clipped to nothing and inert,
// so the chat keeps scrolling to its newest message and the roster keeps
// filling the hit points the map's bars read. A panel or a sheet comes and
// goes with a short movement (ui/slideAway.ts). The windows the bar opens are
// the page's too, so its buttons only ask the page to open them.
// ============================================

import { createPortal, flushSync } from 'react-dom';
import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type UIEvent } from 'react';
import { useAfterPaint } from '@/hooks/useAfterPaint';
import {
  BookOpen, ChevronDown, ChevronLeft, Dices, Ellipsis, Info, Keyboard, LogOut, Play, Map as MapIcon, MonitorCog, Music,
  PanelLeftClose, PauseCircle, ScrollText, Settings, Users, Signpost, Skull, Sparkles, UserRound, Wand, X, type LucideIcon,
} from 'lucide-react';
import { useLeavePage } from '@/hooks/useLeaveGuard';
import { nearestDockSnap, useDockPanel, useWidePanel } from '@/hooks/useWidePanel';
import { ABOVE_PHONE_TABS_CLASS, DOCK_FOOT, TABLE_CARD, type TableLayout, CARD_COLUMN, PANEL_AWAY } from '@/constants/layout';
import { useKeyboardInset } from '@/hooks/useKeyboardInset';
import { useContentFade, useKept, useSlideAway, cardMotion, useMotionRef } from '@/components/ui/slideAway';
import { useServerConfigQuery } from '@/hooks/queries';
import { TOUCH_ONLY, useMediaQuery } from '@/hooks/useMediaQuery';
import { useSessionStart } from '@/hooks/useSessionStart';
import { useToast } from '@/contexts/ToastContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import UndoButton from '@/components/campaign/UndoButton';
import { useGameStore } from '@/stores/gameStore';
import { useOpenSheet, type ShownCharacter } from '@/stores/openSheetStore';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { useBeforeFight } from '@/stores/beforeFightStore';
import { closeLibrary, fitLibraryToRole, libraryTabPanel, openLibrary, useTableChrome, NO_COVER, floatingBanner } from '@/stores/tableChromeStore';
import { holdNotices, useHeld } from '@/components/ui/noticeFold';
import { useSheet } from '@/components/campaign/compact/BottomSheet';
import { sheetOpened, UNDER_EVERY_SHEET } from '@/components/campaign/compact/sheetHistory';
import { DisplaySettings, DISPLAY_SETTINGS_LABEL } from '@/components/campaign/DisplaySettings';
import { startTour } from '@/components/campaign/tour/tourSteps';
import { DM_GUIDE, PLAYER_GUIDE } from '@/constants/guides';
import { type SessionToolKey } from '@/components/campaign/sessionTools';
import { partHoldingFocus, useTableSlot } from '@/components/campaign/tableHosts';
import { MEMBERS_LABEL } from '@/components/campaign/campaignNames';
import { LIBRARY_ICONS } from '@/components/campaign/libraryIcons';
import { LIBRARY_TABS, WIDE_TAB_GROUP, WIDE_TAB_LOOKS, isSessionTab, tabOfLibrary, unreadBadge, wideTabSubtitle, wideTabsFor, type WideTab } from '@/components/campaign/sessionTabs';
import TokenSymbol from '@/components/campaign/TokenSymbol';
import { LeaveCampaignDialog } from './LeaveCampaign';
import CampaignInfo from '@/components/campaign/CampaignInfo';
import { useCreatureBar } from '@/components/campaign/map/creature/CreatureBar';
import TargetFoot, { useTargetFold } from '@/components/campaign/TargetFoot';
import AiWriteCard from '@/components/campaign/AiWriteCard';
import TopBarMenu, { BAR_BUTTON_ON, BAR_ICON, MenuRow, MenuSeparator } from '@/components/campaign/TopBarMenu';
import PaceCard from '@/components/campaign/PaceCard';
import SceneLine from '@/components/campaign/SceneLine';
import ConnectionStatus from '@/components/ConnectionStatus';
import { NoSessionBanner, SESSION_STATUS_LABELS, SessionPausedBanner } from '@/components/campaign/sessionStatus';
import Modal from '@/components/ui/Modal';
import { PanelHeader } from '@/components/ui';
import { HANDLE_BAR_RING, UNDER_HANDLE } from '@/components/ui/PanelHeader';
import { CampaignStatus } from '@/types';
import type { AccessRevoked, Campaign } from '@/types';
import { cn } from '@/utils/cn';
import { PLACE_SPELL_AREA_EVENT, PLACE_TELEPORT_EVENT } from '@/utils/spells';
import { PLACE_CREATURES_EVENT } from '@/utils/summoning';
import TimeOfDayMenu, { TimeOfDayText } from '@/components/campaign/TimeOfDayMenu';

/**
 * The campaign's name in its card: one line where there is room, else two, and three smaller ones where the card's height does not
 * hold it. Only what three do not hold either is cut: WebKit does not trim a clamped text to its capitals, it would stand off the middle.
 * It adds only 28 px to the card's narrowest width, so it is the first thing a crowded top bar narrows. `wide`: its longest word, so none
 * breaks (one of more than 20 letters may, it would push the buttons' card off the page), and before the name takes a second line or the buttons' card narrows the scene's conditions give way, the longest first, down to their symbol.
 * `beside`: what else decides the room, so a change of it measures again.
 */
function CampaignName({ name, wide, beside }: { name: string; wide: boolean; beside: string }) {
  const box = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const words = box.current!.firstElementChild as HTMLElement;
    const fit = () => {
      const over = () => words.offsetHeight > box.current!.parentElement!.clientHeight;
      delete words.dataset.small;
      delete words.dataset.cut;
      const parts = [...box.current!.parentElement!.querySelectorAll<HTMLElement>('[data-scene-part]')];
      for (const part of parts) part.hidden = false;
      parts.sort((a, b) => b.offsetWidth - a.offsetWidth);
      const line = parseFloat(getComputedStyle(words).lineHeight);
      // Not simply the last child: a card that fades out stands behind it for a moment (ui/slideAway).
      const buttons = [...box.current!.closest('header')?.querySelectorAll<HTMLElement>(':scope > [data-table-card]') ?? []].pop();
      for (const part of parts) {
        const [wraps, width] = [words.offsetHeight > 1.25 * line, buttons?.offsetWidth];
        part.hidden = true;
        if (wraps || buttons?.offsetWidth !== width) continue;
        part.hidden = false;
        break;
      }
      if (over()) words.dataset.small = '';
      if (over()) words.dataset.cut = '';
    };
    fit();
    // jsdom has none.
    if (typeof ResizeObserver === 'undefined') return;
    const sized = new ResizeObserver(fit);
    sized.observe(box.current!);
    // Parts that went leave the name as wide as it is when room comes back: the bar and its cards say so.
    const bar = box.current!.closest('header');
    if (wide && bar) for (const el of [bar, ...bar.children]) sized.observe(el);
    return () => sized.disconnect();
  }, [name, wide, beside]);
  const whole = wide && !/\S{21}/.test(name);
  return (
    <h1 ref={box} className={cn('ml-1 grid', whole ? 'grid-cols-[minmax(min-content,1fr)]' : wide ? 'grid-cols-[minmax(9rem,1fr)]' : 'min-w-0 grid-cols-[minmax(1.75rem,1fr)]')} title={name}>
      <span className={cn('font-body text-base leading-5 font-bold text-ink [text-box:trim-both_cap_alphabetic] data-small:text-sm data-small:leading-4 data-cut:line-clamp-3', !whole && '[overflow-wrap:anywhere]')}>{name}</span>
    </h1>
  );
}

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

/** The fold button's symbol: the size and stroke of the dialogs' X (ui/Modal CLOSE_BASE). */
const FOLD_ICON = 'size-5 [stroke-width:1.92]';

/** The thin line between two groups of a top card. */
const BAR_LINE_CLASS = 'h-5 w-px shrink-0 bg-ink/20';
const BAR_LINE = <span className={BAR_LINE_CLASS} aria-hidden="true" data-bar-line="" />;
/** The one before the time of day, 12 px from the word before it as the others; none on the narrow card that has none before the state either. */
const TIME_LINE = <span className={cn(BAR_LINE_CLASS, 'ml-1 first:hidden @max-[17.5rem]:hidden')} aria-hidden="true" data-bar-line="" />;
// Where the map draws its controls into the bar; stable, so they are registered once.
/**
 * The same line, drawn before the view button: the map draws that one into its
 * slot (and not always), so the slot brings the line with it.
 */
/** BAR_LINE drawn before a group that may stand empty, and gone with it. */
const SLOT_LINE = "[&:not(:empty)]:before:h-5 [&:not(:empty)]:before:w-px [&:not(:empty)]:before:shrink-0 [&:not(:empty)]:before:bg-ink/20 [&:not(:empty)]:before:content-['']";
/** The one between the campaign's name and what stands beside it: none on a phone's narrow card. */
const STATE_LINE = `ml-auto pl-1 [&>span:first-child>.ml-1]:ml-0 [&:not(:empty)]:before:mr-1 @max-[17.5rem]:before:!hidden ${SLOT_LINE}`;
const asPlayerSlot = (el: HTMLElement | null) => { useTableChrome.setState({ asPlayerSlot: el }); };
const mapmakerSlot = (el: HTMLElement | null) => { useTableChrome.setState({ mapmakerSlot: el }); };

// The floating cards' side edges, clear of a notch.
const EDGE_LEFT = 'left-[max(0.5rem,env(safe-area-inset-left))]';
const EDGE_RIGHT = 'right-[max(0.5rem,env(safe-area-inset-right))]';
/** A tablet's sheet from below: a card of its own over the tab card, centred, the map in sight beside it. */
/** A tablet's tall sheet, as the upright sketch draws it: 662 px. */
const TABLET_TALL_REM = 41.375;
/** A phone's sheet at rest starts this far under its pulled-up place (app-rahmen: 185 against 68). */
const PHONE_REST_REM = 7.3125;
/** The least a phone's sheet keeps at rest, its head and a message field, before it rises instead (a keyboard). */
const PHONE_SHEET_MIN = '20rem';
const TABLET_SHEET = cn(TABLE_CARD, 'absolute mx-auto flex max-w-[30rem] flex-col overflow-hidden', EDGE_LEFT, EDGE_RIGHT);
/** A tablet's sheet leaves the two columns of map tools free at its right, and as much at its left to stay centred (below 716 px of width). */
const TABLET_SHEET_WIDTH = 'max-w-[min(30rem,calc(100%-14.75rem))]';
/** The map tools' two columns with the 8 px on both sides of them: half of what a tablet's sheet leaves free. */
const TOOLS_STRIP_REM = 7.375;
const COVER_SIDES = ['top', 'right', 'bottom', 'left'] as const;

/**
 * A panel list scrolled off its start fades out under the panel's head (24 px);
 * at rest it stays whole. Only a list that starts right under the head, and not
 * one with a fade of its own (ScrollCue).
 */
function fadeUnderHead(e: UIEvent<HTMLDivElement>) {
  const list = e.target as HTMLElement;
  if (list.closest('[data-sheet]')) return;
  if (list.getBoundingClientRect().top - e.currentTarget.getBoundingClientRect().top > 1 || list.className.includes('mask-image')) return;
  list.style.maskImage = list.scrollTop > 0 ? 'linear-gradient(transparent, black 1.5rem)' : '';
}

/**
 * The session status chip after the title: Live, Paused or No session; on a phone
 * a dot, named for screen readers; in a floating title card the dot and word alone.
 */
function StatusChip({ status, dot = false, plain = false }: { status: CampaignStatus; dot?: boolean; plain?: boolean }) {
  const label = SESSION_STATUS_LABELS[status];
  if (!label) return null;
  if (dot) {
    const fill = status === CampaignStatus.ACTIVE ? 'bg-success-ink' : status === CampaignStatus.PAUSED ? 'bg-warm-amber' : 'bg-stone-gray/50';
    return <span role="img" aria-label={label} title={label} className={cn('size-2 shrink-0 rounded-full', fill)} />;
  }
  const [ink, wash] = status === CampaignStatus.ACTIVE
    ? ['text-success-ink', 'bg-success/10']
    : status === CampaignStatus.PAUSED ? ['text-accent-ink', 'bg-warm-amber/10'] : ['text-ink-muted', 'bg-fill'];
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 font-semibold', ink, plain ? 'text-sm' : cn('rounded-full px-2.5 py-1 text-sm', wash))}>
      {status === CampaignStatus.PAUSED
        ? <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
        : <span className={cn('w-2 h-2 rounded-full', status === CampaignStatus.ACTIVE ? 'bg-success animate-pulse' : 'bg-stone-gray/50')} />}
      {plain ? <span className="[text-box:trim-both_cap_alphabetic]">{label}</span> : label}
    </span>
  );
}

const sessionRuns = (status: CampaignStatus) => status === CampaignStatus.ACTIVE || status === CampaignStatus.PAUSED;

/** The DM's chip is a button: it starts a session while none runs, and opens the Session tab while one does. */
function StatusButton({ status, starting, onStart, onOpen }: { status: CampaignStatus; starting: boolean; onStart: () => void; onOpen: () => void }) {
  const runs = sessionRuns(status);
  return (
    <button
      type="button"
      onClick={runs ? onOpen : onStart}
      disabled={starting}
      aria-label={runs ? `${SESSION_STATUS_LABELS[status]}: open Session` : undefined}
      title={runs ? 'Open Session.' : status === CampaignStatus.INACTIVE ? 'Players can move their tokens once a session runs.' : 'Players can move their tokens already. A session also keeps the time and a recap.'}
      // Its fill overhangs while a session runs, so the word takes no room from the campaign's name.
      className={cn('inline-flex h-11 shrink-0 items-center rounded-xl hover:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-60', runs ? '-mx-1.5 px-1.5' : 'gap-1.5 px-2 text-sm font-semibold text-brand-ink')}
    >
      {runs ? <StatusChip status={status} plain /> : <><Play className="size-4 shrink-0" aria-hidden="true" /><span className="[text-box:trim-both_cap_alphabetic]">Start session</span></>}
    </button>
  );
}

/** The level beside a playing track's name: four bars, their heights the still picture (reduced motion). */
const LEVEL_BARS = [6, 11, 8, 12];

/**
 * The Music button from tablet width (Mistwarden, 2026-12-05): a music note alone
 * while nothing plays, then the track that plays and a level moving gently.
 * It reads the server's now-playing state (stores/atmosphereStore); while the
 * table is paused the name stays and the level goes.
 */
function MusicPill({ onOpen, tour }: { onOpen: () => void; tour?: string }) {
  const nowPlaying = useAtmosphereStore((s) => s.nowPlaying);
  const name = nowPlaying?.assetId ? nowPlaying.title || null : null;
  const playing = !!nowPlaying?.assetId && nowPlaying.pausedAt === null;
  const idle = !nowPlaying?.assetId;
  return (
    <button
      type="button"
      data-tour={tour}
      onClick={onOpen}
      aria-label="Music"
      title={name ? `Music: ${name}` : 'Music'}
      // 14 px to its ink on both sides, so the bar's line stands as far from it as from an icon button.
      className={idle ? BAR_ICON : 'inline-flex h-11 min-w-0 shrink items-center gap-2 rounded-xl px-3.5 text-sm font-semibold text-ink-secondary transition-colors hover:bg-fill hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand'}
    >
      <Music className="size-[18px] shrink-0" aria-hidden="true" />
      {!idle && <span className="max-w-[180px] min-w-0 truncate py-1.5 [text-box:trim-both_cap_alphabetic]">{name ?? 'Music'}</span>}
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

/** The rail's Sheet entry: the shown character's token ring, 20 px. */
function SheetRing({ of }: { of: ShownCharacter }) {
  return <TokenSymbol icon={null} name={of.name} type={of.player ? 'player' : 'npc'} disposition={null} className="size-5 [&>span]:text-xs!" />;
}

/**
 * The panel's head in a box that stays and adds none to the layout: the character sheet brings a head of its own, and one that
 * comes or goes right beside the panels makes the browser work out the styles of everything in them (rules on what follows what).
 */
const inOwnBox = (head: ReactNode) => <div className="contents">{head}</div>;

/** Which part of the panel a tab shows. */
const partOf = (tab: WideTab) => (tab === 'party' || tab === 'sheet' ? tab : 'session');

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
  const { userRole, viewedMap, currentMap } = useCampaign();
  const { showToast } = useToast();
  const { start, starting } = useSessionStart(showToast);
  // The DM put the banner away: the top bar's Start session stays. An ended session brings it back.
  const [bannerClosed, setBannerClosed] = useState(false);
  const [statusSeen, setStatusSeen] = useState(campaign.status);
  if (statusSeen !== campaign.status) { setStatusSeen(campaign.status); setBannerClosed(false); }
  // Only a touch screen: no key to press a shortcut with.
  const touchOnly = useMediaQuery(TOUCH_ONLY);
  // Panel, creature sheet and tool rail together leave less of the map than a creature sheet is wide.
  const narrow = useMediaQuery('(max-width: 1279px)');
  const { status } = useWebSocket();
  const isGM = userRole === 'GM';
  const guide = isGM ? DM_GUIDE : PLAYER_GUIDE;
  const { data: serverConfig } = useServerConfigQuery();
  const mapSlot = useTableSlot('map');
  const sessionSlot = useTableSlot('session');
  const partySlot = useTableSlot('party');
  const sheetSlot = useTableSlot('sheet');
  const librarySlot = useTableSlot('library');
  // A Library panel (Scenes, Tokens, ...) shows in the panel slot, or a sheet
  // on the dock, without choosing a tab: closing it shows what was there.
  const library = useTableChrome((s) => s.library);
  const libraryLeaving = useTableChrome((s) => s.libraryLeaving);

  const sessionTab = useGameStore((s) => s.sessionTab);
  const setSessionTab = useGameStore((s) => s.setSessionTab);
  const setSessionShown = useGameStore((s) => s.setSessionShown);
  const unreadChat = useGameStore((s) => s.unreadChat);
  const phone = layout === 'phone' || layout === 'phone-landscape';
  const docked = layout === 'tablet' || layout === 'phone';
  const widePanel = useWidePanel();
  const dock = useDockPanel();
  const panel = docked ? dock : widePanel;
  // As the table turns between the side and the dock, its panels stand as the new layout has them, without a movement:
  // `settled` follows `docked` in the same render as what the turn itself opens (below).
  const [settled, setSettled] = useState(docked);
  const place = `${docked} ${settled}`;
  // A 5E campaign's players and DM have a Sheet entry. Anyone else sees the panel's sheet when they open one from a menu.
  const hasSheet = campaign.gameSystem === 'FIFTH_EDITION' && (isGM || userRole === 'PLAYER');
  const sheetOf = useOpenSheet((s) => s.shown);
  const part = panel.part === 'sheet' && !hasSheet && !sheetOf ? 'session' : panel.part;
  const activeTab: WideTab = part === 'session' ? sessionTab : part;
  const tabKeys = wideTabsFor(isGM, phone, hasSheet);
  /** The tab whose Library panel shows (Scenes, Library), if any. */
  const libraryTab = tabOfLibrary(library);
  /** The tab that takes the keyboard: the Library panel's while one shows (the GM's phone has none for it), else the panel's. */
  const focusTab: WideTab = libraryTab && tabKeys.includes(libraryTab) ? libraryTab : tabKeys.includes(activeTab) ? activeTab : 'party';
  /** The Library panel a tab opens: its own, or the Library tab's last one. */
  const libraryOf = (tab: WideTab) => (tab === 'scenes' ? tab : libraryTabPanel(isGM));
  /** The panel beside the tabs shows: a tab's, or a Library panel over it. */
  const sideShown = panel.open || library !== null;
  /** The Atmosphere card stands over the panel beside the tabs, or in its place. */
  const atmosphere = useTableChrome((s) => s.atmosphere) && !docked;
  // A press shows its tab chosen at once; the panels follow once that is on the screen.
  // A panel that only opens is there from its first frame.
  const wanted = useMemo(() => ({ part, tab: activeTab, library, shown: sideShown }), [part, activeTab, library, sideShown]);
  const followed = useAfterPaint(wanted);
  const drawn = followed.shown && sideShown ? followed : wanted;
  const drawnLibraryTab = tabOfLibrary(drawn.library);

  // Another page shows the panels again; set directly, so a switch to the
  // compact layout, which sets its own value, does not read the chat as seen.
  // A Library panel left open is not open on the next table; a reload,
  // which unmounts nothing, shows it again (tableChromeStore remembers it).
  useEffect(() => () => {
    useGameStore.setState({ sessionShown: true });
    closeLibrary();
    useTableChrome.setState({ libraryLeaving: null });
  }, []);

  // The Documents panel, remembered from an earlier visit, is the Handouts tab now, for every role.
  useEffect(() => {
    if (useTableChrome.getState().library !== 'documents') return;
    closeLibrary();
    setSessionTab('handouts');
    panel.choose({ open: true, part: 'session' });
    // Once, as the table mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The Session tab is the DM's: one remembered, or open as the role changes, is the Log for anyone else.
  useEffect(() => {
    if (userRole && userRole !== 'GM' && sessionTab === 'session') setSessionTab('log');
  }, [userRole, sessionTab, setSessionTab]);

  // A Library panel remembered from a GM's visit on this device is fitted to a player's role.
  useEffect(() => {
    if (userRole) fitLibraryToRole(userRole === 'GM');
  }, [userRole]);

  // Turning between a panel beside the tabs and the dock with the keyboard
  // in the session panels, Party or the sheet shows that part, so the control stays in
  // sight. A sheet that shows stays shown, whatever the other layout had open.
  useEffect(() => {
    const focused = partHoldingFocus();
    if (useTableChrome.getState().sheetShown && library === null) panel.choose({ open: true, part: 'sheet' });
    else if ((focused === 'session' || focused === 'party' || focused === 'sheet') && !panel.open) panel.choose({ open: true, part: focused });
    setSettled(docked);
    // As the layout mounts, and as the panel moves between the side and the dock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docked]);

  /** The panel beside the tabs, or in the dock, is this tab's. */
  const isOpen = (tab: WideTab) => libraryTab === tab || (panel.open && library === null && activeTab === tab);

  /** Show `tab`, or fold the panel when `tab` is the one open; a folded dock opens at its last size, a phone's at rest. */
  const selectTab = (tab: WideTab) => {
    if (layout === 'phone') useTableChrome.setState((s) => ({ tabPresses: s.tabPresses + 1 }));
    if (atmosphere) {
      flushSync(() => useTableChrome.setState({ atmosphere: false }));
      // The card gives the focus back to its button in the top bar, whose tooltip would lie over the panel's head.
      document.getElementById(`session-tab-${tab}`)?.focus();
      // The tab whose panel waits under the card brings it back, never folds it.
      if (isOpen(tab)) return;
    }
    // Scenes and Library show a Library panel: pressed again it closes and folds, as an open tab folds.
    if (LIBRARY_TABS.includes(tab)) {
      if (libraryTab !== tab) { openLibrary(libraryOf(tab)); return; }
      closeLibrary();
      if (panel.open) panel.choose({ open: false, part: panel.part });
      return;
    }
    // Over a Library panel a tab shows its own panel, never folds it.
    if (library !== null) closeLibrary();
    // Opened or picked while prompts wait, the panel shows and their cards fold.
    if (docked && useTableChrome.getState().waiting > 0) {
      holdNotices('sheet');
      if (peek && tab === activeTab) return;
    }
    if (panel.open && tab === activeTab && library === null) {
      panel.choose({ open: false, part: panel.part });
      return;
    }
    if (isSessionTab(tab)) setSessionTab(tab);
    if (docked && !panel.open) dock.choose({ open: true, part: partOf(tab), ...(layout === 'phone' && { size: 'mid' }) });
    else panel.choose({ open: true, part: partOf(tab) });
  };

  /** The Session tab, brought up and never folded. */
  const openSession = () => { if (library !== null || !panel.open || activeTab !== 'session') selectTab('session'); };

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
    if (atmosphere) useTableChrome.setState({ atmosphere: false });
    if (LIBRARY_TABS.includes(next)) openLibrary(libraryOf(next));
    else {
      if (library !== null) closeLibrary();
      if (isSessionTab(next)) setSessionTab(next);
      panel.choose({ open: true, part: partOf(next) });
    }
    document.getElementById(`session-tab-${next}`)?.focus();
  };

  // A Library panel's close names where it leads: the tab under it, or folding the panel.
  const underLabel = WIDE_TAB_LOOKS[drawn.tab].label;
  // A panel that leaves keeps the close button it had.
  useEffect(() => {
    if (!libraryLeaving) useTableChrome.setState({ libraryClose: layout !== 'wide' ? null : panel.open ? { back: underLabel } : 'fold' });
  }, [layout, panel.open, underLabel, libraryLeaving]);
  useEffect(() => () => useTableChrome.setState({ libraryClose: null }), []);

  // The ⋯ menu shows its rows, or Display on this device in their place.
  const [moreView, setMoreView] = useState<'rows' | 'display'>('rows');
  const [infoOpen, setInfoOpen] = useState(false);
  // A way out for a player or spectator; the server refuses the DM and the owner.
  const mayLeave = !!userRole && !isGM && !isOwner;
  const [leaveAsked, setLeaveAsked] = useState(false);

  // ── The dock (tablet, phone upright) ──
  // Its panel stands on the tab row, over the map's foot; while the grip is
  // dragged it follows the finger, and on release it snaps to folded, its
  // low size (a tablet's 40 %, a phone's rest) or tall, whichever is nearest. How much of the map it covers goes to
  // the map (tableChromeStore), which keeps its rail and cards above it.
  const area = useRef<HTMLDivElement>(null);
  const titleBar = useRef<HTMLElement>(null);
  const tabList = useRef<HTMLElement>(null);
  const sideCard = useRef<HTMLElement>(null);
  const dockPanel = useRef<HTMLElement>(null);
  // The panel beside the tabs comes from the rail, the docked one from the tab card, and each goes back the same way.
  // The map's cover reads offsets, so it changes once a press whatever the transform does.
  const sideHeld = useSlideAway(sideCard, sideShown, 'translateX(-0.75rem)', place);
  const dockHeld = useSlideAway(dockPanel, panel.open, 'translateY(0.75rem)', place);
  const sideClosing = !docked && sideHeld && !sideShown;
  const dockClosing = docked && dockHeld && !panel.open;
  // The open panel's header takes its count and actions (such as the Log), and keeps them until it is gone.
  const headed = panel.open || sideClosing || dockClosing;
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  // Before the frame: what the tab puts in the head comes with the tab.
  useLayoutEffect(() => {
    useTableChrome.setState({ panelHeader: headerSlot && headed && drawn.library === null ? { tab: drawn.tab, el: headerSlot } : null });
    return () => useTableChrome.setState({ panelHeader: null });
  }, [headerSlot, headed, drawn.tab, drawn.library]);
  useContentFade(sideCard, drawnLibraryTab ?? drawn.tab, sideShown, place);
  useContentFade(dockPanel, drawn.tab, panel.open, place);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; height: number; moved: boolean } | null>(null);
  /** A phone's: how much of the screen's foot its on-screen keyboard covers (Safari; Chrome resizes the page). */
  const keyboard = useKeyboardInset();
  /** What the docked panel stands on: the tab card and the 8 px round it, or a phone's keyboard. */
  const dockFoot = layout === 'phone' && keyboard > 0 ? `max(${DOCK_FOOT}, ${keyboard}px)` : DOCK_FOOT;
  /** The top cards and the 8 px under them, which the sheet stays below. */
  const toastRoom = useTableChrome((st) => st.toastRoom);
  const underTopCards = useTableChrome((st) => st.mapCover.top) + toastRoom + 8;
  // While prompts wait, an open panel their cards would lie on is its head alone (sketch karte/10-gedraenge no. 94): a press
  // on it opens it again and the cards fold to their lines (noticeFold `held`), as they do while someone types in it.
  const held = useHeld();
  const waiting = useTableChrome((st) => st.waiting);
  const notices = useTableChrome((st) => st.notices);
  const stackFoot = useTableChrome((st) => st.stackFoot);
  const mapRail = useTableChrome((st) => st.rail);
  /** The card column would lie on a tablet's open sheet: the screen is too narrow for both side by side. */
  const [lies, setLies] = useState(false);
  const cardsLie = layout === 'phone' || (layout === 'tablet' && lies);
  const peek = cardsLie && panel.open && waiting > 0 && held !== 'sheet' && dragHeight === null;
  // What the panel draws: a head alone that closes stays a head alone.
  const drawnPeek = useKept(dockClosing, peek);
  // Folded, it stands in front of nothing: the next card opens again.
  useEffect(() => { if (!panel.open && held === 'sheet') holdNotices(null); }, [panel.open, held]);
  // The chat counts as read only while its panel shows; folded, on Party or
  // its head alone, what arrives counts on the Log tab's badge.
  useEffect(() => {
    setSessionShown(panel.open && !atmosphere && drawn.part === 'session' && drawn.library === null && !peek);
    useTableChrome.setState({ partyShown: panel.open && drawn.part === 'party' && drawn.library === null, sheetShown: panel.open && drawn.part === 'sheet' && drawn.library === null && !peek });
  }, [panel.open, atmosphere, drawn.part, drawn.library, peek, setSessionShown]);
  // A sheet someone asked for (the map, Initiative, Party) brings the panel up, a docked one at its middle height, in front of the prompts.
  const raised = useOpenSheet((s) => s.raised);
  const [raisedSeen, setRaisedSeen] = useState(raised);
  const onRaised = useEffectEvent(() => {
    setRaisedSeen(raised);
    if (library !== null) closeLibrary();
    if (docked && useTableChrome.getState().waiting > 0) holdNotices('sheet');
    if (docked) dock.choose({ open: true, part: 'sheet', size: 'mid' });
    else panel.choose({ open: true, part: 'sheet' });
  });
  useEffect(() => { if (raised !== raisedSeen) onRaised(); }, [raised, raisedSeen]);
  // An area or a spell's creatures are placed on the map: the panel beside it stays, one that lies over it folds.
  const fold = () => panel.choose({ open: false, part: panel.part });
  const onPlaceArea = useEffectEvent(() => { if (layout !== 'wide' && panel.open) fold(); });
  useEffect(() => {
    const events = [PLACE_SPELL_AREA_EVENT, PLACE_CREATURES_EVENT, PLACE_TELEPORT_EVENT];
    events.forEach((name) => window.addEventListener(name, onPlaceArea));
    return () => events.forEach((name) => window.removeEventListener(name, onPlaceArea));
  }, []);
  // The same for an action's targets (TargetFoot.tsx), whose bar stands in the sheet, in another tab's panel or over the map.
  const targeting = useTargetFold({ open: panel.open, over: layout !== 'wide', fold, unfold: () => panel.choose({ open: true, part: panel.part }) });
  const panelShown = panel.open && library === null;
  // A creature's bar stands in its block; where that is folded or closed, here, whatever the panel shows.
  const creatureBar = useCreatureBar();
  const targetsInPanel = targeting && panelShown && (drawn.part !== 'sheet' || !!creatureBar);
  const targetsOnMap = targeting && !panelShown;
  const targetCard = useRef<HTMLDivElement>(null);
  const targetMoved = useMotionRef(cardMotion.below, targetCard);
  const bannerMoved = useMotionRef(cardMotion.above, floatingBanner);
  /** Where the sheet ends at the top: under the top cards, and under the cards' lines while it is held in front of them. */
  const sheetTop = held === 'sheet' && stackFoot ? Math.max(underTopCards, stackFoot + 8) : underTopCards;
  /** The panel's height at each snap, in px, from the screen's height and the room under the bar. */
  const snapHeights = () => {
    const room = area.current?.clientHeight ?? 0;
    const tabs = room - (dockPanel.current ? dockPanel.current.offsetTop + dockPanel.current.offsetHeight : room);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const tall = room - underTopCards - tabs;
    if (layout === 'phone') return { mid: tall - (PHONE_REST_REM - (parseFloat(dockPanel.current ? getComputedStyle(dockPanel.current).getPropertyValue('--pictured') : '') || 0)) * rem, tall };
    const mid = Math.min(room - tabs, Math.round(window.innerHeight * 0.4) - tabs);
    return { mid, tall: Math.min(tall, TABLET_TALL_REM * rem) };
  };
  // ── A Library panel on the dock: a sheet over a backdrop; Back, Escape, the
  // backdrop and its × close it, and a tab shows its own panel in its place.
  const libraryShown = docked && library !== null;
  const librarySheetRef = useSheet(libraryShown, true, closeLibrary);
  const backdrop = useRef<HTMLDivElement>(null);
  const sheetHeld = useSlideAway(librarySheetRef, libraryShown, 'translateY(0.75rem)', place);
  useSlideAway(backdrop, libraryShown, 'none', place);
  useContentFade(librarySheetRef, libraryTab ?? '', libraryShown, place);
  // A Library panel that was closed stays drawn only while its card or sheet is on its way out.
  const libraryGoes = sideClosing || (sheetHeld && !libraryShown);
  useLayoutEffect(() => {
    if (libraryLeaving && !libraryGoes) useTableChrome.setState({ libraryLeaving: null });
  }, [libraryLeaving, libraryGoes]);
  const sideLibrary = useKept(sideClosing, drawn.library);
  /** The grip resizes the Library sheet while it shows, else the dock; both share the dock's size. */
  const gripTarget = () => (libraryShown ? librarySheetRef.current : dockPanel.current);
  const dockDrag = libraryShown ? null : dragHeight;
  /** Sets the size; over the Library the dock stays folded or open as it was. */
  const setDockSize = (size: 'mid' | 'tall') => dock.choose({ open: libraryShown ? dock.open : true, part: dock.part, size });
  // A press on a sheet that is its head alone opens it and keeps its size.
  const toggleDockSize = () => { if (peek) holdNotices('sheet'); else setDockSize(dock.size === 'mid' ? 'tall' : 'mid'); };
  const onGripDown = (e: ReactPointerEvent<HTMLElement>) => {
    const el = gripTarget();
    // A sheet that is its head alone opens on the click (dockSection).
    if (!el || (peek && !libraryShown)) return;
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
    // A tap switches between the low size and tall.
    if (!d.moved) { toggleDockSize(); return; }
    const height = Math.max(0, d.height + d.y - e.clientY);
    const { mid, tall } = snapHeights();
    const snap = nearestDockSnap(height, mid, tall);
    if (snap !== 'folded') setDockSize(snap);
    else if (libraryShown) closeLibrary();
    else dock.choose({ open: false, part: dock.part });
  };
  // On a phone the browser's Back closes the open panel before it leaves the
  // page; a sheet or dialog over it closes first, whichever took its hold
  // first (sheetHistory).
  const foldPanel = useEffectEvent(() => panel.choose({ open: false, part: panel.part }));
  const backFolds = phone && panel.open;
  useEffect(() => {
    if (!backFolds) return undefined;
    const entry = sheetOpened(() => foldPanel(), UNDER_EVERY_SHEET);
    return () => entry.release();
  }, [backFolds]);

  // How much of the map lies under the frame: the top cards, the rail and an
  // open panel, or the sheet and the tab card. The map keeps its size.
  const banner = useTableChrome((st) => st.banner + st.pace);
  const paceCard = useBeforeFight((st) => st.pace);
  const asPlayer = useTableChrome((st) => st.playerPreview);
  useLayoutEffect(() => {
    const room = area.current;
    if (!room) return undefined;
    const measure = () => {
      if (drag.current) return;
      const next = { ...NO_COVER };
      // What goes still covers until it is gone, so a card on the map moves once it is free and not under the fading panel.
      const sheet = docked && dockHeld ? dockPanel.current : null;
      // A choice's bar over the tabs covers the map as a sheet does; empty, it is hidden and covers nothing.
      const foot = docked && targetCard.current?.offsetHeight ? targetCard.current : null;
      const lying = sheet ?? foot;
      // A tablet's sheet is narrow and centred: where it leaves the map tools' strip free, they reach down to the tabs.
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const aside = !!lying && !!tabList.current && room.clientWidth - lying.offsetLeft - lying.offsetWidth >= TOOLS_STRIP_REM * rem;
      useTableChrome.setState({ sheetUp: !!sheet && !aside, toolbarFoot: aside ? room.clientHeight - tabList.current!.offsetTop : null });
      const bar = titleBar.current;
      next.top = bar ? bar.offsetTop + bar.offsetHeight + banner : 0;
      // A phone on its side has its tabs in the top bar, so only its panel lies on the left.
      const rail = layout === 'wide' ? tabList.current : null;
      const edge = docked ? lying ?? tabList.current : (sideHeld ? sideCard.current : rail);
      const corner = rail ? { left: rail.offsetLeft, width: rail.offsetWidth, room: room.clientHeight - rail.offsetTop - rail.offsetHeight } : null;
      const corner0 = useTableChrome.getState().tabCorner;
      if (corner0?.left !== corner?.left || corner0?.width !== corner?.width || corner0?.room !== corner?.room) useTableChrome.setState({ tabCorner: corner });
      if (edge && docked) next.bottom = room.clientHeight - edge.offsetTop;
      // The Atmosphere card, as wide as the folded panel it stands for.
      else if (atmosphere && !sideHeld && sideCard.current) next.left = sideCard.current.offsetLeft + CARD_COLUMN.rem * rem;
      else if (edge) next.left = edge.offsetLeft + edge.offsetWidth;
      // The same object while the cover stays as it is, so a resize that changes nothing draws nothing.
      const was = useTableChrome.getState().mapCover;
      if (COVER_SIDES.some((side) => was[side] !== next[side])) useTableChrome.setState({ mapCover: next });
      useTableChrome.setState({ mapTop: Math.round(room.getBoundingClientRect().top) });
      setLies(!!sheet && sheet.getBoundingClientRect().right + 8 > window.innerWidth - (mapRail ? mapRail + 16 : 8) - CARD_COLUMN.rem * rem);
      // A phone's head stands on the cards (sketch no. 94): they keep their foot above the tabs and leave it room at the top.
      // `drawnPeek`: one that closes keeps the cards off it until it has gone.
      const head = drawnPeek && layout === 'phone' && sheet && tabList.current
        ? { foot: room.clientHeight - tabList.current.offsetTop, height: sheet.offsetHeight + 8 } : null;
      const head0 = useTableChrome.getState().sheetHead;
      if (head0?.foot !== head?.foot || head0?.height !== head?.height) useTableChrome.setState({ sheetHead: head });
      // The room between the two top cards, where a notice stands if it fits on one line (ToastContainer): on the wide layout from the travel pace's card on.
      const cards = bar && (bar.querySelectorAll(':scope > :not([inert])').length === 2 || layout === 'wide') ? [...bar.querySelectorAll(':scope > [data-table-card], [aria-label="Travel pace"]:not([inert])')].map((c) => c.getBoundingClientRect()).slice(-2) : null;
      const headerRoom = cards?.length === 2 ? { top: cards[0].top, left: cards[0].right, right: cards[1].left } : null;
      const room0 = useTableChrome.getState().headerRoom;
      if (room0?.top !== headerRoom?.top || room0?.left !== headerRoom?.left || room0?.right !== headerRoom?.right) useTableChrome.setState({ headerRoom });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    for (const el of [room, titleBar.current, tabList.current, sideCard.current, dockPanel.current, targetCard.current, ...(titleBar.current?.children ?? [])]) if (el) observer?.observe(el);
    return () => observer?.disconnect();
  }, [layout, docked, dockHeld, dock.size, dragHeight, keyboard, sideHeld, atmosphere, banner, paceCard, asPlayer, drawnPeek, notices, mapRail, targetsOnMap]);
  useLayoutEffect(() => () => { useTableChrome.setState({ mapCover: NO_COVER, mapTop: 0, headerRoom: null, sheetHead: null, tabCorner: null }); }, []);
  const coverLeft = useTableChrome((st) => st.mapCover.left);
  const dockStyle = (dragged = dockDrag, size = dock.size): React.CSSProperties => {
    if (dragged !== null) return { bottom: dockFoot, height: dragged };
    if (layout === 'phone') {
      const rest = `calc(${sheetTop}px + ${PHONE_REST_REM}rem - var(--pictured, 0rem))`;
      return {
        bottom: dockFoot,
        top: size === 'tall' ? sheetTop : `max(${sheetTop}px, min(${rest}, 100% - ${dockFoot} - ${PHONE_SHEET_MIN}))`,
      };
    }
    if (size === 'mid') return { bottom: dockFoot, height: `calc(40dvh - ${dockFoot})`, maxHeight: `calc(100% - ${sheetTop}px - ${dockFoot})` };
    return { bottom: dockFoot, height: `${TABLET_TALL_REM}rem`, maxHeight: `calc(100% - ${sheetTop}px - ${dockFoot})` };
  };

  const aiOffered = isGM && serverConfig?.ai?.enabled === true;
  const [aiOpen, setAiOpen] = useState(false);
  const aiRoot = useRef<HTMLDivElement>(null);
  const aiButton = useRef<HTMLButtonElement>(null);

  // ── The tabs: a rail (wide), a card at the foot (tablet, phone), or a card in the top bar (phone on its side) ──
  const tabs = (
    <nav
      ref={tabList}
      data-table-card
      role="tablist"
      aria-label="Panels"
      aria-orientation={layout === 'wide' ? 'vertical' : 'horizontal'}
      className={cn(
        'flex shrink-0',
        // Over the panel beside it (z-35): as the sketch, its shadow falls on the panel. Over the Atmosphere card's clear layer
        // in the top cards (z-41) too: one press opens a tab.
        layout === 'wide' && cn(TABLE_CARD, 'absolute top-17 z-[36] max-h-[calc(100%-4.75rem)] w-[4.875rem] flex-col gap-1 overflow-y-auto overscroll-contain px-0.5 py-1', EDGE_LEFT, atmosphere && 'z-[42]'),
        layout === 'tablet' && cn(TABLE_CARD, 'absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-[43] h-[3.625rem] items-center px-1', EDGE_LEFT, EDGE_RIGHT),
        layout === 'phone' && cn(TABLE_CARD, 'absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-[43] h-[3.625rem] items-center px-px', EDGE_LEFT, EDGE_RIGHT),
        layout === 'phone-landscape' && cn(TABLE_CARD, 'pointer-events-auto h-13 items-center px-px'),
      )}
    >
      {tabKeys.map((key, index) => {
        const { label, icon: Icon } = WIDE_TAB_LOOKS[key];
        const shown = !atmosphere && isOpen(key);
        // A thin line where the group changes: play, reading, prep, reference, the table.
        const newGroup = index > 0 && WIDE_TAB_GROUP[key] !== WIDE_TAB_GROUP[tabKeys[index - 1]];
        return (
          <Fragment key={key}>
          {/* On a tablet's tab card the groups stand apart by their gap alone; a phone's keeps one step. */}
          {newGroup && !phone && <span aria-hidden="true" className={cn('shrink-0', layout === 'wide' ? 'mx-2 my-1 h-px bg-ink/20' : 'mx-1 w-px')} />}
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
              // The column fits 768 px of height (an iPad on its side) at 56 px a tab, at 48 (still a finger's size) up to 800 px.
              layout === 'wide' && 'h-14 [@media(max-height:50rem)]:h-12 flex-col gap-1.5 rounded-xl text-xs',
              layout === 'tablet' && 'h-12 min-w-0 flex-1 flex-col gap-1.5 rounded-xl px-1 text-xs',
              // A phone's share the card by their words, each at least a finger wide. The open one is filled: 8 px beside its word, but at 360 px, where the DM's seven would not fit.
              phone && cn('h-12 min-w-11 flex-col gap-1.5 rounded-xl text-xs', shown ? 'px-2 max-[23.4rem]:px-0.5' : 'flex-auto px-0.5'),
              // Same weight when chosen: a semibold long word overflowed the tab.
              shown ? 'bg-fill-on text-brand-ink' : 'text-ink-muted hover:text-ink hover:bg-fill',
            )}
          >
            <span className="flex h-[1.0625rem] w-5 shrink-0 items-center justify-center">{key === 'sheet' && sheetOf ? <SheetRing of={sheetOf} /> : <Icon className="size-5 shrink-0" aria-hidden="true" />}</span>
            <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>
            {key === 'log' && unreadChat > 0 && (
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
    <div className="relative min-h-0 flex-1" onScrollCapture={fadeUnderHead}>
      {/* The session panels are the page's, moved in here (tableHosts.tsx). */}
      <div ref={sessionSlot.ref} aria-hidden={drawn.part !== 'session' || undefined} className={cn('absolute inset-0', layout !== 'wide' && 'finger-controls', drawn.part !== 'session' && PANEL_AWAY)} />
      {/* The Party content is the page's, moved in here. */}
      <div
        ref={partySlot.ref}
        role="tabpanel"
        aria-labelledby="session-tab-party"
        aria-hidden={drawn.part !== 'party' || undefined}
        data-tour="panel-party"
        // The first entry stands 24 px under the head's line (app-rahmen).
        className={cn('absolute inset-0 overflow-y-auto scroll-py-u8 p-4 pt-6', layout !== 'wide' && 'finger-controls', drawn.part !== 'party' && PANEL_AWAY)}
      />
      {/* The character sheet, which scrolls by itself. */}
      <div
        ref={sheetSlot.ref}
        role="tabpanel"
        {...(hasSheet ? { 'aria-labelledby': 'session-tab-sheet' } : { 'aria-label': 'Sheet' })}
        aria-hidden={drawn.part !== 'sheet' || undefined}
        data-tour="panel-sheet"
        className={cn('absolute inset-0', drawn.part !== 'sheet' && PANEL_AWAY)}
      />
    </div>
  );
  // The sheet's own head stands in for the panel's, with the fold button in it (SheetHost).
  const foldSlot = useTableChrome((s) => s.sheetFoldSlot);
  const inSheet = drawn.part === 'sheet' && !drawnPeek ? foldSlot : null;
  // Friend or foe, all round the panel, while the sheet in it has the character's picture, the shrunk head too (TokenPortrait).
  const sheetEdge = inSheet && drawn.library === null && sheetOf?.edge && (
    <span aria-hidden="true" data-panel-edge="" className="pointer-events-none absolute inset-0 z-20 hidden rounded-[inherit] border-2 group-has-data-pictured/panel:block" style={{ borderColor: sheetOf.edge }} />
  );
  // It takes the place of the panel's own grey edge, whose pixel stays as padding: a line inside an edge parts from it in the
  // round corners. A phone's panel rises by what the picture adds.
  const pictured = sheetEdge ? 'has-data-pictured:border-0 has-data-pictured:p-px has-data-pictured:[--pictured:2.1875rem]' : '';
  const foldButton = (
    <button
      type="button"
      onClick={() => panel.choose({ open: false, part: panel.part })}
      aria-label="Fold panel"
      title="Fold panel"
      // Only where the panel leaves the map too little room: the tour folds it there before a step about the map.
      data-tour={layout === 'wide' && !narrow ? undefined : 'fold-panel'}
      className={cn('inline-flex shrink-0 items-center justify-center text-ink-secondary hover:bg-fill hover:text-ink focus-visible:outline-2 focus-visible:outline-brand',
        inSheet ? 'hit-44 size-8 rounded-lg' : 'size-11 rounded-xl focus-visible:outline-offset-2')}
    >
      {/* A phone's sheet and a tablet's go down; a phone's head has the sketch's X. */}
      {layout === 'phone' ? <X className={FOLD_ICON} aria-hidden="true" />
        : docked ? <ChevronDown className={FOLD_ICON} aria-hidden="true" />
          : <PanelLeftClose className={FOLD_ICON} aria-hidden="true" />}
    </button>
  );
  // The tab's icon, name and line, what its panel puts in the header slot, and the fold button: the Library's tall header.
  const panelHeader = inSheet ? createPortal(foldButton, inSheet) : (
    <PanelHeader
      className={cn(drawnPeek || drawn.tab === 'notes' ? 'border-transparent' : 'border-ink/20', layout === 'phone' && UNDER_HANDLE)}
      icon={WIDE_TAB_LOOKS[drawn.tab].icon}
      title={WIDE_TAB_LOOKS[drawn.tab].title ?? WIDE_TAB_LOOKS[drawn.tab].label}
      subtitle={wideTabSubtitle(drawn.tab, isGM)}
      actions={<>
        <div ref={setHeaderSlot} className="flex shrink-0 items-center gap-u4 text-[0.8125rem] text-ink-muted" />
        {foldButton}
      </>}
    />
  );
  // 384 px at every width (in rem, so a 4K screen's larger text widens it too), the narrowest the Library's rows fit with
  // their pills; the card's content is that less its 1 px edges.
  const panelWidth = 'w-[23.875rem]';
  const sidePanel = (
    <section
      ref={sideCard}
      id="wide-panel"
      aria-label={WIDE_TAB_LOOKS[drawnLibraryTab ?? drawn.tab].label}
      inert={!sideShown || atmosphere || undefined}
      data-table-card={sideShown || undefined}
      className={cn(
        'group/panel absolute top-17 z-[35] overflow-hidden [&_.overflow-y-auto]:overscroll-contain',
        'bottom-[max(0.5rem,env(safe-area-inset-bottom))]',
        layout === 'wide' ? 'left-[calc(max(0.5rem,env(safe-area-inset-left))+5.375rem)]' : EDGE_LEFT,
        sideHeld ? cn(TABLE_CARD, 'w-96') : 'w-0',
        pictured,
      )}
    >
      {sheetEdge}
      {/* A Library panel over the tab's, which stays laid out under it. */}
      {sideLibrary && <div ref={librarySlot.ref} className={cn('absolute inset-y-0 left-0 z-10 flex flex-col overflow-y-auto bg-inherit', panelWidth, layout !== 'wide' && 'finger-controls')} />}
      <div className={cn('flex h-full flex-col', panelWidth, sideLibrary && PANEL_AWAY)} aria-hidden={sideLibrary !== null || undefined} inert={sideLibrary !== null || undefined}>
        {inOwnBox(panelHeader)}
        {panelBody}
        {targetsInPanel && <TargetFoot className="shrink-0 border-t border-hairline" />}
      </div>
    </section>
  );
  /** The grip: drag between folded, the low size and tall; a tap switches the last two. 44 px tall for a finger. */
  const grip = (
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
      // 12 px in the panel, where its bar ends: the head's 16 px of air count from there. A finger's 44 reach down over the header's middle, clear of its buttons.
      // A phone's takes 12 px, its bar 6 px down: the rest of its 44 lies in the head's top air (UNDER_HANDLE).
      // The character sheet's rings leave the grip 20 px, so it is wider; its head's 16 px count from the bar too (--under-grip).
      // With the Library's head slid away rows lie under the grip: it keeps to its strip.
      className={cn('relative z-10 mx-auto flex shrink-0 cursor-grab touch-none items-start justify-center',
        'pointer-coarse:group-has-data-collapsed/panel:-mb-3 pointer-coarse:group-has-data-collapsed/panel:h-6',
        layout === 'phone' && !(inSheet && library === null)
          ? cn('-mb-8 h-11 w-32 pt-1.5', HANDLE_BAR_RING)
          : cn('pt-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
            inSheet && library === null ? '-mb-4 h-5 w-48 group-has-data-side-edge/panel:-mb-5' : '-mb-2 h-5 w-32 pointer-coarse:-mb-8 pointer-coarse:h-11'))}
    >
      <span data-handle-bar="" className="h-1 w-9 rounded-full bg-ink/30 group-has-data-side-edge/panel:bg-ink group-has-data-side-edge/panel:ring-2 group-has-data-side-edge/panel:ring-surface/60" aria-hidden="true" />
    </div>
  );

  // Its head alone: a phone's stands on the cards, a tablet's stays at the foot under them. Closing, it keeps the height it
  // had, one let go by the grip too.
  const drawnStyle = useKept(dockClosing, peek ? { bottom: layout === 'phone' && notices ? notices + 8 : dockFoot } : dockStyle());
  const dockSection = (
    <section
      ref={dockPanel}
      id="wide-panel"
      aria-label={WIDE_TAB_LOOKS[activeTab].label}
      inert={!panel.open || undefined}
      data-dock-size={panel.open ? dock.size : 'folded'}
      data-table-card={panel.open || undefined}
      // A prompt that arrives while someone types in it leaves it open (noticeFold `typingIn`).
      data-holds={cardsLie ? 'sheet' : undefined}
      onClick={peek ? (e) => { if (!(e.target as HTMLElement).closest('button')) holdNotices('sheet'); } : undefined}
      style={drawnStyle}
      className={cn(TABLET_SHEET, layout === 'tablet' && TABLET_SHEET_WIDTH, 'group/panel z-40 [--under-grip:0.5rem]', pictured, drawnPeek && 'cursor-pointer', !dockHeld && dockDrag === null && 'invisible')}
    >
      {sheetEdge}
      {grip}
      {inOwnBox(panelHeader)}
      {/* Kept mounted, so what was typed stays. */}
      <div className={drawnPeek ? 'h-0 overflow-hidden' : 'contents'} inert={drawnPeek || undefined}>{panelBody}</div>
      {targetsInPanel && !peek && <TargetFoot className="shrink-0 border-t border-hairline" />}
    </section>
  );

  const drawnSheet = useKept(!libraryShown, (
    <>
      {/* Fixed, so it covers the top cards too, under the sheet; the tabs stay in sight (their card lies over it). */}
      <div ref={backdrop} aria-hidden="true" onClick={closeLibrary} className="fixed inset-0 z-[42] bg-black/40" />
      <div
        ref={librarySheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={WIDE_TAB_LOOKS[libraryTab ?? activeTab].label}
        data-dock-size={dock.size}
        // The dock's size and grip.
        style={dockStyle(dragHeight)}
        className={cn(TABLET_SHEET, layout === 'tablet' && TABLET_SHEET_WIDTH, 'group/panel z-[42]')}
      >
        {grip}
        <div ref={librarySlot.ref} className="finger-controls flex min-h-0 flex-1 flex-col overflow-y-auto" />
      </div>
    </>
  ));
  // On its way out it takes no press and no focus.
  const librarySheet = docked && sheetHeld && <div className="contents" inert={!libraryShown || undefined}>{drawnSheet}</div>;

  // ── On the GM's phone the Library tabs are tiles at the top of ⋯ ──
  const libraryTiles = (
    <div role="group" aria-label="Library" className="px-4 pt-1 pb-2">
      <div className="grid grid-cols-3 gap-2">
        <LibraryTile icon={MapIcon} label="Scenes" tour="tool-maps" onSelect={() => onOpenTool('maps')} />
        <LibraryTile icon={LIBRARY_ICONS.tokens} label="Tokens" tour="tool-tokens" onSelect={() => onOpenTool('tokens')} />
        <LibraryTile icon={Skull} label="Creatures" tour="tool-creatures" onSelect={() => onOpenTool('creatures')} />
        <LibraryTile icon={Sparkles} label="Spells" tour="spells" onSelect={() => openLibrary('spells')} />
        <LibraryTile icon={LIBRARY_ICONS.items} label="Items" tour="items" onSelect={() => openLibrary('items')} />
        <LibraryTile icon={ScrollText} label="Options" tour="options" onSelect={() => openLibrary('options')} />
        <LibraryTile icon={Dices} label="Tables" tour="tables" onSelect={() => openLibrary('tables')} />
      </div>
    </div>
  );

  // What has room leaves ⋯ for the bar: from tablet width the DM's Music and Settings, and Shortcuts on the wide layout.
  const barButtons = (
    <>
      {(isGM || userRole === 'PLAYER') && <><UndoButton />{!phone && BAR_LINE}</>}
      {/* Undo | the note | the view | shortcuts, settings, AI | ⋯, a line between those that are there; a phone has none. */}
      {!phone && <MusicPill tour={isGM ? 'tool-atmosphere' : undefined} onOpen={() => onOpenTool('atmosphere')} />}

      {/* As player ▾ runs on the map's preview, so the map draws it here (MapCanvas). */}
      <span ref={asPlayerSlot} className={cn('contents', !phone && SLOT_LINE)} />

      {!phone && (isGM || (layout === 'wide' && !touchOnly) || aiOffered) && BAR_LINE}
      {layout === 'wide' && !touchOnly && (
        <button type="button" onClick={onOpenShortcuts} aria-label="Keyboard shortcuts" title="Keyboard shortcuts" className={BAR_ICON}>
          <Keyboard className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
      )}
      {isGM && !phone && (
        <button type="button" data-tour="tool-settings" onClick={() => onOpenTool('settings')} aria-label="Campaign settings" title="Campaign settings" className={BAR_ICON}>
          <Settings className="w-[18px] h-[18px]" aria-hidden="true" />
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
            className={cn(BAR_ICON, aiOpen && BAR_BUTTON_ON)}
          >
            <Wand className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
          <AiWriteCard open={aiOpen} onClose={() => setAiOpen(false)} campaignId={campaign.id} phone={phone} root={aiRoot} button={aiButton} />
        </div>
      )}

      {!phone && BAR_LINE}

      <TopBarMenu
        label="More"
        icon={Ellipsis}
        align="right"
        tour="more-menu"
        sheet={layout === 'phone'}
        framed
        onOpenChange={(open) => { if (!open) setMoreView('rows'); }}
        listClassName={layout === 'phone'
          ? ABOVE_PHONE_TABS_CLASS
          : moreView === 'display' || layout === 'phone-landscape' ? 'w-72' : undefined}
      >
        {moreView === 'display' ? (
          <div data-tour="display-panel" data-keep-open role="group" aria-label={DISPLAY_SETTINGS_LABEL} className="px-3 pb-3">
            <button
              type="button"
              onClick={() => setMoreView('rows')}
              className="-ml-1 mb-1 inline-flex min-h-10 pointer-coarse:min-h-11 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-ink hover:bg-brand/10"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              {DISPLAY_SETTINGS_LABEL}
            </button>
            <div data-card-body="" className="flex flex-col">
              <DisplaySettings />
            </div>
          </div>
        ) : (
          <>
            {/* On the GM's phone Library is the top of ⋯, as tiles; a player's is a tab in the bar. */}
            {phone && isGM && libraryTiles}
            {!isGM && phone && <MenuRow icon={Music} label="Music" onSelect={() => onOpenTool('atmosphere')} />}
            {/* Settings shows anyone else the members, where they change their own colour. */}
            {!isGM && (isOwner
              ? <MenuRow icon={Settings} label="Owner settings" title="Owner settings — delete, or take back the DM role" onSelect={() => onOpenTool('settings')} />
              : <MenuRow icon={Users} label={MEMBERS_LABEL} onSelect={() => onOpenTool('settings')} />
            )}
            {isGM && (
              <>
                {/* Mapmaker, where the map offers it, is the map's own row (MapCanvas). */}
                <span ref={mapmakerSlot} className="contents" />
                {phone && (
                  <>
                    <MenuRow icon={Music} label="Music" tour="tool-atmosphere" onSelect={() => onOpenTool('atmosphere')} />
                    <MenuRow icon={Settings} label="Campaign settings" tour="tool-settings" onSelect={() => onOpenTool('settings')} />
                  </>
                )}
              </>
            )}
            {(!isGM || phone) && <MenuSeparator />}
            {layout !== 'wide' && !touchOnly && <MenuRow icon={Keyboard} label="Keyboard shortcuts" onSelect={onOpenShortcuts} />}
            <MenuRow icon={Signpost} label="Tour" tour="tour-button" onSelect={startTour} />
            <MenuRow icon={BookOpen} label={guide.label} onSelect={() => { window.open(guide.url, '_blank', 'noopener,noreferrer'); }} />
            <MenuRow icon={MonitorCog} label={DISPLAY_SETTINGS_LABEL} tour="display" more keepOpen expanded={false} onSelect={() => setMoreView('display')} />
            <MenuRow icon={Info} label="Campaign info" more onSelect={() => setInfoOpen(true)} />
            <MenuRow icon={UserRound} label="Profile" onSelect={() => leavePage('/profile', { table: `/campaigns/${campaign.id}` })} />
            {mayLeave && (
              <>
                <MenuSeparator />
                <MenuRow icon={LogOut} label="Leave campaign" tone="danger" onSelect={() => setLeaveAsked(true)} />
              </>
            )}
          </>
        )}
      </TopBarMenu>
    </>
  );

  // Asking first about work the page holds, such as Paint not saved.
  const toDashboard = () => leavePage('/dashboard');
  // Only while not connected: connecting, offline, or an error with Retry.
  const connection = status !== 'connected' && <ConnectionStatus />;

  const topCards = (
    <header ref={titleBar} className={cn('pointer-events-none absolute top-2 z-[41] flex justify-between gap-2', EDGE_LEFT, EDGE_RIGHT)}>
      {/* On the wide layout the title card ends where the panel does, open or not, or past it.
          On the others the back button's 44 px begin at its edge, so the arrow has 19 px on both sides.
          Short of room, the name gives way first, then the buttons' track. Under
          768 px a lost connection is its symbol and Retry, without the word. */}
      <div
        data-table-card
        className={cn(
          TABLE_CARD, 'pointer-events-auto flex h-13 min-w-min shrink-[1000] items-center gap-2 pr-4 max-md:[&_[role=status]_span]:sr-only',
          layout === 'wide' && 'max-w-[42rem] pl-[0.1875rem]',
          // A phone's fills the row up to the buttons' card; under 375 px it draws closer.
          // Where a second button narrows it, the time of day is its symbol alone, so the name keeps its room.
          layout === 'phone' && '@container flex-1 max-[375px]:gap-1 max-[375px]:pr-3',
          // The tabs' card takes a sideways phone's middle.
          layout === 'phone-landscape' && '[&_[role=status]_span]:sr-only',
        )}
      >
        {/* On the wide layout as wide as the panel, or wider for its parts (Start session, a long name or time of day): in a box of its own,
            as the card has one narrowest width only, `min-w-min`, without which its parts would run out of it. */}
        <div data-title-parts="" className={cn('flex h-full flex-1 items-center gap-[inherit]', layout === 'wide' ? 'min-w-[calc(28.1875rem-2px)]' : 'min-w-0')}>
          <button
            type="button"
            onClick={toDashboard}
            aria-label={layout === 'wide' ? undefined : 'Back to the dashboard'}
            title="Dashboard"
            className={cn(
              'inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl text-base font-semibold text-ink-secondary hover:bg-fill hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
              layout === 'wide' ? '-mr-1.25 px-2' : 'bare-back -mr-3 max-[375px]:-mr-2', // the name starts where the button ends: as much air right of the arrow as left
            )}
          >
            <ChevronLeft className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {layout === 'wide' && <span className="[text-box:trim-both_cap_alphabetic]">Dashboard</span>}
          </button>
          {layout === 'wide' && BAR_LINE}
          <CampaignName name={campaign.name} wide={layout === 'wide'} beside={`${campaign.status} ${campaign.currentVibe} ${paceCard} ${JSON.stringify(viewedMap?.sceneConditions ?? '')}`} />
          {connection}
          {/* At the card's right end, behind a line where anything stands here. */}
          <span data-table-state className={cn('flex shrink-0 items-center gap-2', STATE_LINE, layout === 'wide' && !isGM && 'pr-0.5')}>
            {/* A phone's card has room for the dot only. None while the connection is lost: a green dot would contradict it. */}
            {!connection && (isGM && layout !== 'phone' ? <StatusButton status={campaign.status} starting={starting} onStart={() => void start()} onOpen={openSession} /> : <StatusChip status={campaign.status} plain dot={layout === 'phone'} />)}
            <SceneLine conditions={viewedMap?.sceneConditions} narrowHidden={isGM} parts={layout === 'wide'} />
            {/* A phone on its side has no room for it beside the campaign's whole name. */}
            {layout !== 'phone-landscape' && (isGM || campaign.currentVibe) && TIME_LINE}
            {isGM ? (
              <TimeOfDayMenu campaign={campaign} phone={phone} wide={layout === 'wide'} dockTab={layout === 'phone' && panel.open ? activeTab : null} onFoldDock={fold} className="-ml-1 -mr-2.25 @max-[20rem]:-mr-2.5" />
            ) : campaign.currentVibe && <TimeOfDayText period={campaign.currentVibe} />}
          </span>
        </div>
      </div>
      {layout === 'phone-landscape' && tabs}
      {isGM && layout === 'wide' && <PaceCard inRow />}
      <div data-table-card className={cn(TABLE_CARD, 'pointer-events-auto flex h-13 min-w-0 items-center gap-1 px-[0.1875rem]', layout === 'phone' && 'max-[375px]:px-0')}>
        {barButtons}
      </div>
    </header>
  );

  // Seen by players while tokens wait, and by the DM while no session runs: not over the banner of a scene being prepared.
  const paused = campaign.status === CampaignStatus.PAUSED && !isGM;
  const ended = campaign.status === CampaignStatus.INACTIVE && !!userRole && (!isGM || (!bannerClosed && viewedMap?.id === currentMap?.id));

  return (
    <>
      {/* Relative, so it clips what is absolutely placed inside it. */}
      <div ref={area} className={cn('relative flex min-h-0 flex-1 overflow-hidden', docked && 'flex-col')}>
        {topCards}
        {isGM && layout !== 'wide' && <PaceCard inRow={false} />}
        {/* Under the top cards, between the panel and the map's tools. */}
        {(paused || ended) && (
          <div ref={bannerMoved} data-table-card className={cn(TABLE_CARD, 'absolute top-17 z-[31] overflow-hidden', EDGE_RIGHT)} style={{ left: coverLeft + 8 }}>
            {paused ? <SessionPausedBanner spectator={userRole === 'SPECTATOR'} />
              : <NoSessionBanner role={userRole!} starting={starting} onStart={() => void start()} onClose={() => setBannerClosed(true)} />}
          </div>
        )}
        {layout === 'wide' && tabs}
        {(layout === 'wide' || layout === 'phone-landscape') && sidePanel}

        {/* The map is the page's, moved in here (tableHosts.tsx). It fills the screen under the cards. */}
        <main ref={mapSlot.ref} className={cn('absolute inset-0 bg-canvas', layout !== 'wide' && 'finger-controls')} />

        {docked && dockSection}
        {targetsOnMap && (
          <TargetFoot
            ref={targetMoved}
            style={docked ? { bottom: dockFoot } : { left: coverLeft + 8 }}
            className={docked
              ? cn(TABLET_SHEET, layout === 'tablet' && TABLET_SHEET_WIDTH, 'z-40')
              : cn(TABLE_CARD, 'absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-[34] w-96 overflow-hidden')}
          />
        )}
        {librarySheet}
        {docked && tabs}
      </div>

      <Modal icon={Info} open={infoOpen} onClose={() => setInfoOpen(false)} title="Campaign info" size="sm">
        <CampaignInfo onLeft={onLeft} />
      </Modal>
      {leaveAsked && <LeaveCampaignDialog campaign={campaign} onClose={() => setLeaveAsked(false)} onLeft={onLeft} />}
    </>
  );
}
