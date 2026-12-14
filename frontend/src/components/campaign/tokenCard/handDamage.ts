// Added for Mistwarden on 2026-12-14 (page p05b).
// ============================================
// Damage typed by hand (approved ride mock, cards 8 to 12): what a hit is
// made with, the request the server is sent for it, and the result line at
// the target in words ("Wight resists piercing from non-magical weapons: 10
// becomes 5"). The form is HitPointsForm.tsx; this file holds no React.
// ============================================

import type { DamageType, Effect } from '@/utils/rules/effects/model';
import { fallingDamage } from '@/utils/movementCost';
import { defenseLines, type HitTraits, type PartDefense } from '@/utils/rules/effects/res';
import { DAMAGE_TYPES } from '@/utils/rules/effects/model';
import type { TokenDamageRequest, TokenDefense } from '@/types/effects';
import type { CharacterHpUpdateEvent, CombatState, Token } from '@/types';

export type HpMode = 'damage' | 'heal' | 'temp';
export const TRAITS = ['magical', 'silvered', 'adamantine'] as const;
export type Trait = (typeof TRAITS)[number];

/** The weapon picked from the Item Library: its id, name, and what itemHit reads from it. */
export interface HandWeapon { id: string; name: string; type: DamageType | null; traits: HitTraits }

/**
 * What the hit is made with, as the server works it out (websocket/handlers/damage.ts
 * withTraits): the weapon's traits, and any switch turned on by hand on top. A switch
 * the weapon turns on cannot be turned off while the weapon is sent.
 */
