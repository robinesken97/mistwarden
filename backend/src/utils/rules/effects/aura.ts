// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * A generic aura (model.ts `aura` with `grants`): whom it reaches, and what a
 * creature in it carries, as data. The map's zones put the result on each
 * creature inside as an area row and take it off as it leaves or the aura
 * ends (services/areaZones.ts); nothing here names a feature or a spell, an
 * instance maps one onto these grants.
 */

import { fifthEditionSpellSaveDC } from '../fifthEdition';
import { withSpellAbility } from '../spellAbility';
import { formulaValue } from './formula';
import { AURA_SAVE_CONDITIONS, type AbilityKey, type AuraGrants, type AuraReach, type DiceFormula, type Effect, type Formula, type Modifier, type TurnHook, type When } from './model';

/** What a creature in a generic aura carries: its modifiers and turn hooks; `holderHooks` go on the holder's own row alone. */
export interface AuraGrantEffect { modifiers: Modifier[]; hooks: TurnHook[]; holderHooks: TurnHook[]; /** It harms who is in it. */ harmful?: true }

/** The token an aura's row comes from, by the id of its source (`aura:<map>:<token>:<key>`); undefined for any other effect. */
export const auraHolderOf = (effect: Pick<Effect, 'source'>): string | undefined => (effect.source.kind === 'area' ? /^aura:[^:]*:([^:]+):/.exec(effect.source.id ?? '')?.[1] : undefined);

/** Dice with their count read off the holder's sheet; a plain formula as its number. */
const worked = (value: DiceFormula, holder: unknown): DiceFormula => ({ count: Math.min(20, Math.max(0, formulaValue(value.count, holder))), sides: value.sides });
const isDice = (value: Formula | DiceFormula): value is DiceFormula => typeof value === 'object' && 'sides' in value && 'count' in value;
const some = (value: number | DiceFormula): boolean => (typeof value === 'number' ? value : (value.count as number)) > 0;

export type Side = 'party' | 'hostile' | 'neutral';
/** What of a token says whose side it is on. */
export interface Sided { type?: string; disposition?: unknown; characterId?: string | null }
/**
 * A token's side, the one rule for auras, features, hiding and surprise: the party's where a player controls it (`played`), else as
 * its disposition says. With none set (a character's token carries none) a player's kind of token is the party's, unless its sheet is
 * marked an NPC's (`npc`): the app places every sheet as that kind, a villain's too. Any other creature is hostile. An object that
 * nobody controls and whose disposition says nothing is on no side (null): nobody's ally and nobody's enemy.
 */
export function sideOf(token: Sided, by: { played: boolean; npc: boolean }): Side | null {
  if (by.played) return 'party';
  if (token.disposition === 'friendly') return 'party';
  if (token.disposition === 'hostile' || token.disposition === 'neutral') return token.disposition;
  if (token.type === 'object') return null;
  // An older token carries no type: one with a sheet is a player's.
  const type = token.type ?? (token.characterId ? 'player' : 'npc');
  return type === 'player' && !by.npc ? 'party' : 'hostile';
}
/**
 * The side of a token as far as it is known here: as told (`sides`, by token id), else as the token itself says. Null where that hangs
 * on whether its sheet is an NPC's, which a player's page is never told, and of an obscured creature, whose copy says nothing; also of what is on no side.
 */
export function sideKnown(token: Sided & { id?: string; controlledBy?: string | null; obscured?: boolean }, sides?: ReadonlyMap<string, Side>): Side | null {
  const told = token.id === undefined ? undefined : sides?.get(token.id);
  if (told) return told;
  if (token.obscured === true && !token.controlledBy && !token.disposition) return null;
  const as = (npc: boolean) => sideOf(token, { played: !!token.controlledBy, npc });
  return as(true) === as(false) ? as(true) : null;
}
/** Whether two sides are a threat to each other, and whether they are one: a neutral creature is nobody's enemy and nobody's ally. */
export const opposed = (a: Side | null | undefined, b: Side | null | undefined): boolean => !!a && !!b && a !== b && a !== 'neutral' && b !== 'neutral';
export const allied = (a: Side | null | undefined, b: Side | null | undefined): boolean => !!a && a === b && a !== 'neutral';

/**
 * Whether a generic aura reaches a creature: its holder unless it reaches enemies or the others only, a neutral creature where it reaches all or the others,
 * and else by side. Allies where `reach` is absent.
 */
