// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.
// Added for Mistwarden on 2026-12-14.

/**
 * What the map tells about an attack's target (SRD 5.1): how far it is, its
 * conditions, the context tags that hold (`targetWithin5ft`,
 * `allyNearTarget`), and the mode the attack is made in once the attacker's
 * own conditions and the target's are counted.
 *
 * Pure, and worked out only from what the rolling user's client is sent: the
 * tokens after `tokenSentTo` (utils/tokenMask.ts) and the effects after the
 * server's hidden filter. A DM-only condition (`hiddenConditions`) is never
 * counted, even on the GM's client, where `conditions` still holds it: a
 * public roll names its reasons in the log, which would tell the table.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/targetContext.ts
 *   frontend/src/utils/rules/targetContext.ts
 * byte for byte. backend/src/__tests__/keepInStep.test.ts compares the two.
 * The client reads it for an attack (SheetRollPopup), the server will for the
 * attacks it resolves. It imports only files that are duplicated the same way.
 * ---------------------------------------------------------------------------
 */

import { calcGridDistance, hexDistance, isHexGrid, tokenCentre, type GridType } from '../tokenCentre';
import { areaHitFor, areaHitsToken, areaPath, areaSightTest, areasAtTokens, type AreaFrame, type AreaSpec } from '../areaGeometry';
import { darknessBlinds, formSensed, isSeen, sensesOf, type SenseFields } from '../visibilityRule';
import { collectModifiers, hasKnack, liveSenses, replacedFeatures, rollReasons } from './effects/evaluate';
import { namesFoe, statesOn, whileInState } from './effects/states';
import { allied, auraHolderOf, opposed, sideKnown, type Side } from './effects/aura';
import type { ContextTag, Effect } from './effects/model';
import { traitModifiers, traitReasons } from './creatureTraits';
import { sameWeaponKind, type AttackReach } from './effects/attacks';
import { rollModeFor, sheetHasClass, type RollModeReason } from './fifthEdition';
import { COVER_BONUS, coverFrom, coverLabel, oppositeAcross, type CoverLevel, type MapWall, type OptionalRules } from './optionalRules';
import { TABLE_RULE_DEFAULTS, type TableRules } from './tableRules';
import { baseWeaponName, underwaterAttack } from './worldRules';

export type TargetDisposition = 'friendly' | 'neutral' | 'hostile';
/** SRD 5.1 size categories. */
export type CreatureSize = 'Tiny' | 'Small' | 'Medium' | 'Large' | 'Huge' | 'Gargantuan';

/** The fields of a token the context reads; a sent `Token` (the client's types/index.ts) will do. */
export interface ContextToken extends SenseFields {
  id: string;
  /** By which its traits' texts may call it (creatureTraits.ts). */
  name?: string;
  /** In grid squares, as stored (utils/tokenCentre.ts). */
  position: { x: number; y: number };
  size: { width: number; height: number };
  conditions: string[];
  characterId?: string | null;
  /** The player who holds it; none for the DM's. */
  controlledBy?: string | null;
  /** 'friendly' | 'neutral' | 'hostile' (TokenDisposition). */
  disposition?: string | null;
  /** 'player' | 'npc' | 'object' (TokenType). */
  type?: string;
  /** 'token' | 'spirit' (TokenLayer). */
  layer?: string;
  visible?: boolean;
  /** Shown to the players as a shape with no identity. */
  obscured?: boolean;
  /** Its `creatureType` line is read, and an attacker's traits (creatureTraits.ts), unless it is bound to a sheet. */
  statBlock?: unknown;
  /** Its sheet's species, where the caller has it and no form is worn: speciesSize sizes it. A player's client has it of no other creature. */
  species?: unknown;
  /** The stat block of the form it wears (the sheet's `hp.form`), where the caller has it: an attacker's traits are then these. */
  formStatBlock?: unknown;
  /** That form's name. */
  formName?: string;
  hiddenConditions?: string[];
  elevation?: number;
  /** Which way it faces, in degrees clockwise from the top of its picture (utils/tokenRotation.ts); absent, up. */
  rotation?: number;
  /** Only its `current` and its `max` are read. */
  hp?: unknown;
  /** Its hit points are shown to the players. */
  showHpBar?: boolean;
  down?: boolean;
  /** The token it rides (utils/mounts.ts), where the caller is sent that one too. */
  mountedOn?: string | null;
}

/** The fields of a map the context reads (CampaignMap). Grid fields absent mean a square grid with no offset. */
export interface ContextMap {
  feetPerSquare: number;
  diagonalRule?: 'flat' | 'alternating';
  gridType?: GridType;
  width?: number;
  height?: number;
  gridSize?: number;
  gridOffsetX?: number;
  gridOffsetY?: number;
  tokens: readonly ContextToken[];
  wallSegments?: readonly MapWall[];
  /** The tokens' sides as they are known here, by token id (services/sides.ts; a page: utils/tokenSides.ts). One left out goes by its token (sideKnown). */
  sides?: ReadonlyMap<string, Side>;
  /** The scene's conditions; one with `shown` false is held by the DM alone. */
  sceneConditions?: ReadonlyArray<{ label: string; shown?: boolean; effects: readonly string[] }>;
  /** The fight as this viewer is sent it, its combatants in turn order; `currentTokenId` is null where the acting creature is hidden from them. */
  fight?: { active: boolean; round: number; currentTokenId: string | null; combatants: ReadonlyArray<{ tokenId: string; surprised?: boolean }> };
}

/** An effect of the table as the client holds it (EffectView); only `condition` modifiers on the target are read. */
export interface ContextEffect {
  effect: Effect;
  targetTokenId?: string;
  targetCharacterId?: string;
  sourceTokenId?: string;
  sourceCharacterId?: string;
  pending?: boolean;
  hidden?: true;
}

export interface TargetContext {
  /** The target token's disposition as sent; null where unknown (a masked token). */
  disposition: TargetDisposition | null;
  /** "humanoid", from the stat block where the client has it (the GM's); null otherwise. */
  creatureType: string | null;
  /** From the sheet's species where the caller has it, the stat block's size word, else the token's footprint (a 5 ft footprint reads Medium). */
  size: CreatureSize | null;
  /** Feet between the nearest squares (or hexes) the two stand on, height counted; 0 on the same square. */
  distanceFt: number;
  /** The target's conditions, lower case: its token's (DM-only ones left out) and its effects'. */
  conditions: string[];
  tags: ContextTag[];
  /** The mode an attack on this target is made in, the attacker's own conditions and the target's counted. */
  suggestedMode: 'advantage' | 'disadvantage' | 'normal';
  /** Every reason counted: the attacker's conditions ("Poisoned") and the target's ("Target prone"). */
  reasons: RollModeReason[];
  /**
   * What the table's effects on the target give an attack on it ("Target dodging", "Target reckless"), then what a mark
   * on the attacker takes from it (markReasons), then what the attacker's traits do. A trait's reason says what holds (TRAIT_REASONS), never its name: a public roll names its reasons.
   */
  against: RollModeReason[];
  /** The names of the attacker's traits counted in `against` ("Pack Tactics"), for whoever has its stat block: never for a roll's text. */
  traits: string[];
}

