// Added for Mistwarden on 2026-11-28.
/**
 * The guided tour over the table: a ring around what the step is about and
 * a card saying what it is, with Back, Next (Done, or Skip, where the step
 * asks for something) and End tour. Escape ends it too.
 *
 * Everything but the card lets presses through, so what the step asks for
 * can be done with the tour open. The ring follows its target as the page
 * moves, finding it again if it is redrawn (a reload, a reset, a turn of the
 * tablet), and with no target the card stands in the middle. The steps and
 * how they find their targets are in tour/tourSteps.ts.
 */

import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Signpost, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { CLOSE_BUTTON_IN_ROW, DIALOG_CARD, DIALOG_HEAD_LINE } from '@/components/ui/Modal';
import StepTrack from '@/components/ui/StepTrack';
import TitleTile from '@/components/ui/TitleTile';
import { cn } from '@/utils/cn';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { useCompactLayout, useTableLayout } from '@/contexts/LayoutContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { cancelTargets, closeTargetResult, useTargets } from '@/stores/targetStore';
import { usesCombatEvents } from '@/utils/combatCast';
import { touring } from '@/utils/pageMarks';
import { controlsToken } from '@/utils/tokenOwnership';
import type { Box as RoomBox } from '@/utils/weather';
import { AIR } from './map/cardParts';
import { clearOf, openRect } from './map/mapCover';
import { useStatBlockCards } from './map/statCardSlots';
import { freePlace, leastPlace, type Size, type Spot } from './tour/cardPlace';
import {
  clearTour, COMBAT_CARD, findShown, loadTour, offersTour, pageDom, revealStep, saveTour, startTour, stepNote, TOUR_NAMES, TOUR_START_EVENT, tourAnswered, TOURS, type PlayWay, type TourKind, type TourStep,
} from './tour/tourSteps';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

export interface TableTourProps {
  campaignId: string;
  kind: TourKind;
  practice: boolean;
  live: boolean;
  userId?: string;
  role?: string | null;
  /** The name at the card's foot, if not the tour's own. */
  name?: string;
  /** The way to play whose task each step asks for (the practice campaign's fight). */
  way?: PlayWay;
  /** A control under the step's text. */
  extra?: (last: boolean) => ReactNode;
  /** Gone through to the end, by Finish. */
  onFinish?: () => void;
  /** Over, by Finish, its cross or Escape. */
  onEnd?: () => void;
  /** The step it opens on; unset, the place kept on this device. A browser that refuses storage keeps none. */
  start?: number;
  /** The step on screen, each time it changes. */
  onStep?: (index: number) => void;
}

const OFFER_ID = 'tour-offer';

/** The card's gap from the screen's edges and from its target, in pixels: that of the table's cards. */
const GAP = AIR;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
  /** The columns its card stands beside: those of the panel it is in or beside, else its own. */
  from: number;
  to: number;
  column: { top: number; height: number };
  /** The map, whose card stands in its corner, and whose ring runs inside its edge. */
  map: boolean;
  /** Below 1,024 px: a map tool that is on and now needs the map, or the display choices, open. */
  covered: boolean;
}

/** Taken for the card folded by itself until it is measured. */
const TASK_SIZES = { task: { width: 352, height: 100 }, slim: { width: 224, height: 160 } };

/** How far the ring and its line reach past what they stand round. */
const RING = 7;

/** What lies on the map: the table's cards (the rail, a creature's sheet, a notice), a folded rail, a picked token's card and a phone's sheet of a tool. */
const ON_MAP = '[data-table-card], [data-rail-columns], [data-token-card]:not([inert]), section[data-rail-card]';
/** What a press brings and the reader now needs: a notice, a creature's sheet, a tool's card, the bar of a choice, a menu, a dialog or the note of a save. */
const BROUGHT = '[data-notice-host] [data-table-card], [data-stat-id], [data-rail-card]:not(body), [data-target-bar], [role="menu"], [role="listbox"], [role="dialog"]:not([data-tour-card]), [data-tour~="con-save"]';

/** A tool whose next press draws or places something on the map. */
const DRAWS = '[data-tour~="in-hand"], :is([data-tour~="aoe"], [data-tour~="measure"])[aria-pressed="true"]';

/** A menu of the top bar, open; brought too, unless the target is one of its tiles. */
const BAR_MENU = '[aria-haspopup="true"][aria-expanded="true"] ~ [role="group"]';

