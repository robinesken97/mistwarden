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
 * GM has an Accept in a slot of its own. Whoever may end one has End. A
 * spell's effect has Dispel: Dispel Magic with a 3rd-level slot, cast by the
 * character selected on the map, else this one (the server rolls the check
 * a higher spell needs, services/effectDispel.ts).
 */

import { useState } from 'react';
import type { FifthEditionActiveEffect } from '@/types/game-systems/fifthEdition';
import type { EffectView } from '@/types/effects';
import { effectUntil, type HandEffectUntil } from '@/utils/sheetMechanics';
import { effectLeft } from '@/utils/effectView';
import { effectState } from '@/utils/tokenStates';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { cn } from '@/utils/cn';
import EffectRow, { type EffectRowAction } from '@/components/ui/EffectRow';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import StateIcon from '@/components/ui/StateIcon';
import { spellSymbol, spellType } from '@/utils/libraryRowContent';
import { useAttackTarget } from './AttacksList';
import { CAP, SHEET_CHIP, SHEET_FIELD, SHEET_PILL, SHEET_PILL_OFF, SHEET_PILL_ON, SHEET_TITLE } from '../sheetStyle';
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
      className="mt-2 grid gap-3 rounded-xl border border-(--sheet-accent)/40 bg-(--sheet-accent-bg) px-3 py-3"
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

/** The time a table effect has left, short enough for a row beside two buttons: "8 rounds"; a clockless one as the sheet says it. */
const timeLeft = (view: EffectView) => (view.remainingRounds !== null ? `${view.remainingRounds} ${view.remainingRounds === 1 ? 'round' : 'rounds'}` : effectLeft(view));

/** Whether an effect marks a creature (Hunter's Mark): Move puts the mark on another. */
const marks = (view: EffectView) => view.effect.modifiers.some((m) => m.kind === 'rider' && m.rider.onlyMarked);

