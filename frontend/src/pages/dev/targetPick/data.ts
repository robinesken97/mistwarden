// Added for Mistwarden on 2026-12-18.
// ============================================
// The fixture of /dev/target-pick: one cast, one typed combat event (PR #392's
// CombatEvent) that every step reads, by the stage it is in. Fireball is the
// main flow (damage, half on a passed save, a defense); Hold Person carries
// the same flow where it differs (a count and a range, a humanoid check, a
// condition on a fail, no damage). The arithmetic is the rules module's, not
// typed in: the half is rounded down, then the defenses (res.ts).
// Names: SRD 5.1 or invented.
// ============================================

import { TokenDisposition, TokenLayer, TokenType, type DiceRolledEvent, type Token } from '@/types';
import { rollDice } from '@/utils/dice-parser';
import { withDamageParts, type DamageRollPart } from '@/utils/rules/effects/damageParts';
import type { AbilityKey, DamageType } from '@/utils/rules/effects/model';
import type { BreakdownTerm } from '@/utils/rules/fifthEdition';
import { damageAfterDefenses, statBlockDefenses } from '@/utils/rules/effects/res';
import { calcGridDistance } from '@/utils/geometry';
import { tokensInArea, areaPath } from '@/components/campaign/map/aoeGeometry';
import type { AreaFrame } from '@/components/campaign/map/aoeGeometry';
import { EFFECT_CONDITIONS, type EffectCondition } from '@/utils/rules/effects/model';
import type { CombatCreature, CombatEvent, CombatEventSent, CombatEventStage, CombatTarget, CombatConsequence, CombatTargetSent } from '@/utils/rules/effects/combatEvent';

/** meteor: the log's head of a giant spell only (06-gross, Robin 18.12.): two damage types, 20 dice each, no targets. */

/** Probe for a long condition word in the value columns (brief 13b, "Incapacitated"): ?cond=<condition> replaces Hold Person's Paralyzed. */
const condParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('cond') : null;
const HOLD_CONDITION: EffectCondition = (EFFECT_CONDITIONS as readonly string[]).includes(condParam ?? '') ? condParam as EffectCondition : 'paralyzed';
export type SpellKey = 'fireball' | 'hold' | 'meteor' | 'delayed';
export type Viewer = 'gm' | 'tamsin' | 'maren';

/** The map: 16 by 11 squares of 5 feet. */
export const CELL = 50;
export const COLS = 16;
export const ROWS = 11;
export const FRAME: AreaFrame = { width: COLS, height: ROWS, gridSize: CELL, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };

