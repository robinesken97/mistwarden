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
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useTargets } from '@/stores/targetStore';
import { usesCombatEvents } from '@/utils/combatCast';
import { controlsToken } from '@/utils/tokenOwnership';
import { clearOf, openRect } from './map/mapCover';
import { useStatBlockCards } from './map/statCardSlots';
import {
  clearTour, COMBAT_CARD, findShown, loadTour, offersTour, pageDom, revealStep, saveTour, startTour, stepNote, TOUR_NAMES, TOUR_START_EVENT, tourAnswered, TOURS, type PlayWay, type TourKind,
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

/** The card's gap from the screen's edges and from its target, in pixels. */
const GAP = 16;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
  /** The columns its card stands beside: those of the panel it is in or beside, else its own. */
  from: number;
  to: number;
  /** The map, whose card stands in its corner, and whose ring runs inside its edge. */
  map: boolean;
  /** Below 1,024 px: the map with a creature's open sheet over it, a map tool that is on and now needs the map, or the display choices, open. */
  covered: boolean;
}

/** What lies on the map: the table's cards (the rail, a creature's sheet, a notice) and a folded rail. */
const ON_MAP = '[data-table-card], [data-rail-columns]';
/** A creature's sheet opened from the map, not its head alone (StatBlockCards.tsx). */
const OPEN_BLOCK = '[data-stat-id][data-holds="block"]';

/** Where a target is. The map runs under the table's bars, panels and cards: of it, the part they leave free. */
function boxOf(el: Element, compact: boolean): Box {
  const { top, left, width, height } = el.getBoundingClientRect();
  if (el.matches('[data-tour~="map"]')) {
    const open = openRect({ width, height }, useTableChrome.getState().mapCover);
    const cards = Array.from(document.querySelectorAll(ON_MAP)).map((card) => card.getBoundingClientRect());
    const free = clearOf({ ...open, x: left + open.x, y: top + open.y }, cards);
    return { top: free.y, left: free.x, width: free.width, height: free.height, from: free.x, to: free.x + free.width, map: true, covered: compact && !!document.querySelector(OPEN_BLOCK) };
  }
  // The map tools' card is a section. A rail tab counts as in the panel beside it, open: what its step asks for is in there.
  const panel = el.closest('[data-tour^="panel-"], #wide-panel') ?? el.closest('section') ?? (el.matches('[data-tour^="tab-"]') && document.querySelector('#wide-panel[data-table-card]'));
  const column = (!compact && panel ? panel : el).getBoundingClientRect();
  return { top, left, width, height, from: Math.min(left, column.left), to: Math.max(left + width, column.right), map: false, covered: compact && el.matches('[aria-pressed="true"], [data-tour="display-panel"]') };
}

const sameBox = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && (Object.keys(a) as (keyof Box)[]).every((side) => a[side] === b[side]));

/**
 * The foot of the card's room: the top of the dock's tab row where it runs
 * along the screen's foot (a tablet, a phone upright), else the window's.
 * The card stood over the tabs.
 */
function roomFoot(): number {
  const tabs = document.querySelector('[data-tour="tab-log"]')?.closest('nav')?.getBoundingClientRect();
  return tabs && tabs.top > window.innerHeight / 2 ? tabs.top : window.innerHeight;
}

/**
 * Where the card goes: beside its target where the screen has the width,
 * so what the target opens below it (a panel's section, a slide-over) stays
 * clear; else under it, over it, or at the edge farther from its middle.
 * For the map that is its upper left corner: the fight is at its foot.
 * A step with nothing to point at has the card in the middle (null); one
 * whose target is not on screen, such as under a dialog the user opened,
 * or has its menu open, has it in the bottom left corner, clear of both.
 */
