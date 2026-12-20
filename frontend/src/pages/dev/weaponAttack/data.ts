// Added for Mistwarden on 2026-12-20.
// ============================================
// The fixture of /dev/weapon-attack: Brann, a paladin of the 5th level, his map and the rolls of his attacks. Distance, range and cover
// are never typed here: the page asks utils/rules/targetContext.ts. The events are events.json, written by project.mjs through the
// server's own projection. Names: SRD 5.1 or invented.
// ============================================

import { TokenDisposition, TokenLayer, TokenType, type Character, type DiceRolledEvent, type Token } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { rollDice } from '@/utils/dice-parser';
import { attackReach } from '@/utils/rules/effects/attacks';
import { withDamageParts, type DamageRollPart } from '@/utils/rules/effects/damageParts';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { optionalRulesOf } from '@/utils/rules/optionalRules';
import { attackSituation, coverOnAttack, tokenDistanceFt, type ContextMap } from '@/utils/rules/targetContext';
import events from './events.json';

export const CELL = 50;
export const COLS = 16;
export const ROWS = 11;

/** `top`: the row counted from the top, as the picture reads; the app's token y counts from the bottom. */
const make = (id: string, name: string, x: number, top: number, type: TokenType, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x, y: ROWS - 1 - top }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true, type,
  disposition: type === TokenType.PLAYER ? TokenDisposition.FRIENDLY : TokenDisposition.HOSTILE, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const OTHERS = [
  make('maren', 'Maren', 2, 6, TokenType.PLAYER, { controlledBy: 'u-maren', characterId: 'c-maren' }),
  make('tamsin', 'Tamsin', 1, 3, TokenType.PLAYER, { controlledBy: 'u-tamsin', characterId: 'c-tamsin' }),
  make('bandit', 'Bandit Captain', 3, 3, TokenType.NPC),
  make('goblin', 'Goblin Boss', 5, 3, TokenType.NPC, { conditions: ['Prone'] }),
  make('fanatic', 'Cult Fanatic', 9, 2, TokenType.NPC),
  make('imp', 'Imp', 8, 7, TokenType.NPC),
  make('scout', 'Scout', 13, 4, TokenType.NPC),
  make('ogre', 'Marsh Ogre', 14, 8, TokenType.NPC),
];
const brannAt = (x: number, top: number) => make('brann', 'Brann', x, top, TokenType.PLAYER, { controlledBy: 'u-brann', characterId: 'c-brann' });
/** In melee with the Goblin Boss, round the end of a wall from him (steps 1 to 6). */
export const TOKENS = [brannAt(4, 2), ...OTHERS];
/** Before he moved up, for the pick on the map with a thrown weapon (step 2 B): all three ranges are in the picture. */
export const TOKENS_FAR = [brannAt(0, 5), ...OTHERS];
/** Map pixels, y from the top: the wall whose end stands between Brann and the Goblin Boss. */
export const WALLS = [{ id: 'w1', x1: 5 * CELL, y1: 2.5 * CELL, x2: 5 * CELL, y2: 5 * CELL, type: 'wall' as const }];

const contextMap = (tokens: readonly Token[]): ContextMap => ({ feetPerSquare: 5, diagonalRule: 'flat', gridType: 'square', width: COLS, height: ROWS, gridSize: CELL, tokens, wallSegments: WALLS } as ContextMap);

// ---- the attack on each creature, worked out ----

export const HANDAXE = { range: 5, properties: ['Light', 'Thrown (range 20/60)'] };
export const LONGSWORD = { range: 5, properties: ['Versatile (1d10)'] };
/** The handaxe's throw, in feet. */
export const THROW = attackReach(HANDAXE).range!;

export interface Candidate { token: Token; feet: number; long: boolean; blocked: string | null; cover: string | null }
/** Each creature as an attack of Brann's reads it, the party last, nearest first (the rules module's numbers; the cover rule on). */
export function candidates(tokens: readonly Token[], weapon: typeof HANDAXE): Candidate[] {
  const map = contextMap(tokens);
  const brann = tokens.find((t) => t.id === 'brann')!;
  return tokens.filter((t) => t !== brann).map((token) => {
    const at = attackSituation(brann, token, map, attackReach(weapon), optionalRulesOf({ cover: true }));
    return {
      token, feet: tokenDistanceFt(brann, token, map), long: at.reasons.some((r) => r.label === 'Long range'),
      blocked: at.outOfRange ? 'Out of range' : at.cover === 'total' ? 'Total cover' : null, cover: at.cover ? coverOnAttack(at.cover, false).label || null : null,
    };
  }).sort((a, b) => Number(a.token.disposition === TokenDisposition.FRIENDLY) - Number(b.token.disposition === TokenDisposition.FRIENDLY) || a.feet - b.feet || a.token.name.localeCompare(b.token.name));
}

