// Added for Mistwarden on 2026-12-16.
/**
 * A creature's speeds as the table reads them, for the feet it may move on
 * its turn (services/movement.ts) and what standing up costs
 * (services/turnEconomy.ts).
 *
 * - A 5E character: the sheet's walking speed, worked out (armor, features,
 *   the campaign's exhaustion rule) or as typed (exhaustion counts on it too), and the
 *   speeds its features give (rules/fifthEdition.ts fifthEditionOtherSpeeds).
 * - A Fantasy d20 character: the sheet's speeds.
 * - Any other token: its stat block's line ("30 ft., fly 60 ft."); a
 *   character in a form, its form's (services/transform.ts).
 * - What the carried weight does to every speed of a 5E character, typed or worked out
 *   (rules/fifthEdition.ts sheetSpeedLoad): the feet the encumbrance variant takes off, and
 *   5 feet at most over the carrying capacity.
 * - On top of each, the table's effects in force on it (Haste, Slow,
 *   Longstrider), and 0 for every speed under a condition that stops
 *   movement (rules/fifthEdition.ts SPEED_ZERO_CONDITIONS).
 *
 * null is a speed nobody entered: an empty or 0 typed on a sheet is no
 * speed of 0, which would pin the token of a sheet nobody filled in.
 */

import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sheetAsRead } from '../legacy/sheetConversion';
import type { Token } from '../websocket/shared';
import { freeGround, moveIsSlowed, standUpSpeedFt, type FreeGround, type MoveMode } from '../utils/movementCost';
import { conditionSpeed, exhaustionRuleOf, fifthEditionOtherSpeeds, fifthEditionSpeed, sheetAbilityScore, sheetSpeedLoad, typedSpeed } from '../utils/rules/fifthEdition';
import { tableRulesOf } from '../utils/rules/tableRules';
import { formOf } from './transform';
import { hiddenSheetConditions, sheetWithoutHiddenConditions } from '../utils/sheetConditions';
import { hasKnack, collectModifiers, npcSpeedOf, npcWalkSpeed, readEffects, type Effect, type SourcedModifier } from '../utils/rules/effects';

export type SpeedKind = MoveMode;
export type CreatureSpeeds = Record<SpeedKind, number | null>;
const OTHER_KINDS = ['fly', 'burrow', 'climb', 'swim'] as const;

type SpeedToken = Pick<Token, 'id' | 'characterId' | 'conditions' | 'hiddenConditions' | 'statBlock'>;
type Db = Prisma.TransactionClient | typeof prisma;

const feetOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);

/** A printed or typed walking speed with the table's effects on it, as the sheet works out its own. */
const withEffects = (walk: number, applied: readonly SourcedModifier[]): number =>
  fifthEditionSpeed({ baseSpeed: walk, speedMode: 'computed' }, undefined, applied).value ?? walk;

/** The speeds from what is stored, `applied` the table's effects on the creature. */
export function speedsOf(
  token: Pick<SpeedToken, 'conditions' | 'statBlock'>,
  character: Pick<Character, 'gameSystem' | 'data'> | null,
  applied: readonly Effect[],
  rules: unknown,
  /** Campaign.trackEncumbrance: weight counts at all. */
  tracks = true,
): CreatureSpeeds {
  const speeds: CreatureSpeeds = { walk: null, fly: null, burrow: null, climb: null, swim: null };
  const onTop = collectModifiers({ applied });
  if (character?.gameSystem === 'FIFTH_EDITION') {
    const sheet = sheetAsRead(character.gameSystem, character.data);
    const mods = collectModifiers({ sheet, applied });
    const exhaustion = exhaustionRuleOf(rules);
    const stored = (sheet as { stats?: { strength?: { score?: unknown } } } | null)?.stats?.strength?.score;
    const load = sheetSpeedLoad(sheet, tableRulesOf(rules), tracks, typeof stored === 'number' ? sheetAbilityScore(sheet, 'strength', stored) : 0, mods);
    const walk = fifthEditionSpeed(sheet, exhaustion, mods, load);
    const typed = feetOf(walk.value ?? (sheet as { speed?: unknown } | null)?.speed);
    speeds.walk = walk.mode === 'computed' ? walk.value ?? null : typed === null ? null : typedSpeed(withEffects(typed, onTop), sheet, exhaustion, load).total;
    for (const { kind, feet } of fifthEditionOtherSpeeds(sheet, exhaustion, mods, load)) speeds[kind] = feet;
  } else {
    // A Fantasy d20 sheet: the land speed, and the others as a list of words ("fly 30 feet").
    const d20 = character?.gameSystem === 'FANTASY_D20' ? (character.data as unknown as { speed?: { land?: unknown; other?: unknown } } | null)?.speed ?? {} : null;
    const line = d20 ? (Array.isArray(d20.other) ? d20.other.join(', ') : null) : (token.statBlock as { speed?: unknown } | null | undefined)?.speed;
    const walk = d20 ? feetOf(d20.land) : npcWalkSpeed(line);
    speeds.walk = walk === null ? null : withEffects(walk, onTop);
    // The printed speeds as bases beside the effects', so a bonus, Haste and Slow act on them too.
    const printed = OTHER_KINDS.flatMap((kind): SourcedModifier[] => {
      const feet = npcSpeedOf(line, kind);
      const source = { kind: 'manual' as const, name: 'Stat block' };
      return feet === null ? [] : [{ source, effectName: source.name, modifier: { kind: 'set', target: `speed.${kind}`, value: feet } }];
    });
    for (const { kind, feet } of fifthEditionOtherSpeeds({ baseSpeed: walk ?? 0, speedMode: 'computed' }, undefined, [...printed, ...onTop])) speeds[kind] = feet;
  }
  for (const kind of Object.keys(speeds) as SpeedKind[]) {
    const feet = speeds[kind];
    if (feet !== null) speeds[kind] = conditionSpeed(feet, token.conditions);
  }
  return speeds;
}

