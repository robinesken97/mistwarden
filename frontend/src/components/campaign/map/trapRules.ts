// Added for Mistwarden on 2026-12-26.
/**
 * The rest of a trap's rules, as the DM sets them in the window behind "More trap rules" (TrapRulesWindow.tsx), and what
 * they add to a trigger's `area:add` (backend validators/areas.ts, which holds the rules checked here before it is sent).
 */

import { AREA_LIMITS, type AreaConditionLasts, type DamageOnSave, type TrapAttackTargets, type TriggerOn } from '@/constants/areaLimits';
import type { NewArea } from '@/types/areas';
import type { WallSegment } from '@/types/walls';
import type { AbilityKey } from '@/utils/rules/fifthEdition';
import { formatModifier } from '@/utils/rules/fifthEdition';
import type { DamageType, EffectCondition } from '@/utils/rules/effects/model';

export interface TrapRules {
  attacks: boolean;
  attack: { bonus: number; count: number; targets: TrapAttackTargets; rangeFt: number };
  /** What a passed save leaves of the damage and of the extra damage. */
  onSave: DamageOnSave;
  extraDice: string;
  extraType: DamageType;
  extraOnSave: DamageOnSave;
  /** The condition a failed save gives, how long it lasts, and the one that comes whatever the save says. */
  condition: EffectCondition | null;
  lasts: Extract<AreaConditionLasts, 'removed' | 'rounds' | 'save'>;
  rounds: number;
  lastsSave: AbilityKey;
  always: EffectCondition | null;
  escapeAbility: AbilityKey | null;
  escapeDc: number;
  setOffBy: TriggerOn;
  doorId: string | null;
  /** 0: only who set it off. */
  burstFt: number;
  spellName: string;
  spellLevel: number;
  glyphSlot: number;
}

/** A trap with none of it: what it sends is nothing. */
export const NO_TRAP_RULES: TrapRules = {
  attacks: false, attack: { bonus: 8, count: 1, targets: 'trigger', rangeFt: 20 },
  onSave: 'half', extraDice: '', extraType: 'poison', extraOnSave: 'half',
  condition: null, lasts: 'removed', rounds: 10, lastsSave: 'con', always: null, escapeAbility: null, escapeDc: 10,
  setOffBy: 'enter', doorId: null, burstFt: 0, spellName: '', spellLevel: 1, glyphSlot: AREA_LIMITS.minGlyphSlotLevel,
};

/** Dice, or a whole number (the server's TRAP_DAMAGE). */
const TRAP_DAMAGE = /^(?:[1-9]\d?d(4|6|8|10|12|20)([+-]\d{1,2})?|[1-9]\d?)$/;
const typed = (dice: string) => dice.trim().toLowerCase();
/** Attacks at random creatures pick their own targets within their range: such a trap has no burst. */
export const hasBurst = (r: TrapRules) => !(r.attacks && r.attack.targets === 'random');
/** The spell level a glyph of this slot may hold. */
export const spellLevelMax = (glyphSlot: number) => Math.max(AREA_LIMITS.maxStoredSpellLevel, glyphSlot);

/** What the card says of a trap that these rules lean on. */
export interface TrapCard { deals: boolean; saveAbility: AbilityKey | null; saveDc: number | null; fallFt: number | null }

/** Why the trap cannot be placed like this, as a sentence, or null. */
export function trapRulesProblem(r: TrapRules, card: Pick<TrapCard, 'saveAbility' | 'saveDc' | 'fallFt'>): string | null {
  if (r.attacks && card.fallFt !== null) return 'A trap that attacks drops nobody. Take the fall out, or place the pit as a trap of its own.';
  if (typed(r.extraDice) && !TRAP_DAMAGE.test(typed(r.extraDice))) return 'Type the extra damage as 2d6, or leave it empty.';
  if (r.condition && (!card.saveAbility || card.saveDc === null)) return 'A condition on a failed save needs the save and its DC on the card.';
  if (r.setOffBy === 'door' && !r.doorId) return 'Choose the door that sets it off.';
  return null;
}

