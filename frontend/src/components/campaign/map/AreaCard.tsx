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
// (parts, Covers and Delete come back when Move is done or put away), and on a
// narrow canvas AreaCardFloat docks it to the edge farther from the area, so the
// squares around the area stay free to tap.
//
// AreaCardFloat puts it under the area on the map, inside the canvas, from its
// measured size (the card grows with what it covers).
// ============================================

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Droplet, EyeOff, Ruler, X, Zap } from 'lucide-react';
import type { MapArea } from '@/types/areas';
import type { Token } from '@/types';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { cn } from '@/utils/cn';
import Button from '@/components/ui/Button';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import TitleTile from '@/components/ui/TitleTile';
import FramedPicture from '@/components/assets/FramedPicture';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { CLOSE_BUTTON } from '@/components/ui/Modal';
import { Hint } from '@/components/ui/Block';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { Row, RowGroup } from '@/components/ui/Row';
import { areaStyle } from './layers/drawAreas';
import { areaSizeLabel } from './layers/drawOverlays';
import AreaMoveControls from './AreaMoveControls';
import type { AreaMove } from './useAreaMove';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
/** A symbol in the line of parts, 18 px on the capitals of its 14 px words (the same as the party overview's conditions line). */
const SYMBOL = 'mr-1.5 inline-block shrink-0 [vertical-align:calc(.35em-9px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-9px)]';

type AreaFacts = Pick<MapArea, 'label' | 'shape' | 'sizeFt' | 'widthFt' | 'element' | 'damage' | 'damageType' | 'audience'>;

const damageType = (type: string | null): DamageType | null => ((DAMAGE_TYPES as readonly string[]).includes(type ?? '') ? type as DamageType : null);

/** The card's title: the area's label, else its look and shape ("Fire circle"). */
export const areaTitle = (area: Pick<MapArea, 'label' | 'shape' | 'element'>) => area.label ?? `${areaStyle(area.element).name} ${area.shape === 'sphere' ? 'circle' : area.shape}`;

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
        {type && <DamageTypeIcon type={type} size={18} className={SYMBOL} />}{area.damage}{type && ` ${damageTypeName(type)}`}
      </span>
    ),
    // The look, unless the damage already names it.
    (!area.damage || !type || damageTypeName(type) !== look) && <span key="look" className="whitespace-nowrap">{lookSymbol}{look}</span>,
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
  className?: string;
  style?: CSSProperties;
  'data-docked'?: string;
  ref?: React.Ref<HTMLElement>;
}

/** More tokens than this and the list scrolls in a box of its own, fading where there is more. */
const LIST_ROWS = 3;

