// Added for Mistwarden on 2026-12-25.
/**
 * What a pressed row can send to the server's combat events (`combat.request`), and whether it can at all: a weapon, a
 * creature's action, a spell, a feature's save. No drawing, no store: a press is worked out with a stand-in target
 * (decidePress), and where an event can say it, the caller opens a choice (stores/targetStore.ts) with its `need` and
 * sendPress. Everywhere else today's plain roll stays.
 *
 * The numbers are utils/combatRequests.ts's and the sheet's; here is what those leave out: healing, a spell's effect, a
 * feature's save, what a request says of the turn, and one id for a press however often it is sent.
 */

import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { CombatRequestAck } from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import type { Sent, SendHow, TargetNeed } from '@/stores/targetStore';
import type { CombatTurnFields } from '@/types/economy';
import type { SpellArea, SpellSummary } from '@/types/spells';
import type { AreaSpec } from '@/utils/areaGeometry';
import { CASTER_ONLY_SPELLS } from '@/utils/castEffect';
import { castWithTargets, usesCombatEvents, type Held } from '@/utils/combatCast';
import {
  COVER_REFUSAL, EXPRESSION_MAX, NAME_MAX, NO_ROW, creatureActionRequest, hasDarts, projectilesAt, refused, secretOf, spellBar, spellRequests, spellSent, weaponAttackRequest,
  type AttackSituation, type Built, type BuiltMany, type RequestContext, type SpellCastInput, type WeaponAttackInput, type WeaponAttackOptions,
} from '@/utils/combatRequests';
import { diceExpressionProblem } from '@/utils/diceExpression';
import type { RiderOption } from '@/utils/featureBlocks';
import type { AttackRider } from '@/utils/rules/effects';
import type { CombatArea, CombatCasting, CombatEffectRequest, CombatHealRequest, CombatRequest, CombatSaveRequest } from '@/utils/rules/effects/combatEvent';
import type { RollTerm } from '@/utils/rules/effects/rollTerms';
import type { SaveAttackArea } from '@/utils/rules/effects/model';
import { spellEffectFor, spellKey, type SpellMappingRow } from '@/utils/rules/effects/srdSpells';
import { noDamageOnCast, rollsLater } from '@/utils/spellDice';
import { transformSpell } from '@/utils/rules/transform';
import { spellRangeKind } from '@/utils/spells';
import { isDown } from '@/utils/rules/targetContext';
import { EARLIER_COUNTED, sending } from './keptIds';
import { actionArea } from './reach';

/** The most targets a request names (backend validators/effects.ts EFFECT_TARGETS_MAX). */
export const TARGETS_MAX = 20;
/** The target a press is tried with before one is chosen. */
export const STAND_IN = 'stand-in';

// ── The builders combatRequests.ts leaves out ──

const targetsProblem = (targets: readonly string[]) =>
  (targets.length === 0 ? 'Pick a target first' : targets.length > TARGETS_MAX ? `At most ${TARGETS_MAX} targets` : new Set(targets).size < targets.length ? 'Each target once' : null);

export interface HealInput {
  /** What it is healed with; absent for a potion or a feature. */
  spell?: Pick<SpellCastInput, 'spell' | 'linked' | 'slotLevel'>;
  /** The roll, as the sheet's cast has it (utils/spellHeal.ts). The server rolls it once for every target. */
  expression: string;
  /** What its flat bonus is made of. */
  terms?: RollTerm[];
  /** The caster may be one of them. */
  targets: readonly string[];
  casting?: CombatCasting;
}

/** Healing for the creatures named. That it does nothing for an undead or a construct is the server's to find, and the DM's to read. */
export function healRequest(ctx: RequestContext, { spell, expression, terms, targets, casting }: HealInput): Built<CombatHealRequest> {
  const problem = targetsProblem(targets);
  if (problem) return refused(problem);
  if (diceExpressionProblem(expression) !== null || expression.length > EXPRESSION_MAX) return refused('The healing is not dice the server rolls');
  if (spell && !spell.linked) return refused(NO_ROW);
  return {
    ok: true, notCarried: [],
    request: {
      kind: 'heal', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenIds: [...targets], heal: { expression, ...(terms?.length && { terms }) },
      ...(spell && { spell: spellSent(spell.spell, spell.linked!, spell.slotLevel) }), ...(casting && { casting }), ...secretOf(ctx),
    },
  };
}

