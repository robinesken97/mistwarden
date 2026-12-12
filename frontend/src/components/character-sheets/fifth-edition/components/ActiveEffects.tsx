// Added for Mistwarden on 2026-12-11.
/**
 * The sheet's Active Effects: what is on the character for a while, each with
 * what it lasts until and, for the owner and the GM, an End button in a slot
 * of its own. Effects are added by hand (a name and what ends them); a cast
 * creates none. The rests end the ones that last until them.
 *
 * Under them, the table's own effects on the character (EffectView: put on it
 * by someone else, counted in rounds, held by a concentration), each with the
 * rounds it has left. A player's proposal waits for the GM and says so; the
 * GM has an Accept in a slot of its own. Whoever may end one has End.
 */

import { useState } from 'react';
import type { FifthEditionActiveEffect } from '@/types/game-systems/fifthEdition';
import type { EffectView } from '@/types/effects';
import { effectUntil, type HandEffectUntil } from '@/utils/sheetMechanics';
import { effectMeta } from '@/utils/effectView';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { cn } from '@/utils/cn';
import { CAP, ROW_META, ROW_NAME, SECTION_HEADING, SHEET_CHIP, SHEET_FIELD, SHEET_PILL, SHEET_PILL_OFF, SHEET_PILL_ON } from '../sheetStyle';
import type { SheetLive } from '../sheetLive';

const UNTIL: Array<[HandEffectUntil, string]> = [['short', 'Short rest'], ['long', 'Long rest'], ['manual', 'Until ended']];

function AddEffect({ live, onClose }: { live: SheetLive; onClose: () => void }) {
  const [name, setName] = useState('');
  const [until, setUntil] = useState<HandEffectUntil>('long');
  const [problem, setProblem] = useState<string | null>(null);
  const add = () => {
    if (!name.trim()) { setProblem('Give the effect a name.'); return; }
    live.addEffect(name, until);
    onClose();
  };
  return (
    <div role="group" aria-label="Add an effect" data-effect-form
      className="mt-2 grid gap-3 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3.5 py-3"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <input aria-label="Effect name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus placeholder="Mage Armor"
        onKeyDown={(e) => { if (e.key === 'Enter') add(); }} className={cn(SHEET_FIELD, 'w-full')} />
      <div role="group" aria-label="Lasts until" className="flex flex-wrap items-center gap-2">
        {UNTIL.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={until === value} onClick={() => setUntil(value)} className={cn(SHEET_PILL, until === value ? SHEET_PILL_ON : SHEET_PILL_OFF)}><span className={CAP}>{label}</span></button>
        ))}
        <span className="ml-auto inline-grid grid-flow-col gap-2">
          <button type="button" className={SHEET_CHIP} onClick={add}><span className={CAP}>Add</span></button>
          <button type="button" className={SHEET_CHIP} onClick={onClose}><span className={CAP}>Cancel</span></button>
        </span>
      </div>
      {problem && <p role="alert" className="text-sm text-danger-ink">{problem}</p>}
    </div>
  );
}

/** One table effect: the name over its grey line, then its slots, Accept (the GM's, for a proposal) and End. */
function AppliedRow({ view, accept, end }: { view: EffectView; accept: boolean; end: boolean }) {
  const socket = useOptionalWebSocket()?.socket;
  const name = view.effect.name;
  return (
    <li data-applied-effect={view.id} className={cn('grid min-h-11 items-center gap-x-3 border-t border-ink/8 py-2 first:border-t-0', gridFor(accept, end))}>
      <span className="min-w-0">
        <span className={cn(ROW_NAME, 'block')}>{name}</span>
        <span className={cn(ROW_META, 'block')}>{effectMeta(view)}</span>
      </span>
      {accept && (view.canAccept
        ? <button type="button" className={cn(SHEET_CHIP, 'w-full px-1')} aria-label={`Accept ${name}`} onClick={() => socket?.emitEffectAccept(view.id)}><span className={CAP}>Accept</span></button>
        : <span />)}
      {end && (view.canEnd
        ? <button type="button" className={cn(SHEET_CHIP, 'w-full px-1')} aria-label={`${view.pending ? 'Decline' : 'End'} ${name}`} onClick={() => socket?.emitEffectEnd(view.id)}><span className={CAP}>End</span></button>
        : <span />)}
    </li>
  );
}

/** The row's columns: the text, then a 72 px Accept slot where the list has one, then the 64 px End slot. */
const gridFor = (accept: boolean, end: boolean) => (accept ? 'grid-cols-[minmax(0,1fr)_4.5rem_4rem]' : end ? 'grid-cols-[minmax(0,1fr)_4rem]' : 'grid-cols-1');

export function ActiveEffects({ effects, live, applied = [] }: { effects: FifthEditionActiveEffect[]; live?: SheetLive; applied?: EffectView[] }) {
  const [adding, setAdding] = useState(false);
  const connected = useOptionalWebSocket() !== undefined;
  if (effects.length === 0 && applied.length === 0 && !live) return null;
  // One set of slots for the whole list, so every row's buttons stand in the same columns.
  const accept = connected && applied.some((v) => v.canAccept);
  const end = !!live || (connected && applied.some((v) => v.canEnd));
  return (
    <section data-active-effects>
      <h3 className={SECTION_HEADING}>Active Effects</h3>
      {effects.length === 0 && applied.length === 0 ? <p className="text-ink-muted">None</p> : (
        <ul>
          {effects.map((effect) => (
            // The name over its grey line, the End button in a 64 px slot of its own.
            <li key={effect.id} className={cn('grid min-h-11 items-center gap-x-3 border-t border-ink/8 py-2 first:border-t-0', gridFor(accept, end))}>
              <span className="min-w-0">
                <span className={cn(ROW_NAME, 'block')}>{effect.name}</span>
                <span className={cn(ROW_META, 'block')}>{[effectUntil(effect), effect.source].filter(Boolean).join(' · ')}</span>
              </span>
              {accept && <span />}
              {live && <button type="button" className={cn(SHEET_CHIP, 'w-full px-1')} aria-label={`End ${effect.name}`} onClick={() => live.endEffect(effect.id)}><span className={CAP}>End</span></button>}
              {!live && end && <span />}
            </li>
          ))}
          {applied.map((view) => <AppliedRow key={view.id} view={view} accept={accept} end={end} />)}
        </ul>
      )}
      {live && !adding && <button type="button" className={cn(SHEET_CHIP, 'mt-2')} onClick={() => setAdding(true)}><span className={CAP}>Add effect</span></button>}
      {live && adding && <AddEffect live={live} onClose={() => setAdding(false)} />}
    </section>
  );
}