/** What a public roll says for an attacker's trait, by what it waits for. */
const TRAIT_REASONS: Partial<Record<ContextTag, string>> = {
  allyNearTarget: 'Ally within 5 ft of the target', vsHurt: 'Target hurt', vsSurprised: 'Target surprised', vsNotActed: 'Target has not acted yet', vsGrappled: 'Target grappled by the attacker',
};
/** What the named trait of an attacker waits for, of those. */
export const traitWaitsFor = (statBlock: unknown, creature: string, name: string): ContextTag | undefined => traitModifiers(statBlock, creature)
  .flatMap(({ effectName, modifier: m }) => (effectName === name && m.kind === 'roll' && m.on.kind === 'attack' ? m.when ?? [] : [])).find((t): t is ContextTag => t in TRAIT_REASONS);

export const SIZES: readonly CreatureSize[] = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
/** Conditions under which a creature cannot act (SRD 5.1: each includes Incapacitated). */
const INCAPACITATING = new Set(['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious']);
const EPS = 1e-6;

const lower = (list: readonly unknown[] | null | undefined): string[] =>
  (list ?? []).filter((c): c is string => typeof c === 'string').map((c) => c.trim().toLowerCase()).filter(Boolean);

/** A token's conditions as counted: DM-only ones taken out, whatever client this runs on. */
function visibleConditions(token: ContextToken): string[] {
  const hidden = new Set(lower(token.hiddenConditions));
  return lower(token.conditions).filter((c) => !hidden.has(c));
}

/** Whether `target` is grappled by `attacker`: an effect that gives the condition and comes from the attacker (a won contest, a hit that grapples). */
const grapples = (attacker: ContextToken, target: ContextToken, effects: readonly ContextEffect[]): boolean => effects.some((v) =>
  (v.sourceTokenId === attacker.id || (!!attacker.characterId && v.sourceCharacterId === attacker.characterId))
  && effectsOn(target, [v]).some((e) => (e.modifiers ?? []).some((m) => m.kind === 'condition' && m.condition === 'grappled')));

/** The table's effects on a token that count; pending and DM-only ones left out. */
export const effectsOn = (token: ContextToken, effects: readonly ContextEffect[]): Effect[] => effects
  .filter((v) => !v.pending && !v.hidden && (v.targetTokenId === token.id || (!!token.characterId && v.targetCharacterId === token.characterId)))
  .map((v) => v.effect);

/** The conditions the table's effects give a token (Hold Person: paralyzed). Magical sleep only where the token has the condition: a creature may be immune to it, which no player is told. */
const effectConditions = (token: ContextToken, effects: readonly ContextEffect[]): string[] =>
  effectsOn(token, effects).flatMap((e) => (e.modifiers ?? []).flatMap((m) => (m.kind === 'condition' && !m.sleep ? [m.condition] : [])));

/** What the Dodge action puts on a creature (services/turnEconomy.ts DODGING_EFFECT). */
export const isDodge = ({ source }: Effect): boolean => source.kind === 'feature' && source.name === 'Dodge';
/**
 * Help against a foe (services/turnEconomy.ts HELPED_AGAINST) serves the ally it is meant for alone, whose token its source names.
 * Where a player is not told whose, it is no creature of theirs.
 */
const helpsAnother = ({ name, source }: Effect, attacker: ContextToken): boolean => source.name === 'Help' && name === 'Helped against' && source.id !== attacker.id;
/** SRD 5.1, Dodge: only "if you can see the attacker". What the conditions the table is sent say of it: a blinded dodger, an invisible attacker (one marked as seeing the invisible sees it). */
const dodgeBlind = (dodger: ContextToken, attacker: ContextToken, effects: readonly ContextEffect[]): boolean =>
  [...visibleConditions(dodger), ...effectConditions(dodger, effects)].includes('blinded')
  || (dodger.seesInvisible !== true && [...visibleConditions(attacker), ...effectConditions(attacker, effects)].includes('invisible'));

/**
 * The reasons the table's effects on a token give an attack on it (Dodging: disadvantage; Reckless: advantage), named
 * "Target <effect>". A modifier's `when` counts as on any roll (effects/evaluate.ts rollReasons): a tag `ctx` says does not
 * hold drops the reason, one it does not know makes it conditional, never counted. One that waits for a state counts while
 * another of these effects puts the token in it (effects/states.ts); a state only the sheet holds is not known here.
 *
 * An aura's counts for attackers on its holder's side, and only while its holder stands on the map openly: as with a DM-only
 * condition, a public roll would tell the table of one that is hidden. Its reason names no aura.
 */
function effectsAgainst(token: ContextToken, effects: readonly ContextEffect[], ctx: Partial<Record<ContextTag, boolean>>, attacker: ContextToken, map: ContextMap): RollModeReason[] {
  const applied = effectsOn(token, effects).filter((e) => (!isDodge(e) || !dodgeBlind(token, attacker, effects)) && !helpsAnother(e, attacker));
  const states = statesOn({ sheet: { conditions: [...visibleConditions(token), ...(isDown(token) ? ['unconscious'] : [])] }, applied });
  return applied.flatMap(({ name, source, modifiers }) => (modifiers ?? []).flatMap((m) => {
    if (m.kind !== 'roll' || m.on.kind !== 'attackAgainst') return [];
    let label = `Target ${name.toLowerCase()}`;
    let holds = ctx;
    if (source.kind === 'area') {
      const holder = map.tokens.find((t) => t.id === auraHolderOf({ source }));
      if (!holder || holder.visible === false || holder.obscured || (holder.layer !== undefined && holder.layer !== 'token')) return [];
      label = 'Target in an aura';
      const [theirs, own] = [sideKnown(holder, map.sides), sideKnown(attacker, map.sides)];
      holds = { ...ctx, notByAuraHolder: holder.id !== attacker.id && (!holder.characterId || holder.characterId !== attacker.characterId), ...(theirs && own && { fromAuraSide: allied(theirs, own) }) };
    }
    return rollReasons(m.on, whileInState([{ source, effectName: name, modifier: m }], states), holds).map((r) => ({ ...r, label }));
  }));
}