export interface EffectInput extends Pick<SpellCastInput, 'spell' | 'linked' | 'slotLevel' | 'casting'> {
  targets: readonly string[];
  /** The instance's own spell mappings, where the client has them; without them the SRD table says whether there is an effect. */
  mappings?: readonly SpellMappingRow[];
}

/**
 * A spell's effect on the creatures named (Bless). Only where the server has one to put on them: not a spell of several
 * effects, one whose effect is the caster's own (Hunter's Mark: castEffect.ts), or one that deals damage beside it.
 * A spell that asks for a save (Hold Person) is no such request: spellRequests sends the save, the effect follows it.
 */
export function effectRequest(ctx: RequestContext, { spell, linked, slotLevel, casting, targets, mappings }: EffectInput): Built<CombatEffectRequest> {
  if (!linked) return refused(NO_ROW);
  const bar = spellBar(spell.name, linked, mappings);
  if (bar) return refused(bar);
  if (linked.saveAbility || linked.attackType) return refused('The spell makes an attack or asks for a save');
  if (linked.damage && !noDamageOnCast(linked.name, linked.noCastDamage)) return refused('The damage beside the effect is not carried');
  if (CASTER_ONLY_SPELLS.has(spellKey(spell.name))) return refused('The effect is the caster\'s own');
  // Of a transforming spell the effect is the form, which is chosen after the cast.
  if (!transformSpell(spell.name) && !spellEffectFor(spell.name, mappings, slotLevel ?? undefined)) return refused('The server has no effect for the spell');
  const problem = targetsProblem(targets);
  if (problem) return refused(problem);
  return {
    ok: true, notCarried: [],
    request: { kind: 'effect', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenIds: [...targets], spell: spellSent(spell, linked, slotLevel), ...(casting && { casting }), ...secretOf(ctx) },
  };
}

export interface FeatureSaveInput {
  /** Its place in the sheet's feature list (collectSheetFeatures) and its name. */
  feature: { index: number; name: string };
  /** The one creature it is used on; none with an area. */
  target?: string;
  /** Where its cone, line or placed sphere lies; none for a sphere about the user. */
  place?: AreaSpec;
}

/**
 * A feature's save (Breath Weapon): only which one and where. The server reads the DC, the dice, the area and the cost off the
 * stored sheet, and takes the use: the sheet must not spend it too. It asks for a `requestId`, which sendPress gives.
 */
export function featureSaveRequest(ctx: RequestContext, { feature, target, place }: FeatureSaveInput): Built<CombatSaveRequest> {
  if (!feature.name || feature.name.length > NAME_MAX) return refused('The feature has no name the server takes');
  return {
    ok: true, notCarried: [],
    request: {
      kind: 'save', mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, targetTokenIds: target ? [target] : [], feature: { index: feature.index, name: feature.name },
      ...(place && { place: { anchorX: place.anchorX, anchorY: place.anchorY, angle: turnOf(place.angle) } }), ...secretOf(ctx),
    },
  };
}

/** An angle within one turn, as the server takes it. */
const turnOf = (angle: number) => angle % (2 * Math.PI);

/** A placed area as a request names it. The server finds who is in it; an empty one is sent like any other. */
export const areaOf = ({ shape, anchorX, anchorY, angle, sizeFt, widthFt, exact }: AreaSpec): CombatArea =>
  ({ shape: shape as CombatArea['shape'], anchorX, anchorY, angle: turnOf(angle), sizeFt, ...(shape === 'line' && widthFt !== null && { widthFt }), ...(exact && { exact }) });

// ── A pressed row ──

/** How a target is attacked: from reach.ts judgeTarget. `picked`: the mode chosen by hand. */
export type SituationOf = (targetId: string, picked?: SendHow['mode']) => AttackSituation | undefined;

/** `spent`: the one-hit riders whose effects end after the attack, as after today's damage roll. */
export type PressBuilt = (Extract<BuiltMany, { ok: true }> & { spent?: AttackRider[] }) | Extract<BuiltMany, { ok: false }>;