/** Where a target is. The map runs under the table's bars, panels and cards: of it, the part they leave free. */
function boxOf(el: Element, compact: boolean): Box {
  const { top, left, width, height } = el.getBoundingClientRect();
  if (el.matches('[data-tour~="map"]')) {
    const open = openRect({ width, height }, useTableChrome.getState().mapCover);
    const cards = Array.from(document.querySelectorAll(ON_MAP)).map((card) => card.getBoundingClientRect());
    const free = clearOf({ ...open, x: left + open.x, y: top + open.y }, cards);
    return { top: free.y, left: free.x, width: free.width, height: free.height, from: free.x, to: free.x + free.width, column: { top: free.y, height: free.height }, map: true, covered: false };
  }
  // The map tools' card is a section. A rail tab counts as in the panel beside it, open: what its step asks for is in there.
  const panel = el.closest('[data-tour^="panel-"], #wide-panel') ?? el.closest('section') ?? (el.matches('[data-tour^="tab-"]') && document.querySelector('#wide-panel[data-table-card]'));
  const column = (!compact && panel ? panel : el).getBoundingClientRect();
  // A long list runs on under the tabs at the screen's foot.
  const foot = roomFoot();
  return { top, left, width, height: top < foot ? Math.min(height, foot - top) : height, from: Math.min(left, column.left), to: Math.max(left + width, column.right), column: { top: column.top, height: column.height }, map: false, covered: compact && el.matches('[aria-pressed="true"], [data-tour~="in-hand"], [data-tour="display-panel"]') };
}

/** The card whole; folded by itself to its title and its task, narrower where that has no room either; folded by hand to the title line. */
type Shape = 'open' | 'task' | 'slim' | 'line';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The foot of the card's room: the top of the dock's tab row where it runs
 * along the screen's foot (a tablet, a phone upright), else the window's.
 * The card stood over the tabs.
 */
function roomFoot(): number {
  const tabs = document.querySelector('[data-tour="tab-log"]')?.closest('nav')?.getBoundingClientRect();
  return tabs && tabs.top > window.innerHeight / 2 ? tabs.top : window.innerHeight;
}

const roomBox = (): RoomBox => ({ x: GAP, y: GAP, width: window.innerWidth - 2 * GAP, height: roomFoot() - 2 * GAP });
const asBox = (el: Element): RoomBox => { const { left, top, width, height } = el.getBoundingClientRect(); return { x: left, y: top, width, height }; };
// Of two inside one another the outer: what a sheet holds runs on under its edge.
const drawn = (selector: string, but?: Element | null) => Array.from(document.querySelectorAll(selector)).filter((el) => !(but && el.contains(but)) && !el.parentElement?.closest(selector) && !el.closest('.panel-away, [inert]') && getComputedStyle(el).visibility !== 'hidden').map(asBox).filter((b) => b.width > 0 && b.height > 0);

/**
 * What the card stands clear of, by level (cardPlace.ts): all of it and the table's other cards; the target with its panel, what
 * a press has brought and the step's creatures; and on a small screen, whose panel leaves no room, of it only the target or the step's `parts`.
 */
function keepClear(el: Element | null, box: Box | null, step: TourStep, practice: boolean, compact: boolean): RoomBox[][] {
  const map = document.querySelector('[data-tour~="map"]');
  const at = map?.getBoundingClientRect();
  const creatures = !practice || !map || !at || !step.tokens ? [] : (useTableChrome.getState().tokenBoxes?.(step.tokens) ?? [])
    .map((b) => ({ ...b, x: b.x + at.left, y: b.y + at.top }))
    // One under a panel or out of sight is not there to press.
    .filter((b) => { const hit = document.elementsFromPoint?.(b.x + b.width / 2, b.y + b.height / 2).find((over) => !over.closest('[data-tour-card]')); return !document.elementsFromPoint || (!!hit && map.contains(hit)); });
  // A step on the map has a character's sheet opened by a press on its token.
  const brought = [...drawn(BROUGHT), ...drawn(BAR_MENU, el), ...(box?.map ? drawn('[data-tour~="panel-sheet"]') : []), ...creatures];
  const ringed = (at: Element): RoomBox => { const { x, y, width, height } = asBox(at); return { x: x - RING, y: y - RING, width: width + 2 * RING, height: height + 2 * RING }; };
  const whole = !el || box?.map ? [] : [ringed(el), ...(box ? [{ x: box.from, y: box.column.top, width: box.to - box.from, height: box.column.height }] : [])];
  const parts = !compact || !el || box?.map ? []
    : el.matches('[data-tour^="panel-"]') ? (step.parts ?? []).map((anchor) => findShown([anchor], pageDom)).filter((part) => part !== null).map(asBox)
      : [ringed(el)];
  // The card a mouse resting on a token opens is clear too, where there is room.
  return [[...whole, ...brought, ...drawn(`${ON_MAP}, [data-token-hover]`, el)], [...whole, ...brought], ...(parts.length > 0 ? [[...parts, ...brought]] : [])];
}

