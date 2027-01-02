// Added for Mistwarden on 2026-12-19.
// ============================================
// The tapped spell area's card on the map (Flaming Sphere, Moonbeam, any
// placed area), on the push card's block (ui/PromptCard, PushDialog): the
// card surface with 16 px of padding, the title tile and the serif title, the
// ghost X (ui/Modal CLOSE_BUTTON), a line of parts under the title (size with
// its ruler, the dice with their damage symbol and type, the look, who sees
// it; short hairlines, no middle dots), "Covers" as an accent sub-header with
// its count over one row per token (its picture or symbol in the leading slot, as the combat list), Move (AreaMoveControls), and Delete as
// the last, a soft button, for who may erase the area.
//
// While Move is armed the card shrinks to its head, Move and the line under it
// (parts, Covers and Delete come back when Move is done or put away).
//
// AreaCardFloat puts it by the area on the map, inside the canvas, from its
// measured size (the card grows with what it covers): below the area, else above,
// else beside it, else where it covers least. On a narrow canvas it docks to the
// edge farther from the area, idle or armed, so the squares around the area stay free to tap.
// ============================================

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Droplet, EyeOff, Ruler, Target, X } from 'lucide-react';
import type { MapArea } from '@/types/areas';
import type { Token } from '@/types';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { cn } from '@/utils/cn';
import Button from '@/components/ui/Button';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import TitleTile from '@/components/ui/TitleTile';
import CombatantPicture, { tokenPictureEntry } from '@/components/campaign/CombatantPicture';
import { CLOSE_BUTTON, SCROLL_TO_EDGE_CARD } from '@/components/ui/Modal';
import { Hint } from '@/components/ui/Block';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { Row, RowGroup } from '@/components/ui/Row';
import { areaStyle } from './layers/drawAreas';
import { areaSizeLabel } from './layers/drawOverlays';
import AreaMoveControls from './AreaMoveControls';
import TrapControls, { type TrapControlsProps } from './TrapControls';
import type { AreaMove } from './useAreaMove';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { cardMotion, useMotionRef } from '@/components/ui/slideAway';
import { NO_COVER, type MapCover } from '@/stores/tableChromeStore';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
/** A symbol in the line of parts, 18 px on the capitals of its 14 px words (the same as the party overview's conditions line). */
const SYMBOL = 'ink-gap mr-1.5 inline-block shrink-0 [vertical-align:calc(.35em-9px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-9px)]';

type AreaFacts = Pick<MapArea, 'label' | 'shape' | 'sizeFt' | 'widthFt' | 'element' | 'damage' | 'damageType' | 'audience'>;

const damageType = (type: string | null): DamageType | null => ((DAMAGE_TYPES as readonly string[]).includes(type ?? '') ? type as DamageType : null);

/** The card's title: the area's label, else its look and shape ("Fire circle"). */
export const areaTitle = (area: Pick<MapArea, 'label' | 'shape' | 'element'>) => {
  const shape = area.shape === 'sphere' ? 'circle' : area.shape;
  return area.label ?? (area.element === 'none' ? shape[0].toUpperCase() + shape.slice(1) : `${areaStyle(area.element).name} ${shape}`);
};

/** The line under the title as parts: size, dice with their type, the look, and who sees it. */
export function areaFactParts(area: AreaFacts) {
  const look = areaStyle(area.element).name;
  const type = damageType(area.damageType);
  const lookSymbol = area.element === 'water'
    ? <Droplet aria-hidden="true" strokeWidth={1.6} className={cn(SYMBOL, 'size-[18px] text-info-ink')} />
    : damageType(area.element) ? <DamageTypeIcon type={damageType(area.element)!} size={18} className={SYMBOL} /> : null;
  return [
    <span key="size" className="whitespace-nowrap"><Ruler aria-hidden="true" strokeWidth={1.6} className={cn(SYMBOL, 'size-[18px] text-ink-secondary')} />{areaSizeLabel(area)}</span>,
    area.damage && (
      <span key="damage" className="whitespace-nowrap text-ink">
        <DiceTerm groups={[{ expression: area.damage, type }]} size={18} />
      </span>
    ),
    // The look, unless the damage already names it or there is none: a bare "None" says of nothing what is missing.
    area.element !== 'none' && (!area.damage || !type || damageTypeName(type) !== look) && <span key="look" className="whitespace-nowrap">{lookSymbol}{look}</span>,
    area.audience === 'GM' && <span key="gm" className="whitespace-nowrap"><EyeOff aria-hidden="true" strokeWidth={1.6} className={cn(SYMBOL, 'size-[18px] text-ink-secondary')} />DM only</span>,
  ].filter(Boolean);
}

