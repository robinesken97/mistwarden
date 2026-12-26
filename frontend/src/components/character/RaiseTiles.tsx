// Added for Mistwarden on 2026-12-25.
/**
 * An ability score improvement's scores: six tiles that are pressed, each with what it adds and the score before and
 * after. The builder's improvements and the level-up use the same one.
 */
import AbilityWord from '@/components/ui/AbilityWord';
import { cn } from '@/utils/cn';
import { ABILITIES } from '@/utils/characterBuilder';
import type { Ability } from '@/utils/levelUp';

const CAP = '[text-box:trim-both_cap_alphabetic]';
const MAX_SCORE = 20;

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
          return (
            <button key={a} type="button" aria-pressed={on} disabled={full} aria-label={`${label}: +${by} to ${a}`} title={full ? 'No score goes above 20.' : undefined}
              onClick={() => onPick(nextPicks(picked, a, places))}
              className={cn('flex min-w-0 flex-col items-center gap-3 rounded-xl px-1 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                on ? 'bg-fill-on shadow-[inset_0_0_0_1px_var(--color-brand-ink)]' : 'bg-fill enabled:hover:bg-fill-on disabled:opacity-50')}>
              <AbilityWord ability={a} size={16} className={cn(CAP, 'text-ink!')} />
              <span className={cn(CAP, 'text-2xl leading-8 font-bold tabular-nums', on ? 'text-brand-ink' : 'text-ink-secondary')}>{full ? 'Max' : `+${by}`}</span>
              <span className={cn(CAP, 'text-base whitespace-nowrap tabular-nums text-ink-muted')}>
                {scores[a]}{!full && <> → <span className={on ? 'font-bold text-ink' : undefined}>{Math.min(MAX_SCORE, scores[a] + by)}</span></>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
