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
 * spell's effect has Dispel: Dispel Magic cast by this sheet's character, for
 * the GM too (never a creature selected on the map). Only where Dispel Magic
 * is on that character's list; greyed out, with why in a tooltip, where it
 * cannot be cast now: not prepared where the character prepares spells
 * (always prepared counts; a caster who knows its spells needs none), or,
 * where the app spends slots (slotsOnCast auto), no slot of 3rd level or
 * higher and no pact slot of that level left and none just cast from the
 * list. An effect the character cast itself has no Dispel, only End. With more than one slot
 * level to cast it with, the Cast at choice of the spell list asks which;
 * the server spends the slot and rolls the check a higher spell needs
 * (services/effectDispel.ts). A Dispel Magic just cast from the spell list
 * (its slot spent there) is that cast: Dispel uses its level and spends
 * nothing more (utils/spellTurn.ts dispelCastLeft).
 *
 * Each button waits for its answer (usePending), so a double click sends once.
 */

import { Fragment, useState } from 'react';
import { WandSparkles } from 'lucide-react';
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
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { usePending } from '@/hooks/usePending';
import { castLevels, levelName } from '@/utils/sheetMechanics';
import { DISPEL_MAGIC_LEVEL } from '@/utils/rules/effects/dispel';
import { DISPEL_MAGIC, dispelCastLeft, forgetDispelCast } from '@/utils/spellTurn';
import { isPrepared } from '@/utils/rules/fifthEdition';
import type { FifthEditionSpellcasting as Spellcasting } from '@/types/game-systems/fifthEdition';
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