/**
 * What a mark on the attacker takes from its attacks on others than who marked it (`notVsMarker`, with `markerWithin5ft` only
 * while that creature can act within 5 feet of it). None where who marked it is not on the map openly for whoever reads this, or is
 * down: a public roll's reason would tell of it. Read here alone, as only an effect of the table says where it comes from.
 */
function markReasons(attacker: ContextToken, target: ContextToken, effects: readonly ContextEffect[], map: ContextMap): RollModeReason[] {
  return effects.filter((v) => effectsOn(attacker, [v]).length > 0).flatMap((v) => {
    const mods = (v.effect.modifiers ?? []).flatMap((m) => (m.kind === 'roll' && m.on.kind === 'attack' && (m.when as readonly string[] | undefined)?.includes('notVsMarker')
      ? [{ source: v.effect.source, effectName: v.effect.name, modifier: m }] : []));
    if (mods.length === 0) return [];
    const marker = map.tokens.find((t) => t.id === (auraHolderOf(v.effect) ?? v.sourceTokenId)) ?? map.tokens.find((t) => !!t.characterId && t.characterId === v.sourceCharacterId);
    if (!marker || !creatureOnMap(marker) || marker.obscured || isDown(marker) || visibleConditions(marker).includes('unconscious')) return [];
    const itself = marker.id === target.id || (!!marker.characterId && marker.characterId === target.characterId);
    // Its holder's own attacks are not hindered, whatever its reach.
    if (auraHolderOf(v.effect) && marker.id === attacker.id) return [];
    return rollReasons({ kind: 'attack' }, mods, { notVsMarker: !itself, markerWithin5ft: canAct(marker) && tokenDistanceFt(marker, attacker, map) <= 5 })
      .map((r) => (auraHolderOf(v.effect) ? { ...r, label: 'In an aura' } : r));
  });
}

/** The first and last whole cell a token's side covers. */
function span(start: number, length: number): [number, number] {
  const first = Math.floor(start + EPS);
  return [first, Math.max(first, Math.ceil(start + Math.max(length, EPS) - EPS) - 1)];
}

function axisSteps(a: [number, number], b: [number, number]): number {
  return Math.max(0, b[0] - a[1], a[0] - b[1]);
}

/**
 * Feet between two tokens: the squares between the nearest cells they cover, in
 * the map's diagonal rule and `feetPerSquare` (as the ruler counts, utils/geometry.ts);
 * on a hex map, hexes between their cells. Elevation counts as a third axis, the larger wins.
 */
export function tokenDistanceFt(a: ContextToken, b: ContextToken, map: ContextMap): number {
  const fps = map.feetPerSquare > 0 ? map.feetPerSquare : 5;
  let flat: number;
  if (map.gridType && isHexGrid({ gridType: map.gridType })) {
    flat = hexDistance(a.position, b.position, {
      width: map.width ?? 0, height: map.height ?? 0, gridSize: map.gridSize ?? 1,
      gridType: map.gridType, gridOffsetX: map.gridOffsetX ?? 0, gridOffsetY: map.gridOffsetY ?? 0,
    }) * fps;
  } else {
    const dx = axisSteps(span(a.position.x, a.size?.width ?? 1), span(b.position.x, b.size?.width ?? 1));
    const dy = axisSteps(span(a.position.y, a.size?.height ?? 1), span(b.position.y, b.size?.height ?? 1));
    flat = calcGridDistance(dx, dy, fps, map.diagonalRule ?? 'flat');
  }
  const up = Math.abs((a.elevation ?? 0) - (b.elevation ?? 0));
  return Math.max(flat, up);
}

/** Whether a token is at 0 hit points, as far as whoever holds it is sent: its hit points, or `down` in their place (utils/tokenMask.ts). */
export function isDown(token: Pick<ContextToken, 'down' | 'hp'>): boolean {
  if (token.down === true) return true;
  const current = (token.hp as { current?: unknown } | null | undefined)?.current;
  return typeof current === 'number' && current <= 0;
}

/**
 * Whether a creature on the attacker's side, other than the attacker, stands within
 * 5 feet of the target and is not incapacitated (Sneak Attack, Pack Tactics). Only tokens the
 * client is sent and that are shown count; neutral sides have no allies here.
 */
export function allyNearTarget(attacker: ContextToken, target: ContextToken, map: ContextMap): boolean {
  const mine = sideKnown(attacker, map.sides);
  return map.tokens.some((t) => t.id !== attacker.id && t.id !== target.id
    && t.type !== 'object' && t.visible !== false && (t.layer === undefined || t.layer === 'token')
    && allied(sideKnown(t, map.sides), mine) && !isDown(t)
    && !visibleConditions(t).some((c) => INCAPACITATING.has(c))
    && tokenDistanceFt(t, target, map) <= 5);
}

/**
 * Whether the target has not taken a turn in this fight yet: the first round, and it stands after the acting creature. No where the acting one is not known.
 * shortcut: a creature that joins later counts as having acted; count each one's turns on the client once a table needs it.
 */
function notActed(target: ContextToken, fight: ContextMap['fight']): boolean {
  if (!fight?.active || fight.round !== 1 || !fight.currentTokenId) return false;
  const at = (id: string) => fight.combatants.findIndex((c) => c.tokenId === id);
  return at(target.id) > at(fight.currentTokenId);
}

/** Whether a creature misses hit points; undefined where whoever holds the token is not sent them. */
export function isHurt(token: Pick<ContextToken, 'hp'>): boolean | undefined {
  const { current, max } = (token.hp ?? {}) as { current?: unknown; max?: unknown };
  return typeof current === 'number' && typeof max === 'number' && max > 0 ? current < max : undefined;
}

/** Whether the players know that the target misses hit points: it is one of theirs, or its hit points are shown. */
const openlyHurt = (target: ContextToken, map: ContextMap): boolean =>
  isHurt(target) === true && (target.showHpBar === true || target.type === 'player' || !!target.controlledBy || sideKnown(target, map.sides) === 'party');

/**
 * What the attacker's traits wait for in this attack (creatureTraits.ts), each as the players may know it: a public d20 tells of it.
 * A creature the DM alone knows to be hurt counts as unhurt. `melee` undefined: not known, and a trait for melee attacks gives nothing.
 */
export function traitFacts(attacker: ContextToken, target: ContextToken, map: ContextMap, effects: readonly ContextEffect[], melee?: boolean): Partial<Record<ContextTag, boolean>> {
  const { fight } = map;
  return {
    allyNearTarget: allyNearTarget(attacker, target, map), vsHurt: openlyHurt(target, map), vsGrappled: grapples(attacker, target, effects), vsNotActed: notActed(target, fight),
    vsSurprised: !!fight?.active && fight.combatants.some((c) => c.tokenId === target.id && c.surprised === true),
    onFirstTurn: !!fight?.active && fight.round === 1 && fight.currentTokenId === attacker.id, ...(melee !== undefined && { byMelee: melee }),
  };
}