// ---- the sheet ----

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
export const BRANN = {
  id: 'c-brann', name: 'Brann', userId: 'u-brann', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1',
  data: {
    characterName: 'Brann', class: 'Paladin', classes: [{ name: 'Paladin', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'computed', speed: 30,
    hp: { maximum: 44, current: 38, temporary: 0 },
    stats: { strength: score(16), dexterity: score(10), constitution: score(14), intelligence: score(8), wisdom: score(12), charisma: score(16) },
    proficiencies: { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons', tools: '', languages: 'Common' },
    skills: { athletics: { proficient: true }, religion: { proficient: true } },
    savingThrows: { wisdom: { proficient: true }, charisma: { proficient: true } },
    hitDice: [{ class: 'Paladin', die: 'd10', maximum: 5, remaining: 5 }],
    attacks: [], currency: { pp: 0, gp: 35, ep: 0, sp: 12, cp: 4 },
    inventory: [{ name: 'Longsword', equipped: true, hand: 'main', quantity: 1 }, { name: 'Handaxe', equipped: true, hand: 'off', quantity: 1 }, { name: 'Chain Mail', equipped: true, quantity: 1 }],
    featuresAndTraits: [{ name: 'Divine Smite', source: 'Paladin 2', description: '', rider: { dice: { count: 2, sides: 8 }, slot: { fromLevel: 1, perLevel: 1, maxDice: 5 }, type: 'radiant' } }],
    spellcasting: { slots: { 1: { total: 4, expended: 1 }, 2: { total: 2, expended: 0 } }, spells: [] },
  } as unknown as FifthEditionCharacterData,
} as unknown as Character;

// ---- the events and their rolls ----

export type Viewer = 'gm' | 'player' | 'numbers';
export type EventKey = keyof typeof events;
export const eventFor = (key: EventKey, viewer: Viewer) => events[key][viewer] as unknown as CombatEventSent;

/** A roll as the dice log holds it, by the real parser with these faces shown in turn. */
function roll(id: string, eventId: string | null, who: string, kind: 'attack' | 'damage', label: string, expression: string, faces: Array<[value: number, sides: number]>, parts?: DamageRollPart[]): DiceRolledEvent {
  let at = 0;
  const breakdown = withDamageParts(rollDice(expression, () => { const [value, sides] = faces[at++]; return (value - 0.5) / sides; }), parts);
  return { id, ...(eventId && { combatEventId: eventId }), userId: 'u-brann', userName: who, characterName: who, expression, result: breakdown.total, breakdown, purpose: `${label} ${kind === 'attack' ? 'Attack' : 'Damage'}`, label, kind, timestamp: '2026-12-20T10:00:00.000Z', secret: false } as DiceRolledEvent;
}
const ATTACK = roll('r-hit', 'ev-hit', 'Brann', 'attack', 'Longsword', '2d20kh1+6', [[8, 20], [14, 20]]);
const DAMAGE = roll('r-hit-damage', 'ev-hit', 'Brann', 'damage', 'Longsword', '1d8+3', [[5, 8]], [{ expression: '1d8+3', type: 'slashing' }]);
const MISS = roll('r-miss', 'ev-miss', 'Brann', 'attack', 'Longsword', '2d20kh1+6', [[3, 20], [7, 20]]);
export const ROLLS: Record<EventKey, DiceRolledEvent[]> = {
  hit: [ATTACK, DAMAGE], hitApplied: [ATTACK, DAMAGE], asked: [ATTACK], miss: [MISS], missApplied: [MISS],
  npc: [roll('r-npc', 'ev-npc', 'Bandit Captain', 'attack', 'Attack', '1d20+5', [[12, 20]]), roll('r-npc-damage', 'ev-npc', 'Bandit Captain', 'damage', 'Attack', '1d6+3', [[4, 6]], [{ expression: '1d6+3', type: 'slashing' }])],
};
/** The free roll of step 1: no target, so no event, the roll alone. */
export const FREE = roll('r-free', null, 'Brann', 'attack', 'Longsword', '1d20+6', [[11, 20]]);
