// Added for Mistwarden on 2026-12-23.
/**
 * Under the head's hit points at 0 (bogen-zustaende, bogen-offen/5): dying has the death save button on the character's
 * turn, the two counts (marked by hand at any time) and "d20 | I rolled it | Stabilize"; stable and dead say what that
 * means, without marks (the hit point panel has them), and dead has Revive. The hit point panel takes the place of the
 * hand row while it is open. While a rolled d20 waits for Accept, everything that could start a second save is off.
 */
import { useId, useState, type FC, type ReactNode } from 'react';
import { Check, Heart, Hourglass, X } from 'lucide-react';
import { INK } from '@/components/sheet-head/types';
import Button from '@/components/ui/Button';
import { DieIcon } from '@/components/ui/DieButton';
import Modal from '@/components/ui/Modal';
import Tooltip from '@/components/ui/Tooltip';
import { RowGroup } from '@/components/ui/Row';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import type { DeathActions } from '@/components/character/useDeathActions';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { spellSymbol } from '@/utils/libraryRowContent';
import { revival } from '@/utils/rules/effects';
import { riderTurn } from '@/utils/sheetMechanics';
import { useGameStore } from '@/stores/gameStore';
import { cn } from '@/utils/cn';
import SheetRow, { SheetRowButton } from '../SheetRow';
import type { SheetCore } from '../model/core';
import type { SheetRoll } from '../useSheetRoll';
import type { SheetProps } from '../types';
import RuleText from '@/components/ui/RuleText';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';

const SPELLS = ['Revivify', 'Raise Dead', 'Resurrection', 'True Resurrection'];
const WHY_OFF = 'Accept or dismiss the roll first.';
/** An off control stays focusable (aria-disabled), so its reason is reachable. */
const OFF = 'cursor-not-allowed opacity-60';

/** The reason over an off control, on hover, focus and tap (a screen reader has it from the control's description). */
function Why({ off, children }: { off?: string | undefined; children: ReactNode }) {
  return off ? <Tooltip content={WHY_OFF} tap className="w-full flex-col">{children}</Tooltip> : <>{children}</>;
}

const HeadDown: FC<{ props: SheetProps; core: SheetCore; roll: SheetRoll; hpOpen?: boolean }> = ({ props, core, hpOpen }) => {
  const { data, down } = core;
  const live = props.live;
  const [reviving, setReviving] = useState(false);
  const turn = useGameStore((s) => riderTurn(s.combat, props.character.id));
  const whyId = useId();
  // Revived on another device: the window does not come back with the next death.
  if (reviving && down !== 'Dead') setReviving(false);
  if (!down) return null;
  const name = data.characterName || props.character.name;
  const saves = data.deathSaves;
  const dying = down === 'Dying';
  // A rolled d20 that waits for Accept: nobody rolls again (the server takes a second one from the DM off turn, and from
  // anyone outside a fight). The owner's controls stay where they are, off, so that nothing jumps; the DM has none.
  const waiting = dying && !!live?.deathSave?.pending?.title;
  // The roll is refused off turn in a fight, so the button is there only while due (the owner's own turn).
  const due = dying && (waiting ? !!live?.deathSave?.own : !!live?.deathSave?.due);
  const off = waiting ? whyId : undefined;
  return (
    <div data-head-down="" className="mt-3 flex flex-col gap-3">
      {!dying && <p className={cn('text-sm text-ink-muted', INK)}>{down === 'Stable' ? <RuleText text="Unconscious. 1 HP returns in 1d4 hours." /> : `Only magic brings ${name} back.`}</p>}
      {due && live?.deathSave?.roll && (
        <Why off={off}>
          <Button variant="soft-accent" {...(off ? { 'aria-disabled': true, 'aria-describedby': off } : { title: 'Roll a death saving throw against DC 10.', onClick: live.deathSave.roll })} className={cn(off && OFF)}>
            <DieIcon face={20} size={22} className="text-accent-text" /><span className={INK}>Death save</span>
          </Button>
        </Why>
      )}
      {dying && <Why off={off}><DeathMarks saves={saves} off={off} {...(live && { onToggle: live.toggleDeathSave })} /></Why>}
      {/* Keyed by the turn: a d20 typed, sent or not, stays for that turn. */}
      {dying && live && !hpOpen && <HandRow key={turn ?? ''} off={off} {...(due && live.deathSave?.rollByHand && { rollByHand: live.deathSave.rollByHand })} {...(live.death && { death: live.death })} />}
      {down === 'Dead' && live?.death && <Button variant="soft" onClick={() => setReviving(true)}>Revive</Button>}
      {off && <span id={off} className="sr-only">{WHY_OFF}</span>}
      {down === 'Dead' && live?.death && <Revival name={name} open={reviving} onClose={() => setReviving(false)} death={live.death} />}
    </div>
  );
};

export default HeadDown;

/** The two counts, pressable where the sheet can be saved. `off`: the id of the reason they cannot be pressed now. */
export function DeathMarks({ saves, onToggle, off }: { saves?: { successes?: number; failures?: number }; onToggle?: SheetLive['toggleDeathSave']; off?: string | undefined }) {
  return (
    <div data-death-saves="" className={cn('flex items-center gap-2 text-sm text-ink-muted', off && OFF)}>
      {(['successes', 'failures'] as const).map((kind) => (
        <Marks key={kind} kind={kind} off={off} count={saves?.[kind] ?? 0} {...(onToggle && { onToggle: (i: number) => onToggle(kind, i) })} />
      ))}
    </div>
  );
}