/** Whether none of the target's own side that can act stands within 5 feet of it, as far as the client is sent them. */
const standsAlone = (target: ContextToken, map: ContextMap): boolean => !map.tokens.some((t) => t.id !== target.id && creatureOnMap(t) && !isDown(t)
  && allied(sideKnown(t, map.sides), sideKnown(target, map.sides)) && !visibleConditions(t).some((c) => INCAPACITATING.has(c)) && tokenDistanceFt(t, target, map) <= 5);

/** Whether the target is the one creature within 5 feet of the attacker, as far as the client is sent them. A creature of the DM's at 0 hit points is dead and counts for none. */
function aloneWith(attacker: ContextToken, target: ContextToken, map: ContextMap): boolean {
  return tokenDistanceFt(attacker, target, map) <= 5
    && !map.tokens.some((t) => t.id !== attacker.id && t.id !== target.id && creatureOnMap(t) && !(isDown(t) && !t.characterId) && tokenDistanceFt(t, attacker, map) <= 5);
}

/** The size a sheet's species gives it: Small for SRD 5.1's halflings and gnomes, whose tokens fill a square as a Medium creature's do; null for any other. A sheet stores no size. */
export const speciesSize = (species: unknown): CreatureSize | null => (typeof species === 'string' && /\b(halfling|gnome)\b/i.test(species) ? 'Small' : null);

function statBlockType(token: ContextToken): { type: string | null; size: CreatureSize | null } {
  const line = (token.statBlock as { creatureType?: unknown } | null | undefined)?.creatureType;
  if (typeof line !== 'string' || !line.trim()) return { type: null, size: null };
  const words = line.replace(/\(.*\)/, '').replace(/,.*$/, '').trim().split(/\s+/);
  const size = SIZES.find((s) => s.toLowerCase() === words[0]?.toLowerCase()) ?? null;
  const type = (size ? words.slice(1) : words).join(' ').toLowerCase() || null;
  return { type, size };
}

function footprintSize(token: ContextToken, map: Pick<ContextMap, 'feetPerSquare'>): CreatureSize | null {
  const fps = map.feetPerSquare > 0 ? map.feetPerSquare : 5;
  const feet = Math.max(token.size?.width ?? 1, token.size?.height ?? 1) * fps;
  if (!(feet > 0)) return null;
  if (feet < 5) return 'Tiny';
  if (feet < 10) return 'Medium';
  if (feet < 15) return 'Large';
  if (feet < 20) return 'Huge';
  return 'Gargantuan';
}

/** A size so many categories larger, or smaller: no smaller than Tiny, no larger than Gargantuan. */
export const sizeStep = (size: CreatureSize, steps: number): CreatureSize => SIZES[Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(size) + steps))];

/** A creature's own size: its species', its stat block's, else its footprint's. */
export const creatureSize = (token: ContextToken, map: Pick<ContextMap, 'feetPerSquare'>): CreatureSize | null => speciesSize(token.species) ?? statBlockType(token).size ?? footprintSize(token, map);

/** The size a creature has with what the table's effects do to it (`size`). One read off its footprint has it there already (services/effectSize.ts). */
export function sizeWith(token: ContextToken, map: Pick<ContextMap, 'feetPerSquare'>, effects: readonly ContextEffect[]): CreatureSize | null {
  const own = speciesSize(token.species) ?? statBlockType(token).size;
  const steps = effectsOn(token, effects).reduce((sum, e) => (e.modifiers ?? []).reduce((n, m) => (m.kind === 'size' ? n + m.steps : n), sum), 0);
  return own ? sizeStep(own, steps) : footprintSize(token, map);
}

/** Whether an attack is thrown or fired at this distance: a melee weapon that is thrown too is so beyond its reach. */
const isRanged = (attack: AttackReach | undefined, distance: number): boolean => !!attack?.range && (attack.reach === undefined || distance > attack.reach);

/**
 * The context of an attack by `attacker` on `target` on `map` (SRD 5.1):
 * an attack on a prone target has advantage within 5 feet and disadvantage
 * farther away; on a blinded, paralyzed, petrified, restrained, stunned or
 * unconscious target, advantage; on an invisible one, disadvantage. The
 * attacker's own conditions count as rules/fifthEdition.ts rollModeFor has them.
 * The campaign's `conditionsOnRolls` is applied by utils/rollModes.ts targetModeFor. `attack`: its ranges, where they are known.
 */
export function targetContext(
  attacker: ContextToken,
  target: ContextToken,
  map: ContextMap,
  effects: readonly ContextEffect[] = [],
  attack?: AttackReach | null,
): TargetContext {
  const distanceFt = tokenDistanceFt(attacker, target, map);
  const conditions = [...new Set([...visibleConditions(target), ...effectConditions(target, effects)])];
  const tags: ContextTag[] = [];
  if (distanceFt <= 5) tags.push('targetWithin5ft');
  if (allyNearTarget(attacker, target, map)) tags.push('allyNearTarget');
  const named = effectsOn(attacker, effects).flatMap((e) => (e.markTargetId && namesFoe(e) ? [e.markTargetId] : []));
  const isNamed = (t: ContextToken): boolean => named.includes(t.id) || (!!t.characterId && named.includes(t.characterId));
  if (isNamed(target)) tags.push('vsMarked');
  if (named.length > 0 && distanceFt <= 5 && map.tokens.some((t) => t.id !== target.id && isNamed(t) && creatureOnMap(t) && !t.obscured && tokenDistanceFt(t, target, map) <= 5)) tags.push('withMarked');
  if (grapples(attacker, target, effects)) tags.push('vsGrappled');
  if (notActed(target, map.fight)) tags.push('vsNotActed');
  if (aloneWith(attacker, target, map)) tags.push('aloneWithTarget');
  if (map.fight?.active && map.fight.combatants.some((c) => c.tokenId === target.id && c.surprised)) tags.push('vsSurprised');
  const mounted = attacker.mountedOn && !target.mountedOn ? map.tokens.find((t) => t.id === attacker.mountedOn) : undefined;
  const [under, size] = mounted ? [sizeWith(mounted, map, effects), sizeWith(target, map, effects)] : [null, null];
  if (under && size && SIZES.indexOf(size) < SIZES.indexOf(under)) tags.push('vsSmallerThanMount');
  if (isHurt(target)) tags.push('vsHurt');
  if (standsAlone(target, map)) tags.push('vsAlone');
  const own = [...new Set([...visibleConditions(attacker), ...effectConditions(attacker, effects)])];
  const melee = attack && (attack.reach !== undefined || attack.range) ? !isRanged(attack, distanceFt) : undefined;
  if (melee) tags.push('byMelee');
  const holds = { ...(melee !== undefined && { byMelee: melee }), targetWithin5ft: tags.includes('targetWithin5ft'), allyNearTarget: tags.includes('allyNearTarget') };
  const called = (attacker.formStatBlock ? attacker.formName : attacker.name) ?? '';
  const byTrait = traitReasons(attacker.formStatBlock ?? (attacker.characterId ? null : attacker.statBlock), called, { kind: 'attack' }, traitFacts(attacker, target, map, effects, melee));
  const reasonOf = (name: string): string => TRAIT_REASONS[traitWaitsFor(attacker.formStatBlock ?? attacker.statBlock, called, name) ?? 'allyNearTarget']!;
  const against = [...effectsAgainst(target, effects, holds, attacker, map), ...markReasons(attacker, target, effects, map), ...byTrait.map((r) => ({ ...r, label: reasonOf(r.label) }))];
  const ruled = rollModeFor({ kind: 'attack', conditions: own, extra: targetReasons({ conditions, distanceFt, against }) });
  const stat = statBlockType(target);
  return {
    disposition: (target.disposition as TargetDisposition | null | undefined) ?? null,
    creatureType: stat.type,
    size: sizeWith(target, map, effects),
    distanceFt,
    conditions,
    tags,
    suggestedMode: ruled.mode,
    reasons: ruled.reasons,
    against,
    traits: byTrait.map((r) => r.label),
  };
}