/** A row that can be pressed at a target. `need` null: nothing is chosen, it is sent at once (a sphere about the user). */
export interface Pressed {
  need: TargetNeed | null;
  /** The own token may be a target. */
  self: boolean;
  /** Whether a d20 is rolled at the target, so that a mode can be picked. */
  attack: boolean;
  /** `area` absent while only the stand-in is tried. */
  build: (targets: readonly string[], area?: AreaSpec, picked?: SendHow['mode']) => PressBuilt;
}

/** A row no event can say. `today`: it asks for nothing a target is needed for, so nothing is said of it; else the player reads that it was rolled without one. */
export interface NoPress { plain: true; reason: string; today: boolean }

const one = <R extends CombatRequest>(built: Built<R>): PressBuilt => (built.ok ? { ok: true, requests: [built.request], notCarried: built.notCarried } : built);
const plain = (reason: string, today = false): NoPress => ({ plain: true, reason, today });

/** Whether the hit is where something is decided: a rider that takes a slot still left (Divine Smite), or a picked one that asks what the target is. `menu`: the riders this weapon allows (attackParts.tsx addableRiders). */
export const decidedAtHit = (menu: ReadonlyArray<Pick<RiderOption, 'name' | 'rider' | 'slotLevels' | 'usedThisTurn'>>, picked: readonly string[] = []): boolean =>
  menu.some((o) => !o.usedThisTurn && (o.rider.slot ? o.slotLevels.length > 0 : !!o.rider.versus && picked.includes(o.name)));

/** A weapon's row for one target: its riders worked out for that one (a mark counts on the marked creature alone), its options and dice as the sheet has them on. Null: no target yet. */
export type WeaponRowOf = (targetId: string | null) => { attack: WeaponAttackInput; options?: Omit<WeaponAttackOptions, 'situation'> };

export function weaponPress(ctx: RequestContext, rowOf: WeaponRowOf, situationOf: SituationOf): Pressed {
  return {
    need: { kind: 'one' }, self: false, attack: true,
    build: ([target], _area, picked) => {
      const { attack, options } = rowOf(target === STAND_IN ? null : target);
      const built = weaponAttackRequest(ctx, target, attack, { ...options, ...(target !== STAND_IN && { situation: situationOf(target, picked) }) });
      return built.ok ? { ok: true, requests: [built.request], notCarried: built.notCarried, spent: built.spent } : built;
    },
  };
}

/** A creature's action: its one attack, or for the DM the save it asks for, over the area its text names or the creatures picked. */
export function actionPress(ctx: RequestContext, action: { name: string; description: string; spell?: string }, situationOf: SituationOf): Pressed | NoPress {
  const tried = creatureActionRequest(ctx, action, [STAND_IN]);
  // Text without an attack or a save is no roll at a target: it behaves as today.
  if (!tried.ok) return plain(tried.reason, !/\bto\s+hit\b|\bsaving\s+throw\b/i.test(action.description ?? ''));
  if (tried.request.kind === 'attack') {
    return { need: { kind: 'one' }, self: false, attack: true, build: ([target], _area, picked) => one(creatureActionRequest(ctx, action, [target], target === STAND_IN ? {} : situationOf(target, picked))) };
  }
  const area = actionArea(action.description);
  const single = /\bone\s+(?:creature|target)\b|\bthe\s+target\s+must\b/i.test(action.description);
  return {
    need: area ? { kind: 'area', area } : single ? { kind: 'one' } : { kind: 'several', max: TARGETS_MAX }, self: false, attack: false,
    build: (targets, placed) => {
      const built = creatureActionRequest(ctx, action, area ? [STAND_IN] : targets);
      return built.ok && area && placed ? one({ ...built, request: { ...built.request, targetTokenIds: [], area: areaOf(placed) } as CombatSaveRequest }) : one<CombatRequest>(built);
    },
  };
}