/**
 * Where the card goes, if that is free (cardPlace.ts): beside its target where the screen has the width,
 * so what the target opens below it (a panel's section, a slide-over) stays
 * clear; else under it, over it, or at the edge farther from its middle.
 * For the map that is its upper left corner: the fight is at its foot.
 * A step whose target is not on screen, such as under a dialog the user opened,
 * or has its menu open, has it in the bottom left corner, clear of both.
 */
function cardPlace(target: Box | null, cardHeight: number, cardWidth: number, compact: boolean): Spot {
  const width = window.innerWidth;
  const height = roomFoot();
  if (!target) return { x: GAP, y: Math.max(GAP, height - cardHeight - GAP) };
  const foot = Math.max(GAP, height - cardHeight - GAP);
  if (target.map) return { x: Math.max(GAP, Math.min(target.left + GAP, width - cardWidth - GAP)), y: Math.min(target.top + GAP, foot) };
  const level = Math.min(Math.max(target.top, GAP), foot);
  if (target.from - GAP - cardWidth >= GAP) return { x: target.from - GAP - cardWidth, y: level };
  if (target.to + GAP + cardWidth <= width - GAP) return { x: target.to + GAP, y: level };
  const left = Math.min(Math.max(target.left + target.width / 2 - cardWidth / 2, GAP), Math.max(GAP, width - cardWidth - GAP));
  const below = target.top + target.height + GAP;
  if (below + cardHeight <= height - GAP) return { x: left, y: below };
  const above = target.top - GAP - cardHeight;
  // On a small screen at its top, where the map's steps have it too.
  if (above >= GAP) return { x: left, y: compact ? GAP : above };
  // The window's middle, not the room's: a target as tall as the room keeps the card at its foot.
  return { x: left, y: target.top + target.height / 2 > window.innerHeight / 2 ? GAP : Math.max(GAP, height - cardHeight - GAP) };
}

/**
 * The first visit: one line that offers the tour. It goes with the table, whose tour it starts, and comes back on the next
 * visit until it is answered.
 */
export function useTourOffer(started: boolean, role?: string | null) {
  const { showToast, dismissToast } = useToast();
  const offer = useEffectEvent(() => {
    if (!started && role !== 'SPECTATOR' && offersTour()) showToast('New here? The tour shows you around.', 'info', 0, { label: 'Take the tour', onClick: startTour, onClose: tourAnswered, toastId: OFFER_ID });
  });
  const withdraw = useEffectEvent(() => dismissToast(OFFER_ID));
  useEffect(() => { offer(); return () => withdraw(); }, []);
  useEffect(() => { if (started) { tourAnswered(); withdraw(); } }, [started]);
}