/** What the rules add to the trigger; only what was set, so the usual trap is sent as ever. */
export function trapRuleFields(r: TrapRules, card: Pick<TrapCard, 'deals' | 'saveAbility'>): Partial<NewArea> {
  const extra = typed(r.extraDice);
  const spell = r.spellName.trim();
  return {
    ...(r.attacks && { attack: { bonus: r.attack.bonus, count: r.attack.count, targets: r.attack.targets, ...(r.attack.targets === 'random' && { rangeFt: r.attack.rangeFt }) } }),
    ...(card.deals && card.saveAbility && r.onSave !== 'half' && { damageOnSave: r.onSave }),
    ...(extra && { extraDamage: extra, extraDamageType: r.extraType, ...(card.saveAbility && r.extraOnSave !== 'half' && { extraDamageOnSave: r.extraOnSave }) }),
    ...(r.condition && { condition: r.condition, conditionLasts: r.lasts, ...(r.lasts === 'rounds' && { conditionRounds: r.rounds }), ...(r.lasts === 'save' && { conditionSave: r.lastsSave }) }),
    ...(r.always && { conditionAlways: r.always }),
    ...((r.condition || r.always) && r.escapeAbility && { escapeAbility: r.escapeAbility, escapeDc: r.escapeDc }),
    ...(r.setOffBy !== 'enter' && { triggerOn: r.setOffBy, ...(r.setOffBy === 'door' && { triggerDoorId: r.doorId }) }),
    ...(hasBurst(r) && r.burstFt > 0 && { burstFt: r.burstFt }),
    ...(spell && { storedSpellName: spell, storedSpellLevel: Math.min(r.spellLevel, spellLevelMax(r.glyphSlot)), ...(r.glyphSlot > AREA_LIMITS.minGlyphSlotLevel && { glyphSlotLevel: r.glyphSlot }) }),
  };
}

// ── What is set, in a few words ──

export const attackWords = (r: TrapRules): string => (r.attacks ? `${formatModifier(r.attack.bonus)}, ${r.attack.count}${r.attack.targets === 'random' ? ' at random' : ''}` : 'none');
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const extraWords = (r: TrapRules): string => (typed(r.extraDice) ? `${typed(r.extraDice)} ${capital(r.extraType)}` : 'none');
export const conditionWords = (r: TrapRules): string => {
  const names = [r.condition, r.always].filter(Boolean).map((c) => capital(c!)).join(', ');
  return names ? `${names}${r.escapeAbility ? `, DC ${r.escapeDc} ${r.escapeAbility.toUpperCase()}` : ''}` : 'none';
};
export const setOffWords = (r: TrapRules): string =>
  `${{ enter: 'stepping on it', door: 'a door', manual: 'by hand' }[r.setOffBy]}${hasBurst(r) && r.burstFt > 0 ? `, ${r.burstFt}\u00a0ft\u00a0burst` : ''}`;
export const spellWords = (r: TrapRules): string => r.spellName.trim() || 'none';

/** The row's second line: what is set, else what the window holds. */
export function trapRulesLine(r: TrapRules, saves: boolean): string {
  const set = [
    r.attacks && `attack ${formatModifier(r.attack.bonus)}`,
    saves && r.onSave !== 'half' && (r.onSave === 'none' ? 'no damage on a save' : 'full damage on a save'),
    typed(r.extraDice) && extraWords(r),
    r.condition && capital(r.condition), r.always && capital(r.always),
    r.setOffBy !== 'enter' && setOffWords({ ...r, burstFt: 0 }),
    hasBurst(r) && r.burstFt > 0 && `burst ${r.burstFt} ft`,
    r.spellName.trim(),
  ].filter(Boolean).join(', ');
  return set ? set.charAt(0).toUpperCase() + set.slice(1) : 'Attack, condition, set off by, stored spell';
}

/** The doors of a map a trap can be set on, each by its number and the square it stands at: a door has no name. */
export function trapDoors(walls: readonly WallSegment[], grid: { gridSize: number; gridOffsetX?: number | null; gridOffsetY?: number | null }): Array<{ id: string; name: string }> {
  const square = (at: number, offset: number | null | undefined) => Math.floor((at - (offset ?? 0)) / grid.gridSize) + 1;
  return walls.filter((w) => w.type.startsWith('door-')).map((w, i) => ({
    id: w.id, name: `Door ${i + 1} at ${square((w.x1 + w.x2) / 2, grid.gridOffsetX)}, ${square((w.y1 + w.y2) / 2, grid.gridOffsetY)}`,
  }));
}