export interface AreaCardProps {
  area: AreaFacts;
  /** The tokens it covers that this screen draws. */
  covers: readonly Token[];
  move: Pick<AreaMove, 'reach' | 'armed' | 'refused' | 'words' | 'ready' | 'busy' | 'go'>;
  onClose: () => void;
  /** Delete area, for who may erase it; left out, there is no button. */
  onDelete?: () => void;
  /** The DM's Set off on a trigger: `who` is the selected creature it goes off at, null for nobody. Left out, there is no button. */
  setOff?: { who: string | null; run: () => void };
  /** The DM's part for a trap (TrapControls): found or hidden, armed or disabled, who notices it, a check to disarm it. Left out, there is none. */
  trap?: TrapControlsProps;
  className?: string;
  style?: CSSProperties;
  'data-docked'?: string;
  ref?: React.Ref<HTMLElement>;
}

/** More tokens than this and the list scrolls in a box of its own, fading where there is more. */
const LIST_ROWS = 3;

export default function AreaCard({ area, covers, move, onClose, onDelete, setOff, trap, className, style, ref, 'data-docked': docked }: AreaCardProps) {
  const { ref: listRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  // The combat list's block (InitiativeTracker): the token's picture, else its symbol disc, round, in the row's leading slot. The name is the row's title, so the picture says nothing of its own (a masked token's name never reaches it).
  const rows = covers.map((t) => (
    <Row
      key={t.id}
      title={tokenDisplayName(t)}
      lead={<CombatantPicture entry={tokenPictureEntry(t)} token={t} down={false} slot decorative />}
    />
  ));
  // Armed: the map waits for a pick, so the card keeps to what the pick needs.
  const picking = move.armed && !!move.reach;
  return (
    <section
      ref={ref}
      role="dialog"
      aria-label="Spell area"
      data-docked={docked}
      style={style}
      className={cn('flex w-[21rem] max-w-[calc(100vw-2rem)] flex-col gap-4 *:shrink-0 rounded-[.875rem] border border-float-edge bg-surface p-4 text-ink shadow-[0_12px_32px_rgb(0_0_0/0.4)]', className)}
    >
      <div className="flex min-h-10 items-center gap-3">
        <TitleTile icon={Target} />
        <h2 className={cn('m-0 min-w-0 flex-1 break-words leading-[26px]', CARD_TITLE_CLASS, CAP)}>{areaTitle(area)}</h2>
        <button type="button" aria-label="Close" onClick={onClose} className={cn(CLOSE_BUTTON, '-my-0.5')}>
          <X className="size-[1.125rem]" aria-hidden="true" />
        </button>
      </div>
      {/* The line of parts, 24 px of ink under the head as the prompt card's lead (ui/PromptCard). Covers is a group after it: a hairline, 16 / line / 16 (rules §2, group break). */}
      {!picking && <div className="mt-2">
        <p className="parts-line text-sm"><span className="library-row-parts">{areaFactParts(area)}</span></p>
        <RowGroup as="div" title="Covers" count={covers.length > 0 ? covers.length : undefined}>
          {covers.length === 0
            ? <Hint className="group-empty">No tokens you can see.</Hint>
            : covers.length <= LIST_ROWS
              ? <div className="row-list" data-area-covers="">{rows}</div>
              // A scroller of its own, about three rows and a cut fourth: the sub-header gives back the first row's 12 px of air (index.css --sub-has), the box ends on its cut row, 16 px from the next block.
              : <div ref={listRef} data-area-covers="" className={cn('flex max-h-56 flex-col overflow-y-auto overscroll-contain', SCROLL_TO_EDGE_CARD, scrollFade(more, { axis: 'y' }))}>{rows}</div>}
        </RowGroup>
      </div>}
      <AreaMoveControls move={move} />
      {trap && !picking && <TrapControls key={trap.area.id} {...trap} />}
      {/* mb-2: the hint is trimmed to its letters, so with the card's 16 it has 24 to Delete area. */}
      {setOff && !picking && <div className={cn('flex flex-col gap-3', onDelete && 'mb-2')}>
        <Button type="button" variant="soft" className="w-full" onClick={setOff.run}>Set off trap</Button>
        <Hint>{setOff.who ? `${setOff.who} sets it off.` : 'No creature selected, so nobody is named.'}</Hint>
      </div>}
      {onDelete && !picking && <Button type="button" variant="soft" className="w-full text-danger-ink!" onClick={onDelete}>Delete area</Button>}
    </section>
  );
}

const MARGIN = 8;
/** A canvas narrower than this is a phone's: the card docks to an edge. */
export const DOCK_BELOW = 480;
/** The least a docked card is held to (head, Move and its line), where the area leaves it less room. */
const DOCK_MIN = 160;

type Box = { minX: number; minY: number; maxX: number; maxY: number };
type Side = 'below' | 'above' | 'right' | 'left';
/** Where the card likes to be, first choice first. */
const SIDES: readonly Side[] = ['below', 'above', 'right', 'left'];

/**
 * Where the card stands by its area (`box`, canvas pixels): on the first side with room that leaves the area uncovered, else on the side that
 * covers least of it. Always inside `bounds` and 8 px from its edges.
 */
export function placeCard(box: Box, size: { width: number; height: number }, bounds: { width: number; height: number }, only?: Side): { side: Side; left: number; top: number } {
  const w = size.width;
  const h = Math.min(size.height, Math.max(0, bounds.height - 2 * MARGIN));
  const clampX = (x: number) => Math.min(Math.max(MARGIN, x), Math.max(MARGIN, bounds.width - w - MARGIN));
  const clampY = (y: number) => Math.min(Math.max(MARGIN, y), Math.max(MARGIN, bounds.height - h - MARGIN));
  const spot = (side: Side) => {
    switch (side) {
      case 'below': return { left: clampX(box.minX), top: clampY(box.maxY + MARGIN) };
      case 'above': return { left: clampX(box.minX), top: clampY(box.minY - MARGIN - h) };
      case 'right': return { left: clampX(box.maxX + MARGIN), top: clampY(box.minY) };
      case 'left': return { left: clampX(box.minX - MARGIN - w), top: clampY(box.minY) };
    }
  };
  const covered = ({ left, top }: { left: number; top: number }) => (
    Math.max(0, Math.min(left + w, box.maxX) - Math.max(left, box.minX)) * Math.max(0, Math.min(top + h, box.maxY) - Math.max(top, box.minY))
  );
  const scored = (only ? [only] : SIDES).map((side) => ({ side, ...spot(side) }));
  return scored.map((c) => ({ c, area: covered(c) })).reduce((best, next) => (next.area < best.area ? next : best)).c;
}

/**
 * The card on the map, by its area (`box`, canvas pixels): on the side of it with room (placeCard), by its own measured size (the card grows
 * with what it covers), and no wider or taller than the canvas less its margin (it scrolls). The side is kept while Move is armed or a pointer
 * is down, so the card never jumps under a finger; it is chosen again when they end (a sent move changes where the area is).
 * On a canvas narrower than DOCK_BELOW it docks across the canvas instead, idle or armed, to the edge (top or bottom) farther from the area's middle,
 * kept the same way, and held to the room between that edge and the area (it scrolls; never under 160 px). `cover`: what lies over the canvas's sides (the table's chrome); the card keeps inside the rest.
 */
export function AreaCardFloat({ box: onCanvas, bounds: canvas, cover = NO_COVER, ...card }: AreaCardProps & { box: Box; bounds: { width: number; height: number }; cover?: MapCover }) {
  // All reckoned in the uncovered part's own pixels, and moved back by its corner as the card is drawn.
  const box = { minX: onCanvas.minX - cover.left, maxX: onCanvas.maxX - cover.left, minY: onCanvas.minY - cover.top, maxY: onCanvas.maxY - cover.top };
  const bounds = { width: Math.max(0, canvas.width - cover.left - cover.right), height: Math.max(0, canvas.height - cover.top - cover.bottom) };
  const ref = useRef<HTMLElement>(null);
  const moved = useMotionRef(cardMotion.below, ref);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ width: el.offsetWidth, height: el.offsetHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const down = () => setHeld(true);
    const up = () => setHeld(false);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, []);
  const frozen = held || card.move.armed;
  const [edge, setEdge] = useState<'top' | 'bottom' | null>(null);
  const [side, setSide] = useState<Side | null>(null);
  const dock = bounds.width < DOCK_BELOW;
  const edgeNow = (box.minY + box.maxY) / 2 > bounds.height / 2 ? 'top' : 'bottom';
  const best = placeCard(box, size, bounds);
  if (dock ? edge === null || (!frozen && edge !== edgeNow) : edge !== null) setEdge(dock ? edgeNow : null);
  if (dock ? side !== null : side === null || (!frozen && side !== best.side)) setSide(dock ? null : best.side);
  const maxHeight = Math.max(0, bounds.height - 2 * MARGIN);
  if (dock && edge) {
    const at = edge === 'top' ? { top: cover.top + MARGIN } : { bottom: cover.bottom + MARGIN };
    // The card scrolls rather than reach over the area: it is held to the room between its edge and the area, down to head, Move and its line.
    const room = edge === 'top' ? box.minY - 2 * MARGIN : bounds.height - box.maxY - 2 * MARGIN;
    const height = Math.min(maxHeight, Math.max(DOCK_MIN, room));
    return <AreaCard {...card} ref={moved} className="absolute z-20 overflow-y-auto overscroll-contain" data-docked={edge} style={{ left: cover.left + MARGIN, width: Math.max(0, bounds.width - 2 * MARGIN), maxHeight: height, ...at }} />;
  }
  const { left, top } = side && side !== best.side ? placeCard(box, size, bounds, side) : best;
  return <AreaCard {...card} ref={moved} className="absolute z-20 overflow-y-auto overscroll-contain" style={{ left: cover.left + left, top: cover.top + top, maxWidth: Math.max(0, bounds.width - 2 * MARGIN), maxHeight }} />;
}