export function hitTraits(weapon: HandWeapon | null, byHand: Record<Trait, boolean>): Record<Trait, boolean> {
  return {
    magical: weapon?.traits.magical === true || byHand.magical,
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
export function tokenDamageRequest(mapId: string, tokenId: string, amount: number, type: DamageType, weapon: HandWeapon | null, byHand: Record<Trait, boolean>, attacker?: HandAttacker | null): TokenDamageRequest {
  return { mapId, tokenId, parts: [{ amount, type }], ...(weapon && { itemId: weapon.id }), ...hitTraits(weapon, byHand), ...(attacker && { attackerCharacterId: attacker.characterId }) };
}

/** `character.hp.update` for a character's token: the damage as a negative delta, with its type, weapon and switches. */
export function characterDamageRequest(characterId: string, amount: number, type: DamageType, weapon: HandWeapon | null, byHand: Record<Trait, boolean>, attacker?: HandAttacker | null): CharacterHpUpdateEvent {
  return { characterId, delta: -amount, damageType: type, ...(weapon && { itemId: weapon.id }), ...hitTraits(weapon, byHand), ...(attacker && { attackerCharacterId: attacker.characterId }) };
}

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
export type Piece = string | { what: string } | { type: DamageType; capital?: true };

const madeWith = (n: NonNullable<PartDefense['nonmagical']>) => ` from non-magical${n.except ? `, non-${n.except === 'silvered' ? 'silvered' : 'adamantine'}` : ''} weapons`;

/** The sentence of one part the defenses changed, after the target's name. */
function changed(p: PartDefense): Piece[] {
  const type = { type: p.type as DamageType };
  const sum: Piece[] = [': ', { what: String(p.from) }, ' becomes ', { what: String(p.amount) }];
  switch (p.level) {
    case 'immunity': return [' is immune to ', type, ', takes ', { what: '0' }];
    case 'vulnerability': return [' is vulnerable to ', type, ...sum];
    case 'both': return [' resists and is vulnerable to ', type, ...sum];
    default: return [' resists ', type, ...(p.nonmagical ? [madeWith(p.nonmagical)] : []), ...sum];
  }
}

/**
 * The result line at the target, after its name (mock ride 6, 7 and 12): "takes 15, no resistance";
 * "resists piercing from non-magical weapons: 11 becomes 5. Radiant 3 in full"; "is immune to fire,
 * takes 0"; "takes 10, the resistance does not apply, magical weapon". Without `defense` (a player the
 * campaign shows no defenses) only the damage taken. Where effects are kept by hand (`applied`
 * false) the defenses are said and the damage went in as typed.
 */
export function hitPieces(amount: number, defense: Pick<TokenDefense, 'parts'> | undefined, applied = true): Piece[] {
  if (!defense) return [' takes ', { what: String(amount) }];
  const parts = defense.parts.filter((p) => p.type);
  const hit = parts.filter((p) => p.level);
  if (hit.length === 0) {
    const through = parts.find((p) => p.bypassed);
    return through?.bypassed
      ? [' takes ', { what: String(amount) }, `, the resistance does not apply, ${through.bypassed.by} weapon`]
      : [' takes ', { what: String(amount) }, ', no resistance'];
  }
  const out: Piece[] = [];
  hit.forEach((p, i) => out.push(...(i > 0 ? ['. Also'] : []), ...changed(p)));
  for (const p of parts.filter((q) => !q.level)) out.push('. ', { type: p.type as DamageType, capital: true }, ' ', { what: String(p.from) }, ' in full');
  if (!applied) out.push('. Not applied, effects are kept by hand: takes ', { what: String(amount) });
  else if (parts.length > 1) out.push('. Takes ', { what: String(amount) });
  return out;
}

/** Why the defense changed the part, after the line: "The Wight resists non-magical, non-silvered piercing". */
function reason(name: string, p: PartDefense): Piece[] {
  const type = { type: p.type as DamageType };
  switch (p.level) {
    case 'immunity': return [` The ${name} is immune to `, type];
    case 'vulnerability': return [` The ${name} is vulnerable to `, type];
    case 'both': return [` The ${name} resists and is vulnerable to `, type];
    default: return [` The ${name} resists ${p.nonmagical ? `non-magical${p.nonmagical.except ? `, non-${p.nonmagical.except}` : ''} ` : ''}`, type];
  }
}

/**
 * The line before Apply (mock ride 12): "Resisted: piercing ×½ (10 → 5). The Wight resists non-magical,
 * non-silvered piercing"; "Full damage, the resistance does not apply, magical weapon"; "Full damage, no
 * resistance". Where effects are kept by hand it says the damage goes in as typed.
 */
export function previewPieces(name: string, parts: readonly PartDefense[], applied = true): Piece[] {
  const typed = parts.filter((p) => p.type);
  const hit = typed.filter((p) => p.level);
  const out: Piece[] = [];
  if (hit.length === 0) {
    const through = typed.find((p) => p.bypassed)?.bypassed;
    out.push({ what: 'Full damage' }, through ? `, the resistance does not apply, ${through.by} weapon` : ', no resistance');
  } else {
    hit.forEach((p, i) => {
      const [mark, rest] = defenseLines([p])[0].split(': ');
      out.push(...(i > 0 ? [' '] : []), { what: `${mark}:` }, ` ${rest}.`, ...reason(name, p));
    });
  }
  if (!applied) out.push('. Not applied, effects are kept by hand');
  return out;
}

/**
 * What a fall puts on the creature once it has taken damage from it: Prone (SRD 5.1, Falling), as a condition
 * effect the DM ends or the creature stands up from (`economy.use` standUp ends it). Until ended by hand.
 */
export const FALL_PRONE_EFFECT: Effect = {
  name: 'Prone',
  source: { kind: 'condition', name: 'Fall' },
  modifiers: [{ kind: 'condition', condition: 'prone' }],
  duration: { until: 'manual' },
  tone: 'harmful',
};

/** The roll of a fall of `feet` at the table: its dice (utils/movementCost.ts fallingDamage) named for the log, or the reason there is none. */
export function fallRoll(name: string, feet: number): { expression: string; purpose: string } | { error: string } {
  const { expression } = fallingDamage(feet);
  if (!expression) return { error: 'A fall of less than 10 feet deals no damage' };
  return { expression, purpose: `${name} Falling Damage (bludgeoning, ${Math.floor(feet)} ft)` };
}