/** The reason of an attacker its target does not see for darkness or fog (sightReasons). */
const UNSEEN_BY_TARGET = 'Unseen by the target';
const TARGET_DODGING = 'Target dodging';
/** The reasons without the target's Dodge, which is no help against an attacker it does not see. */
export const withoutDodge = (reasons: readonly RollModeReason[]): RollModeReason[] => reasons.filter((r) => r.label !== TARGET_DODGING);
/** `reasons` of one attack with what the map gives it (`situation`): a Dodge the darkness between the two undoes is left out. */
export const withSituation = (reasons: readonly RollModeReason[], situation: readonly RollModeReason[]): RollModeReason[] =>
  [...(situation.some((r) => r.label === UNSEEN_BY_TARGET) ? withoutDodge(reasons) : reasons), ...situation];

/** The target as an attack roll reads it: its conditions as the client is sent them, and how far it is. */
export interface AttackTarget {
  /** Its token's id and its character's: what is given against one named creature counts for that one alone (effects/states.ts againstFoe). */
  ids?: ReadonlyArray<string | null | undefined>;
  conditions: readonly string[];
  /** Null where unknown: a prone target's reason is then only conditional. */
  distanceFt: number | null;
  /** What the table's effects on the target give an attack on it (TargetContext.against). */
  against?: readonly RollModeReason[];
  /** What the map gives this attack beside the target's conditions: range, a hostile beside the attacker, flanking (attackSituation). */
  situation?: readonly RollModeReason[];
}

/**
 * The reasons a target's conditions give an attack on it (rules/fifthEdition.ts
 * CONDITION_ROLL_EFFECTS, `attackAgainst`), named "Target <condition>":
 * a prone target within 5 feet gives advantage, farther disadvantage. Then
 * what its table effects give (`against`).
 */
export function targetReasons(target: AttackTarget): RollModeReason[] {
  const within5ft = target.distanceFt === null ? undefined : target.distanceFt <= 5;
  const against = target.situation?.some((r) => r.label === UNSEEN_BY_TARGET) ? withoutDodge(target.against ?? []) : target.against ?? [];
  return rollModeFor({ kind: 'attackAgainst', conditions: target.conditions, within5ft }).reasons
    .map((r) => ({ ...r, label: `Target ${r.label.toLowerCase()}` }))
    .concat(against, target.situation ?? []);
}

// ---------------------------------------------------------------------------
// Range, cover and flanking (Mistwarden, 2026-12-14)
// ---------------------------------------------------------------------------

/** Whether a token is a creature the map counts here: on the token layer, shown, no object. */
const creatureOnMap = (t: ContextToken) => t.type !== 'object' && t.visible !== false && (t.layer === undefined || t.layer === 'token');
/** Whether a creature can act: not down and not incapacitated (a condition that includes it, as the client is sent them). */
const canAct = (t: ContextToken) => !isDown(t) && !visibleConditions(t).some((c) => INCAPACITATING.has(c));

/** Whether `other` is hostile to `attacker`: the two are on opposite sides. A neutral or unknown side is no one's enemy here. */
const hostileTo = (attacker: ContextToken, other: ContextToken, { sides }: ContextMap): boolean => opposed(sideKnown(attacker, sides), sideKnown(other, sides));

/** What the map gives one attack on a target, under the campaign's optional rules. */
export interface AttackSituation {
  /** Thrown or fired: a ranged attack. A melee weapon with the thrown property is thrown at a target beyond its reach. */
  ranged: boolean;
  /** Disadvantage at long range, from a hostile beside a ranged attacker, from the scene's conditions; advantage from flanking; what water and sight give (AttackSurroundings). Each a reason the roll counts; a `fail` is a miss. */
  reasons: RollModeReason[];
  /** The cover the map gives the target (Cover on); null where none is worked out. */
  cover: CoverLevel | null;
  /** The ally that flanks the target with the attacker, where one does. */
  flankedWith: ContextToken | null;
  /** Why the attack cannot be made at all from the map's side ("Out of range: 700 ft, long range 600 ft"); null where it can. */
  outOfRange: string | null;
  /** What the attack's features set aside here, with the feature ("No long-range disadvantage (Sharpshooter)"), and what a scene condition only the DM knows of would do; for the menu to say. */
  ignored: string[];
}

/** An area on the map as the client is sent it (types/areas.ts MapArea). */
export interface ContextArea extends AreaSpec {
  element: string;
  effect: string;
  audience: string;
  kind?: string;
  hiddenFromPlayers?: boolean;
  /** The spell it was cast from; none for one drawn by hand. */
  spellId?: string | null;
  followTokenId?: string | null;
}

/** The weapon attack as water reads it (attackAutomation.ts attackerWeapon). */
export interface AttackerWeapon {
  /** The weapon's own name in the SRD's table where it is one (a Trident of Fish Command: trident). */
  name: string;
  /** The attacker's swimming speed, 0 for none; null where it is not known (a form's). */
  swimSpeedFt: number | null;
}