/** What keeps a creature in the air (services/falls.ts). */
export interface Flight {
  /** Its flying speed as if no condition held it (prone, grappled); null for a creature that does not fly. */
  flyFt: number | null;
  /** Its stat block, or its form's, says it hovers ("fly 40 ft. (hover)"). */
  hovers: boolean;
  /** Its flying speed comes from a spell or an item in force (the fly spell). */
  byMagic: boolean;
}

/** Whether these effects give a flying speed by magic. */
const fliesByMagic = (mods: readonly SourcedModifier[]): boolean =>
  mods.some(({ source, modifier: m }) => m.kind === 'set' && m.target === 'speed.fly' && (source.kind === 'spell' || source.kind === 'item'));

/** The speeds of these tokens, by token id: two reads however many there are. */
export async function speedsOfTokens(db: Db, campaignId: string, tokens: readonly SpeedToken[], rules: unknown): Promise<Map<string, CreatureSpeeds>> {
  return new Map([...await readMovers(db, campaignId, tokens, rules)].map(([id, m]) => [id, m.speeds]));
}

/** `speeds`, what keeps the creature in the air, and whether nonmagical difficult terrain costs it nothing more (`strides`: Land's Stride, in a Wild Shape too), or any on a turn it dashes (`runs`); `rises`: standing up costs it 5 feet; `nimble`: it moves through the space of any larger creature. */
interface MoverFacts { speeds: CreatureSpeeds; flight: Flight; strides: boolean; /** The kinds of it that cost it nothing more (utils/movementCost.ts FreeGround). */ free: FreeGround | null; runs: boolean; rises: boolean; nimble: boolean; conditions: readonly string[] }
/** `told`: the same without what only the DM knows, the hidden effects on it and the conditions marked as theirs: one everybody sees counts, though a hidden effect gives it too. What a player is sent or told of it. */
export type Mover = MoverFacts & { told: MoverFacts };

