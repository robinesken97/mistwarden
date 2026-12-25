// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * A generic aura (model.ts `aura` with `grants`): whom it reaches, and what a
 * creature in it carries, as data. The map's zones put the result on each
 * creature inside as an area row and take it off as it leaves or the aura
 * ends (services/areaZones.ts); nothing here names a feature or a spell, an
 * instance maps one onto these grants.
 */

import { formulaValue } from './formula';
import { AURA_SAVE_CONDITIONS, type AuraGrants, type AuraReach, type Effect, type Modifier, type TurnHook } from './model';

/** What a creature in a generic aura carries: its modifiers and turn hooks; `holderHooks` go on the holder's own row alone. */
export interface AuraGrantEffect { modifiers: Modifier[]; hooks: TurnHook[]; holderHooks: TurnHook[] }

/**
 * Whether a generic aura reaches a creature: its holder unless it reaches enemies only, and else by side
 * (`sameSide`: the creature is on the holder's side). Allies where `reach` is absent.
 */
export function auraReaches(reach: AuraReach | undefined, sameSide: boolean, isHolder: boolean): boolean {
  if (isHolder) return reach !== 'enemies';
  if (reach === 'all') return true;
  return reach === 'enemies' ? !sameSide : sameSide;
}

/**
 * The grants as modifiers and hooks. Formulas (a heal's dice count, the hit
 * points a creature at 0 regains) are read off the holder's sheet now, so the
 * row carries plain numbers.
 */
export function auraGrantEffect(grants: AuraGrants, holder: unknown): AuraGrantEffect {
  const modifiers: Modifier[] = [];
  const hooks: TurnHook[] = [];
  const holderHooks: TurnHook[] = [];
  if (grants.resist?.length) modifiers.push({ kind: 'resist', damage: [...grants.resist], level: 'resistance', ...(grants.fromSpells && { fromSpells: true as const }) });
  if (grants.conditionImmunity?.length) modifiers.push({ kind: 'conditionImmunity', conditions: [...grants.conditionImmunity] });
  const adv = grants.saveAdvantage;
  if (adv === 'all') modifiers.push({ kind: 'roll', on: { kind: 'save' }, mode: 'adv', ...(grants.heard && { when: ['hears'] }) });
  else if (adv === 'spells') modifiers.push({ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsSpell', ...(grants.heard ? ['hears' as const] : [])] });
  else for (const c of adv ?? []) if (AURA_SAVE_CONDITIONS[c]) modifiers.push({ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: [AURA_SAVE_CONDITIONS[c], ...(grants.heard ? ['hears' as const] : [])] });
  if (grants.weaponDie) modifiers.push({ kind: 'rider', rider: { dice: { count: grants.weaponDie.dice.count, sides: grants.weaponDie.dice.sides }, type: grants.weaponDie.type } });
  if (grants.hpMaxKept) modifiers.push({ kind: 'hpMaxKept' });
  if (grants.zeroHpRegain !== undefined) {
    const amount = Math.max(0, formulaValue(grants.zeroHpRegain, holder));
    if (amount > 0) hooks.push({ at: 'turnStart', of: 'target', action: { heal: amount }, atZeroHp: true });
  }
  if (grants.healPrompt) {
    const count = Math.max(1, formulaValue(grants.healPrompt.dice.count, holder));
    const how = grants.healPrompt.action === 'bonus' ? 'As a bonus action' : 'As an action';
    holderHooks.push({ at: 'turnStart', of: 'target', action: { prompt: `${how}, one creature in the aura can regain ${count}d${grants.healPrompt.dice.sides} hit points.` } });
  }
  return { modifiers, hooks, holderHooks };
}

/** Whether an effect gives an aura of any kind: its holder radiates it while the effect is in force. */
export const effectGivesAura = (effect: Pick<Effect, 'modifiers'>): boolean => effect.modifiers.some((m) => m.kind === 'aura');

/**
 * Whether an aura may begin or end as this effect does: it gives one, or it puts its creature in a state (`inState`,
 * states.ts), which an aura of that creature's features may wait for. Such an effect has no modifiers of its own.
 */
export const effectTouchesAura = (effect: Pick<Effect, 'modifiers' | 'inState'>): boolean => effectGivesAura(effect) || effect.inState !== undefined;