export default function TableTour({ campaignId, kind, practice, live, userId, role, name = TOUR_NAMES[kind], way, extra, onFinish, onEnd, start, onStep }: TableTourProps) {
  const steps = TOURS[kind];
  const [index, setIndex] = useState<number | null>(() => start ?? loadTour(campaignId, kind));
  const base = index !== null ? steps[index] ?? null : null;
  const phone = useTableLayout() === 'phone';
  const step = useMemo((): TourStep | null => {
    const own = way && base?.ways ? { ...base, ...base.ways[way] } : base;
    return own && phone && own.phone ? { ...own, task: own.phone } : own;
  }, [base, way, phone]);
  // What a step points at, apart from its words: switching the way rewrites the card in place.
  const { id, targets: places, openers, folds } = step ?? {};
  const spot = practice ? step?.spot : undefined;
  const brings = practice ? spot?.then ?? step?.brings : undefined;
  const targets = useMemo(() => (spot && places ? [...(spot.then ? [spot.then] : []), spot.anchor, ...places] : places), [spot, places]);
  const compact = useCompactLayout();
  const aims = usesCombatEvents(useOptionalCampaign()?.campaign?.automation, true);
  const ownsToken = useGameStore((s) => Object.values(s.tokens).some((t) => controlsToken(t, userId, role)));
  const [revealed, setRevealed] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  // Where the card stands, and the largest shape there is a free place for.
  const [stand, setStand] = useState<{ at: Spot | null; shape: Shape }>({ at: null, shape: 'open' });
  const sizes = useRef<Record<Shape, Size>>({ open: { width: 352, height: 220 }, ...TASK_SIZES, line: { width: 220, height: 52 } });
  const cardRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  // The desktop's side columns the tour unfolded (show-party, show-session),
  // folded again as it ends, so a tablet keeps the columns it had.
  const unfolded = useRef(new Set<string>());

  // Started by a Tour button, from the first step.
  useEffect(() => {
    const begin = () => setIndex(0);
    window.addEventListener(TOUR_START_EVENT, begin);
    return () => window.removeEventListener(TOUR_START_EVENT, begin);
  }, []);

  useTourOffer(index !== null, role);

  // The place, kept on this device; forgotten as the tour ends, and not as
  // another campaign opens with no tour of its own.
  const running = index !== null;
  const stepped = useEffectEvent((at: number) => onStep?.(at));
  useEffect(() => {
    if (index === null) return;
    saveTour(campaignId, kind, index);
    stepped(index);
  }, [campaignId, kind, index]);
  const end = () => {
    clearTour();
    setIndex(null);
  };
  // Folded by itself where it has no free place; folded or opened by hand, it stays so until the next step, or until an
  // opened one has room again.
  const [hand, setHand] = useState<boolean | null>(null);
  const shape: Shape = hand === null ? stand.shape : hand ? 'line' : 'open';
  const folded = shape !== 'open';
  const found = useRef(false);
  const drew = useRef(false);
  useLayoutEffect(() => { setHand(null); setStand((was) => ({ ...was, shape: 'open' })); Object.assign(sizes.current, TASK_SIZES); }, [index, way]);
  const ended = useEffectEvent(() => onEnd?.());
  useEffect(() => {
    if (running) return;
    for (const anchor of unfolded.current) {
      const fold = findShown([anchor.replace('show-', 'hide-')], pageDom);
      if (fold) pageDom.press(fold);
    }
    unfolded.current.clear();
    ended();
  }, [running]);

  // What the step before left open and this one does not need: a picked token with its card, a creature's sheet, a target still to be chosen, the note of the last roll.
  useEffect(() => {
    if (!id) return;
    useGameStore.getState().selectToken(null);
    useStatBlockCards.setState({ cards: [], head: null });
    cancelTargets();
    closeTargetResult();
  }, [id]);

  // As a step opens, or the layout changes under it: its openers pressed, once.
  useEffect(() => {
    if (!places) return undefined;
    let cancelled = false;
    setRevealed(false);
    const press = (el: Element) => {
      const anchor = el.getAttribute('data-tour') ?? '';
      if (anchor.startsWith('show-')) unfolded.current.add(anchor);
      pageDom.press(el);
    };
    void revealStep({ targets: places, openers, folds, spot }, { ...pageDom, press }, () => cancelled).then(() => {
      if (!cancelled) setRevealed(true);
    });
    return () => { cancelled = true; };
  }, [id, places, openers, folds, spot, compact]);

  const note = step && stepNote(step, { practice, ownsToken, live, aims });
  // A step that points at nothing, such as the first, has nothing to try.
  const asks = !!step && note?.kind === 'task' && step.targets.length > 0;
  const choosing = useTargets((state) => state.choice !== null);
  // What the press brought has done its part once a target is being chosen or the result is up.
  const used = useTargets((state) => state.choice !== null || state.result !== null);
  // Scrolled in once as it comes, not held there. Once a tick and no more: two looks of one frame find it still while the row around it grows.
  const scrolled = useRef(false);
  const bring = useEffectEvent(() => {
    const brought = brings ? pageDom.find(brings)[0] : undefined;
    scrolled.current = !!brought && (scrolled.current || (pageDom.scrollIn(brought) && pageDom.shown(brought)));
  });
  // Where the target is now, and the card's place beside it.
  const follow = useEffectEvent(() => {
    const card = cardRef.current;
    if (!targets || !step || !card) return;
    // The shot or the spell's area is in hand: the map is pressed next.
    const drawing = document.querySelector(DRAWS) !== null;
    const el = spot && drawing ? document.querySelector('[data-tour~="map"]') : findShown(spot && choosing ? ['map'] : targets.includes('map') ? [COMBAT_CARD, ...(brings && !used ? [brings] : []), ...targets] : targets, pageDom);
    // While its menu is open no ring runs round it, and the card leaves its side.
    const next = el && !el.matches('[aria-haspopup][aria-expanded="true"]') ? boxOf(el, compact) : null;
    if (next) found.current = true;
    const moved = !same(box, next);
    if (moved) setBox(next);

    sizes.current[shape] = { width: card.offsetWidth, height: card.offsetHeight };
    // In the middle there is nothing to stand clear of.
    if (targets.length === 0) return;
    const room = roomBox();
    const levels = keepClear(el, next, step, practice, compact);
    const all = levels[levels.length - 1];
    const stay = moved || drawing !== drew.current ? null : stand.at;
    drew.current = drawing;
    // While something is drawn the card stands in the map's corner, not between the tool and the map.
    const map = drawing && !compact && !next?.map ? document.querySelector('[data-tour~="map"]') : null;
    const wish = cardPlace(map ? boxOf(map, compact) : next, sizes.current.open.height, sizes.current.open.width, compact);
    // On a small screen: a tool in hand, a target being chosen and a dialog over the target need all the room there is.
    const busy = compact && (drawing || !!next?.covered || (!!next?.map && choosing) || (!next && found.current));
    const corner = { x: next?.map ? next.left + GAP : GAP, y: compact || next?.map ? useTableChrome.getState().mapTop + useTableChrome.getState().mapCover.top + GAP : window.innerHeight / 2 - sizes.current.line.height / 2 };
    const free = (as: Shape, within = room) => freePlace(as === 'open' ? wish : corner, sizes.current[as], within, levels, as === 'open' && as === shape ? stay : null);
    const opens = busy ? null : free('open');
    if (opens && hand === false) setHand(null);
    // Over the tabs at the screen's foot rather than over what it asks to press.
    const tall = { ...room, height: window.innerHeight - 2 * GAP };
    const least = (as: Shape) => leastPlace(as === 'open' ? wish : corner, sizes.current[as], room, all);
    // Folded by itself it keeps its task, whatever it then covers; on a small screen it leaves the map's middle to what is drawn.
    const fits: Shape = opens ? 'open' : drawing && compact && free('slim') ? 'slim' : free('task') ? 'task' : free('slim') ? 'slim' : free('task', tall) ? 'task' : least('slim').covers < least('task').covers ? 'slim' : 'task';
    const as = hand === null ? fits : hand ? 'line' : 'open';
    const at = as === 'open' ? opens ?? least(as).at : free(as) ?? free(as, tall) ?? least(as).at;
    if (!same(stand, { at, shape: fits })) setStand({ at, shape: fits });
  });
  // Before the browser draws: the card's size and what it holds may have changed. A few rounds between two looks at the
  // most: a page that answers the card's place with another one must not keep it moving for ever.
  const rounds = useRef(0);
  useLayoutEffect(() => { if (revealed && rounds.current++ < 6) follow(); });

  // Then the target followed, found again where it is redrawn.
  useEffect(() => {
    if (!targets || !revealed) return undefined;
    found.current = false;
    scrolled.current = false;
    // shortcut: looked at every 150 ms rather than observed; enough to keep up with a sheet or a column.
    const timer = window.setInterval(() => { rounds.current = 0; bring(); follow(); }, 150);
    window.addEventListener('resize', follow);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', follow);
    };
  }, [id, targets, brings, revealed, compact]);

  // The card takes the focus as each step shows, so a screen reader reads it.
  useEffect(() => {
    if (revealed) cardRef.current?.focus({ preventScroll: true });
  }, [revealed, index]);

  // Escape ends the tour before a sheet or a dialog under it takes the key, but not while a target is chosen: it lets go of that.
  useEffect(() => {
    if (index === null) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || useTargets.getState().choice) return;
      e.stopPropagation();
      e.preventDefault();
      clearTour();
      setIndex(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [index]);

  if (!step || index === null || !revealed) return null;

  const last = index === steps.length - 1;
  const next = () => {
    if (!last) { setIndex(index + 1); return; }
    onFinish?.();
    end();
  };
  const place = step.targets.length > 0 && stand.at;

  // Round a control; inside the map's edge, whose own ends are the cards and the window.
  const out = box?.map ? -4 : 4;
  // On the body, over the sheets and dialogs drawn there (FloatingLayer.tsx).
  return (
    <FloatingLayer>
    <div ref={touring} className="fixed inset-0 z-90 pointer-events-none" style={{ bottom: window.innerHeight - roomFoot() }}>
      {box && (
        // The ring, and the page dimmed around it; neither takes a press.
        <div
          aria-hidden="true"
          className="absolute rounded-ui outline-3 outline-brand"
          style={{ top: box.top - out, left: box.left - out, width: box.width + 2 * out, height: box.height + 2 * out, boxShadow: '0 0 0 100vmax rgb(0 0 0 / 0.35)' }}
        />
      )}
      <div
        ref={cardRef}
        data-tour-card=""
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        className={cn('pointer-events-auto absolute max-h-[calc(100%-1rem)] overflow-y-auto bg-surface outline-hidden focus-visible:ring-2 focus-visible:ring-brand', DIALOG_CARD,
          folded ? cn('rounded-[12px] p-u4', shape === 'slim' ? 'w-56' : 'w-max max-w-[min(22rem,calc(100vw-1rem))]') : 'w-[min(22rem,calc(100vw-1rem))] p-u16', !place && 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2')}
        style={place ? { left: place.x, top: place.y } : undefined}
      >
        <div className={folded ? 'flex items-center gap-u4' : cn('flex items-center gap-u12', DIALOG_HEAD_LINE)}>
          {!folded && <TitleTile icon={Signpost} />}
          <h2 id={titleId} className={folded ? 'min-w-0 flex-1 break-words px-u12 py-u16 font-body text-base font-semibold text-ink [text-box:trim-both_cap_alphabetic]' : cn('min-w-0 flex-1 break-words', CARD_TITLE_CLASS)}>{step.title}</h2>
          <button
            type="button"
            onClick={() => setHand(!folded)}
            aria-label={folded ? 'Show the step' : 'Fold the step away'}
            aria-expanded={!folded}
            aria-controls={bodyId}
            title={folded ? 'Show the step' : 'Fold the step away'}
            className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-ui text-ink-secondary hover:text-ink focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand', !folded && '-my-0.5 -mr-u8')}
          >
            {folded ? <ChevronUp className="h-5 w-5" aria-hidden="true" /> : <ChevronDown className="h-5 w-5" aria-hidden="true" />}
          </button>
          <button type="button" onClick={end} aria-label="End tour" title="End tour" className={folded ? 'inline-flex size-11 shrink-0 items-center justify-center rounded-ui text-ink-secondary hover:text-ink focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand' : cn(CLOSE_BUTTON_IN_ROW, '-my-0.5')}>
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        {(shape === 'task' || shape === 'slim') && <p className="-mt-u4 px-u12 pb-u12 text-sm text-ink-secondary [text-box:trim-both_cap_alphabetic]">{note?.text ?? step.body}</p>}
        <div id={bodyId} hidden={folded} className="mt-u16 text-sm text-ink">
          {step.body && <p className="[text-box:trim-both_cap_alphabetic]">{step.body}</p>}
          {extra?.(last)}
          {note && (
            <p className="mt-u16 border-t border-hairline pt-u16 text-ink-secondary [text-box:trim-both_cap_alphabetic]">
              {asks && <strong className="font-bold text-ink">Try it: </strong>}
              {note.text}
            </p>
          )}
        </div>
        {folded
          ? <p className="sr-only">{name}, step {index + 1} of {steps.length}</p>
          : <StepTrack name={name} labels={steps.map((s) => s.title)} current={index} className="mt-u16" />}
        <div hidden={folded} className="mt-u8 grid auto-cols-fr grid-flow-col gap-u8">
          {index > 0 && <Button variant="soft" onClick={() => setIndex(index - 1)}>Back</Button>}
          {(asks || note?.kind === 'hint') && !last && <Button variant="soft" onClick={next}>Skip</Button>}
          <Button variant="soft-accent" onClick={next}>{last ? 'Finish' : asks ? 'Done' : 'Next'}</Button>
        </div>
      </div>
    </div>
    </FloatingLayer>
  );
}
