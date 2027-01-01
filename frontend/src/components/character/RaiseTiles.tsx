// Added for Mistwarden on 2026-12-25.
/**
 * An ability score improvement's scores: six tiles that are pressed, as on the sheet with the modifier large and the
 * score under it; a picked one shows the modifier it gets and the score before and after. The builder's improvements and the level-up use the same one.
 */
import AbilityWord from '@/components/ui/AbilityWord';
import { cn } from '@/utils/cn';
import { ABILITIES } from '@/utils/characterBuilder';
import type { Ability } from '@/utils/levelUp';
import { abilityModifier } from '@/utils/rules/fifthEdition';
import { centreOnInk } from '@/components/sheet-head/bearing';

const CAP = '[text-box:trim-both_cap_alphabetic]';
const MAX_SCORE = 20;
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${-n}`);

/** The picks after a press: a picked one goes, a new one takes a free place, or the older one's where none is free. */
export function nextPicks(picked: readonly Ability[], pressed: Ability, places: 1 | 2): Ability[] {
  if (picked.includes(pressed)) return picked.filter((a) => a !== pressed);
  return [...picked, pressed].slice(-places);
}

export default function RaiseTiles({ scores, picked, places, label, onPick, whole = false }: {
  /** The scores without this improvement. */
  scores: Record<Ability, number>;
  picked: readonly Ability[];
  /** One score takes +2, two take +1 each. */
  places: 1 | 2;
  /** Before each tile's spoken name: "Level 4". */
  label: string;
  onPick: (picked: Ability[]) => void;
  /** A score that cannot take the whole raise is off: the level-up places every point. */
  whole?: boolean;
}) {
  const by = places === 1 ? 2 : 1;
  return (
    <div className="@container">
      <div role="group" aria-label={`${label}: +${by} to ${places === 1 ? 'one score' : 'two scores'}`} className="grid grid-cols-3 gap-2 @min-[29rem]:grid-cols-6">
        {ABILITIES.map((a) => {
          const on = picked.includes(a);
          const full = scores[a] + (whole ? by : 1) > MAX_SCORE && !on;
          const score = on ? Math.min(MAX_SCORE, scores[a] + by) : scores[a];
          const modifier = signed(abilityModifier(score));
          return (
            <button key={a} type="button" aria-pressed={on} disabled={full} aria-label={`${label}: +${by} to ${a}`} title={full ? 'No score goes above 20.' : undefined}
              onClick={() => onPick(nextPicks(picked, a, places))}
              className={cn('flex min-w-0 flex-col items-center gap-5 rounded-xl px-1 py-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand short:gap-4 short:py-4',
                on ? 'bg-fill-on shadow-[inset_0_0_0_1px_var(--color-brand-ink)]' : 'bg-fill enabled:hover:bg-fill-on disabled:opacity-50')}>
              <AbilityWord ability={a} size={16} className={cn(CAP, 'text-ink!')} />
              <span key={modifier} ref={centreOnInk} className={cn(CAP, 'text-[2rem] leading-8 font-bold')}>{modifier}</span>
              <span className={cn(CAP, 'text-base font-bold whitespace-nowrap text-ink-secondary')}>
                {on ? <><span className="font-normal text-ink-muted">{scores[a]} → </span><span className="text-ink">{score}</span></> : score}{full && <span className="ml-1 font-normal text-ink-muted">Max</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
