// Added for Mistwarden on 2026-12-14 (page p05b).
// ============================================
// Damage typed by hand (approved ride mock, cards 8 to 12): what a hit is
// made with, the request the server is sent for it, and the result at
// the target as lines (a row per damage type, the old value struck). The form is HitPointsForm.tsx; this file holds no React.
// ============================================

import type { DamageType } from '@/utils/rules/effects/model';
import { fallingDamage } from '@/utils/movementCost';
import { type HitTraits, type PartDefense } from '@/utils/rules/effects/res';
import { DAMAGE_TYPES } from '@/utils/rules/effects/model';
import type { TokenDamageRequest, TokenDefense } from '@/types/effects';
import type { CharacterHpUpdateEvent, CombatState, Token } from '@/types';

export type HpMode = 'damage' | 'heal' | 'temp';
export const TRAITS = ['spell', 'magical', 'silvered', 'adamantine'] as const;
export type Trait = (typeof TRAITS)[number];

/** The weapon picked from the Item Library: its id, name, and what itemHit reads from it. */
export interface HandWeapon { id: string; name: string; type: DamageType | null; traits: HitTraits; symbol?: { src: string; ring: string } }

/**
 * What the hit is made with, as the server works it out (websocket/handlers/damage.ts
 * withTraits): the weapon's traits, and any switch turned on by hand on top. A switch
 * the weapon turns on cannot be turned off while the weapon is sent. A spell's damage is
 * magical, and only as a spell's does its caster's own feature ignore a resistance.
 */
export function hitTraits(weapon: HandWeapon | null, byHand: Record<Trait, boolean>): Record<Exclude<Trait, 'spell'>, boolean> & { spell?: true } {
  return {
    ...(byHand.spell && { spell: true }),
    magical: weapon?.traits.magical === true || byHand.magical || byHand.spell,
    silvered: weapon?.traits.silvered === true || byHand.silvered,
    adamantine: weapon?.traits.adamantine === true || byHand.adamantine,
  };
}

/** The character whose turn it is, as a hit by hand names its attacker: a kill is theirs (the server's `creature.reducedToZero`). */
export interface HandAttacker { characterId: string; name: string }

/**
 * The attacker of damage typed by hand: the character whose turn it is in a fight, unless the hit is on its own token
 * or character. Null out of a fight, on a creature's turn, or with no turn running.
 * shortcut: the attacker is the turn's character, not picked; damage by hand off that character's turn names none.
 */
export function turnAttacker(combat: Pick<CombatState, 'active' | 'currentTokenId' | 'combatants'>, target: Pick<Token, 'id' | 'characterId'>): HandAttacker | null {
  if (!combat.active || !combat.currentTokenId || combat.currentTokenId === target.id) return null;
  const acting = combat.combatants.find((c) => c.tokenId === combat.currentTokenId);
  if (!acting?.characterId || acting.characterId === target.characterId) return null;
  return { characterId: acting.characterId, name: acting.name };
}

/** `token.damage` for a token without a sheet: one part of the typed type, the weapon, the switches, and the attacker where there is one. */
export function tokenDamageRequest(mapId: string, tokenId: string, amount: number, type: DamageType | null, weapon: HandWeapon | null, byHand: Record<Trait, boolean>, attacker?: HandAttacker | null): TokenDamageRequest {
  return { mapId, tokenId, parts: [{ amount, ...(type && { type }) }], ...(weapon && { itemId: weapon.id }), ...hitTraits(weapon, byHand), ...(attacker && { attackerCharacterId: attacker.characterId }) };
}

/** `character.hp.update` for a character's token: the damage as a negative delta, with its type, weapon and switches. */
export function characterDamageRequest(characterId: string, amount: number, type: DamageType, weapon: HandWeapon | null, byHand: Record<Trait, boolean>, attacker?: HandAttacker | null): CharacterHpUpdateEvent {
  return { characterId, delta: -amount, damageType: type, ...(weapon && { itemId: weapon.id }), ...hitTraits(weapon, byHand), ...(attacker && { attackerCharacterId: attacker.characterId }) };
}