/** What is around the two that the tokens do not say. Left out, neither water nor sight counts. */
export interface AttackSurroundings {
  areas: readonly ContextArea[];
  /** The campaign's table rules; absent, their defaults. */
  rules?: Pick<TableRules, 'waterCombat' | 'areaHit' | 'lineHit'> & Partial<Pick<TableRules, 'rearAdvantage'>>;
  /** How the attacker moves this turn (the turn economy's `moving`). */
  moving?: 'walk' | 'climb' | 'swim' | 'fly' | 'burrow' | null;
  /** Null for an attack water does nothing to: a spell's, or one by a creature it does not hinder. */
  weapon: AttackerWeapon | null;
  /** The table's effects. */
  effects?: readonly ContextEffect[];
  /** The attacker's sheet, for the senses it gives; absent for a creature without one. */
  attackerSheet?: unknown;
  /** A target's sheet, where this screen holds it: what it sees, for whether its Dodge counts against the DM's creature. */
  sheetOf?: (characterId: string) => unknown;
  /** The conditions the attacker's sheet adds to its token's. */
  attackerConditions?: readonly string[];
}

/** The map as the areas' geometry reads it; null where the map's frame is not known. */
export function areaFrameOf(map: ContextMap, rules: Pick<TableRules, 'areaHit' | 'lineHit'>): AreaFrame | null {
  if (!map.gridSize || !map.width || !map.height) return null;
  return {
    width: map.width, height: map.height, gridSize: map.gridSize, gridType: map.gridType ?? 'square', gridOffsetX: map.gridOffsetX ?? 0, gridOffsetY: map.gridOffsetY ?? 0,
    feetPerSquare: map.feetPerSquare > 0 ? map.feetPerSquare : 5, coneRule: 'width-equals-distance', areaHit: rules.areaHit, lineHit: rules.lineHit,
  };
}

/**
 * The areas the whole table is sent: a public roll names its reasons, so one the DM keeps to themselves gives none, nor
 * one that follows a token, which only those who are sent the token have (services/mapAreas.ts followSentTo).
 */
const shownAreas = (areas: readonly ContextArea[]) => areas.filter((a) => a.audience === 'ALL' && !a.hiddenFromPlayers && !a.followTokenId && a.kind !== 'trigger');

/**
 * The areas sight reads for a public reason: the shown ones, and magical darkness or fog on a token the table is sent, where
 * that token stands. One on a token the DM hides, or shows without its identity, gives none: the reason would tell of it.
 */
function sightAreas(areas: readonly ContextArea[], tokens: readonly ContextToken[], frame: AreaFrame): ContextArea[] {
  const borne = areas.filter((a) => a.followTokenId && a.audience === 'ALL' && !a.hiddenFromPlayers && a.kind !== 'trigger' && (a.effect === 'heavilyObscured' || a.effect === 'magicalDarkness')
    && tokens.some((t) => t.id === a.followTokenId && t.visible !== false && !t.obscured && (t.layer === undefined || t.layer === 'token')));
  return [...shownAreas(areas), ...areasAtTokens(borne, tokens, frame)];
}

/** The reason an attack from behind gives (the table rule `rearAdvantage`). */
export const FROM_BEHIND = 'From behind';

/**
 * Whether `attacker` stands behind the way `target` faces: in the quarter circle at its back, its edges included, as its
 * centre sees the attacker's. The three squares behind a creature that faces along the grid.
 */
export function fromBehind(attacker: Pick<ContextToken, 'position' | 'size'>, target: Pick<ContextToken, 'position' | 'size' | 'rotation'>): boolean {
  const centre = (t: Pick<ContextToken, 'position' | 'size'>) => ({ x: t.position.x + (t.size?.width ?? 1) / 2, y: t.position.y + (t.size?.height ?? 1) / 2 });
  const [a, b] = [centre(attacker), centre(target)];
  const [x, y] = [a.x - b.x, a.y - b.y];
  const far = Math.hypot(x, y);
  // A stored position counts y upward, so "up the picture" is +y.
  const turn = ((target.rotation ?? 0) * Math.PI) / 180;
  return far > 0 && Math.sin(turn) * x + Math.cos(turn) * y <= -Math.SQRT1_2 * far + 1e-9;
}

/** The reasons of attackSituation that hold for this target alone; the others hold for the attacker, whoever it attacks. */
export const ABOUT_TARGET: ReadonlySet<string> = new Set(['Long range', 'Flanking', 'Too close for the weapon', 'Target unseen', 'Unseen by the target', FROM_BEHIND]);

/** SRD 5.1, Special Weapons: "You have disadvantage when you use a lance to attack a target within 5 feet of you." */
export const LANCE_TOO_CLOSE = 'Too close for the weapon';
export const isAwkwardLance = (weapon: string | undefined, distanceFt: number): boolean =>
  distanceFt <= 5 && !!weapon && sameWeaponKind(baseWeaponName(weapon), 'lance');

/** Whether a creature is under water: it moves by swimming, or stands, not in the air, in an area of water that no spell made. The server reads it for fire damage (services/immersion.ts). */
export function underWater(token: Pick<ContextToken, 'id' | 'position' | 'size' | 'elevation'>, frame: AreaFrame | null, around: Pick<AttackSurroundings, 'areas' | 'moving'>): boolean {
  if (around.moving === 'swim') return true;
  if (!frame || (token.elevation ?? 0) > 0) return false;
  return shownAreas(around.areas).some((a) => a.element === 'water' && !a.spellId && areaHitsToken(areaPath(a, frame).outline, frame, token, areaHitFor(a, frame)));
}

/** What water does to a weapon attack (worldRules.ts underwaterAttack), as a reason; a miss by itself is a `fail`. */
function waterReason(attacker: ContextToken, frame: AreaFrame | null, attack: AttackReach, at: { ranged: boolean; distance: number }, around: AttackSurroundings): RollModeReason | null {
  const { weapon, rules = TABLE_RULE_DEFAULTS } = around;
  if (!weapon || !rules.waterCombat || !underWater(attacker, frame, around)) return null;
  // Not known whether it swims: nothing is said against it.
  if (!at.ranged && weapon.swimSpeedFt === null) return null;
  const { autoMiss, reason } = underwaterAttack({
    weapon: weapon.name, attack: at.ranged ? 'ranged' : 'melee', swimSpeedFt: weapon.swimSpeedFt, distanceFt: at.distance, normalRangeFt: at.ranged ? attack.range?.normal : null,
  });
  return reason && { label: reason, effect: autoMiss ? 'fail' : 'dis' };
}

/** The attacker whose sheet is at hand: its features and the effects on it say what it senses beside its token. */
interface OwnEyes { id: string; sheet: unknown; effects: readonly ContextEffect[] }