export interface SpellPressInput extends Omit<SpellCastInput, 'targets' | 'situations' | 'area'> {
  /** What a healing spell rolls (utils/spellHeal.ts); absent for one that heals nothing. */
  heal?: string;
  /** The same for creatures at 0 hit points, where a feature counts its dice at their highest on them. */
  healDown?: string;
  healTerms?: RollTerm[];
  /** How many it may be cast on, where its text says so (useSpellCast `targets`: Bless 3, one more a slot). */
  targets?: { base: number; per: number } | null;
  mappings?: readonly SpellMappingRow[];
}

/** Eldritch Blast counts its beams by the caster's level, which no library row holds (backend services/combatCosts.ts raysOf). */
export const withBeams = (linked: SpellSummary, level: number): SpellSummary =>
  (linked.projectiles || linked.name.trim().toLowerCase() !== 'eldritch blast' ? linked : { ...linked, projectiles: 1 + [5, 11, 17].filter((from) => level >= from).length });

/** Whether this viewer is shown the creature at 0 hit points. */
const downHere = (id: string): boolean => { const token = useGameStore.getState().tokens[id]; return !!token && token.type !== 'object' && isDown(token); };

export function spellPress(ctx: RequestContext, input: SpellPressInput, situationOf: SituationOf): Pressed | NoPress {
  if (!input.linked) return plain(NO_ROW);
  const linked = withBeams(input.linked, input.characterLevel);
  const i = { ...input, linked };
  const { spell, slotLevel } = i;
  const darts = hasDarts(linked);
  const rolls = !!linked.attackType || !!linked.saveAbility || darts;
  const area: SpellArea | null = linked.saveAbility && !linked.attackType ? linked.area : null;
  const above = Math.max(0, (slotLevel ?? spell.level) - spell.level);
  const twinned = i.casting?.metamagic?.includes('Twinned Spell') === true;
  const several = i.targets ? Math.min(TARGETS_MAX, i.targets.base + i.targets.per * above) : 1;
  // Twinned Spell pays for a second creature, so it takes both.
  const creatures: TargetNeed = twinned ? { kind: 'several', max: 2, min: 2 } : several > 1 ? { kind: 'several', max: several } : { kind: 'one' };
  const turns = rolls ? null : transformSpell(spell.name);
  if (turns) {
    // Shapechange is its caster's own; Animal Shapes takes any number of willing creatures.
    return {
      need: turns.self ? { kind: 'one', own: true } : { kind: 'several', max: TARGETS_MAX }, self: true, attack: false,
      build: (targets) => one(effectRequest(ctx, { ...i, targets: turns.self ? [ctx.actorTokenId] : targets })),
    };
  }
  if (spellRangeKind(linked.range) === 'self' && !area) return plain('The spell is the caster\'s own', true);
  if (rolls && rollsLater(linked.name, linked.noCastDamage)) return plain('Its attack or save comes after the cast', true);
  if (!rolls) {
    if (i.heal !== undefined) {
      const { heal, healDown = heal } = i;
      const bar = spellBar(spell.name, linked, i.mappings);
      if (bar) return plain(bar);
      // The server heals the creatures named, never those in an area; how many those may be only the text says.
      if (linked.area && !i.targets) return plain('Healing over an area is not a request');
      // One roll for all of them: its dice are at their highest only where every one is down.
      return { need: creatures, self: true, attack: false, build: (targets) => one(healRequest(ctx, { spell: i, expression: targets.length > 0 && targets.every(downHere) ? healDown : heal, terms: i.healTerms, targets, casting: i.casting })) };
    }
    if (linked.area && !i.targets) return plain('An area without a save is only placed', true);
    const tried = effectRequest(ctx, { ...i, targets: [STAND_IN] });
    if (!tried.ok) return plain(tried.reason, !linked.damage && !spellBar(spell.name, linked, i.mappings));
    return { need: creatures, self: true, attack: false, build: (targets) => one(effectRequest(ctx, { ...i, targets })) };
  }
  const { targets: _count, heal: _heal, healDown: _healDown, healTerms: _healTerms, ...cast } = i;
  const rays = projectilesAt(linked, above);
  if (darts) {
    return {
      need: { kind: 'rays', count: rays, darts: true }, self: false, attack: false,
      build: (targets) => spellRequests(ctx, targets[0] === STAND_IN ? { ...cast, targets: Array<string>(rays).fill(STAND_IN) } : { ...cast, targets, situations: Object.fromEntries(targets.map((id) => [id, situationOf(id) ?? {}])) }),
    };
  }
  if (linked.attackType) {
    const attacks = (targets: readonly string[], picked?: SendHow['mode']) => spellRequests(ctx, { ...cast, targets, situations: Object.fromEntries(targets.flatMap((id) => (id === STAND_IN ? [] : [[id, situationOf(id, picked) ?? {}]]))) });
    // Twinned Spell: the same attack once at each of the two, in one group.
    const each = twinned && rays === 1;
    return {
      need: rays > 1 ? { kind: 'rays', count: rays } : each ? creatures : { kind: 'one' }, self: false, attack: true,
      build: (targets, _area, picked) => {
        if (!each) return attacks(targets[0] === STAND_IN ? Array<string>(rays).fill(STAND_IN) : targets, picked);
        const all = targets.map((id) => attacks([id], picked));
        return all.find((b) => !b.ok) ?? { ok: true, requests: all.flatMap((b) => (b.ok ? b.requests : [])), notCarried: all[0].ok ? all[0].notCarried : [] };
      },
    };
  }
  return {
    need: area ? { kind: 'area', area } : creatures, self: true, attack: false,
    build: (targets, placed) => spellRequests(ctx, { ...cast, targets: area && placed ? [] : targets, ...(area && placed && { area: areaOf(placed) }) }),
  };
}

