// Added for Mistwarden on 2026-12-20 (the owner's pick "A", draft-kleinbilder round 3).
// ============================================
// What a creature still has in its turn (Action, Bonus action, Reaction, Movement) as four equal fields in one row: symbol, name,
// state ("Ready" / "Used", the movement's "15 / 30 ft" with its bar). The three slots are buttons (the player marks one by hand), the
// movement is a figure. No colour alone: the state word stays. The one block for every place that shows the turn's state.
// Placeholder symbols, known to the owner: the sword (Action) and the circle with a plus (Bonus action).
// ============================================

import { useId } from 'react';
import { CirclePlus, Footprints, Sword, type LucideIcon } from 'lucide-react';
import ElementIcon from '@/components/ui/ElementIcon';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import { cn } from '@/utils/cn';

export type TurnSlot = 'action' | 'bonus' | 'reaction';
const WORD: Record<TurnSlot, string> = { action: 'Action', bonus: 'Bonus action', reaction: 'Reaction' };

/** A narrow card (under 24 rem, a phone) holds no "Bonus action" or "Movement" on one line in four columns: it says Bonus and Move. */
const Words = ({ long, short }: { long: string; short: string }) => (<><span className="@max-[24rem]:hidden">{long}</span><span className="@min-[24rem]:hidden">{short}</span></>);

/**
 * One optical size: every symbol's INK is 21.6 px high at the browser's text size, set in rem (a Lucide drawing at its 1.6 stroke, cropped to its ink by the viewBox so the box IS the
 * ink; the sword is drawn 10 % larger because a diagonal reads smaller than a ring). Reaction's own 24 px glyph stands in the same 22 px frame.
 */
const INK_H = 21.6;
const CROP: Record<'sword' | 'plus' | 'feet', { box: [number, number, number, number]; icon: LucideIcon }> = {
  sword: { box: [2.2, 2.2, 19.6, 19.6], icon: Sword },
  plus: { box: [1.2, 1.2, 21.6, 21.6], icon: CirclePlus },
  feet: { box: [2.2, 1.2, 19.6, 21.6], icon: Footprints },
};
function Cropped({ k }: { k: keyof typeof CROP }) {
  const { box: [x, y, w, h], icon: Icon } = CROP[k];
  const scale = INK_H / h;
  return <Icon viewBox={`${x} ${y} ${w} ${h}`} style={{ width: `${(w * scale) / 16}rem`, height: `${INK_H / 16}rem` }} strokeWidth={1.6 / scale} aria-hidden="true" className="shrink-0" />;
}
/** "(action, bonus, reaction)" in a sentence: each word with the same symbols at 14 px before it. */
export function TurnSlotWords() {
  const icon = cn('mr-1 inline-block size-3.5 text-ink-secondary', ICON_ON_CAPS_14);
  return (
    <>
      <span className="whitespace-nowrap"><Sword aria-hidden="true" strokeWidth={1.6} className={icon} />action</span>, <span className="whitespace-nowrap"><CirclePlus aria-hidden="true" strokeWidth={1.6} className={icon} />bonus</span>, <span className="whitespace-nowrap"><ElementIcon name="reaction" size={14} className={icon} />reaction</span>
    </>
  );
}
function Symbol({ slot }: { slot: TurnSlot | 'move' }) {
  const glyph = slot === 'reaction' ? <ElementIcon name="reaction" size={24} /> : slot === 'move' ? <Cropped k="feet" /> : slot === 'action' ? <Cropped k="sword" /> : <Cropped k="plus" />;
  return <span aria-hidden="true" className="flex h-6 w-[1.375rem] shrink-0 items-center justify-center overflow-visible">{glyph}</span>;
}

/**
 * Ready against Used: the symbol (accent against muted and 40 % fainter), the word (full ink bold against muted regular), the state (secondary ink
 * against muted). Muted ink stays at its 6.3:1 floor, so the gap is made by weight and the symbol; the word "Used" says it too.
 */