/** The token with the senses its features, its form and the effects on it give (Devil's Sight, a bat's blindsight, True Seeing): each as far as the farthest. */
function withOwnSenses(token: ContextToken, { sheet, effects }: OwnEyes, feetPerSquare: number): ContextToken {
  const given = liveSenses(sheet, effectsOn(token, effects));
  const own = formSensed(token);
  const farther = (own: unknown, feet: number) => Math.max(Number(own) || 0, feet / feetPerSquare);
  return {
    ...own, truesightRadius: farther(own.truesightRadius, given.truesight), blindsightRadius: farther(own.blindsightRadius, given.blindsight),
    ...(given.inDarkness > 0 && { ignoresMagicalDarkness: true, sightRadius: farther(own.sightRadius, given.inDarkness) }),
  };
}

/**
 * Whether one creature sees another past the magical darkness and the fog the whole table is sent, by the map's own rule
 * (visibilityRule.ts); null where there is none. A creature's senses count only where a player holds it: no one else is
 * sent them. Only the attacker whose sheet is at hand (`own`) is also blinded by the darkness it stands in: of anyone else
 * the senses that see through it are not all known here.
 */
function sightPast(frame: AreaFrame | null, areas: readonly ContextArea[], tokens: readonly ContextToken[], own: OwnEyes | null): ((viewer: ContextToken, other: ContextToken) => boolean) | null {
  const dark = frame && areaSightTest(sightAreas(areas, tokens, frame), frame);
  if (!frame || !dark) return null;
  return (viewer, other) => {
    const at = tokenCentre(viewer, frame);
    const mine = !!viewer.controlledBy && viewer.id === own?.id;
    const senses = sensesOf(mine ? withOwnSenses(viewer, own!, frame.feetPerSquare) : viewer.controlledBy ? viewer : {}, frame.gridSize);
    const eyes = { cx: at.x, cy: at.y, sight: { points: [] }, selfPx: 0, ...senses };
    const there = tokenCentre(other, frame);
    return !(mine && darknessBlinds(eyes, there, dark)) && isSeen(there, [eyes], [], true, () => true, dark);
  };
}

/** A creature's conditions as the table is sent them: its token's, its effects', and `more` (its sheet's). */
const shownConditions = (token: ContextToken, effects: readonly ContextEffect[], more?: readonly string[]): ReadonlySet<string> =>
  new Set([...visibleConditions(token), ...effectConditions(token, effects), ...lower(more)]);

/**
 * What sight gives (SRD 5.1, Unseen Attackers and Targets) where magical darkness or fog the whole table is sent hides
 * one of the two: disadvantage on a target the attacker does not see, advantage where the target does not see the attacker. Only for an attacker a player holds: the reason stands in a public roll, and
 * for the DM's creature it would tell the players what it sees and that it is there. What a condition says already (Blinded, Invisible) is not said again.
 */
function sightReasons(attacker: ContextToken, target: ContextToken, sees: ReturnType<typeof sightPast>, own: ReadonlySet<string>, theirs: ReadonlySet<string>): RollModeReason[] {
  if (!sees || !attacker.controlledBy) return [];
  const out: RollModeReason[] = [];
  if (!own.has('blinded') && !theirs.has('invisible') && !sees(attacker, target)) out.push({ label: 'Target unseen', effect: 'dis' });
  if (!theirs.has('blinded') && !own.has('invisible') && !sees(target, attacker)) out.push({ label: UNSEEN_BY_TARGET, effect: 'adv' });
  return out;
}

/**
 * Range, cover and flanking on an attack by `attacker` on `target` (SRD 5.1, "Ranged Attacks", "Cover"; the DMG's
 * flanking variant). `attack` is the weapon's reach and range (effects/attacks.ts attackReach); absent, only cover is
 * worked out (a spell or a stored row whose range is unknown).
 * - Range: beyond long range the attack cannot be made; beyond normal range it has disadvantage, unless a feature sets
 *   that aside (`attackIgnore` longRange).
 * - A ranged attack has disadvantage while a hostile creature that can act and can see the attacker is within 5 feet of it.
 *   One that does not count is not told of. Who sees whom is read from what the players are shown: a neighbour that is
 *   blinded, an attacker that is invisible, magical darkness between them (sightPast).
 * - Cover (rules.cover): from walls and creatures between, the attacker's best corner (optionalRules.ts coverFrom).
 * - Flanking (rules.flanking): a melee attack has advantage when the attacker and an ally that can act are both within
 *   5 feet of the target and on opposite sides or corners of its space. Square grids only.
 * - Water and sight (`around`): waterReason, sightReasons. A miss beyond normal range under water takes the place of the
 *   long range's disadvantage.
 * The caller counts the cover: its bonus is to the target's AC, not to the roll (coverOnAttack).
 */