/** A feature's save by the area it has on this sheet (effects/saveAttack.ts saveAttackFacts). */
export function featurePress(ctx: RequestContext, feature: FeatureSaveInput['feature'], reach: SaveAttackArea): Pressed {
  const { shape, feet, widthFt, range } = reach;
  if (shape === 'one') return { need: { kind: 'one' }, self: false, attack: false, build: ([target]) => one(featureSaveRequest(ctx, { feature, target })) };
  const about = shape === 'sphere' && range === undefined;
  return {
    need: about ? null : { kind: 'area', area: { shape, sizeFt: feet, ...(widthFt !== undefined && { widthFt }) } }, self: false, attack: false,
    build: (_targets, place) => one(featureSaveRequest(ctx, { feature, ...(!about && place && { place }) })),
  };
}

// ── Event or plain roll ──

/** Where the row is pressed. */
export interface PressPlace {
  gameSystem: string | null;
  /** The viewer's role; a spectator rolls nothing, as today. */
  role: string | undefined;
  /** The DM looks through a player's eyes: nothing is chosen. */
  previewing?: boolean;
  /** Campaign.automation. */
  automation: unknown;
  /** Whether the actor has a token on the map viewed. */
  onMap: boolean;
}

/** `hint`: said beside a plain roll that an event could not say (targetStore.ts WITHOUT_TARGET), null where today's roll is simply today's. `reason` is for a developer. */
export type Decision = { way: 'event'; pressed: Pressed; notCarried: string[] } | { way: 'plain'; hint: boolean; reason: string };

/** Whether a press becomes an event, tried with a stand-in target, so that no choosing starts for what could not be sent. */
export function decidePress(at: PressPlace, press: Pressed | NoPress): Decision {
  const today = (reason: string): Decision => ({ way: 'plain', hint: false, reason });
  if (at.gameSystem !== 'FIFTH_EDITION') return today('Another game system');
  if (at.role !== 'GM' && at.role !== 'PLAYER') return today('No player and not the DM');
  if (at.previewing) return today('The DM previews a player');
  if (!usesCombatEvents(at.automation, at.onMap)) return today(at.onMap ? 'Damage is rolled by hand' : 'No token on the map viewed');
  if ('plain' in press) return { way: 'plain', hint: !press.today, reason: press.reason };
  const built = press.build([STAND_IN]);
  return built.ok ? { way: 'event', pressed: press, notCarried: built.notCarried } : { way: 'plain', hint: true, reason: built.reason };
}

// ── Sending ──