function cardPlace(target: Box | null, hasTargets: boolean, cardHeight: number, cardWidth: number): { top: number; left: number } | null {
  const width = window.innerWidth;
  const height = roomFoot();
  if (!target) return hasTargets ? { top: Math.max(GAP, height - cardHeight - GAP), left: GAP } : null;
  const foot = Math.max(GAP, height - cardHeight - GAP);
  if (target.map) return { top: Math.min(target.top + GAP, foot), left: Math.max(GAP, Math.min(target.left + GAP, width - cardWidth - GAP)) };
  const level = Math.min(Math.max(target.top, GAP), foot);
  if (target.from - GAP - cardWidth >= GAP) return { top: level, left: target.from - GAP - cardWidth };
  if (target.to + GAP + cardWidth <= width - GAP) return { top: level, left: target.to + GAP };
  const left = Math.min(Math.max(target.left + target.width / 2 - cardWidth / 2, GAP), Math.max(GAP, width - cardWidth - GAP));
  const below = target.top + target.height + GAP;
  if (below + cardHeight <= height - GAP) return { top: below, left };
  const above = target.top - GAP - cardHeight;
  if (above >= GAP) return { top: above, left };
  // Over the tabs at the screen's foot rather than over what it asks to press.
  if (below + cardHeight <= window.innerHeight - GAP) return { top: below, left };
  // The window's middle, not the room's: a target as tall as the room keeps the card at its foot.
  return { top: target.top + target.height / 2 > window.innerHeight / 2 ? GAP : Math.max(GAP, height - cardHeight - GAP), left };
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
  const step = useMemo(() => (way && base?.ways ? { ...base, ...base.ways[way] } : base), [base, way]);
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
  const [cardSize, setCardSize] = useState({ width: 352, height: 220 });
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
  // Folded to its first row, out of the way of what a step asks for; open again on the next step.
  // 'covered': by itself, below 1,024 px, while something the step had the user open lies over the target; the card would cover that.
  const [folded, setFolded] = useState<boolean | 'covered'>(false);
  const found = useRef(false);
  useEffect(() => setFolded(false), [index]);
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

  // As a step opens, or the layout changes under it: its openers pressed, once.
  useEffect(() => {
    if (!places) return undefined;
    let cancelled = false;
    setRevealed(false);
    // An open creature's sheet lies over the map, and below 1,024 px over what the step opens too.
    if (folds || (compact && openers)) useStatBlockCards.setState({ cards: [], head: null });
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

  // Then the target followed, found again where it is redrawn.
  useEffect(() => {
    if (!targets || !revealed) return undefined;
    found.current = false;
    // Scrolled in once as it comes, not held there.
    let scrolled = false;
    const follow = () => {
      const brought = brings ? pageDom.find(brings)[0] : undefined;
      scrolled = !!brought && (scrolled || pageDom.scrollIn(brought));
      const el = findShown(compact && targets.includes('map') ? [COMBAT_CARD, ...targets] : targets, pageDom);
      // Its menu hangs where the card stood.
      const next = el && !el.matches('[aria-haspopup][aria-expanded="true"]') ? boxOf(el, compact) : null;
      if (next) found.current = true;
      setBox((prev) => (sameBox(prev, next) ? prev : next));
    };
    follow();
    // shortcut: looked at every 150 ms rather than observed; enough to keep up with a sheet or a column.
    const timer = window.setInterval(follow, 150);
    window.addEventListener('resize', follow);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', follow);
    };
  }, [id, targets, brings, revealed, compact]);

  // On the map too: a creature's open sheet leaves no room for the card, and the target to press lay under it.
  const choosing = useTargets((state) => state.choice !== null);
  const busy = !!box?.covered || (compact && !!box?.map && choosing);
  useEffect(() => {
    if (box && !busy) setFolded((was) => (was === 'covered' ? false : was));
    else if (busy || (compact && found.current)) setFolded((was) => was || 'covered');
  }, [box, busy, compact]);

  // The card takes the focus as each step shows, so a screen reader reads it.
  useEffect(() => {
    if (revealed) cardRef.current?.focus({ preventScroll: true });
  }, [revealed, index]);

  // The card's size, for placing it beside its target.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const next = { width: card.offsetWidth, height: card.offsetHeight };
    setCardSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    // Measured again whenever what it holds or where it goes may have changed.
  }, [step, revealed, box, ownsToken, live, aims, practice, folded, extra]);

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

  const note = stepNote(step, { practice, ownsToken, live, aims });
  // A step that points at nothing, such as the first, has nothing to try.
  const asks = note?.kind === 'task' && step.targets.length > 0;
  const last = index === steps.length - 1;
  const next = () => {
    if (!last) { setIndex(index + 1); return; }
    onFinish?.();
    end();
  };
  // Folded, it is its two buttons at the screen's left edge, half way down: the
  // least in the way of a bar, a header or a sheet's own buttons. On the map and
  // on a small screen it is in the map's corner: half way down stand the heads of
  // what comes up from the foot, and the words of a dialog.
  const place = folded
    ? { top: compact || box?.map ? useTableChrome.getState().mapCover.top + GAP : Math.max(GAP, window.innerHeight / 2 - cardSize.height / 2), left: box?.map ? box.left + GAP : GAP }
    : cardPlace(box, step.targets.length > 0, cardSize.height, cardSize.width);

  // Round a control; inside the map's edge, whose own ends are the cards and the window.
  const out = box?.map ? -4 : 4;
  // On the body, over the sheets and dialogs drawn there (FloatingLayer.tsx).
  return (
    <FloatingLayer>
    <div className="fixed inset-0 z-90 pointer-events-none" style={{ bottom: window.innerHeight - roomFoot() }}>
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
        className={cn('pointer-events-auto absolute max-h-[calc(100%-2rem)] overflow-y-auto bg-surface outline-hidden focus-visible:ring-2 focus-visible:ring-brand', DIALOG_CARD,
          folded ? 'flex w-auto gap-u4 rounded-[12px] p-u4' : 'w-[min(22rem,calc(100vw-2rem))] p-u16', !place && 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2')}
        style={place ?? undefined}
      >
        <div className={folded ? 'flex gap-u4' : cn('flex items-center gap-u12', DIALOG_HEAD_LINE)}>
          {!folded && <TitleTile icon={Signpost} />}
          <h2 id={titleId} className={folded ? 'sr-only' : cn('min-w-0 flex-1 break-words', CARD_TITLE_CLASS)}>{step.title}</h2>
          <button
            type="button"
            onClick={() => setFolded(!folded)}
            aria-label={folded ? 'Show the step' : 'Fold the step away'}
            aria-expanded={!folded}
            aria-controls={bodyId}
            title={folded ? 'Show the step' : 'Fold the step away'}
            className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-ui text-ink-secondary hover:text-ink focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand', !folded && '-mr-u8')}
          >
            {folded ? <ChevronUp className="h-5 w-5" aria-hidden="true" /> : <ChevronDown className="h-5 w-5" aria-hidden="true" />}
          </button>
          <button type="button" onClick={end} aria-label="End tour" title="End tour" className={folded ? 'inline-flex size-11 shrink-0 items-center justify-center rounded-ui text-ink-secondary hover:text-ink focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand' : CLOSE_BUTTON_IN_ROW}>
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div id={bodyId} hidden={!!folded} className="mt-u16 text-sm text-ink">
          <p className="[text-box:trim-both_cap_alphabetic]">{step.body}</p>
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
        <div hidden={!!folded} className="mt-u8 grid auto-cols-fr grid-flow-col gap-u8">
          {index > 0 && <Button variant="soft" onClick={() => setIndex(index - 1)}>Back</Button>}
          {(asks || note?.kind === 'hint') && !last && <Button variant="soft" onClick={next}>Skip</Button>}
          <Button variant="soft-accent" onClick={next}>{last ? 'Finish' : asks ? 'Done' : 'Next'}</Button>
        </div>
      </div>
    </div>
    </FloatingLayer>
  );
}
