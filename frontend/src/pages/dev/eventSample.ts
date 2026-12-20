// Added for Mistwarden on 2026-12-19.
// ============================================
// A few combat events with their rolls, for the logs' dev pages (/dev/rail-dice?s=events, /dev/log?play&events) and the logs' tests: each
// viewer's copy written out by hand after backend/src/services/combatEventView.ts (projectCombatEvent), never worked out here.
//   gm        the event whole
//   caster    Ilse's player: the DC of her own cast, a creature she cannot see masked
//   target    Odo's player: the DC, his own save, nothing of the unseen creature
//   onlooker  Brann's player: no DC, outcomes and the player characters' numbers
// Names: SRD 5.1 or invented.
// ============================================

import type { DiceRolledEvent } from '@/types';
import { rollDice } from '@/utils/dice-parser';
import type { CombatCreature, CombatEventSent, CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import { withDamageParts, type DamageRollPart } from '@/utils/rules/effects/damageParts';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';

export type SampleViewer = 'gm' | 'caster' | 'target' | 'onlooker';
export const SAMPLE_VIEWERS: readonly SampleViewer[] = ['gm', 'caster', 'target', 'onlooker'];

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const creature = (tokenId: string, name: string, more: Partial<CombatCreature> = {}): CombatCreature => ({ tokenId, mapId: 'm1', name, ...more });

/** A stored roll, by the real parser with these faces shown in turn. */
function roll(id: string, minutes: number, who: string, expression: string, faces: Array<[value: number, sides: number]>, more: Partial<DiceRolledEvent>, parts?: DamageRollPart[]): DiceRolledEvent {
  let at = 0;
  const breakdown = withDamageParts(rollDice(expression, () => { const [value, sides] = faces[at++]; return (value - 0.5) / sides; }), parts);
  return { id, userId: 'u-dm', userName: 'Arlo', characterName: who, expression, result: breakdown.total, breakdown, purpose: null, timestamp: minutesAgo(minutes), secret: false, ...more };
}
const d6 = (...values: number[]) => values.map((v): [number, number] => [v, 6]);

const ILSE = creature('ilse', 'Ilse', { characterId: 'c-ilse' });
const ODO = creature('odo', 'Odo', { characterId: 'c-odo' });
const BRANN = creature('brann', 'Brann', { characterId: 'c-brann' });
// The goblin boss keeps its name from the table (nameHidden): the server names it "Unknown creature" to everyone and sends its own name, `realName`,
// to the GM alone, in EVERY event it stands in (combatEvents.ts: realName is set whenever the public name differs). Every other viewer is sent the token and
// the placeholder, never the name.
const GOBLIN = creature('goblin', UNKNOWN_CREATURE);
const GOBLIN_GM = { ...GOBLIN, realName: 'Skarn' };
const IMP = creature('imp', 'Imp');

const ROLLS = {
  check: roll('r-check', 30, 'Odo', '1d20+3', [[14, 20]], { userId: 'u-odo', userName: 'Tomas', kind: 'check', label: 'Perception', purpose: 'Perception Check' }),
  hit: roll('r-hit', 20, 'Brann', '2d20kh1+5', [[17, 20], [9, 20]], { combatEventId: 'ev-hit', userId: 'u-brann', userName: 'Wilhelma', kind: 'attack', label: 'Attack', purpose: 'Attack' }),
  hitDamage: roll('r-hit-damage', 20, 'Brann', '1d8+3', [[5, 8]], { combatEventId: 'ev-hit', userId: 'u-brann', userName: 'Wilhelma', kind: 'damage', label: 'Attack', purpose: 'Attack damage' }, [{ expression: '1d8+3', type: 'slashing' }]),
  miss: roll('r-miss', 18, UNKNOWN_CREATURE, '1d20+4', [[1, 20]], { combatEventId: 'ev-miss', realName: 'Skarn', kind: 'attack', label: 'Attack', purpose: 'Attack' }),
  fire: roll('r-fire', 10, 'Ilse', '8d6', d6(6, 3, 4, 2, 5, 1, 3, 4), { combatEventId: 'ev-fire', userId: 'u-ilse', userName: 'Mara', kind: 'damage', label: 'Fireball', purpose: 'Fireball damage' }, [{ expression: '8d6', type: 'fire' }]),
  goblinSave: roll('r-goblin', 10, UNKNOWN_CREATURE, '1d20+2', [[9, 20]], { combatEventId: 'ev-fire', realName: 'Skarn', kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save', secret: true }),
  impSave: roll('r-imp', 10, 'Imp', '1d20+3', [[15, 20]], { combatEventId: 'ev-fire', kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save', secret: true }),
  odoSave: roll('r-odo', 9, 'Odo', '1d20+1', [[16, 20]], { combatEventId: 'ev-fire', userId: 'u-odo', userName: 'Tomas', kind: 'save', label: 'Dexterity', purpose: 'Dexterity Save' }),
  athletics: roll('r-last', 4, 'Brann', '1d20+2', [[11, 20]], { userId: 'u-brann', userName: 'Wilhelma', kind: 'check', label: 'Athletics', purpose: 'Athletics Check' }),
};

/** Brann's player hits the goblin boss (advantage), applied. */
const HIT: CombatEventSent = {
  id: 'ev-hit', kind: 'attack', stage: 'applied', groupId: null, actor: BRANN, against: { kind: 'ac' }, round: 2, turn: BRANN, secret: false, createdAt: ROLLS.hit.timestamp,
  roll: { rollId: 'r-hit', total: 22, face: 17 }, damage: { rollId: 'r-hit-damage', parts: [{ amount: 8, type: 'slashing' }], total: 8 },
  targets: [{ creature: GOBLIN_GM, ac: 15, outcome: 'hit', damage: { amount: 8, applied: true, defenses: [] } }],
};
/** The goblin boss rolls a 1 against Brann. */
const MISS: CombatEventSent = {
  id: 'ev-miss', kind: 'attack', stage: 'applied', groupId: null, actor: GOBLIN_GM, against: { kind: 'ac' }, round: 2, turn: GOBLIN_GM, secret: false, createdAt: ROLLS.miss.timestamp,
  roll: { rollId: 'r-miss', total: 5, face: 1 }, targets: [{ creature: BRANN, ac: 18, outcome: 'miss', critical: true }],
};
/** Ilse's Fireball over the goblin boss, an imp only the GM sees, and Odo (fire resistance). */
const FIRE: CombatEventSent = {
  id: 'ev-fire', kind: 'cast', stage: 'applied', groupId: null, actor: ILSE, against: { kind: 'dc', dc: 15, ability: 'dex' }, round: 2, turn: ILSE, secret: false, createdAt: ROLLS.fire.timestamp,
  spell: { id: 'fireball', name: 'Fireball', slotLevel: 3 }, damage: { rollId: 'r-fire', parts: [{ amount: 28, type: 'fire' }], total: 28 },
  targets: [
    { creature: GOBLIN_GM, roll: { rollId: 'r-goblin', total: 11, face: 9 }, outcome: 'fail', damage: { amount: 28, applied: true, defenses: [] } },
    { creature: IMP, roll: { rollId: 'r-imp', total: 18, face: 15 }, outcome: 'success', damage: { amount: 0, applied: true, half: true, defenses: ['immunity'] } },
    { creature: ODO, roll: { rollId: 'r-odo', total: 17, face: 16 }, outcome: 'success', damage: { amount: 7, applied: true, half: true, defenses: ['resistance'] } },
  ],
};
/** Ilse's Hold Person while Odo has not rolled; the server could not read the imp's save. */
const HOLD: CombatEventSent = {
  id: 'ev-hold', kind: 'cast', stage: 'rolled', groupId: null, actor: ILSE, against: { kind: 'dc', dc: 15, ability: 'wis' }, round: 2, turn: ILSE, secret: false, createdAt: minutesAgo(2),
  spell: { id: 'hold', name: 'Hold Person', slotLevel: 2 }, targets: [{ creature: ODO, pending: true }, { creature: IMP, outcome: null }],
};

// What a player is sent of the goblin: the outcome, half and "applied", no roll, no amount, no defense, no Armor Class, no name of its own.
const goblinHit: CombatTargetSent = { creature: GOBLIN, outcome: 'hit', damage: { applied: true } };
const goblinSave: CombatTargetSent = { creature: GOBLIN, outcome: 'fail', damage: { applied: true } };
// A player character's row every member reads whole.
const odoSave = FIRE.targets[2];
const brannMissed: CombatTargetSent = { creature: BRANN, outcome: 'miss', critical: true };
const unseen = (more: Partial<CombatTargetSent>): CombatTargetSent => ({ creature: { masked: true, name: UNKNOWN_CREATURE }, ...more });

// A player's copy of the goblin's own attack: the same token, the placeholder alone (the GM's copy of the actor and of the turn carries `realName`).
const forPlayers = { hit: { ...HIT, targets: [goblinHit] }, miss: { ...MISS, actor: GOBLIN, turn: GOBLIN, targets: [brannMissed] } };
const noDc = (event: CombatEventSent, targets: CombatTargetSent[]): CombatEventSent => ({ ...event, against: event.against?.kind === 'dc' ? { kind: 'dc', ability: event.against.ability } : event.against, targets });

const EVENTS: Record<SampleViewer, CombatEventSent[]> = {
  gm: [HIT, MISS, FIRE, HOLD],
  caster: [forPlayers.hit, forPlayers.miss, { ...FIRE, targets: [goblinSave, unseen({ outcome: 'success' }), odoSave] }, { ...HOLD, targets: [HOLD.targets[0], unseen({ outcome: null })] }],
  target: [forPlayers.hit, forPlayers.miss, { ...FIRE, targets: [goblinSave, odoSave] }, { ...HOLD, targets: [HOLD.targets[0]] }],
  onlooker: [forPlayers.hit, forPlayers.miss, noDc(FIRE, [goblinSave, odoSave]), noDc(HOLD, [HOLD.targets[0]])],
};

/** A viewer's events by id, as the store keeps them. */
export const sampleEvents = (viewer: SampleViewer): Record<string, CombatEventSent> => Object.fromEntries(EVENTS[viewer].map((e) => [e.id, e]));
/** A viewer's rolls, oldest first: an NPC's save roll is the GM's alone (combatRollsKeptFrom). Two of them, the first and the last, are no event's. */
export const sampleRolls = (viewer: SampleViewer): DiceRolledEvent[] => (viewer === 'gm'
  ? Object.values(ROLLS)
  // `realName` is in the GM's copy of a roll alone (DiceResult).
  : Object.values(ROLLS).filter((r) => r.id !== 'r-goblin' && r.id !== 'r-imp').map(({ realName: _hidden, ...roll }) => roll));