/** The request with what it says of the turn: `bonus`, `haste` and the feature that opened it go with an attack alone, a feature's save says neither what it is cast from nor that it goes on. */
export function withTurn(request: CombatRequest, turn: CombatTurnFields): CombatRequest & CombatTurnFields {
  const { bonus, haste, feature, castFrom, goesOn, ...any } = turn;
  const fields = {
    ...any,
    ...(request.kind === 'attack' && { bonus, haste, feature }),
    ...(!(request.kind === 'save' && request.feature) && { castFrom, goesOn }),
  };
  return { ...request, ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) } as CombatRequest & CombatTurnFields;
}

/** The hit's question, kept from the press: the rider that takes a slot at the hit, and whether the player had switched it on. */
export interface HitAsk {
  option: RiderOption;
  /** Already switched on: only the kind of creature is left to ask. */
  picked?: { id: string; level: number; spend?: boolean };
  /** The damage was rolled, with it or without: the row's switch goes off. */
  answered?: () => void;
}

/** Said in the bar. */
export const TOTAL_COVER = 'Total cover. It cannot be targeted.';
export const SLOT_BY_HAND = 'The cast stands. Take the slot off by hand.';
export const NOBODY_AFFECTED = 'Nobody you can see is affected.';

export interface PressSend {
  pressed: Pressed;
  /** socket.requestCombat without its toast: the bar says a refusal. */
  ask: (request: CombatRequest & CombatTurnFields) => Promise<CombatRequestAck>;
  /** `requestId`, `anyway` and `beyondRange` are set here. */
  turn?: Omit<CombatTurnFields, 'requestId' | 'anyway' | 'beyondRange'>;
  /** A spell: the sheet's cast, spent once on an ok answer (combatCast.ts). Never for a feature's save, whose use the server takes. */
  cast?: { spell: (targets: readonly string[]) => CastRequest; run: (request: CastRequest) => void | Promise<unknown>; /** Why the sheet could not pay for it, asked before anything is sent: the server takes a cast whatever the sheet has left. */ problem?: (request: CastRequest) => string | null };
  /** Once, after an ok answer: what goes with the attack as after today's roll (ammunition, Reckless, the effects in `spent`). */
  after?: (built: Extract<PressBuilt, { ok: true }>, eventIds: string[], ki?: boolean) => void;
  /** Real dice: asks what the d20s of the attacks showed and gives the requests back with it, null where the player leaves the question. Once for a press: the same sent again goes with the same dice. */
  thrown?: (requests: readonly CombatRequest[]) => Promise<CombatRequest[] | null>;
  /** Agreed to before the choice: the sheet asked about the material that is missing. */
  agreed?: boolean;
}

/**
 * The `send` of one press, for TargetChoice. One id for it: sent again after no answer came, with the same targets, the
 * server gives its first answer and nothing counts twice. Anything else (another target, `anyway`) is a new request.
 */
/** Who does what: the creature, and its spell, weapon, action or feature. */
const doneBy = (request: CombatRequest | undefined): string => {
  const { actorTokenId, spell, weapon, action, feature } = (request ?? {}) as { actorTokenId?: string | null } & Partial<Record<'spell' | 'weapon' | 'action' | 'feature', { name: string }>>;
  return JSON.stringify([actorTokenId, (spell ?? weapon ?? action ?? feature)?.name]);
};

