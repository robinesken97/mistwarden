// Added for Mistwarden on 2026-12-23.
/**
 * Under the head's hit points at 0 (bogen-zustaende, bogen-offen/5): dying has the death save button on the character's
 * turn, the two counts (marked by hand at any time) and "d20 | I rolled it | Stabilize"; stable and dead say what that
 * means, and dead has Revive. The hit point panel takes the place of the hand row while it is open.
 */
import { useState, type FC } from 'react';
import { Check, Heart, X } from 'lucide-react';
import { INK } from '@/components/sheet-head/types';
import Button from '@/components/ui/Button';
import { DieIcon } from '@/components/ui/DieButton';
import Modal from '@/components/ui/Modal';
import { RowGroup } from '@/components/ui/Row';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import type { DeathActions } from '@/components/character/useDeathActions';
import { spellSymbol } from '@/utils/libraryRowContent';
import { revival } from '@/utils/rules/effects';
import { deathSaveStatus } from '@/utils/rules/hitPoints';
import { cn } from '@/utils/cn';
import SheetRow, { SheetRowButton } from '../SheetRow';
import type { SheetCore } from '../model/core';
import type { SheetRoll } from '../useSheetRoll';
import type { SheetProps } from '../types';

const SPELLS = ['Revivify', 'Raise Dead', 'Resurrection', 'True Resurrection'];

const HeadDown: FC<{ props: SheetProps; core: SheetCore; roll: SheetRoll; hpOpen?: boolean }> = ({ props, core, hpOpen }) => {
  const { data, down } = core;
  const live = props.live;
  const [reviving, setReviving] = useState(false);
  if (!down) return null;
  const name = data.characterName || props.character.name;
  const saves = data.deathSaves;
  const dying = down === 'Dying';
  // The roll is refused off turn in a fight, so the button is there only while due (the owner's own turn).
  const due = dying && !!live?.deathSave?.due;
  // Stable and dead keep their counts for whoever can set them right; a death by exhaustion has none to show.
  const counted = dying || (!!live && (down === 'Stable' || deathSaveStatus(saves).dead));
  return (
    <div data-head-down="" className="mt-3 flex flex-col gap-3">
      {!dying && <p className="text-sm text-ink-muted">{down === 'Stable' ? 'Unconscious. 1 HP returns in 1d4 hours.' : `Only magic brings ${name} back.`}</p>}
      {due && live?.deathSave?.roll && (
        <Button variant="soft-accent" title="Roll a death saving throw against DC 10." onClick={live.deathSave.roll}>
          <DieIcon face={20} size={22} className="text-accent-text" /><span className={INK}>Death save</span>
        </Button>
      )}
      {counted && (
        <div data-death-saves="" className="flex items-center gap-2 text-sm text-ink-muted">
          {(['successes', 'failures'] as const).map((kind) => (
            <Marks key={kind} kind={kind} count={saves?.[kind] ?? 0} {...(live && { onToggle: (i: number) => live.toggleDeathSave(kind, i) })} />
          ))}
        </div>
      )}
      {dying && live && !hpOpen && <HandRow {...(due && live.deathSave?.rollByHand && { rollByHand: live.deathSave.rollByHand })} {...(live.death && { death: live.death })} />}
      {down === 'Dead' && live?.death && <Button variant="soft" onClick={() => setReviving(true)}>Revive</Button>}
      {down === 'Dead' && live?.death && <Revival name={name} open={reviving} onClose={() => setReviving(false)} death={live.death} />}
    </div>
  );
};

export default HeadDown;

function Marks({ kind, count, onToggle }: { kind: 'successes' | 'failures'; count: number; onToggle?: (index: number) => void }) {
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
            <button key={i} type="button" aria-pressed={on} aria-label={`${label}: ${i + 1} of 3`} onClick={() => onToggle(i)}
              className="relative rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:after:absolute pointer-coarse:after:-inset-x-[3px] pointer-coarse:after:-inset-y-[13px]">
              {pip}
            </button>
          ) : <span key={i} className="flex">{pip}</span>;
        })}
      </span>
    </div>
  );
}

function HandRow({ rollByHand, death }: { rollByHand?: (d20: number) => void; death?: DeathActions }) {
  const [text, setText] = useState('');
  const d20 = Number(text);
  const valid = Number.isInteger(d20) && d20 >= 1 && d20 <= 20;
  if (!rollByHand && !death) return null;
  const send = () => {
    if (!valid || !rollByHand) return;
    rollByHand(d20);
    setText('');
  };
  return (
    <div className={cn('grid gap-2', rollByHand && (death ? 'grid-cols-[5.5rem_1fr_1fr]' : 'grid-cols-[5.5rem_1fr]'))}>
      {rollByHand && (
        <>
          <input inputMode="numeric" aria-label="Rolled d20" placeholder="d20" value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
            className="h-11 min-w-0 rounded-[10px] border border-ink/20 bg-surface-dark text-center text-base font-bold text-ink placeholder:font-normal placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-brand" />
          <Button variant="soft" disabled={!valid} onClick={send}>I rolled it</Button>
        </>
      )}
      {death && <Button variant="soft" onClick={death.stabilize}>Stabilize</Button>}
    </div>
  );
}

function Revival({ name, open, onClose, death }: { name: string; open: boolean; onClose: () => void; death: DeathActions }) {
  return (
    <Modal open={open} onClose={onClose} title={`Revive ${name}`} icon={Heart} size="sm" subtitle="A penalty falls by 1 after each long rest."
      footer={<Button variant="soft" onClick={onClose}>Cancel</Button>}>
      <RowGroup as="div" aria-label="Revival spells" role="group">
        {SPELLS.map((spell) => {
          const r = revival(spell)!;
          const { src } = spellSymbol({ name: spell, school: 'necromancy' });
          return (
            <SheetRow key={spell} tone="helps" title={spell} symbol={src ? <SymbolGlyph src={src} /> : null}
              parts={[r.hp === 'full' ? 'All HP' : '1 HP', r.penalty ? `\u2212${r.penalty} penalty` : 'No penalty', r.within.replace(/^up to /, '')]}
              trailing={<SheetRowButton aria-label={`Revive with ${spell}`} onClick={() => { death.revive(spell); onClose(); }}>Use</SheetRowButton>} />
          );
        })}
      </RowGroup>
    </Modal>
  );
}