export function auraReaches(reach: AuraReach | undefined, creature: Side | undefined, holder: Side | undefined, isHolder: boolean): boolean {
  if (isHolder) return reach !== 'enemies' && reach !== 'others';
  if (reach === 'all' || reach === 'others') return true;
  return reach === 'enemies' ? opposed(creature, holder) : allied(creature, holder);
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
  if (grants.cover) modifiers.push({ kind: 'cover', level: grants.cover });
  const attacked = grants.attackedAdvantage;
  if (attacked) modifiers.push({ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv', when: ['fromAuraSide', ...(attacked !== true && attacked.notOwn ? ['notByAuraHolder' as const] : []), ...(attacked !== true && attacked.melee ? ['byMelee' as const] : [])] });
  if (grants.attackOthersDisadvantage) modifiers.push({ kind: 'roll', on: { kind: 'attack' }, mode: 'dis', when: ['notVsMarker'] });
  const dis = grants.saveDisadvantage;
  if (dis) {
    const { abilities, ofHolder, spells, damage }: Exclude<typeof dis, 'all' | AbilityKey[]> = dis === 'all' ? {} : Array.isArray(dis) ? { abilities: dis } : dis;
    // One modifier for each ability and type: any of them will do.
    for (const ability of abilities ?? [undefined]) for (const type of damage ?? [undefined]) {
      const when: When = [...(ofHolder ? ['vsAuraHolder' as const] : []), ...(spells ? ['vsSpell' as const] : []), ...(type ? [`vsDamage:${type}` as const] : [])];
      modifiers.push({ kind: 'roll', on: { kind: 'save', ...(ability && { ability }) }, mode: 'dis', ...(when.length > 0 && { when }) });
    }
  }
  const initiative = grants.initiative === undefined ? 0 : formulaValue(grants.initiative, holder);
  if (initiative) modifiers.push({ kind: 'bonus', target: 'initiative', amount: initiative });
  if (grants.speed === 0) modifiers.push({ kind: 'speedScale', factor: 0 });
  else if (grants.speed) {
    const speed = Math.max(0, formulaValue(grants.speed.turnStart, holder));
    if (speed > 0) hooks.push({ at: 'turnStart', of: 'target', action: { speed } });
  }
  for (const turn of grants.turns ?? []) {
    const what = 'damage' in turn ? turn.damage : turn.tempHp;
    const amount = isDice(what) ? worked(what, holder) : Math.max(0, formulaValue(what, holder));
    if (some(amount)) hooks.push({ at: turn.at, of: 'target', action: 'damage' in turn ? { damage: amount, type: turn.type } : { tempHp: amount } });
  }
  if (grants.save) {
    const { dc, class: by, ...save } = grants.save;
    const against = dc === 'spellDC' ? fifthEditionSpellSaveDC(withSpellAbility(holder, by ? { class: by } : {})) : formulaValue(dc, holder);
    hooks.push({ at: 'turnStart', of: 'target', action: { auraSave: { ...save, dc: against } } });
  }
  if (grants.zeroHpRegain !== undefined) {
    const amount = Math.max(0, formulaValue(grants.zeroHpRegain, holder));
    if (amount > 0) hooks.push({ at: 'turnStart', of: 'target', action: { heal: amount }, atZeroHp: true });
  }
  if (grants.healPrompt) {
    const count = Math.max(1, formulaValue(grants.healPrompt.dice.count, holder));
    const how = grants.healPrompt.action === 'bonus' ? 'As a bonus action' : 'As an action';
    holderHooks.push({ at: 'turnStart', of: 'target', action: { prompt: `${how}, one creature in the aura can regain ${count}d${grants.healPrompt.dice.sides} hit points.` } });
  }
  const harmful = !!grants.attackedAdvantage || !!grants.attackOthersDisadvantage || !!grants.saveDisadvantage || initiative < 0 || grants.speed === 0 || !!grants.save || !!grants.turns?.some((t) => 'damage' in t);
  return { modifiers, hooks, holderHooks, ...(harmful && { harmful }) };
}

/** Whether an effect gives an aura of any kind: its holder radiates it while the effect is in force. */
export const effectGivesAura = (effect: Pick<Effect, 'modifiers'>): boolean => effect.modifiers.some((m) => m.kind === 'aura');

/**
 * Whether an aura may begin or end as this effect does: it gives one, or it puts its creature in a state (`inState`,
 * states.ts), which an aura of that creature's features may wait for. Such an effect has no modifiers of its own.
 */
export const effectTouchesAura = (effect: Pick<Effect, 'modifiers' | 'inState'>): boolean => effectGivesAura(effect) || effect.inState !== undefined;

/** Whether another creature's aura may come to act on this effect's creature, or cease to: it makes that one immune, or says who charms or frightens it (AuraGrants `spares`, `onlyIf`). */
export const effectChangesReach = (effect: Pick<Effect, 'modifiers'>): boolean =>
  effect.modifiers.some((m) => m.kind === 'conditionImmunity' || (m.kind === 'condition' && (m.condition === 'charmed' || m.condition === 'frightened')));