function Marks({ kind, count, onToggle, off }: { kind: 'successes' | 'failures'; count: number; onToggle?: (index: number) => void; off?: string | undefined }) {
  const label = kind === 'successes' ? 'Successes' : 'Failures';
  const Glyph = kind === 'successes' ? Check : X;
  return (
    <div className={cn('flex items-center gap-2', kind === 'failures' && 'ml-auto')}>
      <span className={INK}>{label}</span>
      <span role={onToggle ? 'group' : 'img'} aria-label={onToggle ? label : `${label}: ${count} of 3`} className="flex items-center gap-1.5">
        {[0, 1, 2].map((i) => {
          const on = i < count;
          const pip = (
            <span data-death-save={on ? 'marked' : 'empty'}
              className={cn('grid size-4.5 place-items-center rounded-full', !on ? 'shadow-[inset_0_0_0_1.5px_rgb(var(--rgb-ink)/0.3)]' : kind === 'successes' ? 'bg-success-ink text-canvas' : 'bg-ring-harm text-ink')}>
              {/* A 3 px line in a 12 px glyph, as drawn. */}
              {on && <Glyph aria-hidden="true" className="size-3" strokeWidth={6} />}
            </span>
          );
          return onToggle ? (
            // The mark stays 18 px; a finger gets 24 by 44 round it, which the neighbour's does not overlap.
            <button key={i} type="button" aria-pressed={on} aria-label={`${label}: ${i + 1} of 3`} {...(off ? { 'aria-disabled': true, 'aria-describedby': off } : { onClick: () => onToggle(i) })}
              className="relative cursor-[inherit] rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:after:absolute pointer-coarse:after:-inset-x-[3px] pointer-coarse:after:-inset-y-[13px]">
              {pip}
            </button>
          ) : <span key={i} className="flex">{pip}</span>;
        })}
      </span>
    </div>
  );
}

function HandRow({ off, rollByHand, death }: { off: string | undefined; rollByHand?: (d20: number) => void; death?: DeathActions }) {
  const [text, setText] = useState('');
  const d20 = Number(text);
  const valid = Number.isInteger(d20) && d20 >= 1 && d20 <= 20;
  if (!rollByHand && !death) return null;
  const send = () => {
    if (off || !valid || !rollByHand) return;
    rollByHand(d20);
  };
  return (
    <div className={cn('grid gap-2', rollByHand && (death ? 'grid-cols-[5.5rem_1fr_1fr]' : 'grid-cols-[5.5rem_1fr]'))}>
      {rollByHand && (
        <>
          <Why off={off}>
            <input inputMode="numeric" aria-label="Rolled d20" placeholder="d20" value={text} onChange={(e) => setText(e.target.value)}
              {...(off && { readOnly: true, 'aria-disabled': true, 'aria-describedby': off })}
              onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
              className={cn('h-11 w-full min-w-0 rounded-[10px] border border-ink/20 bg-surface-dark text-center text-base font-bold text-ink placeholder:font-normal placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-brand', off && OFF)} />
          </Why>
          <Why off={off}>
            {off ? <Button variant="soft" aria-disabled="true" aria-describedby={off} className={OFF}>I rolled it</Button>
              : <Button variant="soft" disabled={!valid} onClick={send}>I rolled it</Button>}
          </Why>
        </>
      )}
      {death && <Button variant="soft" onClick={death.stabilize}>Stabilize</Button>}
    </div>
  );
}

/** A revival's part behind its symbol: 18 px on the words' capitals (rules §5). */
const MARK = cn('mr-1 inline-block size-4.5', ICON_ON_CAPS_18);

export function Revival({ name, open, onClose, death }: { name: string; open: boolean; onClose: () => void; death: DeathActions }) {
  return (
    <Modal open={open} onClose={onClose} title={`Revive ${name}`} icon={Heart} size="md"
      footer={<Button variant="soft" onClick={onClose}>Cancel</Button>}>
      <p className={cn('text-sm text-ink-muted', INK)}>The penalty counts for attacks, saves and checks. It falls by 1 after each long rest.</p>
      {/* A line over the first row and one under the last, as drawn. */}
      <RowGroup as="div" aria-label="Revival spells" role="group" className="mt-3 border-y border-hairline">
        {SPELLS.map((spell) => {
          const r = revival(spell)!;
          const { src } = spellSymbol({ name: spell, school: 'necromancy' });
          return (
            <SheetRow key={spell} tone="helps" title={spell} symbol={src ? <SymbolGlyph src={src} /> : null}
              parts={[
                <><Heart aria-hidden="true" className={MARK} />{r.hp === 'full' ? 'All HP' : '1 HP'}</>,
                r.penalty ? `\u2212${r.penalty} penalty` : 'No penalty',
                <><Hourglass aria-hidden="true" className={MARK} />{r.within.replace(/^up to /, '').replace('a century', '100 years')}</>,
              ]}
              trailing={<SheetRowButton aria-label={`Revive with ${spell}`} onClick={() => { death.revive(spell); onClose(); }}>Use</SheetRowButton>} />
          );
        })}
      </RowGroup>
    </Modal>
  );
}