export function sendPress({ pressed, ask, turn, cast, after, agreed, thrown }: PressSend) {
  let typed: { at: string; requests: CombatRequest[] } | null = null;
  return async (targets: string[], area?: AreaSpec, how: SendHow = {}): Promise<Sent> => {
    const built = pressed.build(targets, area, how.mode);
    if (!built.ok) return built.reason === COVER_REFUSAL ? { ok: false, error: TOTAL_COVER, unsent: true } : { ok: false, error: built.reason, plain: true };
    const request = cast?.spell(targets);
    const anyway = how.anyway ?? (agreed || undefined);
    const { beyondRange } = how;
    const kept = sending(doneBy(built.requests[0]), [built.requests, turn, anyway, beyondRange]);
    const { id } = kept;
    // Not of one sent before: the server may have taken it, and its material with it.
    const problem = !kept.again && request && cast?.problem?.(request);
    if (problem) return { ok: false, error: problem, unsent: true };
    let rolled: readonly CombatRequest[] = built.requests;
    if (thrown) {
      const at = JSON.stringify(built.requests);
      if (typed?.at !== at) {
        const with_ = await thrown(built.requests);
        if (!with_) return { ok: false, error: '', unsent: true, cancelled: true };
        typed = { at, requests: with_ };
      }
      rolled = typed.requests;
    }
    const requests = rolled.map((request, i) => withTurn(request, { ...turn, requestId: i === 0 ? id : `${id}:${i}`, ...(anyway && { anyway }), ...(beyondRange && { beyondRange }) }));
    // The first answer of all, kept for a sheet that throws after it: the event stands then.
    let first: CombatRequestAck | undefined;
    const send = async (request: CombatRequest) => { const answer = await ask(request); first ??= answer; return answer; };
    let sent;
    try {
      sent = await (cast && request ? castWithTargets(send, cast.run, request, requests) : sendAll(send, requests));
    } catch (error) {
      if (!first?.ok) throw error;
      sent = { ok: true as const, eventIds: [first.eventId], unspent: true as const, ...(first.warning && { warning: first.warning }) };
    }
    if (!sent.ok && sent.unsent) return { ok: false, error: sent.error, unsent: true };
    if (!sent.ok && sent.local) {
      kept.answered({ lost: true });
      return { ok: false, error: sent.error, lost: true };
    }
    kept.answered({ taken: sent.ok });
    // Refused for good: another try is another throw. A question (`anyway`) keeps the dice that lie on the table.
    if (sent.ok || !sent.anyway) typed = null;
    if (!sent.ok) return { ok: false, error: sent.error, ...(sent.anyway && { anyway: sent.anyway }), ...('range' in sent && sent.range && { range: sent.range }) };
    after?.(built, sent.eventIds, first?.ok ? first.ki : undefined);
    // No event of it reaches the bar: the line says so in place of the wait.
    const nobody = !!first?.ok && first.nobody === true;
    // Of a weapon's row alone (`spent`): what it holds and this attack did not roll.
    const said = [nobody && NOBODY_AFFECTED, first?.ok && first.repeated && EARLIER_COUNTED, sent.warning, sent.refused, sent.unspent && SLOT_BY_HAND, ...(built.spent ? built.notCarried : [])].flatMap((text) => (text ? [text.replace(/\.$/, '')] : [])).join('. ');
    return { ok: true, eventIds: nobody ? [] : sent.eventIds, ...(said && { warning: `${said}.` }), ...(sent.held && { ask: askHeld(ask, sent.held) }) };
  };
}

/** The question about requests held back, whose yes sends them alone: same ids, same group, nothing of the sheet's. One with no answer stays held. */
function askHeld(ask: PressSend['ask'], { requests, error, range }: Held): NonNullable<Extract<Sent, { ok: true }>['ask']> {
  return {
    text: error, ...(range && { range }),
    send: async ({ anyway, beyondRange }) => {
      const eventIds: string[] = [];
      const said: string[] = [];
      let held: Held | undefined;
      for (const held_ of requests) {
        const request = { ...held_, ...(anyway && { anyway }), ...(beyondRange && { beyondRange }) } as CombatRequest & CombatTurnFields;
        const answer = await ask(request);
        if (answer.ok) {
          eventIds.push(answer.eventId);
          if (answer.warning) said.push(answer.warning);
        } else if (answer.anyway || answer.local) (held ??= { requests: [], error: answer.error, ...(answer.range && { range: true }) }).requests.push(request);
        else said.push(answer.error);
      }
      const warning = [...new Set(said.map((text) => text.replace(/\.$/, '')))].join('. ');
      return { ok: true, eventIds, ...(warning && { warning: `${warning}.` }), ...(held && { ask: askHeld(ask, held) }) };
    },
  };
}

/** Without a sheet's cast (a weapon, a creature's spell or action): one after the other, a spell's later attacks in the first one's group. */
const sendAll = (send: (request: CombatRequest) => Promise<CombatRequestAck>, requests: readonly CombatRequest[]) =>
  castWithTargets(send, () => undefined, { name: '', spellLevel: 0, slotLevel: null, ritual: false, spend: false }, requests);