export function ActiveEffects({ effects, live, applied = [], characterId, schoolOf, spellcasting, prepares = true }: { effects: FifthEditionActiveEffect[]; live?: SheetLive; applied?: EffectView[]; characterId?: string | null; /** A spell's school by name, for its symbol's colour. */ schoolOf?: (spell: string) => string | undefined; /** The sheet's spells and slots, for whether and at what level Dispel Magic is cast. */ spellcasting?: Spellcasting; /** The character prepares spells (fifthEditionPreparedMax): Dispel Magic must be prepared; a caster who knows its spells needs it only on the list. */ prepares?: boolean }) {
  const [adding, setAdding] = useState(false);
  const inFlight = usePending();
  // The effect Dispel Magic is being cast on, while its slot level is chosen.
  const [dispelling, setDispelling] = useState<{ view: EffectView; level: string } | null>(null);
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
  // The caster: this sheet's character, for the GM as well, never a creature selected on the map.
  const caster = characterId ?? undefined;
  // The levels Dispel Magic may be cast with: where the app spends the slot, those with one left.
  const dispelLevels = castLevels({ spellcasting }, DISPEL_MAGIC_LEVEL).filter(({ left }) => (live?.slotsOnCast ?? 'auto') !== 'auto' || left > 0);
  // Dispel Magic on the character's list, and why it cannot be cast now (as the spell list names and prepares it: SpellcastingBlock).
  const dispelSpell = spellcasting?.spells?.find((spell) => spell.name?.trim().toLowerCase() === DISPEL_MAGIC.toLowerCase());
  const dispelWhyNot = dispelSpell && prepares && !isPrepared(dispelSpell) ? 'Not prepared.'
    : (!!caster && dispelCastLeft(caster) !== null) || dispelLevels.length > 0 ? undefined : 'No 3rd-level slot left.';
  // A spell's effect in force that someone else cast: one's own gets End only.
  const dispellable = (view: EffectView): boolean => !!dispelSpell && view.effect.source.kind === 'spell' && !view.pending && (!caster || view.sourceCharacterId !== caster);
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
    void inFlight.run(`move:${view.id}`, () => socket.emitEffectMark(view.id, to).then((answer) => setRowProblem(answer.ok ? null : `The mark was not moved: ${answer.error}`)));
  };
  // End, Decline and Accept: refusals reach the table's messages (TableRefusals), as before.
  const endIt = (view: EffectView) => void inFlight.run(`end:${view.id}`, () => socket?.emitEffectEnd(view.id));
  const acceptIt = (view: EffectView) => void inFlight.run(`accept:${view.id}`, () => socket?.emitEffectAccept(view.id));
  const sendDispel = (view: EffectView, slotLevel: number, slotSpent: boolean) => {
    if (!socket) return;
    setRowProblem(null);
    void inFlight.run(`dispel:${view.id}`, async () => {
      const answer = await socket.emitEffectDispel({ id: view.id, slotLevel, ...(caster && { casterCharacterId: caster }), ...(slotSpent && { slotSpent: true }) });
      if (answer.ok) {
        setDispelling(null);
        if (slotSpent && caster) forgetDispelCast(caster);
      }
      setRowProblem(
        !answer.ok ? `${view.effect.name} was not dispelled: ${answer.error}`
          : answer.ended ? null
            : `${view.effect.name} holds: ${answer.check?.total ?? '?'} against DC ${answer.check?.dc ?? '?'}`,
      );
    });
  };
  const dispelIt = (view: EffectView) => {
    const cast = caster ? dispelCastLeft(caster) : null;
    if (cast !== null) return sendDispel(view, cast, true);
    // Only its own 3rd level to cast it with (or none, which the server answers): no question to ask. A single higher slot is asked, never spent unseen.
    if (dispelLevels.length === 0 || (dispelLevels.length === 1 && dispelLevels[0].level === DISPEL_MAGIC_LEVEL)) return sendDispel(view, DISPEL_MAGIC_LEVEL, false);
    setDispelling({ view, level: String(dispelLevels[0].level) });
  };
  const handRow = (effect: FifthEditionActiveEffect) => [
    ...(accept ? [null] : []),
    ...(move ? [null] : []),
    ...(dispel ? [null] : []),
    ...(end ? [live ? { label: 'End', onClick: () => live.endEffect(effect.id) } : null] : []),
  ];
  const tableRow = (view: EffectView): Array<EffectRowAction | null> => [
    ...(accept ? [view.canAccept ? { label: 'Accept', disabled: inFlight.pending(`accept:${view.id}`), onClick: () => acceptIt(view) } : null] : []),
    ...(move ? [marks(view) && view.canEnd && !view.pending
      ? { label: 'Move', disabled: !target || inFlight.pending(`move:${view.id}`), ariaLabel: target ? `Move ${view.effect.name} to ${target.name}` : `Move ${view.effect.name}: select the new target on the map`, onClick: () => moveMark(view) }
      : null] : []),
    ...(dispel ? [dispellable(view)
      ? { label: 'Dispel', disabled: inFlight.pending(`dispel:${view.id}`), reason: dispelWhyNot, ariaLabel: `Dispel ${view.effect.name}`, onClick: () => dispelIt(view) }
      : null] : []),
    ...(end ? [view.canEnd ? { label: view.pending ? 'Decline' : 'End', disabled: inFlight.pending(`end:${view.id}`), onClick: () => endIt(view) } : null] : []),
  ];
  return (
    <section data-active-effects>
      <h3 className={SHEET_TITLE}><span className="flex min-h-11 items-center">Active Effects</span></h3>
      {/* A note on the whole list: under its heading, never after the last row, where it reads as that row's third line. Trimmed to
          its capitals and baseline: 12 px of ink under the heading's line, and the first row's own 12 px of air under it. */}
      {move && <Hint className={`my-0 mt-3 ${CAP}`}>Move puts the mark on the creature selected on the map, as a bonus action, when the marked one drops to 0 HP.</Hint>}
      {effects.length === 0 && applied.length === 0 ? <p className="mt-2.5 text-ink-muted">None</p> : (
        // Ending the section, the last row's air under its ring is given back, so what follows (a card's padding) measures from the ring.
        <ul aria-label="Active effects" className="last:mb-[calc(-1*var(--row-air))]">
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
              <Fragment key={view.id}>
                <EffectRow icon={symbol(effectState(view).icon, spellType(schoolOf?.(source))?.color)} ring={GREY_RING}
                  name={view.effect.name} parts={parts.filter((p): p is string => !!p)} actions={tableRow(view)} slotWidth={widths} />
                {dispelling?.view.id === view.id && (
                  // The spell list's Cast at choice (SpellcastingBlock CastPicker), for the slot Dispel Magic is cast with; under its row, in the text column.
                  <li>
                    <Block data-dispel-picker className="mt-1 mb-2.5 ml-13 pointer-coarse:ml-11.5 text-sm">
                      <BlockHeader as="div" icon={WandSparkles}>Dispel Magic on {dispelling.view.effect.name}</BlockHeader>
                      <ChoiceSegments label="Spell slot for Dispel Magic" hideLabel value={dispelling.level} onChange={(level) => setDispelling({ ...dispelling, level })}
                        options={dispelLevels.map(({ level }) => [String(level), levelName(level).replace(' level', '')] as const)} />
                      <Hint>{`Pick the spell slot. Left: ${dispelLevels.map(({ level, left }) => `${left === 0 ? 'none' : left} at ${levelName(level).replace(' level', '')}`).join(', ')}.`}</Hint>
                      <div className="grid grid-cols-2 gap-2">
                        <Button variant="soft-accent" loading={inFlight.pending(`dispel:${dispelling.view.id}`)} onClick={() => sendDispel(dispelling.view, Number(dispelling.level), false)}>Dispel</Button>
                        <Button variant="soft" onClick={() => setDispelling(null)}>Cancel</Button>
                      </div>
                    </Block>
                  </li>
                )}
              </Fragment>
            );
          })}
        </ul>
      )}
      {rowProblem && <p role="alert" className="mt-3 text-sm text-danger-ink">{rowProblem}</p>}
      {live && !adding && <Button variant="soft" className="mt-4" onClick={() => setAdding(true)}>Add effect</Button>}
      {live && adding && <AddEffect live={live} onClose={() => setAdding(false)} />}
    </section>
  );
}

/** The rows' ring: grey, the symbol in its spell school's colour inside it (ride mock, Active Effects `.ring.r-gry` with `.s-div`). */
const GREY_RING = spellSymbol(null).ring;
const symbol = (icon: ReturnType<typeof effectState>['icon'], colour?: string) => <span style={colour ? { color: colour } : undefined}><StateIcon name={icon} size={20} /></span>;

/** A hand-typed effect's symbol: the table's own where it knows the name (Mage Armor is not, Bless is), else a neutral one. */
function handState(name: string) {
  return effectState({ effect: { name, source: { kind: 'feature', name }, modifiers: [] } });
}