export function ActiveEffects({ effects, live, applied = [], characterId, schoolOf }: { effects: FifthEditionActiveEffect[]; live?: SheetLive; applied?: EffectView[]; characterId?: string | null; /** A spell's school by name, for its symbol's colour. */ schoolOf?: (spell: string) => string | undefined }) {
  const [adding, setAdding] = useState(false);
  const socket = useOptionalWebSocket()?.socket;
  const [rowProblem, setRowProblem] = useState<string | null>(null);
  const tokens = useGameStore((s) => s.tokens);
  const target = useAttackTarget(characterId);
  const connected = socket !== undefined;
  if (effects.length === 0 && applied.length === 0 && !live) return null;
  // One set of slots for the whole list, so every row's buttons stand in the same columns: Accept (the GM's, for a proposal), Move (a mark), End.
  const accept = connected && applied.some((v) => v.canAccept);
  const move = connected && applied.some((v) => marks(v) && v.canEnd && !v.pending);
  const end = !!live || (connected && applied.some((v) => v.canEnd));
  const dispel = connected && applied.some(dispellable);
  const widths = [...(accept ? [72] : []), ...(move ? [64] : []), ...(dispel ? [72] : []), ...(end ? [64] : [])];
  const nameOf = (id: string) => {
    const token = tokens[id] ?? Object.values(tokens).find((t) => t.characterId === id);
    return token ? tokenDisplayName(token) : undefined;
  };
  const moveMark = (view: EffectView) => {
    if (!socket || !target) return;
    const to = target.characterId ? { characterId: target.characterId } : { tokenId: target.tokenId! };
    setRowProblem(null);
    void socket.emitEffectMark(view.id, to).then((answer) => setRowProblem(answer.ok ? null : `The mark was not moved: ${answer.error}`));
  };
  // The caster: the character selected on the map, else this sheet's own.
  const caster = target?.characterId ?? characterId ?? undefined;
  const dispelIt = (view: EffectView) => {
    if (!socket) return;
    setRowProblem(null);
    void socket.emitEffectDispel({ id: view.id, slotLevel: 3, ...(caster && { casterCharacterId: caster }) }).then((answer) => setRowProblem(
      !answer.ok ? `${view.effect.name} was not dispelled: ${answer.error}`
        : answer.ended ? null
          : `${view.effect.name} holds: ${answer.check?.total ?? '?'} against DC ${answer.check?.dc ?? '?'}`,
    ));
  };
  const handRow = (effect: FifthEditionActiveEffect) => [
    ...(accept ? [null] : []),
    ...(move ? [null] : []),
    ...(dispel ? [null] : []),
    ...(end ? [live ? { label: 'End', onClick: () => live.endEffect(effect.id) } : null] : []),
  ];
  const tableRow = (view: EffectView): Array<EffectRowAction | null> => [
    ...(accept ? [view.canAccept ? { label: 'Accept', onClick: () => socket?.emitEffectAccept(view.id) } : null] : []),
    ...(move ? [marks(view) && view.canEnd && !view.pending
      ? { label: 'Move', disabled: !target, ariaLabel: target ? `Move ${view.effect.name} to ${target.name}` : `Move ${view.effect.name}: select the new target on the map`, onClick: () => moveMark(view) }
      : null] : []),
    ...(dispel ? [dispellable(view)
      ? { label: 'Dispel', ariaLabel: `Dispel ${view.effect.name}${caster && nameOf(caster) ? ` (cast by ${nameOf(caster)})` : ''}`, onClick: () => dispelIt(view) }
      : null] : []),
    ...(end ? [view.canEnd ? { label: view.pending ? 'Decline' : 'End', onClick: () => socket?.emitEffectEnd(view.id) } : null] : []),
  ];
  return (
    <section data-active-effects>
      <h3 className={SHEET_TITLE}><span className="flex min-h-11 items-center">Active Effects</span></h3>
      {effects.length === 0 && applied.length === 0 ? <p className="mt-2.5 text-ink-muted">None</p> : (
        <ul aria-label="Active effects">
          {effects.map((effect) => {
            return (
              <EffectRow key={effect.id} icon={symbol(handState(effect.name).icon)} ring={GREY_RING}
                name={effect.name} parts={[effectUntil(effect), effect.source].filter((p): p is string => !!p)} actions={handRow(effect)} slotWidth={widths} />
            );
          })}
          {applied.map((view) => {
            const source = view.effect.source.name;
            // The marked creature for a mark (Hunter's Mark), else the time left and where it came from.
            const markedOn = view.effect.markTargetId ? nameOf(view.effect.markTargetId) : undefined;
            const parts = view.pending ? ['Waiting for the DM'] : markedOn ? [markedOn] : [timeLeft(view), source !== view.effect.name ? source : undefined];
            return (
              <EffectRow key={view.id} icon={symbol(effectState(view).icon, spellType(schoolOf?.(source))?.color)} ring={GREY_RING}
                name={view.effect.name} parts={parts.filter((p): p is string => !!p)} actions={tableRow(view)} slotWidth={widths} />
            );
          })}
        </ul>
      )}
      {rowProblem && <p role="alert" className="mt-3 text-sm text-danger-ink">{rowProblem}</p>}
      {move && <Hint className="mt-3">Move puts the mark on the creature selected on the map, as a bonus action, when the marked one drops to 0 HP</Hint>}
      {live && !adding && <Button variant="soft" className="mt-4" onClick={() => setAdding(true)}>Add effect</Button>}
      {live && adding && <AddEffect live={live} onClose={() => setAdding(false)} />}
    </section>
  );
}

/** Whether Dispel Magic can end it: a spell's effect in force. */
const dispellable = (view: EffectView): boolean => view.effect.source.kind === 'spell' && !view.pending;

/** The rows' ring: grey, the symbol in its spell school's colour inside it (ride mock, Active Effects `.ring.r-gry` with `.s-div`). */
const GREY_RING = spellSymbol(null).ring;
const symbol = (icon: ReturnType<typeof effectState>['icon'], colour?: string) => <span style={colour ? { color: colour } : undefined}><StateIcon name={icon} size={20} /></span>;

/** A hand-typed effect's symbol: the table's own where it knows the name (Mage Armor is not, Bless is), else a neutral one. */
function handState(name: string) {
  return effectState({ effect: { name, source: { kind: 'feature', name }, modifiers: [] } });
}
