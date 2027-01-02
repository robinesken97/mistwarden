// Added for Mistwarden on 2026-12-19.
// ============================================
// Steps 3 to 5 of /dev/target-pick: the table's own cards (components/campaign/combat/CombatCards.tsx) fed with the fixture's event, in the
// states the pictures and the checker need (?card=):
//   step 3  table (dice at the table), choice (a save with a choice of ability), heightened, trap (nobody casts), nodc (a DC that is not sent)
//   step 5  player (Effects on auto: a player's event still waits), notset, attack, miss, effect (no condition: Levitate), open (the DM's call), crowd (12 targets),
//           types2, types3 (two and three damage types on a target, one of them resisted)
//           spare (Sculpt Spells, whom the DM may correct; step 4 too), darts (Magic Missile, one stopped by Shield)
//           waiting (a hit whose damage nobody has rolled), followups (what a hit brings besides)
// ============================================

import { ResultCard, SavePromptCard, SavesCard, WaitingHitCard } from '@/components/campaign/combat/CombatCards';
import type { CombatEvent, CombatEventSent, CombatSavePrompt, CombatTarget } from '@/utils/rules/effects/combatEvent';
import { creature, FACTS, sentTo, SPELLS, tokenById, type SpellKey } from './data';

const none = () => undefined;
const asSent = (event: CombatEvent) => event as unknown as CombatEventSent;

/** The event as the GM has it, in the state asked for. */
function stateOf(event: CombatEvent, card: string | null): CombatEvent {
  const { spell: _spell, onSuccess: _onSuccess, damage: _damage, ...plain } = event;
  const only = (id: string, t: Omit<CombatTarget, 'creature'>): CombatTarget => ({ creature: event.targets.find((x) => x.creature.tokenId === id)?.creature ?? event.targets[0].creature, ...t });
  const attack: CombatEvent = { ...plain, kind: 'attack', against: { kind: 'ac' }, roll: { rollId: null, total: 19, face: 14 }, targets: [] };
  switch (card) {
    case 'notset': return { ...event, stage: 'applied', targets: event.targets.map((t, i) => ({ ...t, ...(t.consequences && { consequences: t.consequences.map((c) => ({ ...c, status: i === 0 ? 'proposed' as const : 'applied' as const })) }) })) };
    case 'applied': case 'undone': case 'kept': return { ...event, stage: 'applied', undoable: true, targets: event.targets.map((t, i) => ({
      ...t, ...(t.damage && { damage: { ...t.damage, applied: true } }), ...(t.consequences && { consequences: t.consequences.map((c) => ({ ...c, status: 'applied' as const })) }),
      ...((card !== 'applied' || i === 0) && { takenBack: true as const }), ...(card === 'kept' && i === 0 && { leftAsIs: [{ what: `${t.creature.name}: hit points`, now: '15', back: '23' }] }),
    })) };
    case 'attack': return { ...attack, damage: { rollId: null, total: 9, parts: [{ amount: 9, type: 'slashing' }] }, targets: [only('goblin', { ac: 15, outcome: 'hit', damage: { amount: 9, applied: false, defenses: [] } })] };
    case 'miss': return { ...attack, roll: { rollId: null, total: 8, face: 3 }, targets: [only('goblin', { ac: 15, outcome: 'miss' })] };
    case 'effect': return { ...event, spell: { id: null, name: 'Levitate', slotLevel: 2 }, against: { kind: 'dc', dc: 15, ability: 'con' }, onSuccess: undefined, damage: undefined, targets: [only('fanatic', { roll: { rollId: null, total: 9, face: 7 }, outcome: 'fail', consequences: [{ kind: 'effect', name: 'Levitate', status: 'proposed' }] })] };
    case 'types2': case 'types3': {
      const parts = ([[12, 'slashing'], [10, 'fire'], [7, 'radiant']] as const).slice(0, card === 'types2' ? 2 : 3).map(([amount, type]) => ({ amount, type }));
      const taken = (halved: boolean) => parts.map((p, i) => ({ ...p, amount: halved && i === 0 ? 6 : p.amount }));
      const sum = (list: ReadonlyArray<{ amount: number }>) => list.reduce((n, p) => n + p.amount, 0);
      const hit = (id: string, halved: boolean) => only(id, { roll: { rollId: null, total: 9, face: 7 }, outcome: 'fail', damage: { amount: sum(taken(halved)), applied: false, defenses: halved ? ['resistance'] : [], parts: taken(halved) as never } });
      return { ...event, damage: { rollId: null, total: sum(parts), parts }, targets: [hit('goblin', false), hit('fanatic', true)] };
    }
    case 'spare': return { ...event, spares: 4, targets: event.targets.map((t, i) => (i === 0 ? { creature: t.creature, outcome: 'success', passedBy: 'Sculpt Spells' } : t)) };
    case 'darts': return { ...event, kind: 'cast', spell: { id: null, name: 'Magic Missile', slotLevel: 1 }, against: null, onSuccess: undefined, damage: { rollId: null, total: 4, parts: [{ amount: 4, type: 'force' }] }, targets: [only('goblin', { outcome: 'hit', darts: 2, damage: { amount: 8, applied: false, defenses: [] } }), only('fanatic', { outcome: 'miss', darts: 1 })] };
    case 'open': return { ...event, targets: event.targets.map((t, i) => (i === 1 ? { creature: t.creature, outcome: null } : t)) };
    case 'crowd': return { ...event, targets: Array.from({ length: 12 }, (_, i) => { const t = event.targets[i % event.targets.length]; return { ...t, creature: { ...t.creature, tokenId: `${t.creature.tokenId}-${i}` } }; }) };
    case 'waiting': return { ...attack, actor: creature('bandit'), awaitsDamage: true, weapon: { name: 'Bite' }, targets: [only('goblin', { ac: 15, outcome: 'hit' })] };
    case 'followups': return { ...attack, actor: creature('bandit'), weapon: { name: 'Bite' }, damage: { rollId: null, total: 9, parts: [{ amount: 9, type: 'piercing' }] }, targets: [only('goblin', {
      ac: 15, outcome: 'hit', damage: { amount: 9, applied: false, defenses: [] }, consequences: [{ kind: 'condition', condition: 'poisoned', status: 'proposed', followUp: 0 }],
      followUps: [
        // The words the server sends (backend utils/hitFollowUps.ts).
        { name: 'Venom', from: 'action', result: 'takes', does: 'Constitution saving throw, DC 11: Poisoned', save: { ability: 'con', dc: 11, roll: { rollId: null, total: 7, face: 5 } } },
        { name: 'Swallow', from: 'action', result: 'byHand', does: 'Dexterity saving throw', notes: ['Its DC is not known: roll it by hand'] },
      ],
    })] };
    default: return event;
  }
}