const tone = (spent: boolean) => spent
  ? { symbol: 'text-ink-muted opacity-60', word: 'font-normal text-ink-muted', state: 'text-ink-muted' }
  : { symbol: 'text-brand-ink', word: 'font-bold text-ink', state: 'text-ink-secondary' };

const FIELD = 'relative isolate flex min-w-0 flex-col items-center gap-1 px-0.5';
/** A visible hover fill and a stronger pressed fill (an iPad has no hover), the focus ring on the same box. The fill is a pseudo-element 8 px past the field's ink above and below, so the field's own box is its ink and the note above and the hairline below are measured from it. */
const TAP = 'outline-hidden focus-visible:before:outline-2 focus-visible:before:-outline-offset-2 focus-visible:before:outline-brand before:absolute before:inset-x-0 before:-inset-y-2 before:-z-10 before:rounded-xl before:transition-colors before:duration-200 hover:before:bg-fill active:before:bg-fill-on';

export interface TurnFieldsProps {
  action: boolean;
  bonus: boolean;
  reaction: boolean;
  /** Feet moved this turn; the movement field is left out while `counted` is false (the campaign's movement rule is off). */
  movementFt: number;
  budgetFt?: number | null;
  counted?: boolean;
  /** Present: the three slots are buttons that set it by hand. */
  onToggle?: (slot: TurnSlot) => void;
}

export default function TurnFields({ action, bonus, reaction, movementFt, budgetFt = null, counted = true, onToggle }: TurnFieldsProps) {
  const uid = useId();
  const spentOf: Record<TurnSlot, boolean> = { action, bonus, reaction };
  const share = budgetFt ? Math.min(1, movementFt / budgetFt) : null;
  const moveTone = tone(budgetFt !== null && movementFt >= budgetFt);
  const slotField = (slot: TurnSlot) => {
    const spent = spentOf[slot];
    const t = tone(spent);
    const inner = (
      <>
        <span className={t.symbol}><Symbol slot={slot} /></span>
        <span className={cn('whitespace-nowrap text-sm leading-5', t.word)}>{slot === 'bonus' ? <Words long="Bonus action" short="Bonus" /> : WORD[slot]}</span>
        <span id={`${uid}-${slot}`} className={cn('text-sm leading-5', t.state)}>{spent ? 'Used' : 'Ready'}</span>
      </>
    );
    if (!onToggle) return <div key={slot} className={FIELD}>{inner}</div>;
    return (
      <button key={slot} type="button" aria-pressed={spent} aria-label={WORD[slot]} aria-describedby={`${uid}-${slot}`} onClick={() => onToggle(slot)} className={cn(FIELD, TAP)}>
        {inner}
      </button>
    );
  };
  return (
    // A narrow card lets the row reach 8 px past the card's text lines (a clickable row's hover fill may), so "Reaction" keeps 6 px or more to the pressed fill.
    <div className="@container">
      <div role="group" aria-label="This turn" className={cn('grid items-start gap-1 @max-[24rem]:-mx-2', counted ? 'grid-cols-4' : 'grid-cols-3')}>
        {(['action', 'bonus', 'reaction'] as const).map(slotField)}
        {counted && (
          <div className={FIELD}>
            <span className={moveTone.symbol}><Symbol slot="move" /></span>
            <span className={cn('whitespace-nowrap text-sm leading-5', moveTone.word)}><Words long="Movement" short="Move" /></span>
            <span className={cn('whitespace-nowrap text-sm leading-5', moveTone.state)}>{budgetFt === null ? `Moved ${movementFt} ft` : `${movementFt} / ${budgetFt} ft`}</span>
            {share !== null && (
              <span aria-hidden="true" className="mt-1 block h-1 w-4/5 overflow-hidden rounded-full bg-ink/12">
                <span className="block h-full rounded-full bg-brand" style={{ width: `${share * 100}%` }} />
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