export default function AreaCard({ area, covers, move, onClose, onDelete, className, style, ref, 'data-docked': docked }: AreaCardProps) {
  const { ref: listRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  // The combat list's block (InitiativeTracker): the token's picture, else its symbol disc, round, in the row's leading slot. The name is the row's title, so the picture says nothing of its own (a masked token's name never reaches it).
  const rows = covers.map((t) => (
    <Row
      key={t.id}
      title={tokenDisplayName(t)}
      lead={t.imageUrl
        ? <FramedPicture src={t.imageUrl} alt="" className="size-10 shrink-0 rounded-full border-2 border-moss-green/20 object-cover" />
        : <TokenSymbolAvatar token={t} type={t.type} disposition={t.disposition} characterId={t.characterId} className="size-10" />}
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
      className={cn('flex w-[21rem] max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-[.875rem] border border-ink/12 bg-surface p-4 text-ink shadow-[0_12px_32px_rgb(0_0_0/0.4)]', className)}
    >
      <div className="flex min-h-10 items-center gap-3">
        <TitleTile icon={Zap} />
        <h2 className={cn('m-0 min-w-0 flex-1 break-words font-heading text-xl leading-[26px] font-bold text-ink', CAP)}>{areaTitle(area)}</h2>
        <button type="button" aria-label="Close" onClick={onClose} className={cn(CLOSE_BUTTON, '-my-0.5')}>
          <X className="size-[1.125rem]" aria-hidden="true" />
        </button>
      </div>
      {/* The line of parts, 24 px of ink under the head as the prompt card's lead (ui/PromptCard). Covers is a group after it: a hairline, 16 / line / 16 (rules §2, group break). */}
      {!picking && <div className="mt-2">
        <p className="parts-line text-sm"><span className="library-row-parts">{areaFactParts(area)}</span></p>
        <RowGroup as="div" className="row-group-ruled" title="Covers" count={covers.length > 0 ? covers.length : undefined}>
          {covers.length === 0
            ? <Hint className="group-empty">No tokens you can see.</Hint>
            : covers.length <= LIST_ROWS
              ? <div className="row-list" data-area-covers="">{rows}</div>
              // A scroller of its own, about three rows and a cut fourth: the sub-header gives back the first row's 12 px of air (index.css --sub-has), the box ends on its cut row, 16 px from the next block.
              : <div ref={listRef} data-area-covers="" className={cn('flex max-h-56 flex-col overflow-y-auto overscroll-contain', scrollFade(more, { axis: 'y' }))}>{rows}</div>}
        </RowGroup>
      </div>}
      <AreaMoveControls move={move} />
      {onDelete && !picking && <Button type="button" variant="soft" className="w-full text-danger-ink!" onClick={onDelete}>Delete area</Button>}
    </section>
  );
}

const MARGIN = 8;
/** A canvas narrower than this is a phone's: the armed card docks to an edge. */
export const DOCK_BELOW = 480;

/**
 * The card on the map: its top-left under `at` (the area's box, in canvas pixels), moved to stay inside `bounds` by its own measured
 * size, and no wider or taller than the canvas less its margin (it scrolls). It is measured again when it grows, so more tokens under it move it up.
 * While Move is armed on a canvas narrower than DOCK_BELOW it docks across the canvas, to the edge (top or bottom) farther from the area's middle, chosen
 * once when it arms and kept until it is done, so it never jumps under a finger. `bottomInset`: what covers the canvas's foot (the table's chrome).
 */
export function AreaCardFloat({ at, bounds, bottomInset = 0, centreY = at.y, ...card }: AreaCardProps & { at: { x: number; y: number }; bounds: { width: number; height: number }; bottomInset?: number; /** The area's middle, in canvas pixels, for choosing the edge (a tall area ends low but sits high); its foot if left out. */ centreY?: number }) {
  const ref = useRef<HTMLElement>(null);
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
  const [edge, setEdge] = useState<'top' | 'bottom' | null>(null);
  const dock = card.move.armed && !!card.move.reach && bounds.width < DOCK_BELOW;
  if (dock && edge === null) setEdge(centreY > (bounds.height - bottomInset) / 2 ? 'top' : 'bottom');
  else if (!dock && edge !== null) setEdge(null);
  const maxHeight = Math.max(0, bounds.height - bottomInset - 2 * MARGIN);
  if (dock && edge) {
    const side = edge === 'top' ? { top: MARGIN } : { bottom: bottomInset + MARGIN };
    return <AreaCard {...card} ref={ref} className="absolute z-20 overflow-y-auto overscroll-contain" data-docked={edge} style={{ left: MARGIN, width: Math.max(0, bounds.width - 2 * MARGIN), maxHeight, ...side }} />;
  }
  const left = Math.min(Math.max(MARGIN, at.x), Math.max(MARGIN, bounds.width - size.width - MARGIN));
  const top = Math.min(Math.max(MARGIN, at.y + MARGIN), Math.max(MARGIN, bounds.height - size.height - MARGIN));
  return <AreaCard {...card} ref={ref} className="absolute z-20 overflow-y-auto overscroll-contain" style={{ left, top, maxWidth: Math.max(0, bounds.width - 2 * MARGIN), maxHeight: Math.max(0, bounds.height - 2 * MARGIN) }} />;
}