const make = (id: string, name: string, x: number, y: number, type: TokenType, disposition: TokenDisposition, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

export const TOKENS: Token[] = [
  make('maren', 'Maren', 1, 5, TokenType.PLAYER, TokenDisposition.FRIENDLY, { controlledBy: 'u-maren', characterId: 'c-maren' }),
  make('tamsin', 'Tamsin', 10, 3, TokenType.PLAYER, TokenDisposition.FRIENDLY, { controlledBy: 'u-tamsin', characterId: 'c-tamsin' }),
  make('odo', 'Odo', 6, 6, TokenType.PLAYER, TokenDisposition.FRIENDLY, { controlledBy: 'u-odo', characterId: 'c-odo' }),
  make('fanatic', 'Cult Fanatic', 7, 3, TokenType.NPC, TokenDisposition.HOSTILE),
  make('goblin', 'Goblin Boss', 11, 5, TokenType.NPC, TokenDisposition.HOSTILE),
  make('imp', 'Imp', 9, 7, TokenType.NPC, TokenDisposition.HOSTILE),
  make('scout', 'Scout', 13, 6, TokenType.NPC, TokenDisposition.HOSTILE),
  make('bandit', 'Bandit Captain', 14, 2, TokenType.NPC, TokenDisposition.HOSTILE),
  make('ogre', 'Marsh Ogre', 13, 9, TokenType.NPC, TokenDisposition.HOSTILE),
];
export const tokenById = (id: string) => TOKENS.find((t) => t.id === id)!;

export interface Facts { dexBonus: number; wisBonus: number; humanoid: boolean; defenses?: Record<string, string> }
/** What the fixture knows of each creature: its save bonuses, its kind, the stat block's defense lines. */
export const FACTS: Record<string, Facts> = {
  maren: { dexBonus: 2, wisBonus: 1, humanoid: true },
  tamsin: { dexBonus: 3, wisBonus: 0, humanoid: true },
  odo: { dexBonus: 1, wisBonus: 2, humanoid: true, defenses: { damageResistances: 'fire' } },
  fanatic: { dexBonus: 2, wisBonus: 1, humanoid: true },
  goblin: { dexBonus: 2, wisBonus: -1, humanoid: true },
  imp: { dexBonus: 3, wisBonus: 1, humanoid: false, defenses: { damageImmunities: 'fire; poison' } },
  scout: { dexBonus: 2, wisBonus: 1, humanoid: true },
  bandit: { dexBonus: 2, wisBonus: 0, humanoid: true },
  ogre: { dexBonus: -1, wisBonus: -2, humanoid: false },
};

export const CASTER = tokenById('maren');
export const CASTER_CENTRE = { x: (CASTER.position.x + 0.5) * CELL, y: (CASTER.position.y + 0.5) * CELL };

export interface SpellFacts {
  key: SpellKey; name: string; level: number; slot: number; ability: AbilityKey; abilityWord: string; dc: number;
  range: number; area: { shape: 'sphere'; sizeFt: number } | null; origin: { x: number; y: number } | null; count: number | null;
  damage: { expression: string; dice: number[]; type: DamageType; /** More types of one roll: a line each in the log's head. */ more?: Array<{ expression: string; dice: number[]; type: DamageType }> } | null; onSuccess: 'half' | 'none'; concentration: boolean;
  /** Who casts it, as the log names them (Maren; the Lich of the giant-spell picture). */ caster: string;
}
/** Maren: a 7th-level wizard, Intelligence 18 (spell save DC 15). The sphere's centre is a point 30 ft from her. */
export const SPELLS: Record<SpellKey, SpellFacts> = {
  fireball: {
    key: 'fireball', name: 'Fireball', level: 3, slot: 3, ability: 'dex', abilityWord: 'Dexterity', dc: 15, range: 150,
    area: { shape: 'sphere', sizeFt: 20 }, origin: { x: 9.5 * CELL, y: 5.5 * CELL }, count: null,
    damage: { expression: '8d6', dice: [6, 3, 4, 2, 5, 1, 3, 4], type: 'fire' }, onSuccess: 'half', concentration: false, caster: 'Maren',
  },
  hold: {
    key: 'hold', name: 'Hold Person', level: 2, slot: 3, ability: 'wis', abilityWord: 'Wisdom', dc: 15, range: 60,
    area: null, origin: null, count: 2, damage: null, onSuccess: 'none', concentration: true, caster: 'Maren',
  },
  meteor: {
    key: 'meteor', name: 'Meteor Swarm', level: 9, slot: 9, ability: 'dex', abilityWord: 'Dexterity', dc: 20, range: 5280,
    area: null, origin: null, count: null, onSuccess: 'half', concentration: false, caster: 'Lich',
    damage: {
      expression: '20d6', dice: [4, 6, 2, 5, 3, 1, 6, 4, 5, 2, 3, 6, 4, 1, 5, 3, 2, 6, 4, 5], type: 'fire',
      more: [{ expression: '20d6', dice: [3, 5, 1, 6, 2, 4, 4, 6, 3, 5, 2, 1, 6, 5, 4, 3, 2, 6, 1, 4], type: 'bludgeoning' }],
    },
  },
  // delayed: the longest SRD 5.1 name with a save and damage (r14a2, Robin 19.12.: "einen längeren Spell als Fireball"), Fireball's sphere and
  // targets, detonated at once (12d6). A 7th-level spell, so the Lich casts it (DC 20).
  delayed: {
    key: 'delayed', name: 'Delayed Blast Fireball', level: 7, slot: 7, ability: 'dex', abilityWord: 'Dexterity', dc: 20, range: 150,
    area: { shape: 'sphere', sizeFt: 20 }, origin: { x: 9.5 * CELL, y: 5.5 * CELL }, count: null,
    damage: { expression: '12d6', dice: [5, 2, 6, 4, 1, 3, 6, 5, 2, 4, 3, 6], type: 'fire' }, onSuccess: 'half', concentration: true, caster: 'Lich',
  },
};

/** Every damage line of a spell's roll: the first type, then the others. */
export const damageLines = (s: SpellFacts) => (s.damage ? [{ expression: s.damage.expression, dice: s.damage.dice, type: s.damage.type }, ...(s.damage.more ?? [])] : []);
const rolledSum = (s: SpellFacts) => damageLines(s).reduce((n, line) => n + line.dice.reduce((a, b) => a + b, 0), 0);

/** Feet over the grid as the app measures them (utils/geometry.ts, the flat diagonal rule): whole squares, the larger step counts. */
const distFt = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  calcGridDistance(Math.abs(Math.round((a.x - b.x) / CELL)), Math.abs(Math.round((a.y - b.y) / CELL)), 5, 'flat');
/** How far the sphere's point is from the caster, in feet. */
export const ORIGIN_FT = (origin = SPELLS.fireball.origin!) => distFt(origin, CASTER_CENTRE);
export const centreOf = (t: Token) => ({ x: (t.position.x + 0.5) * CELL, y: (t.position.y + 0.5) * CELL });

/** Where the sphere is dragged to in the mid-move picture: a square's centre (the area tool snaps to centres by default). */
export const DRAG_ORIGIN = { x: 6.5 * CELL, y: 5.5 * CELL };
/** The sphere's radius in map pixels. */
const radiusPx = () => (SPELLS.fireball.area!.sizeFt / 5) * CELL;

/**
 * Who the sphere covers at a point, by the app's rule (tokensInArea: the token's CENTRE is inside the outline), and who sits on the
 * edge: the sphere covers part of the token's square but not its centre. The overlap test is page-local, the app has none.
 */
export function inSphere(origin = SPELLS.fireball.origin!): { covered: Token[]; edge: Set<string> } {
  const spec = SPELLS.fireball;
  const { outline } = areaPath({ shape: 'sphere', anchorX: origin.x, anchorY: origin.y, angle: 0, sizeFt: spec.area!.sizeFt, widthFt: null, exact: true }, FRAME);
  const others = TOKENS.filter((t) => t.id !== 'maren');
  // The app's token y counts from the bottom (the map layer flips the fixture's rows the same way), so tokensInArea gets them flipped.
  const flipped = others.map((t) => ({ ...t, position: { x: t.position.x, y: ROWS - 1 - t.position.y } }));
  const inside = new Set(tokensInArea(flipped, outline, FRAME).map((t) => t.id));
  const covered = others.filter((t) => inside.has(t.id));
  const edge = new Set(others.filter((t) => !covered.includes(t) && nearestFromPoint(t, origin) <= radiusPx()).map((t) => t.id));
  return { covered, edge };
}

/** The distance from a point to the nearest point of a token's square. */
function nearestFromPoint(t: Token, p: { x: number; y: number }) {
  const x0 = t.position.x * CELL;
  const y0 = t.position.y * CELL;
  return Math.hypot(Math.max(x0 - p.x, 0, p.x - (x0 + CELL)), Math.max(y0 - p.y, 0, p.y - (y0 + CELL)));
}

/**
 * A creature as the pick list offers it: whether it can be chosen, and why not. `edge`: the sphere covers part of its square, not its
 * centre. The app counts a creature by its centre only; the owner's rule (18.12.) lists the edge creature, unchosen, and the caster may pick it.
 */
export interface Candidate { token: Token; ally: boolean; feet: number; blocked: string | null; chosen: boolean; edge: boolean }
export function candidates(spell: SpellKey, origin = SPELLS.fireball.origin!): Candidate[] {
  const s = SPELLS[spell];
  const ally = (t: Token) => t.disposition === TokenDisposition.FRIENDLY;
  if (spell === 'meteor') return [];
  if (spell === 'fireball' || spell === 'delayed') {
    const { covered, edge } = inSphere(origin);
    const inside = new Set(covered.map((t) => t.id));
    return TOKENS.filter((t) => t.id !== 'maren').map((t) => ({
      token: t, ally: ally(t), feet: distFt(centreOf(t), origin), blocked: inside.has(t.id) || edge.has(t.id) ? null : 'Outside the area',
      edge: edge.has(t.id), chosen: inside.has(t.id),
    }));
  }
  const chosenByDefault = new Set(['fanatic', 'goblin']);
  return TOKENS.filter((t) => t.id !== 'maren').map((t) => {
    const feet = distFt(centreOf(t), CASTER_CENTRE);
    const blocked = !FACTS[t.id].humanoid ? 'Not a humanoid' : feet > s.range ? 'Out of range' : null;
    return { token: t, ally: ally(t), feet, blocked, chosen: !blocked && chosenByDefault.has(t.id), edge: false };
  });
}

// ---- the event ----

const creature = (id: string): CombatCreature => ({ tokenId: id, mapId: 'm1', name: tokenById(id).name, ...(tokenById(id).characterId ? { characterId: tokenById(id).characterId! } : {}) });

/** The d20 faces the saves came in with, by creature (the fixture's dice). */
const FACES: Record<SpellKey, Record<string, number>> = {
  fireball: { fanatic: 9, goblin: 17, imp: 8, tamsin: 8, odo: 16 },
  hold: { fanatic: 6, goblin: 17 },
  meteor: {},
  delayed: { fanatic: 14, goblin: 11, imp: 18, tamsin: 8, odo: 16 },
};

const WAITING: Record<SpellKey, string[]> = { fireball: [], hold: [], meteor: [], delayed: [] };

/**
 * What a target's save bonus is made of, for the row's breakdown (Robin 18.12., 04). The server sends no parts for a save (its roll
 * carries the sum only), so: a sheet's terms as fifthEditionSaveBreakdown names them (the fixture's, Tamsin's DEX +3 made of
 * her ability, her cloak and Bless), a stat block's one line.
 */
export function saveTerms(spell: SpellKey, id: string): BreakdownTerm[] {
  const s = SPELLS[spell];
  const word = s.ability === 'dex' ? 'DEX' : 'WIS';
  // Tamsin: DEX 8 (-1), proficient in DEX saves (+2), a Cloak of Protection (+1 to saves) and Bless (its 1d4 came up 1): +3, as FACTS has it.
  if (spell === 'fireball' && id === 'tamsin') return [{ label: 'DEX modifier', amount: -1 }, { label: 'Proficiency', amount: 2 }, { label: 'Cloak of Protection', amount: 1 }, { label: 'Bless (1d4)', amount: 1 }];
  const bonus = s.ability === 'dex' ? FACTS[id].dexBonus : FACTS[id].wisBonus;
  return tokenById(id).characterId ? [{ label: `${word} modifier`, amount: bonus }] : [{ label: `${word} save`, amount: bonus }];
}

/** `waiting`: who has not rolled yet at stage `rolled` (step 4), by creature id. */
export function buildEvent(spell: SpellKey, stage: CombatEventStage, waiting: readonly string[] = WAITING[spell]): CombatEvent {
  const s = SPELLS[spell];
  const picked = candidates(spell).filter((c) => c.chosen);
  const rolledDamage = s.damage ? { rollId: 'r-dmg', parts: damageLines(s).map((line) => ({ amount: line.dice.reduce((a, b) => a + b, 0), type: line.type })), total: rolledSum(s) } : undefined;
  const resolved = stage === 'resolved' || stage === 'applied';
  const targets: CombatTarget[] = picked.map(({ token }) => {
    const id = token.id;
    const bonus = s.ability === 'dex' ? FACTS[id].dexBonus : FACTS[id].wisBonus;
    const face = FACES[spell][id];
    if (waiting.includes(id) || face === undefined) return { creature: creature(id), pending: true };
    const total = face + bonus;
    const outcome = total >= s.dc ? 'success' : 'fail';
    const base: CombatTarget = { creature: creature(id), roll: { rollId: `r-${id}`, total, face }, outcome };
    if (!resolved) return base;
    if (rolledDamage) {
      const half = outcome === 'success' && s.onSuccess === 'half';
      const afterSave = half ? Math.floor(rolledDamage.total / 2) : rolledDamage.total;
      const mods = statBlockDefenses(FACTS[id].defenses ?? {}).modifiers;
      const hit = damageAfterDefenses(afterSave, s.damage!.type, true, mods);
      base.damage = { amount: hit.amount, applied: stage === 'applied', ...(half && { half: true as const }), defenses: hit.level ? [hit.level] : [] };
    }
    if (spell === 'hold' && outcome === 'fail') {
      const hold: CombatConsequence = { kind: 'condition', condition: HOLD_CONDITION, status: stage === 'applied' ? 'applied' : 'proposed' };
      base.consequences = [hold];
    }
    return base;
  });
  return {
    id: `ev-${spell}`, kind: 'cast', stage, groupId: null, actor: { ...creature('maren'), name: s.caster }, targets,
    against: { kind: 'dc', dc: s.dc, ability: s.ability },
    ...(rolledDamage && { damage: rolledDamage }),
    spell: { id: spell, name: s.name, slotLevel: s.slot },
    ...(s.damage && { onSuccess: { damage: s.onSuccess, from: 'spell' as const } }),
    round: 2, turn: creature('maren'), secret: false, createdAt: '2026-12-18T10:00:00.000Z',
  };
}

/** The event's rolls as the dice log holds them (`dice.rolled`): the damage and each save made, by the real parser with the fixture's faces. */
export function rollsOf(spell: SpellKey, event: CombatEvent): DiceRolledEvent[] {
  const s = SPELLS[spell];
  const made = (id: string, name: string, kind: 'damage' | 'save', expression: string, sides: number, faces: number[], parts?: DamageRollPart[]): DiceRolledEvent => {
    let at = 0;
    const breakdown = withDamageParts(rollDice(expression, () => (faces[at++] - 0.5) / sides), parts);
    return { id, combatEventId: event.id, userId: 'u', userName: name, characterName: name, expression, result: breakdown.total, breakdown, purpose: null, kind, timestamp: event.createdAt, secret: false };
  };
  const lines = damageLines(s);
  return [
    ...(event.damage ? [made('r-dmg', s.caster, 'damage', lines.map((l) => l.expression).join('+'), 6, lines.flatMap((l) => l.dice), lines.map((l) => ({ expression: l.expression, type: l.type })))] : []),
    ...event.targets.flatMap((t) => {
      if (!t.roll) return [];
      const bonus = t.roll.total - t.roll.face!;
      return [made(t.roll.rollId!, t.creature.name, 'save', `1d20${bonus < 0 ? bonus : `+${bonus}`}`, 20, [t.roll.face!])];
    }),
  ];
}

/** The campaign's two switches of what players are sent (Rules tab; both off by default). */
export interface TableFlags { playersSeeTargetNumbers?: boolean; playersSeeDefenses?: boolean }

/**
 * The event as one viewer is sent it (services/combatEventView.ts, the part this fixture needs): the DC on the viewer's own save or own
 * cast, or for everyone with `playersSeeTargetNumbers`; amounts and defenses only once applied, then an amount with its defenses on every player character (Robin 18.12.: the players may see each other's), never on an NPC, or on every target with
 * `playersSeeDefenses`; a save roll only of a PC; no hidden consequences.
 */
export function sentTo(event: CombatEvent, viewer: Viewer, flags: TableFlags = {}): CombatEventSent {
  if (viewer === 'gm') return event as unknown as CombatEventSent;
  const controls = (c: CombatCreature) => tokenById(c.tokenId).controlledBy === `u-${viewer}`;
  const own = event.actor !== null && controls(event.actor) || event.targets.some((t) => controls(t.creature));
  const targets: CombatTargetSent[] = event.targets.map((t) => {
    // A player sees an NPC target's outcome only (never its die, bonus or total: the stat block); a PC's roll is visible. Hidden consequences (a condition) never reach a player.
    const { damage, roll, consequences: _hidden, ...restAll } = t;
    const rest = tokenById(t.creature.tokenId).type === TokenType.PLAYER && roll ? { ...restAll, roll } : restAll;
    if (!damage) return rest;
    const { amount, defenses, ...kept } = damage;
    if (!damage.applied) return { ...rest, damage: kept };
    // Player characters' rows carry the amount and its defenses (server #424); an NPC's only with the switch.
    if (flags.playersSeeDefenses || tokenById(t.creature.tokenId).type === TokenType.PLAYER) return { ...rest, damage: { ...kept, amount, defenses } };
    return { ...rest, damage: kept };
  });
  const against = event.against?.kind === 'dc' ? { kind: 'dc' as const, ability: event.against.ability, ...((own || flags.playersSeeTargetNumbers) && { dc: event.against.dc }) } : event.against;
  return { ...event, against, targets };
}

export const sumDamage = (event: CombatEvent) => event.targets.reduce((n, t) => n + (t.damage?.amount ?? 0), 0);