/** What these tokens move with, by token id. */
export async function readMovers(db: Db, campaignId: string, tokens: readonly SpeedToken[], rules: unknown): Promise<Map<string, Mover>> {
  const characterIds = [...new Set(tokens.flatMap((t) => (t.characterId ? [t.characterId] : [])))];
  const characters = characterIds.length
    ? await db.character.findMany({ where: { id: { in: characterIds }, campaignId }, select: { id: true, gameSystem: true, data: true } })
    : [];
  const rows = tokens.length
    ? await db.activeEffect.findMany({
      where: { campaignId, pending: false, OR: [{ targetTokenId: { in: tokens.map((t) => t.id) } }, { targetCharacterId: { in: characterIds } }] },
      select: { effect: true, hidden: true, targetTokenId: true, targetCharacterId: true },
    })
    : [];
  const byId = new Map(characters.map((c) => [c.id, c]));
  // Weight counts only where the campaign tracks it: read when a 5E sheet is among them, so any other costs no extra read.
  const tracks = characters.some((c) => c.gameSystem === 'FIFTH_EDITION') ? (await db.campaign.findUnique({ where: { id: campaignId }, select: { trackEncumbrance: true } }))?.trackEncumbrance !== false : true;
  // A character in a form (services/transform.ts) moves at the form's printed speeds, the table's effects on top.
  const formIds = [...new Set(characters.flatMap((c) => {
    const id = (c.data as { hp?: { form?: { creatureId?: unknown } } } | null)?.hp?.form?.creatureId;
    return typeof id === 'string' ? [id] : [];
  }))];
  const forms = formIds.length ? new Map((await db.creatureTemplate.findMany({ where: { id: { in: formIds } }, select: { id: true, statBlock: true } })).map((f) => [f.id, f.statBlock])) : new Map();
  return new Map(tokens.map((token) => {
    const character = token.characterId ? byId.get(token.characterId) ?? null : null;
    const on = rows.filter((r) => r.targetTokenId === token.id || (!!token.characterId && r.targetCharacterId === token.characterId));
    const formId = (character?.data as { hp?: { form?: { creatureId?: unknown } } } | null)?.hp?.form?.creatureId;
    const form = typeof formId === 'string' ? forms.get(formId) : undefined;
    const held = on.flatMap((r) => (readEffects([r.effect]) ?? []).map((effect) => ({ effect, hidden: r.hidden })));
    // A stored form whose creature is gone from the library keeps the sheet's speeds but no load: in a form there is no gear.
    const body = form ? { ...token, statBlock: form as Record<string, unknown> } : token;
    const line = character && !form ? null : (body.statBlock as { speed?: unknown } | null | undefined)?.speed;
    const facts = (character: (typeof characters)[number] | null, effects: Effect[], conditions: string[]): MoverFacts => {
      const own = form ? null : character;
      const sheet = own?.gameSystem === 'FIFTH_EDITION' ? sheetAsRead(own.gameSystem, own.data) : undefined;
      const speedsWith = (holding: string[]) => speedsOf({ ...body, conditions: holding }, own, effects, rules, form ? tracks : tracks && typeof formId !== 'string');
      const mods = collectModifiers({ ...(character?.gameSystem === 'FIFTH_EDITION' && { sheet: sheetAsRead(character.gameSystem, character.data) }), applied: effects, mind: formOf(character?.data)?.mind });
      const terrain = mods.flatMap(({ modifier }) => (modifier.kind === 'terrain' ? [modifier] : []));
      return {
        conditions,
        speeds: speedsWith(conditions),
        strides: terrain.some((t) => t.ignores === 'nonmagical'),
        free: freeGround(terrain),
        runs: terrain.some((t) => t.ignores === 'dashing'),
        rises: hasKnack(mods, 'quickStand'),
        nimble: hasKnack(mods, 'nimble'),
        flight: {
          flyFt: speedsWith([]).fly,
          hovers: typeof line === 'string' && /\bhover/i.test(line),
          byMagic: fliesByMagic(collectModifiers({ ...(sheet !== undefined && { sheet }), applied: effects })),
        },
      };
    };
    const conditions = token.conditions ?? [];
    const all = facts(character, held.map((h) => h.effect), conditions);
    const fifth = character?.gameSystem === 'FIFTH_EDITION' ? character : null;
    const secret = new Set([...(token.hiddenConditions ?? []).map((c) => c.trim().toLowerCase()), ...hiddenSheetConditions(fifth?.data)]);
    // A 5E sheet's own conditions count for its speed as well as the token's.
    const known = fifth ? { ...fifth, data: sheetWithoutHiddenConditions(fifth.data) } : character;
    const told = secret.size || held.some((h) => h.hidden)
      ? facts(known, held.filter((h) => !h.hidden).map((h) => h.effect), conditions.filter((c) => !secret.has(c.trim().toLowerCase())))
      : all;
    return [token.id, { ...all, told }];
  }));
}

/**
 * The speed a turn's budget is made of: the one of the kind chosen (`moving`), the walking speed where the creature has
 * none of that kind (climbing and swimming then cost one more a foot, utils/movementCost.ts moveIsSlowed); with nothing
 * chosen the best it has. null: unknown, no limit. What a move may use is moveKinds'.
 */
export function turnSpeed(speeds: CreatureSpeeds, moving: MoveMode | undefined): number | null {
  if (moving) return speeds[moving] ?? speeds.walk;
  const known = Object.values(speeds).filter((feet): feet is number => feet !== null);
  return known.length ? Math.max(...known) : null;
}

/** One way to count a move: the speed it uses (null: unknown, no limit) and whether each foot costs one more. */
export interface MoveKind { kind: MoveMode; speed: number | null; slowed: boolean }

/** The order the speeds are tried in where the kind is not chosen, or the one chosen does not reach. */
const TRIED: readonly MoveMode[] = ['walk', 'fly', 'burrow', 'climb', 'swim'];

/**
 * The kinds a move may be counted as, the one chosen first (SRD 5.1, Using Different Speeds: what is left of each is its
 * speed less the feet moved already). A move another speed allows is counted as that one, never refused. Two exceptions:
 * - A prone creature only crawls (SRD 5.1, Being Prone), at its walking speed.
 * - Climbing or swimming does not fall back on walking: a wall is not walked up, and the extra foot would never count.
 */
export function moveKinds(speeds: CreatureSpeeds, moving: MoveMode | undefined, conditions: readonly string[] | null | undefined): MoveKind[] {
  const of = (kind: MoveMode, speed: number | null): MoveKind => ({ kind, speed, slowed: moveIsSlowed(kind, speeds, conditions) });
  const harder = moving === 'climb' || moving === 'swim';
  const chosen = harder ? [of(moving, speeds[moving] ?? speeds.walk)] : [];
  if (conditions?.some((c) => typeof c === 'string' && c.trim().toLowerCase() === 'prone')) {
    return harder ? chosen : [of('walk', standUpSpeedFt(speeds.walk, turnSpeed(speeds, undefined)))];
  }
  const rest = TRIED.filter((kind) => speeds[kind] !== null && !(harder && (kind === moving || kind === 'walk')));
  if (moving && !harder) rest.sort((a, b) => Number(b === moving) - Number(a === moving));
  const all = [...chosen, ...rest.map((kind) => of(kind, speeds[kind]))];
  return all.length ? all : [of(moving ?? 'walk', null)];
}