const TYPES = DAMAGE_TYPES.join('|');
/** "If the troll takes acid or fire damage", "Whenever the golem is subjected to fire damage", "unless the damage is radiant". */
const GOES_BY_TYPE = new RegExp(`\\b(?:if|when|whenever) the [^.]*\\b(?:takes|is subjected to) [^.]*\\b(?:${TYPES})\\b[^.]*\\bdamage\\b|\\bunless the damage is [^.]*\\b(?:${TYPES})\\b`, 'i');
/** Whether a trait of the stat block goes by the type of the damage the creature takes (Regeneration, Undead Fortitude, an absorption). */
export const traitsGoByType = (statBlock: Token['statBlock']): boolean =>
  (Array.isArray(statBlock?.traits) ? statBlock.traits : []).some((trait) => GOES_BY_TYPE.test(trait.description ?? ''));

const LAST_TYPE_KEY = 'mistwarden-hand-damage-type';

/** The type a hit typed by hand starts with: the last one used on this device, else slashing. */
export function lastDamageType(): DamageType {
  try {
    const stored = localStorage.getItem(LAST_TYPE_KEY);
    return (DAMAGE_TYPES as readonly string[]).includes(stored ?? '') ? (stored as DamageType) : 'slashing';
  } catch {
    return 'slashing';
  }
}

export function rememberDamageType(type: DamageType): void {
  try { localStorage.setItem(LAST_TYPE_KEY, type); } catch { /* private mode: the next form starts with slashing */ }
}

/** One piece of a result line: muted words, an amount in full ink (What), or a damage type with its symbol. */
export type Piece = string | { what: string } | { type: DamageType };

/** One damage type of a hit the defenses changed: what was rolled (`from`) and what arrives (`amount`). */
export interface HitRow { type: DamageType; level: PartDefense['level']; from: number; amount: number }

/** A hit with defenses, as lines: a row per type, the sum that arrives, and the reasons in words, muted. No rows: one short line. */
export interface HitLines { rows: HitRow[]; total: number; reasons: Piece[][] }

/** What a result line shows: words (a heal, a fall, a plain hit) or the lines of a hit the defenses met. */
export type HitResult = Piece[] | HitLines;

/** Why a type was changed: "Resists non-magical, non-silvered weapons", "Immune to fire". */
function reason(p: PartDefense): Piece[] {
  const type = { type: p.type as DamageType };
  switch (p.level) {
    case 'immunity': return ['Immune to ', type, '.'];
    case 'vulnerability': return ['Vulnerable to ', type, '.'];
    case 'both': return ['Resists and is vulnerable to ', type, '.'];
    default: return p.nonmagical ? [`Resists non-magical${p.nonmagical.except ? `, non-${p.nonmagical.except}` : ''} weapons.`] : ['Resists ', type, '.'];
  }
}

/**
 * The lines of a hit by its parts (mock "resisted look"): with a defense met, a row per type (the old value
 * struck, the new in bold), the sum `total`, and a muted reason; without, no rows. A defense that did not
 * hold against this weapon says "Full damage, magical weapon". Where effects are kept by hand (`applied`
 * false) the defenses are said and `total` is what went in.
 */
function hitLines(parts: readonly PartDefense[], total: number, applied: boolean): HitLines {
  const typed = parts.filter((p) => p.type);
  const hit = typed.filter((p) => p.level);
  const reasons = hit.map(reason);
  if (hit.length === 0) {
    const through = typed.find((p) => p.bypassed)?.bypassed;
    if (through) reasons.push([`Full damage, ${through.by} weapon.`]);
  } else if (!applied) reasons.push(['Not applied, effects are kept by hand.']);
  return { rows: hit.length ? typed.map((p) => ({ type: p.type as DamageType, level: p.level, from: p.from, amount: p.amount })) : [], total, reasons };
}

/**
 * The result at the target, after its name: "takes 5" for a plain hit or for a player the campaign shows
 * no defenses, else the lines of the hit (`hitLines`). `amount` is what the target took.
 */
export function hitResult(amount: number, defense: Pick<TokenDefense, 'parts'> | undefined, applied = true): HitResult {
  const lines = defense && hitLines(defense.parts, amount, applied);
  return !lines || (lines.rows.length === 0 && lines.reasons.length === 0) ? [' takes ', { what: String(amount) }] : lines;
}

/** The lines before Apply: the same form as the result, for the parts the client worked out. */
export function previewLines(parts: readonly PartDefense[], applied = true): HitLines {
  return hitLines(parts, parts.reduce((sum, p) => sum + (applied ? p.amount : p.from), 0), applied);
}

/** The dice of a fall of `feet` (utils/movementCost.ts fallingDamage), or the reason there are none. */
export function fallRoll(feet: number): { expression: string } | { error: string } {
  const { expression } = fallingDamage(feet);
  if (!expression) return { error: 'A fall of less than 10 feet deals no damage' };
  return { expression };
}
