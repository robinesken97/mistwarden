// Added for Mistwarden on 2026-12-19.
// ============================================
// The one fight every form of /dev/log-neu draws, for two viewers: the DM, and Tamsin's player, who looks on. Each viewer's copy is written
// out by hand after backend/src/services/combatEventView.ts (projectCombatEvent), never worked out here (as ../eventSample.ts does it):
// no Armor Class, no DC, no roll and no amount of a creature that is not a player character, no secret roll, no creature off their sight (the imp).
// Five things here the server does not send today, each named where it stands: whether a weapon is ranged (FightEvent), a heal with its target (the
// 'heal' event), the round and turn of a roll that is no event's (PLACES), which
// source a damage die came from (SOURCES), and the token's looks (LOOKS; on the map they are in the game store).
// Names: SRD 5.1 or invented.
// ============================================

import type { DiceRolledEvent } from '@/types';
import { rollDice } from '@/utils/dice-parser';
import type { CombatCreature, CombatEventSent, CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import { withDamageParts, type DamageRollPart } from '@/utils/rules/effects/damageParts';
import type { DamageType } from '@/utils/rules/effects/model';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';
import type { TokenIcon } from '@/utils/tokenIcons';

export type Viewer = 'gm' | 'player';

/** The weapon's name is sent (PR #469). NOT sent: whether it is ranged (a bow draws a bow, not a sword, round 3). */
export type FightEvent = CombatEventSent & { weapon?: { name: string; ranged?: boolean } };

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const creature = (tokenId: string, name: string, more: Partial<CombatCreature> = {}): CombatCreature => ({ tokenId, mapId: 'm1', name, ...more });

/** A stored roll, by the real parser with these faces shown in turn. */
function roll(id: string, minutes: number, who: string, expression: string, faces: Array<[value: number, sides: number]>, more: Partial<DiceRolledEvent>, parts?: DamageRollPart[]): DiceRolledEvent {
  let at = 0;
  const breakdown = withDamageParts(rollDice(expression, () => { const [value, sides] = faces[at++]; return (value - 0.5) / sides; }), parts);
  return { id, userId: 'u-dm', userName: 'Arlo', characterName: who, expression, result: breakdown.total, breakdown, purpose: null, timestamp: minutesAgo(minutes), secret: false, ...more };
}
const d20 = (...values: number[]) => values.map((v): [number, number] => [v, 20]);
const d6 = (...values: number[]) => values.map((v): [number, number] => [v, 6]);

const ILSE = creature('ilse', 'Ilse', { characterId: 'c-ilse' });
const ODO = creature('odo', 'Odo', { characterId: 'c-odo' });
const BRANN = creature('brann', 'Brann', { characterId: 'c-brann' });
const TAMSIN = creature('tamsin', 'Tamsin', { characterId: 'c-tamsin' });
// Its name is kept from the table: the placeholder to everyone, `realName` to the DM alone (eventSample.ts).
const SKARN = creature('skarn', UNKNOWN_CREATURE);
const SKARN_GM = { ...SKARN, realName: 'Skarn' };
const SCOUT = creature('scout', 'Scout');
const FANATIC = creature('fanatic', 'Cult Fanatic');
const BANDIT = creature('bandit', 'Bandit');
const IMP = creature('imp', 'Imp');

const of = (event: string, kind: string, label: string, more: Partial<DiceRolledEvent> = {}): Partial<DiceRolledEvent> => ({ combatEventId: event, kind, label, purpose: label, ...more });
const npc = { secret: true };

const BASE_ROLLS = {
  perception: roll('r-perception', 31, 'Odo', '1d20+3', d20(14), { userId: 'u-odo', userName: 'Tomas', kind: 'check', label: 'Perception', purpose: 'Perception Check' }),
  bow: roll('r-bow', 30, 'Brann', '1d20+6', d20(14), { userId: 'u-brann', userName: 'Wilhelma', kind: 'attack', label: 'Longbow', purpose: 'Longbow Attack' }),
  bowDamage: roll('r-bow-damage', 30, 'Brann', '1d8+4', [[4, 8]], { userId: 'u-brann', userName: 'Wilhelma', kind: 'damage', label: 'Longbow (piercing)', purpose: 'Longbow Damage (piercing)' }, [{ expression: '1d8+4', type: 'piercing' }]),
  holdScout: roll('r-hold-scout', 6, 'Scout', '1d20+0', d20(8), of('ev-hold', 'save', 'Wisdom', npc)),
  holdFanatic: roll('r-hold-fanatic', 6, 'Cult Fanatic', '1d20+1', d20(16), of('ev-hold', 'save', 'Wisdom', npc)),
  // Round 11b: Acid Splash on two creatures, one fails its save and takes damage, one saves and takes none.
  acid: roll('r-acid', 5.5, 'Ilse', '1d6', d6(5), of('ev-acid', 'damage', 'Acid Splash', { userId: 'u-ilse', userName: 'Pia' }), [{ expression: '1d6', type: 'acid' }]),
  acidBandit: roll('r-acid-bandit', 5.5, 'Bandit', '1d20+1', d20(7), of('ev-acid', 'save', 'Dexterity', npc)),
  acidFanatic: roll('r-acid-fanatic', 5.5, 'Cult Fanatic', '1d20+2', d20(17), of('ev-acid', 'save', 'Dexterity', npc)),
  hit: roll('r-hit', 5, 'Brann', '2d20kh1+5', d20(17, 9), of('ev-hit', 'attack', 'Attack', { userId: 'u-brann', userName: 'Wilhelma' })),
  hitDamage: roll('r-hit-damage', 5, 'Brann', '1d8+3+2d6', [[5, 8], ...d6(4, 5)], of('ev-hit', 'damage', 'Attack', { userId: 'u-brann', userName: 'Wilhelma' }), [{ expression: '1d8+3', type: 'slashing' }, { expression: '2d6', type: 'radiant' }]),
  miss: roll('r-miss', 5, 'Brann', '1d20+5', d20(6), of('ev-miss', 'attack', 'Attack', { userId: 'u-brann', userName: 'Wilhelma' })),
  // Round 12: Odo's Flame Tongue on the Bandit, who resists fire: 8 slashing and 7 fire rolled, 8 + 3 = 11 taken.
  edge: roll('r-edge', 4.6, 'Odo', '1d20+5', d20(13), of('ev-edge', 'attack', 'Attack', { userId: 'u-odo', userName: 'Tomas' })),
  edgeDamage: roll('r-edge-damage', 4.6, 'Odo', '1d8+3+2d6', [[5, 8], ...d6(3, 4)], of('ev-edge', 'damage', 'Attack', { userId: 'u-odo', userName: 'Tomas' }), [{ expression: '1d8+3', type: 'slashing' }, { expression: '2d6', type: 'fire' }]),
  // Round 13c: Odo's Dagger on the Bandit, one-digit "4 piercing" right under the two-figure Flame Tongue: the hairline must not move.
  dagger: roll('r-dagger', 4.3, 'Odo', '1d20+5', d20(14), of('ev-dagger', 'attack', 'Attack', { userId: 'u-odo', userName: 'Tomas' })),
  daggerDamage: roll('r-dagger-damage', 4.3, 'Odo', '1d4+2', [[2, 4]], of('ev-dagger', 'damage', 'Attack', { userId: 'u-odo', userName: 'Tomas' }), [{ expression: '1d4+2', type: 'piercing' }]),
  crit: roll('r-crit', 4, UNKNOWN_CREATURE, '1d20+4', d20(20), of('ev-crit', 'attack', 'Attack', { realName: 'Skarn' })),
  critDamage: roll('r-crit-damage', 4, UNKNOWN_CREATURE, '2d6+2', d6(5, 3), of('ev-crit', 'damage', 'Attack', { realName: 'Skarn' }), [{ expression: '2d6+2', type: 'slashing' }]),
  stealth: roll('r-stealth', 4, UNKNOWN_CREATURE, '1d20+6', d20(13), { realName: 'Skarn', secret: true, kind: 'check', label: 'Stealth', purpose: 'Stealth Check' }),
  cure: roll('r-cure', 2, 'Tamsin', '1d8+4', [[5, 8]], of('ev-cure', 'heal', 'Cure Wounds (1st level, WIS +4)', { userId: 'u-tamsin', userName: 'Mara', purpose: 'Cure Wounds Healing (1st level, WIS +4)' })),
  fire: roll('r-fire', 0.1, 'Ilse', '8d6', d6(6, 3, 4, 2, 5, 1, 3, 4), of('ev-fire', 'damage', 'Fireball', { userId: 'u-ilse', userName: 'Pia' }), [{ expression: '8d6', type: 'fire' }]),
  fireBandit: roll('r-fire-bandit', 0.1, 'Bandit', '1d20+1', d20(9), of('ev-fire', 'save', 'Dexterity', npc)),
  fireFanatic: roll('r-fire-fanatic', 0.1, 'Cult Fanatic', '1d20+2', d20(14), of('ev-fire', 'save', 'Dexterity', npc)),
  fireImp: roll('r-fire-imp', 0.1, 'Imp', '1d20+3', d20(5), of('ev-fire', 'save', 'Dexterity', npc)),
  fireBrann: roll('r-fire-brann', 0.1, 'Brann', '1d20+1', d20(16), of('ev-fire', 'save', 'Dexterity', { userId: 'u-brann', userName: 'Wilhelma' })),
  // Only once the Fireball is applied (fight() leaves them out before): Odo's player has rolled, the DM has rolled for the Unknown creature.
  fireOdo: roll('r-fire-odo', 0.1, 'Odo', '1d20+4', d20(4), of('ev-fire', 'save', 'Dexterity', { userId: 'u-odo', userName: 'Tomas' })),
  fireSkarn: roll('r-fire-skarn', 0.1, UNKNOWN_CREATURE, '1d20+4', d20(13), of('ev-fire', 'save', 'Dexterity', { ...npc, realName: 'Skarn' })),
};
// Round 8 samples (?cut=types): a Flame Tongue longsword with a sneak attack, Hunter's Mark and a smite (four types), Meteor Swarm on five creatures (two types).
const faces = (sides: number, ...values: number[]) => values.map((v): [number, number] => [v, sides]);
const FIRE_FACES = [6, 3, 4, 2, 5, 1, 3, 4, 6, 2, 5, 3, 4, 1, 6, 2, 3, 5, 4, 3];
const BLUDGEON_FACES = [4, 2, 5, 6, 1, 3, 4, 2, 5, 3, 6, 2, 4, 1, 5, 3, 4, 6, 2, 3];
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const EXTRA_ROLLS = {
  flame: roll('r-flame', 5, 'Brann', '1d20+7', d20(15), of('ev-flame', 'attack', 'Attack', { userId: 'u-brann', userName: 'Wilhelma' })),
  flameDamage: roll('r-flame-damage', 5, 'Brann', '1d8+3+3d6+2d6+2d6+1d6', [[6, 8], ...d6(4, 5, 2), ...d6(3, 6), ...d6(5, 4), ...d6(3)], of('ev-flame', 'damage', 'Attack', { userId: 'u-brann', userName: 'Wilhelma' }),
    [{ expression: '1d8+3+3d6', type: 'slashing' }, { expression: '2d6', type: 'fire' }, { expression: '2d6', type: 'radiant' }, { expression: '1d6', type: 'force' }]),
  meteor: roll('r-meteor', 0.2, 'Ilse', '20d6+20d6', [...faces(6, ...FIRE_FACES), ...faces(6, ...BLUDGEON_FACES)], of('ev-meteor', 'damage', 'Meteor Swarm', { userId: 'u-ilse', userName: 'Pia' }), [{ expression: '20d6', type: 'fire' }, { expression: '20d6', type: 'bludgeoning' }]),
  // Round 13 (?cut=word): Brann's Maul on the Bandit, 2d6+3 bludgeoning: a word wider than its group, to see where the column gives way.
  maul: roll('r-maul', 5, 'Brann', '1d20+5', d20(15), of('ev-maul', 'attack', 'Attack', { userId: 'u-brann', userName: 'Wilhelma' })),
  maulDamage: roll('r-maul-damage', 5, 'Brann', '2d6+3', d6(4, 5), of('ev-maul', 'damage', 'Attack', { userId: 'u-brann', userName: 'Wilhelma' }), [{ expression: '2d6+3', type: 'bludgeoning' }]),
  meteorBandit: roll('r-meteor-bandit', 0.2, 'Bandit', '1d20+1', d20(7), of('ev-meteor', 'save', 'Dexterity', npc)),
  meteorScout: roll('r-meteor-scout', 0.2, 'Scout', '1d20+2', d20(3), of('ev-meteor', 'save', 'Dexterity', npc)),
  meteorFanatic: roll('r-meteor-fanatic', 0.2, 'Cult Fanatic', '1d20+2', d20(15), of('ev-meteor', 'save', 'Dexterity', npc)),
  meteorImp: roll('r-meteor-imp', 0.2, 'Imp', '1d20+3', d20(4), of('ev-meteor', 'save', 'Dexterity', npc)),
  meteorBrann: roll('r-meteor-brann', 0.2, 'Brann', '1d20+1', d20(6), of('ev-meteor', 'save', 'Dexterity', { userId: 'u-brann', userName: 'Wilhelma' })),
};
const ROLLS = { ...BASE_ROLLS, ...EXTRA_ROLLS };
type RollKey = keyof typeof ROLLS;
const d = (key: RollKey) => ({ rollId: ROLLS[key].id as string, total: ROLLS[key].result, face: ROLLS[key].breakdown.rolls[0].kept?.[0] ?? ROLLS[key].breakdown.rolls[0].results?.[0] ?? null });
const at = (key: RollKey) => ({ groupId: null, secret: false, createdAt: ROLLS[key].timestamp });

const HOLD: CombatEventSent = {
  ...at('holdScout'), id: 'ev-hold', kind: 'cast', stage: 'applied', actor: ILSE, against: { kind: 'dc', dc: 15, ability: 'wis' }, round: 2, turn: ILSE, spell: { id: 'hold', name: 'Hold Person', slotLevel: 2 },
  targets: [
    { creature: SCOUT, roll: d('holdScout'), outcome: 'fail', consequences: [{ kind: 'condition', condition: 'paralyzed', status: 'applied' }] },
    { creature: FANATIC, roll: d('holdFanatic'), outcome: 'success' },
  ],
};
/** Brann hits the goblin boss: advantage, and 2d6 of a second damage type on top. */
const HIT: FightEvent = {
  ...at('hit'), id: 'ev-hit', kind: 'attack', weapon: { name: 'Longsword' }, stage: 'applied', actor: BRANN, against: { kind: 'ac' }, round: 2, turn: BRANN, roll: d('hit'),
  damage: { rollId: 'r-hit-damage', parts: [{ amount: 8, type: 'slashing' }, { amount: 9, type: 'radiant' }], total: 17 },
  targets: [{ creature: SKARN_GM, ac: 15, outcome: 'hit', damage: { amount: 17, applied: true, defenses: [] } }],
};
/** Round 12: two types on one target that resists one of them: its sign stands alone at the height of that type's symbol. */
const EDGE: FightEvent = {
  ...at('edge'), id: 'ev-edge', kind: 'attack', weapon: { name: 'Flame Tongue' }, stage: 'applied', actor: ODO, against: { kind: 'ac' }, round: 2, turn: ODO, roll: d('edge'),
  damage: { rollId: 'r-edge-damage', parts: [{ amount: 8, type: 'slashing' }, { amount: 7, type: 'fire' }], total: 15 },
  targets: [{ creature: BANDIT, ac: 12, outcome: 'hit', damage: { amount: 11, applied: true, defenses: ['resistance'] } }],
};
const MISS: FightEvent = { ...at('miss'), id: 'ev-miss', kind: 'attack', weapon: { name: 'Longsword' }, stage: 'applied', actor: BRANN, against: { kind: 'ac' }, round: 2, turn: BRANN, roll: d('miss'), targets: [{ creature: SKARN_GM, ac: 15, outcome: 'miss' }] };
/** Round 11b: Ilse's Acid Splash (a cantrip) on two creatures: the Bandit fails and takes 5, the Cult Fanatic saves and takes none. */
const ACID: CombatEventSent = {
  ...at('acid'), id: 'ev-acid', kind: 'cast', stage: 'applied', actor: ILSE, against: { kind: 'dc', dc: 14, ability: 'dex' }, round: 2, turn: ILSE, spell: { id: 'acid-splash', name: 'Acid Splash', slotLevel: null }, onSuccess: { damage: 'none', from: 'spell' },
  damage: { rollId: 'r-acid', parts: [{ amount: 5, type: 'acid' }], total: 5 },
  targets: [
    { creature: BANDIT, roll: d('acidBandit'), outcome: 'fail', damage: { amount: 5, applied: true, defenses: [] } },
    { creature: FANATIC, roll: d('acidFanatic'), outcome: 'success' },
  ],
};
/** The goblin boss's natural 20 drops Odo to 0 hit points. */
const CRIT: FightEvent = {
  ...at('crit'), id: 'ev-crit', kind: 'attack', weapon: { name: 'Scimitar' }, stage: 'applied', actor: SKARN_GM, against: { kind: 'ac' }, round: 2, turn: SKARN_GM, roll: d('crit'),
  damage: { rollId: 'r-crit-damage', parts: [{ amount: 10, type: 'slashing' }], total: 10 },
  targets: [{ creature: ODO, ac: 14, outcome: 'hit', critical: true, damage: { amount: 10, applied: true, defenses: [] }, consequences: [{ kind: 'down', status: 'applied' }] }],
};
/** NOT sent by the server today (no request makes a heal event): a heal with its target. Today's log shows its roll alone. */
const CURE: CombatEventSent = {
  ...at('cure'), id: 'ev-cure', kind: 'heal', stage: 'applied', actor: TAMSIN, against: null, round: 3, turn: TAMSIN, spell: { id: 'cure', name: 'Cure Wounds', slotLevel: 1 },
  targets: [{ creature: ODO, heal: { amount: 9, applied: true } }],
};
/** The newest entry, still open: Odo has not rolled, so nothing is applied yet (stage 'rolled') and the server holds the amounts back from players. */
const FIRE: CombatEventSent = {
  ...at('fire'), id: 'ev-fire', kind: 'cast', stage: 'rolled', actor: ILSE, against: { kind: 'dc', dc: 15, ability: 'dex' }, round: 3, turn: ILSE, spell: { id: 'fireball', name: 'Fireball', slotLevel: 3 }, onSuccess: { damage: 'half', from: 'spell' },
  damage: { rollId: 'r-fire', parts: [{ amount: 28, type: 'fire' }], total: 28 },
  targets: [
    { creature: BANDIT, roll: d('fireBandit'), outcome: 'fail', damage: { amount: 28, applied: false, defenses: [] } },
    { creature: FANATIC, roll: d('fireFanatic'), outcome: 'success', damage: { amount: 14, applied: false, half: true, defenses: [] } },
    { creature: IMP, roll: d('fireImp'), outcome: 'fail', damage: { amount: 0, applied: false, defenses: ['immunity'] } },
    { creature: BRANN, roll: d('fireBrann'), outcome: 'success', damage: { amount: 7, applied: false, half: true, defenses: ['resistance'] } },
    { creature: ODO, pending: true },
    { creature: SKARN_GM, outcome: null },
  ],
};
/** ?applied: the same Fireball once Odo has rolled and the DM has decided. */
const FIRE_APPLIED: CombatEventSent = {
  ...FIRE, stage: 'applied',
  targets: FIRE.targets.map((t): CombatTargetSent => (t.pending ? { creature: t.creature, roll: d('fireOdo'), outcome: 'fail', damage: { amount: 28, applied: true, defenses: [] }, consequences: [{ kind: 'down', status: 'applied' }] }
    : t.outcome === null ? { creature: t.creature, roll: d('fireSkarn'), outcome: 'success', damage: { amount: 14, applied: true, half: true, defenses: [] } }
      : { ...t, damage: t.damage && { ...t.damage, applied: true } })),
};

/** Round 8 (?cut=types): Brann's Flame Tongue longsword with a sneak attack, Hunter's Mark (force, as the 2024 text has it) and a smite: four types on one hit. */
const FLAME: FightEvent = {
  ...at('flame'), id: 'ev-flame', kind: 'attack', weapon: { name: 'Flame Tongue' }, stage: 'applied', actor: BRANN, against: { kind: 'ac' }, round: 2, turn: BRANN, roll: d('flame'),
  damage: { rollId: 'r-flame-damage', parts: [{ amount: 20, type: 'slashing' }, { amount: 9, type: 'fire' }, { amount: 9, type: 'radiant' }, { amount: 3, type: 'force' }], total: 41 },
  targets: [{ creature: SKARN_GM, ac: 15, outcome: 'hit', damage: { amount: 41, applied: true, defenses: [] } }],
};
/** Round 13c: a Dagger hit for 4 piercing: a one-digit number with a word that is wide enough to matter. */
const DAGGER: FightEvent = {
  ...at('dagger'), id: 'ev-dagger', kind: 'attack', weapon: { name: 'Dagger' }, stage: 'applied', actor: ODO, against: { kind: 'ac' }, round: 2, turn: ODO, roll: d('dagger'),
  damage: { rollId: 'r-dagger-damage', parts: [{ amount: 4, type: 'piercing' }], total: 4 },
  targets: [{ creature: BANDIT, ac: 12, outcome: 'hit', damage: { amount: 4, applied: true, defenses: [] } }],
};
/** Round 13: a Maul hit, "bludgeoning" is the longest type word. */
const MAUL: FightEvent = {
  ...at('maul'), id: 'ev-maul', kind: 'attack', weapon: { name: 'Maul' }, stage: 'applied', actor: BRANN, against: { kind: 'ac' }, round: 2, turn: BRANN, roll: d('maul'),
  damage: { rollId: 'r-maul-damage', parts: [{ amount: 12, type: 'bludgeoning' }], total: 12 },
  targets: [{ creature: BANDIT, ac: 12, outcome: 'hit', damage: { amount: 12, applied: true, defenses: [] } }],
};
const FIRE_SUM = sum(FIRE_FACES);
const BLUDGEON_SUM = sum(BLUDGEON_FACES);
/** Ilse's Meteor Swarm: 20d6 fire and 20d6 bludgeoning on five creatures; the Imp is immune to fire, Brann resists it, the Cult Fanatic made its save. */
const METEOR: CombatEventSent = {
  ...at('meteor'), id: 'ev-meteor', kind: 'cast', stage: 'applied', actor: ILSE, against: { kind: 'dc', dc: 17, ability: 'dex' }, round: 3, turn: ILSE, spell: { id: 'meteor-swarm', name: 'Meteor Swarm', slotLevel: 9 }, onSuccess: { damage: 'half', from: 'spell' },
  damage: { rollId: 'r-meteor', parts: [{ amount: FIRE_SUM, type: 'fire' }, { amount: BLUDGEON_SUM, type: 'bludgeoning' }], total: FIRE_SUM + BLUDGEON_SUM },
  targets: [
    { creature: BANDIT, roll: d('meteorBandit'), outcome: 'fail', damage: { amount: FIRE_SUM + BLUDGEON_SUM, applied: true, defenses: [] } },
    { creature: SCOUT, roll: d('meteorScout'), outcome: 'fail', damage: { amount: FIRE_SUM + BLUDGEON_SUM, applied: true, defenses: [] } },
    { creature: FANATIC, roll: d('meteorFanatic'), outcome: 'success', damage: { amount: Math.floor(FIRE_SUM / 2) + Math.floor(BLUDGEON_SUM / 2), applied: true, half: true, defenses: [] } },
    { creature: IMP, roll: d('meteorImp'), outcome: 'fail', damage: { amount: BLUDGEON_SUM, applied: true, defenses: ['immunity'] } },
    { creature: BRANN, roll: d('meteorBrann'), outcome: 'fail', damage: { amount: Math.floor(FIRE_SUM / 2) + BLUDGEON_SUM, applied: true, defenses: ['resistance'] } },
  ],
};
/** NOT sent today (a target's damage is one amount with one level of defense): what each type came to for a creature whose types were treated differently, by event and token. */
export interface TypeTook { type: DamageType; amount: number; marks: Array<'resistance' | 'immunity' | 'vulnerability'> }
export const SPLITS: Record<string, Record<string, readonly TypeTook[]>> = {
  'ev-meteor': {
    imp: [{ type: 'fire', amount: 0, marks: ['immunity'] }, { type: 'bludgeoning', amount: BLUDGEON_SUM, marks: [] }],
    brann: [{ type: 'fire', amount: Math.floor(FIRE_SUM / 2), marks: ['resistance'] }, { type: 'bludgeoning', amount: BLUDGEON_SUM, marks: [] }],
  },
  'ev-edge': { bandit: [{ type: 'slashing', amount: 8, marks: [] }, { type: 'fire', amount: 3, marks: ['resistance'] }] },
};
/** The entries only ?cut=types shows. */
const EXTRAS: readonly string[] = ['ev-flame', 'ev-meteor', 'ev-maul'];

// What Tamsin's player is sent. A creature that is no player character: its outcome, half and "applied" only.
const noDc = (event: CombatEventSent, targets: CombatTargetSent[]): CombatEventSent => ({ ...event, against: event.against?.kind === 'dc' ? { kind: 'dc', ability: event.against.ability } : event.against, targets });
const firePlayer = (event: CombatEventSent): CombatEventSent => {
  const applied = event.stage === 'applied';
  return noDc(event, event.targets.filter((t) => t.creature !== IMP).map((t): CombatTargetSent => {
    if (t.creature === BRANN || t.creature === ODO) return applied ? t : { ...t, damage: t.damage && { applied: false, half: true, defenses: ['resistance'] } };
    return { creature: t.creature === SKARN_GM ? SKARN : t.creature, outcome: t.outcome, ...(t.damage && { damage: { applied, ...(t.damage.half && { half: true as const }) } }) };
  }));
};
const EVENTS = (viewer: Viewer, applied: boolean): CombatEventSent[] => {
  const fire = applied ? FIRE_APPLIED : FIRE;
  if (viewer === 'gm') return [HOLD, ACID, HIT, MISS, EDGE, DAGGER, CRIT, CURE, fire, FLAME, METEOR, MAUL];
  return [
    noDc(HOLD, [{ creature: SCOUT, outcome: 'fail', consequences: HOLD.targets[0].consequences }, { creature: FANATIC, outcome: 'success' }]),
    noDc(ACID, [{ creature: BANDIT, outcome: 'fail', damage: { applied: true } }, { creature: FANATIC, outcome: 'success' }]),
    { ...HIT, targets: [{ creature: SKARN, outcome: 'hit', damage: { applied: true } }] },
    { ...MISS, targets: [{ creature: SKARN, outcome: 'miss' }] },
    { ...EDGE, targets: [{ creature: BANDIT, outcome: 'hit', damage: { applied: true } }] },
    { ...DAGGER, targets: [{ creature: BANDIT, outcome: 'hit', damage: { applied: true } }] },
    { ...CRIT, actor: SKARN, turn: SKARN, targets: CRIT.targets.map(({ ac: _ac, ...t }) => t) },
    CURE,
    firePlayer(fire),
    { ...FLAME, targets: [{ creature: SKARN, outcome: 'hit', damage: { applied: true } }] },
    firePlayer(METEOR),
    { ...MAUL, targets: [{ creature: BANDIT, outcome: 'hit', damage: { applied: true } }] },
  ];
};

/** ?cut=: a part of the fight alone, for the reading test (every form shows the same entries). */
const CUTS: Record<string, readonly string[]> = { attacks: ['ev-hit', 'ev-miss', 'ev-crit'], fireball: ['ev-fire'], pair: ['ev-hit', 'ev-miss', 'ev-fire'], types: ['ev-hit', 'ev-edge', 'ev-flame', 'ev-meteor'], single: ['ev-hit', 'ev-miss', 'ev-crit', 'ev-cure'], word: ['ev-maul'] };

export function fight(viewer: Viewer, { cut, applied = false }: { cut?: string | null; applied?: boolean } = {}): { events: Record<string, CombatEventSent>; rolls: DiceRolledEvent[] } {
  const only = cut ? CUTS[cut] : undefined;
  const events = EVENTS(viewer, applied).filter((e) => (only ? only.includes(e.id) : !EXTRAS.includes(e.id)));
  const rolls = Object.values(ROLLS)
    .filter((r) => viewer === 'gm' || r.secret !== true)
    .filter((r) => applied || (r.id !== 'r-fire-odo' && r.id !== 'r-fire-skarn'))
    .filter((r) => (only ? r.combatEventId !== undefined && only.includes(r.combatEventId) : !EXTRAS.includes(r.combatEventId ?? '')))
    // `realName` is in the DM's copy of a roll alone.
    .map(({ realName, ...rest }): DiceRolledEvent => (viewer === 'gm' && realName ? { ...rest, realName } : rest));
  return { events: Object.fromEntries(events.map((e) => [e.id, e])), rolls };
}

/** NOT sent today (DiceRoll has no round or turn): whose turn a roll of its own fell in, and who rolled it, by token. */
export const PLACES: Record<string, { tokenId: string; round: number | null; turnOf: 'skarn' | null; /** The weapon is ranged (NOT sent today): its symbol is a bow. */ ranged?: true }> = {
  'r-perception': { tokenId: 'odo', round: null, turnOf: null },
  'r-bow': { tokenId: 'brann', round: null, turnOf: null, ranged: true },
  'r-bow-damage': { tokenId: 'brann', round: null, turnOf: null, ranged: true },
  'r-stealth': { tokenId: 'skarn', round: 2, turnOf: 'skarn' },
};
/** NOT sent today (a roll's parts carry an expression and a type, no name): what each part of a damage roll came from, a critical's extra dice apart. */
export interface DiceSource { name: string; /** Its symbol: the weapon's, or the class's of a feature without one of its own. Null: a damage type's lines, whose symbol stands at the sum. */ symbol: 'weapon' | { class: string } | null; type: DamageType | null; expression: string; faces: number[]; sum: number }
export const SOURCES: Record<string, readonly DiceSource[]> = {
  'r-hit-damage': [{ name: 'Longsword', symbol: 'weapon', type: 'slashing', expression: '1d8+3', faces: [5], sum: 8 }, { name: 'Divine Smite', symbol: { class: 'Paladin' }, type: 'radiant', expression: '2d6', faces: [4, 5], sum: 9 }],
  'r-flame-damage': [
    { name: 'Flame Tongue', symbol: 'weapon', type: 'slashing', expression: '1d8+3', faces: [6], sum: 9 },
    { name: 'Sneak Attack', symbol: { class: 'Rogue' }, type: 'slashing', expression: '3d6', faces: [4, 5, 2], sum: 11 },
    { name: 'Flame Tongue', symbol: 'weapon', type: 'fire', expression: '2d6', faces: [3, 6], sum: 9 },
    { name: 'Divine Smite', symbol: { class: 'Paladin' }, type: 'radiant', expression: '2d6', faces: [5, 4], sum: 9 },
    { name: 'Hunter\u2019s Mark', symbol: { class: 'Ranger' }, type: 'force', expression: '1d6', faces: [3], sum: 3 },
  ],
  'r-crit-damage': [{ name: 'Scimitar', symbol: 'weapon', type: 'slashing', expression: '1d6+2', faces: [5], sum: 7 }, { name: 'Scimitar, critical', symbol: 'weapon', type: 'slashing', expression: '1d6', faces: [3], sum: 3 }],
};
export const turnCreature = (viewer: Viewer) => (viewer === 'gm' ? SKARN_GM : SKARN);

/** How each token looks on the map (the game store has it by token id; a masked creature has none and shows a question mark). */
export const LOOKS: Record<string, { type: 'player' | 'npc'; disposition: 'friendly' | 'hostile'; icon: TokenIcon }> = {
  ilse: { type: 'player', disposition: 'friendly', icon: 'wizard' },
  odo: { type: 'player', disposition: 'friendly', icon: 'ranger' },
  brann: { type: 'player', disposition: 'friendly', icon: 'fighter' },
  tamsin: { type: 'player', disposition: 'friendly', icon: 'cleric' },
  skarn: { type: 'npc', disposition: 'hostile', icon: 'humanoid' },
  scout: { type: 'npc', disposition: 'hostile', icon: 'person' },
  fanatic: { type: 'npc', disposition: 'hostile', icon: 'warlock' },
  bandit: { type: 'npc', disposition: 'hostile', icon: 'rogue' },
  imp: { type: 'npc', disposition: 'hostile', icon: 'fiend' },
  // /dev/target-pick's creatures this fight does not have (its log beside the cards, cardDraft.tsx).
  maren: { type: 'player', disposition: 'friendly', icon: 'wizard' },
  goblin: { type: 'npc', disposition: 'hostile', icon: 'humanoid' },
  ogre: { type: 'npc', disposition: 'hostile', icon: 'humanoid' },
};