export default function StateCard({ step, spell, event, card, folded = false }: { step: number; spell: SpellKey; event: CombatEvent; card: string | null; folded?: boolean }) {
  if (step === 3) {
    const s = SPELLS[spell];
    const prompt: CombatSavePrompt = {
      eventId: event.id, tokenId: 'tamsin', mapId: 'm1', name: 'Tamsin', ability: s.ability, dc: s.dc, by: s.caster, spell: s.name,
      ...(card === 'choice' && { ability: 'str' as const, abilities: ['str', 'dex'] as const, by: 'Marsh Ogre', spell: null, dc: 13 }),
      ...(card === 'heightened' && { disadvantage: 'Heightened Spell' }),
      ...(card === 'nodc' && { dc: null }),
      ...(card === 'trap' && { by: null, spell: null }),
    } as CombatSavePrompt;
    const facts = FACTS.tamsin;
    return (
      <SavePromptCard prompt={prompt} event={card === 'choice' ? undefined : sentTo(event, 'tamsin')} token={tokenById('tamsin')} atTable={card === 'table'} onAnswer={none}
        bonusOf={(a) => (a === 'dex' ? facts.dexBonus : a === 'wis' ? facts.wisBonus : -1)} />
    );
  }
  const shown = asSent(stateOf(event, card));
  if (step === 4) return <SavesCard event={shown} onSpare={none} folded={folded} onRoll={none} onResolve={none} onLater={none} />;
  if (card === 'waiting') return <WaitingHitCard event={shown} onResolve={none} onLater={none} />;
  return <ResultCard event={shown} effectsMode={card === 'player' ? 'auto' : 'suggest'} onApply={none} onDone={none} onUndo={none} onSpare={none} onLater={none} />;
}