export function attackSituation(attacker: ContextToken, target: ContextToken, map: ContextMap, attack: AttackReach | undefined, rules: OptionalRules, around?: AttackSurroundings): AttackSituation {
  const distance = tokenDistanceFt(attacker, target, map);
  const ignore = new Set(attack?.ignore ?? []);
  const ranged = isRanged(attack, distance);
  const reasons: RollModeReason[] = [];
  const ignored: string[] = [];
  let outOfRange: string | null = null;
  const frame = around ? areaFrameOf(map, around.rules ?? TABLE_RULE_DEFAULTS) : null;
  const seenBy = around?.attackerSheet === undefined ? null : { id: attacker.id, sheet: around.attackerSheet, effects: around.effects ?? [] };
  const sees = around ? sightPast(frame, around.areas, map.tokens, seenBy) : null;
  const effects = around?.effects ?? [];
  const own = shownConditions(attacker, effects, around?.attackerConditions);
  const water = around && attack ? waterReason(attacker, frame, attack, { ranged, distance }, around) : null;
  if (ranged && attack?.range) {
    if (distance > attack.range.long) outOfRange = `Out of range: ${distance} ft, long range ${attack.range.long} ft`;
    else if (distance > attack.range.normal) {
      if (ignore.has('longRange')) ignored.push('No long-range disadvantage');
      else if (water?.effect !== 'fail') reasons.push({ label: 'Long range', effect: 'dis' });
    }
    const near = !own.has('invisible') && map.tokens.some((t) => {
      if (t.id === attacker.id || !creatureOnMap(t) || !hostileTo(attacker, t, map) || isDown(t) || tokenDistanceFt(attacker, t, map) > 5) return false;
      const theirs = [...shownConditions(t, effects)];
      return !theirs.some((c) => c === 'blinded' || INCAPACITATING.has(c)) && (!sees || sees(t, attacker));
    });
    if (near && ignore.has('hostileNear')) ignored.push('No disadvantage from the hostile within 5 ft');
    else if (near) reasons.push({ label: 'Hostile within 5 ft', effect: 'dis' });
    // The roll names its reasons to the table: a condition the players do not know of is told to the DM and not counted.
    for (const scene of outOfRange ? [] : map.sceneConditions ?? []) {
      // A strong wind hinders shots too.
      if (!scene.effects.includes('rangedDisadvantage') && !scene.effects.includes('strongWind')) continue;
      if (scene.shown === false) ignored.push(`${scene.label} would give disadvantage`);
      else reasons.push({ label: scene.label, effect: 'dis' });
    }
  }
  if (isAwkwardLance(around?.weapon?.name, distance)) reasons.push({ label: LANCE_TOO_CLOSE, effect: 'dis' });
  // Beyond long range the attack cannot be made: nothing more is said of it.
  if (water && !outOfRange) reasons.push(water);
  if (around) reasons.push(...sightReasons(attacker, target, sees, own, shownConditions(target, effects)));
  // The DM's creature in the dark: the public roll does not say so, the DM is told that the Dodge would not count.
  const theirs = target.characterId ? around?.sheetOf?.(target.characterId) : undefined;
  const dodger = around && theirs !== undefined ? sightPast(frame, around.areas, map.tokens, { id: target.id, sheet: theirs, effects }) : sees;
  if (dodger && !attacker.controlledBy && !dodger(target, attacker) && effectsOn(target, effects).some(isDodge)) ignored.push('Dodge would not count: the target does not see the attacker');
  const creatures = map.tokens.filter(creatureOnMap);
  const cover = rules.cover ? coverFrom({ token: attacker }, target, map, map.wallSegments ?? [], creatures) : null;
  let flankedWith: ContextToken | null = null;
  if (rules.flanking && !ranged && attack && distance <= 5 && canAct(attacker)) {
    const mine = sideKnown(attacker, map.sides);
    flankedWith = map.tokens.find((t) => t.id !== attacker.id && t.id !== target.id && creatureOnMap(t)
      && allied(sideKnown(t, map.sides), mine) && canAct(t) && tokenDistanceFt(t, target, map) <= 5 && oppositeAcross(attacker, t, target, map)) ?? null;
    if (flankedWith) reasons.push({ label: 'Flanking', effect: 'adv' });
  }
  // A shape the players are not told apart (obscured) faces nowhere they can see.
  if (around?.rules?.rearAdvantage && !target.obscured && !(map.gridType && isHexGrid({ gridType: map.gridType })) && fromBehind(attacker, target)) reasons.push({ label: FROM_BEHIND, effect: 'adv' });
  return { ranged, reasons, cover, flankedWith, outOfRange, ignored };
}

/** What a cover level does to one attack: the line to show ("Half cover +2 AC"), and whether it stops the attack. Half and three-quarters count for nothing where a feature ignores cover. */
export function coverOnAttack(level: CoverLevel, ignoresCover: boolean): { label: string; acBonus: number; blocks: boolean; ignored: boolean } {
  if (level === 'total') return { label: coverLabel(level), acBonus: 0, blocks: true, ignored: false };
  if (level === 'none') return { label: '', acBonus: 0, blocks: false, ignored: false };
  if (ignoresCover) return { label: '', acBonus: 0, blocks: false, ignored: true };
  return { label: coverLabel(level), acBonus: COVER_BONUS[level], blocks: false, ignored: false };
}

/** Conditions under which a hit from within 5 feet is a critical hit (SRD 5.1, Conditions: Paralyzed, Unconscious). */
const CRIT_WITHIN_5FT = ['paralyzed', 'unconscious'] as const;

/**
 * Why a hit on this target is a critical hit, or null: any attack, a ranged one too, that hits a paralyzed or unconscious creature
 * from within 5 feet of it (SRD 5.1, Conditions). Read from the target's conditions and its distance as the context
 * gives them (a DM-only condition is not counted); an unknown distance is no automatic critical hit.
 */
export function autoCritReason(target: Pick<AttackTarget, 'conditions' | 'distanceFt'>): string | null {
  if (target.distanceFt === null || target.distanceFt > 5) return null;
  const has = lower(target.conditions);
  const condition = CRIT_WITHIN_5FT.find((c) => has.includes(c));
  return condition ? `Target ${condition} within 5 ft` : null;
}

/** A class feature that hangs on the target, and whether it applies to this attack. */
export interface FeatureOnTarget {
  feature: 'Sneak Attack';
  applies: boolean;
  /** "Advantage", "Ally within 5 ft of the target", "Disadvantage", "Nobody else within 5 ft", "No advantage and no ally within 5 ft", "Needs a finesse or a ranged weapon". */
  reason: string;
}

/**
 * The class features on `sheet` that depend on the target, and whether each
 * applies. Sneak Attack (Rogue, SRD 5.1): with advantage on the attack, or
 * with another enemy of the target within 5 feet of it and no disadvantage;
 * with the `sneakAlone` knack also where the target alone is within 5 feet of the attacker.
 * `mode` is the mode the attack is rolled in, the context's own where omitted.
 * The finesse-or-ranged-weapon part is the attack's: `sneakWeapon` is false for a weapon that is neither
 * (effects/attacks.ts canSneakAttack), true or left out where it is, or is not known. Once a turn is the row's to check.
 */
export function appliesOnTarget(sheet: unknown, ctx: TargetContext, mode: TargetContext['suggestedMode'] = ctx.suggestedMode, sneakWeapon?: boolean): FeatureOnTarget[] {
  const out: FeatureOnTarget[] = [];
  if (sheetHasClass(sheet, 'rogue') && !replacedFeatures(sheet).has('rogue:sneak attack')) {
    if (sneakWeapon === false) out.push({ feature: 'Sneak Attack', applies: false, reason: 'Needs a finesse or a ranged weapon' });
    else if (mode === 'advantage') out.push({ feature: 'Sneak Attack', applies: true, reason: 'Advantage' });
    else if (mode === 'disadvantage') out.push({ feature: 'Sneak Attack', applies: false, reason: 'Disadvantage' });
    else if (ctx.tags.includes('allyNearTarget')) out.push({ feature: 'Sneak Attack', applies: true, reason: 'Ally within 5 ft of the target' });
    else if (ctx.tags.includes('aloneWithTarget') && hasKnack(collectModifiers({ sheet }), 'sneakAlone')) out.push({ feature: 'Sneak Attack', applies: true, reason: 'Nobody else within 5 ft' });
    else out.push({ feature: 'Sneak Attack', applies: false, reason: 'No advantage and no ally within 5 ft' });
  }
  return out;
}
