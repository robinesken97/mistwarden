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
 */

import type { CampaignMap, Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { calcGridDistance } from '../geometry';
import { hexDistance, isHexGrid } from '../tokenCentre';
import type { ContextTag } from './effects/model';
import { rollModeFor, sheetHasClass, type RollModeReason } from './fifthEdition';

export type TargetDisposition = 'friendly' | 'neutral' | 'hostile';
/** SRD 5.1 size categories. */
export type CreatureSize = 'Tiny' | 'Small' | 'Medium' | 'Large' | 'Huge' | 'Gargantuan';

/** The fields of a token the context reads; a sent `Token` will do. */
export type ContextToken = Pick<Token, 'id' | 'position' | 'size' | 'conditions'>
  & Partial<Pick<Token, 'characterId' | 'disposition' | 'type' | 'layer' | 'visible' | 'statBlock' | 'hiddenConditions' | 'elevation' | 'hp' | 'down'>>;

/** The fields of a map the context reads. Grid fields absent mean a square grid with no offset. */
export type ContextMap = Pick<CampaignMap, 'feetPerSquare'>
  & Partial<Pick<CampaignMap, 'diagonalRule' | 'gridType' | 'width' | 'height' | 'gridSize' | 'gridOffsetX' | 'gridOffsetY'>>
  & { tokens: readonly ContextToken[] };

/** An effect of the table as the client holds it; only `condition` modifiers on the target are read. */
export type ContextEffect = Pick<EffectView, 'effect'> & Partial<Pick<EffectView, 'targetTokenId' | 'targetCharacterId' | 'pending' | 'hidden'>>;

export interface TargetContext {
  /** The target token's disposition as sent; null where unknown (a masked token). */
  disposition: TargetDisposition | null;
  /** "humanoid", from the stat block where the client has it (the GM's); null otherwise. */
  creatureType: string | null;
  /** From the stat block's size word, else the token's footprint (a 5 ft footprint reads Medium). */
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
  /** What the table's effects on the target give an attack on it ("Target dodging", "Target reckless"). */
  against: RollModeReason[];
}

const SIZES: readonly CreatureSize[] = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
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

/** The conditions the table's effects give a token (Hold Person: paralyzed); pending and DM-only effects left out. */
function effectConditions(token: ContextToken, effects: readonly ContextEffect[]): string[] {
  const out: string[] = [];
  for (const view of effects) {
    if (view.pending || view.hidden) continue;
    const on = view.targetTokenId === token.id || (!!token.characterId && view.targetCharacterId === token.characterId);
    if (!on) continue;
    for (const mod of view.effect.modifiers ?? []) if (mod.kind === 'condition') out.push(mod.condition);
  }
  return out;
}

/** The reasons the table's effects on a token give an attack on it (Dodging: disadvantage; Reckless: advantage), named "Target <effect>"; pending and DM-only effects left out. */
function effectsAgainst(token: ContextToken, effects: readonly ContextEffect[]): RollModeReason[] {
  return effects.flatMap((view) => {
    if (view.pending || view.hidden) return [];
    if (view.targetTokenId !== token.id && !(token.characterId && view.targetCharacterId === token.characterId)) return [];
    return (view.effect.modifiers ?? []).flatMap((m): RollModeReason[] => (m.kind === 'roll' && m.on.kind === 'attackAgainst' ? [{ label: `Target ${view.effect.name.toLowerCase()}`, effect: m.mode }] : []));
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

/** Which side a token is on: its disposition, or friendly for a player's token with none. */
function side(token: ContextToken): TargetDisposition | null {
  if (token.disposition) return token.disposition as TargetDisposition;
  return token.type === 'player' ? 'friendly' : null;
}

function isDown(token: ContextToken): boolean {
  if (token.down === true) return true;
  const current = (token.hp as { current?: unknown } | null | undefined)?.current;
  return typeof current === 'number' && current <= 0;
}

/**
 * Whether a creature on the attacker's side, other than the attacker, stands within
 * 5 feet of the target and is not incapacitated (Sneak Attack). Only tokens the
 * client is sent and that are shown count; neutral sides have no allies here.
 */
export function allyNearTarget(attacker: ContextToken, target: ContextToken, map: ContextMap): boolean {
  const mine = side(attacker);
  if (!mine || mine === 'neutral') return false;
  return map.tokens.some((t) => t.id !== attacker.id && t.id !== target.id
    && t.type !== 'object' && t.visible !== false && (t.layer === undefined || t.layer === 'token')
    && side(t) === mine && !isDown(t)
    && !visibleConditions(t).some((c) => INCAPACITATING.has(c))
    && tokenDistanceFt(t, target, map) <= 5);
}

function statBlockType(token: ContextToken): { type: string | null; size: CreatureSize | null } {
  const line = (token.statBlock as { creatureType?: unknown } | null | undefined)?.creatureType;
  if (typeof line !== 'string' || !line.trim()) return { type: null, size: null };
  const words = line.replace(/\(.*\)/, '').replace(/,.*$/, '').trim().split(/\s+/);
  const size = SIZES.find((s) => s.toLowerCase() === words[0]?.toLowerCase()) ?? null;
  const type = (size ? words.slice(1) : words).join(' ').toLowerCase() || null;
  return { type, size };
}

function footprintSize(token: ContextToken, map: ContextMap): CreatureSize | null {
  const fps = map.feetPerSquare > 0 ? map.feetPerSquare : 5;
  const feet = Math.max(token.size?.width ?? 1, token.size?.height ?? 1) * fps;
  if (!(feet > 0)) return null;
  if (feet < 5) return 'Tiny';
  if (feet < 10) return 'Medium';
  if (feet < 15) return 'Large';
  if (feet < 20) return 'Huge';
  return 'Gargantuan';
}

/**
 * The context of an attack by `attacker` on `target` on `map` (SRD 5.1):
 * an attack on a prone target has advantage within 5 feet and disadvantage
 * farther away; on a blinded, paralyzed, petrified, restrained, stunned or
 * unconscious target, advantage; on an invisible one, disadvantage. The
 * attacker's own conditions count as rules/fifthEdition.ts rollModeFor has them.
 * The campaign's `conditionsOnRolls` is applied by utils/rollModes.ts targetModeFor.
 */
export function targetContext(
  attacker: ContextToken,
  target: ContextToken,
  map: ContextMap,
  effects: readonly ContextEffect[] = [],
): TargetContext {
  const distanceFt = tokenDistanceFt(attacker, target, map);
  const conditions = [...new Set([...visibleConditions(target), ...effectConditions(target, effects)])];
  const tags: ContextTag[] = [];
  if (distanceFt <= 5) tags.push('targetWithin5ft');
  if (allyNearTarget(attacker, target, map)) tags.push('allyNearTarget');
  const own = [...new Set([...visibleConditions(attacker), ...effectConditions(attacker, effects)])];
  const against = effectsAgainst(target, effects);
  const ruled = rollModeFor({ kind: 'attack', conditions: own, extra: targetReasons({ conditions, distanceFt, against }) });
  const stat = statBlockType(target);
  return {
    disposition: (target.disposition as TargetDisposition | null | undefined) ?? null,
    creatureType: stat.type,
    size: stat.size ?? footprintSize(target, map),
    distanceFt,
    conditions,
    tags,
    suggestedMode: ruled.mode,
    reasons: ruled.reasons,
    against,
  };
}

/** The target as an attack roll reads it: its conditions as the client is sent them, and how far it is. */
export interface AttackTarget {
  conditions: readonly string[];
  /** Null where unknown: a prone target's reason is then only conditional. */
  distanceFt: number | null;
  /** What the table's effects on the target give an attack on it (TargetContext.against). */
  against?: readonly RollModeReason[];
}

/**
 * The reasons a target's conditions give an attack on it (rules/fifthEdition.ts
 * CONDITION_ROLL_EFFECTS, `attackAgainst`), named "Target <condition>":
 * a prone target within 5 feet gives advantage, farther disadvantage. Then
 * what its table effects give (`against`).
 */
export function targetReasons(target: AttackTarget): RollModeReason[] {
  const within5ft = target.distanceFt === null ? undefined : target.distanceFt <= 5;
  return rollModeFor({ kind: 'attackAgainst', conditions: target.conditions, within5ft }).reasons
    .map((r) => ({ ...r, label: `Target ${r.label.toLowerCase()}` }))
    .concat(target.against ?? []);
}

/** Conditions under which a hit from within 5 feet is a critical hit (SRD 5.1, Conditions: Paralyzed, Unconscious). */
const CRIT_WITHIN_5FT = ['paralyzed', 'unconscious'] as const;

/**
 * Why a hit on this target is a critical hit, or null: a melee attack that hits a paralyzed or unconscious creature
 * from within 5 feet of it (SRD 5.1, Conditions). Read from the target's conditions and its distance as the context
 * gives them (a DM-only condition is not counted); an unknown distance is no automatic critical hit.
 */
export function autoCritReason(target: Pick<AttackTarget, 'conditions' | 'distanceFt'>, melee: boolean): string | null {
  if (!melee || target.distanceFt === null || target.distanceFt > 5) return null;
  const has = lower(target.conditions);
  const condition = CRIT_WITHIN_5FT.find((c) => has.includes(c));
  return condition ? `Target ${condition} within 5 ft` : null;
}

/** A class feature that hangs on the target, and whether it applies to this attack. */
export interface FeatureOnTarget {
  feature: 'Sneak Attack';
  applies: boolean;
  /** "Advantage", "Ally within 5 ft of the target", "Disadvantage", "No advantage and no ally within 5 ft". */
  reason: string;
}

/**
 * The class features on `sheet` that depend on the target, and whether each
 * applies. Sneak Attack (Rogue, SRD 5.1): with advantage on the attack, or
 * with another enemy of the target within 5 feet of it and no disadvantage.
 * `mode` is the mode the attack is rolled in, the context's own where omitted.
 * The finesse-or-ranged-weapon and once-a-turn parts are the attack row's to check
 * (effects/attacks.ts riders), not the target's.
 */
export function appliesOnTarget(sheet: unknown, ctx: TargetContext, mode: TargetContext['suggestedMode'] = ctx.suggestedMode): FeatureOnTarget[] {
  const out: FeatureOnTarget[] = [];
  if (sheetHasClass(sheet, 'rogue')) {
    if (mode === 'advantage') out.push({ feature: 'Sneak Attack', applies: true, reason: 'Advantage' });
    else if (mode === 'disadvantage') out.push({ feature: 'Sneak Attack', applies: false, reason: 'Disadvantage' });
    else if (ctx.tags.includes('allyNearTarget')) out.push({ feature: 'Sneak Attack', applies: true, reason: 'Ally within 5 ft of the target' });
    else out.push({ feature: 'Sneak Attack', applies: false, reason: 'No advantage and no ally within 5 ft' });
  }
  return out;
}
