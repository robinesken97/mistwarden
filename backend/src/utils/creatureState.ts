// Added for Mistwarden on 2026-12-18.
/**
 * A creature's state in combat, kept on its token (`Token.creatureState`), and
 * every change to it, pure: services/creatureCombat.ts reads and writes it under
 * the map's lock. What the state counts comes from the stat block
 * (creatureActions.ts); the state holds only what was spent:
 *
 * - `spent`: the recharge entries used and not back yet, by key (the name without its counting note);
 * - `rechargeRolled`: the d6 that left a spent entry spent, by key, for the DM's card;
 * - `legendaryUsed`: legendary actions spent since the creature's turn last began;
 * - `legendaryMax`: the DM's count where the stat block gives none, or a different one;
 * - `resistanceUsed`: Legendary Resistance used since the last long rest;
 * - `dailyUsed`: the uses of each "X/Day" entry spent since the last long rest, by key;
 * - `slotsUsed`: spell slots spent since the last long rest, by spell level (creatureSpells.ts);
 * - `spellsUsed`: uses spent of each spell that has uses a day, by its name, since the last long rest;
 * - `damagedBy`: damage types taken since its turn last began (the stop of Regeneration);
 * - `lair`: the DM says that this scene is its lair (services/regionalEffects.ts);
 * - `form`: the form of its Shapechanger trait it is in (creatureForms.ts), none for its true one, and its token's size in the true one;
 * - `concentration`: the spell it concentrates on, in the shape a 5E sheet keeps it, with the saves it owes for damage
 *   (concentrationSaves.ts). What it holds up is not kept twice: those effects and areas name the token (`concentrationOf`).
 *
 * The GM's alone: never sent to a player (utils/tokenMask.ts PLAYER_TOKEN_FIELDS leaves it out).
 */

import { DAMAGE_TYPES } from './rules/effects/model';
import { recklessTrait } from './rules/creatureTraits';
import { withConcentrationSave, MAX_PENDING_CONCENTRATION_SAVES, type PendingConcentrationSave } from './concentrationSaves';
import { MAX_TOKEN_SIDE, MIN_TOKEN_SIDE } from './tokenSize';
import {
  dailyEntries, legendaryOf, legendaryResistanceOf, lairOf, multiattackOf, rechargeEntries, turnStartHeals,
  type DailyEntry, type LegendaryAction, type RechargeEntry, type TurnStartHeal,
} from './creatureActions';
import { creatureForms, entriesOfOtherForms, formNamed, type CreatureForm } from './creatureForms';
import { spellcastingOf, type CasterSpell, type Spellcasting } from './creatureSpells';

export interface CreatureCombatState {
  spent?: string[];
  rechargeRolled?: Record<string, number>;
  legendaryUsed?: number;
  legendaryMax?: number;
  resistanceUsed?: number;
  dailyUsed?: Record<string, number>;
  slotsUsed?: Record<string, number>;
  spellsUsed?: Record<string, number>;
  damagedBy?: string[];
  lair?: true;
  form?: { name: string; size: TokenSquares };
  concentration?: CreatureConcentration;
}

/** What a creature concentrates on. */
export interface CreatureConcentration {
  spell: string;
  /** The library's spell, where it is known. */
  librarySpellId?: string;
  /** When it began, by the server's clock. */
  startedAt: string;
  /** The spell is only held until it goes off (services/heldSpells.ts): readied, or with its long casting under way. */
  holding?: 'readied' | 'casting';
  /** The round of the fight it began in; absent outside one. */
  round?: number;
  /** Constitution saves owed for damage, oldest first. */
  pendingSaves?: PendingConcentrationSave[];
}

/** A token's size in squares of its map. */
export interface TokenSquares { width: number; height: number }

/** The most any count of the state may be: far above any stat block's. */
export const CREATURE_COUNT_MAX = 20;

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const count = (value: unknown): number | undefined => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? Math.min(value, CREATURE_COUNT_MAX) : undefined);
const names = (value: unknown): string[] | undefined => {
  const list = Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200))] : [];
  return list.length ? list : undefined;
};

const counts = (value: unknown): Record<string, number> | undefined => {
  const list = Object.entries(rec(value)).flatMap(([k, n]) => (k && k.length <= 200 && count(n) ? [[k, count(n)!] as const] : []));
  return list.length ? Object.fromEntries(list) : undefined;
};

/** A token's side as the token schema allows it (tokenSize.ts MIN_TOKEN_SIDE, MAX_TOKEN_SIDE). */
const side = (value: unknown): value is number => typeof value === 'number' && value >= MIN_TOKEN_SIDE && value <= MAX_TOKEN_SIDE;
function storedForm(value: unknown): CreatureCombatState['form'] {
  const { name, size } = rec(value);
  const { width, height } = rec(size);
  return typeof name === 'string' && name.length > 0 && name.length <= 100 && side(width) && side(height) ? { name, size: { width, height } } : undefined;
}

const whole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 200;
function storedConcentration(value: unknown): CreatureConcentration | undefined {
  const { spell, librarySpellId, startedAt, holding, round, pendingSaves } = rec(value);
  if (!text(spell) || !text(startedAt)) return undefined;
  const owed = (Array.isArray(pendingSaves) ? pendingSaves : []).map(rec)
    .flatMap(({ dc, damage, total, disadvantage }) => (whole(dc) && whole(damage) ? [{ dc, damage, ...(disadvantage === true && { disadvantage: true as const }), ...((total === null || Number.isInteger(total)) && { total: total as number | null }) }] : [])).slice(-MAX_PENDING_CONCENTRATION_SAVES);
  return { spell, ...(text(librarySpellId) && { librarySpellId }), startedAt, ...((holding === 'readied' || holding === 'casting') && { holding }), ...(whole(round) && { round }), ...(owed.length > 0 && { pendingSaves: owed }) };
}

/** The state as stored, each field checked; a field that is not well formed is none. */
export function readCreatureState(value: unknown): CreatureCombatState {
  const v = rec(value);
  const damagedBy = names(v.damagedBy)?.filter((t) => (DAMAGE_TYPES as readonly string[]).includes(t));
  const state: CreatureCombatState = {
    spent: names(v.spent),
    rechargeRolled: counts(v.rechargeRolled),
    legendaryUsed: count(v.legendaryUsed),
    legendaryMax: count(v.legendaryMax),
    resistanceUsed: count(v.resistanceUsed),
    dailyUsed: counts(v.dailyUsed),
    slotsUsed: counts(v.slotsUsed),
    spellsUsed: counts(v.spellsUsed),
    damagedBy: damagedBy?.length ? damagedBy : undefined,
    lair: v.lair === true ? true : undefined,
    form: storedForm(v.form),
    concentration: storedConcentration(v.concentration),
  };
  return Object.fromEntries(Object.entries(state).filter(([, x]) => x !== undefined)) as CreatureCombatState;
}

/** The state to store: null where nothing is spent or set. */
export function storedCreatureState(state: CreatureCombatState): CreatureCombatState | null {
  const clean = readCreatureState(state);
  return Object.keys(clean).length ? clean : null;
}

/** The form a creature is in, as its trait gives it; null in its true one, for a character's token, and where the stat block no longer names it. */
export const formOfToken = (token: { characterId?: string | null; statBlock?: unknown; creatureState?: unknown } | undefined): CreatureForm | null =>
  (token && !token.characterId ? formNamed(token.statBlock, readCreatureState(token.creatureState).form?.name) : null);

/** A count with its maximum: what is spent and what is left. */
export interface Uses { max: number; used: number; left: number }

const usesOf = (spent: number | undefined, max: number): Uses => {
  const used = Math.min(spent ?? 0, max);
  return { max, used, left: max - used };
};

/** A spellcasting trait with what is left of it. `slots` null: cantrips. A spell of `perDay` is spent under its `name`. */
export type CreatureSpellcasting = Omit<Spellcasting, 'levels' | 'perDay'> & {
  levels: Array<{ level: number; spells: CasterSpell[]; slots: Uses | null }>;
  perDay: Array<CasterSpell & Uses>;
};

function spellcastingView(casting: Spellcasting[], state: CreatureCombatState): CreatureSpellcasting[] {
  return casting.map((trait) => ({
    ...trait,
    levels: trait.levels.map(({ level, slots, spells }) => ({ level, spells, slots: slots === null ? null : usesOf(state.slotsUsed?.[level], slots) })),
    perDay: trait.perDay.flatMap(({ uses, spells }) => spells.map((spell) => ({
      ...spell,
      ...usesOf(trait.dailyKey ? state.dailyUsed?.[trait.dailyKey] : state.spellsUsed?.[spell.name], uses),
    }))),
  }));
}

/** What the GM is shown of a creature: what its stat block gives, and what of it is left. */
export interface CreatureView {
  /** `rolled`: the d6 that left a spent entry spent. */
  recharge: Array<RechargeEntry & { ready: boolean; rolled?: number }>;
  /** `max` null: the stat block does not say how many, and the DM has set none. */
  legendary: { max: number | null; fromStatBlock: number | null; used: number; left: number | null; actions: LegendaryAction[] } | null;
  legendaryResistance: { max: number; used: number; left: number } | null;
  daily: Array<DailyEntry & { used: number; left: number }>;
  turnStartHeals: Array<Omit<TurnStartHeal, 'hook'>>;
  spellcasting: CreatureSpellcasting[];
  /** The spellcasting traits not read, each with the part that was not: the DM counts these by hand. */
  spellsUnread: string[];
  multiattack: ReturnType<typeof multiattackOf>;
  lair: ReturnType<typeof lairOf>;
  damagedBy: string[];
  /** The spell it concentrates on, the round it began in, and the saves it owes. */
  concentration: Omit<CreatureConcentration, 'startedAt'> | null;
  /** Its trait that lets it attack recklessly (creatureTraits.ts), by name. */
  reckless: string | null;
  /** Null where its stat block names no forms. `current` null: its true one. `unusable`: the entries it cannot use as it is. */
  form: { current: string | null; options: Array<Pick<CreatureForm, 'name' | 'size'>>; noActions: boolean; unusable: ReturnType<typeof entriesOfOtherForms> } | null;
}

export function creatureView(statBlock: unknown, stored: unknown): CreatureView {
  const state = readCreatureState(stored);
  const spent = new Set(state.spent ?? []);
  const legendary = legendaryOf(statBlock);
  const max = state.legendaryMax ?? legendary.count;
  const used = state.legendaryUsed ?? 0;
  const resistance = legendaryResistanceOf(statBlock);
  const resistanceUsed = Math.min(state.resistanceUsed ?? 0, resistance ?? 0);
  const spells = spellcastingOf(statBlock);
  const forms = creatureForms(statBlock);
  const inForm = formNamed(statBlock, state.form?.name);
  const { startedAt: _at, ...held } = state.concentration ?? {};
  return {
    recharge: rechargeEntries(statBlock).map((e) => {
      const rolled = spent.has(e.key) ? state.rechargeRolled?.[e.key] : undefined;
      return { ...e, ready: !spent.has(e.key), ...(rolled && { rolled }) };
    }),
    legendary: legendary.actions.length || state.legendaryMax
      ? { max, fromStatBlock: legendary.count, used, left: max === null ? null : Math.max(0, max - used), actions: legendary.actions }
      : null,
    legendaryResistance: resistance ? { max: resistance, used: resistanceUsed, left: resistance - resistanceUsed } : null,
    daily: dailyEntries(statBlock).map((e) => {
      const spentUses = Math.min(state.dailyUsed?.[e.key] ?? 0, e.max);
      return { ...e, used: spentUses, left: e.max - spentUses };
    }),
    turnStartHeals: turnStartHeals(statBlock).map(({ hook: _hook, ...rest }) => rest),
    spellcasting: spellcastingView(spells.casting, state),
    spellsUnread: spells.unread,
    multiattack: multiattackOf(statBlock),
    lair: lairOf(statBlock),
    damagedBy: state.damagedBy ?? [],
    concentration: state.concentration ? (held as CreatureView['concentration']) : null,
    reckless: recklessTrait(statBlock) ?? null,
    form: forms.length || state.form
      ? { current: state.form?.name ?? null, options: forms.map(({ name, size }) => ({ name, size })), noActions: !!inForm?.noActions, unusable: entriesOfOtherForms(statBlock, inForm) }
      : null,
  };
}

/** A change the GM makes by hand (`token.creature.update`). */
export interface CreatureUpdate {
  /** Mark a recharge entry used (`ready: false`) or ready again. `rolled`: a d6 by hand, kept where it left the entry spent. */
  recharge?: { key: string; ready: boolean; rolled?: number };
  /** Spend a legendary action by its key, at its cost; give one back (`step: -1`); or set how many are spent. */
  legendary?: { spend: string } | { used: number } | { step: 1 | -1 };
  /** The number of legendary actions a round, where the stat block gives none or the DM wants another; null goes back to the stat block's. */
  legendaryMax?: number | null;
  /** Use one Legendary Resistance, count one up or down, or set how many are used. */
  resistance?: { spend: true } | { used: number } | { step: 1 | -1 };
  /** Count one use of an "X/Day" entry up or down, or set how many are spent. */
  daily?: { key: string } & ({ used: number } | { step: 1 | -1 });
  /** Spend a spell slot of a level (`step: 1`), give one back (`step: -1`), or set how many are spent. */
  slot?: { level: number } & ({ used: number } | { step: 1 | -1 });
  /** The same for a spell with uses a day, by its name. */
  spell?: { key: string } & ({ used: number } | { step: 1 | -1 });
  /** Forget the damage types taken since the creature's turn began. */
  clearDamage?: true;
  /** Take a form its Shapechanger trait names; null goes back to the true one. */
  form?: string | null;
}

/**
 * Why the creature cannot spend a legendary action now, or null (SRD 5.1, Legendary Creatures: "only at the end of
 * another creature's turn", "can't use them while incapacitated", "If surprised, it can't use them until after its
 * first turn in the combat"). `conditions` are its token's; `ownTurn` and `surprised` its place in the combat; `form` the one it is in
 * ("or otherwise unable to take actions").
 */
export function legendaryRefusal(now: { conditions?: readonly string[]; ownTurn?: boolean; surprised?: boolean; form?: CreatureForm | null }): string | null {
  if (now.form?.noActions) return `In ${now.form.name} form it can't take actions, legendary ones included`;
  const held = (now.conditions ?? []).map((c) => c.trim().toLowerCase());
  const why = INCAPACITATING.find((c) => held.includes(c));
  if (why) return `It is ${why}, so it can't take legendary actions`;
  if (now.surprised) return 'It is surprised: it can\'t take legendary actions until after its first turn';
  if (now.ownTurn) return 'Legendary actions are taken at the end of another creature\'s turn, not on its own';
  return null;
}

/** The conditions that make a creature incapacitated (SRD 5.1, Conditions: Incapacitated, and those that say so). */
export const INCAPACITATING = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

/**
 * A count one up or down from what is stored now, between none and all: two windows, or two taps before the answer,
 * each count, where a number sent from an old view would lose one.
 */
const stepped = (now: number, step: number, max: number): number => Math.min(max, Math.max(0, now + step));

/** The state after the GM's change, or why it cannot be made. `now` is what a spend of a legendary action is checked against, and its token's `size`, kept while it is in a form. */
export function applyCreatureUpdate(statBlock: unknown, stored: unknown, update: CreatureUpdate, now: Omit<Parameters<typeof legendaryRefusal>[0], 'form'> & { size?: TokenSquares } = {}): { state: CreatureCombatState } | { error: string } {
  const state = readCreatureState(stored);
  if (update.form === null) delete state.form;
  else if (update.form !== undefined) {
    const form = formNamed(statBlock, update.form);
    if (!form) return { error: `The stat block names no form "${update.form}"` };
    state.form = { name: form.name, size: state.form?.size ?? now.size ?? { width: 1, height: 1 } };
  }
  if (update.legendaryMax !== undefined) {
    if (update.legendaryMax === null) delete state.legendaryMax;
    else state.legendaryMax = update.legendaryMax;
  }
  if (update.recharge) {
    const entry = rechargeEntries(statBlock).find((e) => e.key === update.recharge!.key);
    if (!entry) return { error: `The stat block has no entry "${update.recharge.key}" that recharges` };
    const { ready, rolled } = update.recharge;
    const spent = new Set(state.spent ?? []);
    const rolls = { ...state.rechargeRolled };
    delete rolls[entry.key];
    if (ready) spent.delete(entry.key);
    // A failed roll by hand spends nothing anew: another window may have made the entry ready since.
    else if (rolled === undefined) spent.add(entry.key);
    else if (spent.has(entry.key)) rolls[entry.key] = rolled;
    state.spent = [...spent];
    state.rechargeRolled = rolls;
  }
  if (update.legendary) {
    const view = creatureView(statBlock, state);
    if (!view.legendary) return { error: 'The stat block has no legendary actions' };
    if ('step' in update.legendary) {
      state.legendaryUsed = stepped(view.legendary.used, update.legendary.step, view.legendary.max ?? CREATURE_COUNT_MAX);
    } else if ('used' in update.legendary) {
      if (view.legendary.max !== null && update.legendary.used > view.legendary.max) return { error: `It can take only ${view.legendary.max} legendary actions` };
      state.legendaryUsed = update.legendary.used;
    } else {
      const key = update.legendary.spend;
      const action = view.legendary.actions.find((a) => a.key === key);
      if (!action) return { error: `The stat block has no legendary action "${key}"` };
      const refused = legendaryRefusal({ ...now, form: formNamed(statBlock, state.form?.name) });
      if (refused) return { error: refused };
      if (view.legendary.left === null) return { error: 'The stat block does not say how many legendary actions it can take: set the number first' };
      if (action.cost > view.legendary.left) return { error: `${action.key} costs ${action.cost} and ${view.legendary.left} ${view.legendary.left === 1 ? 'is' : 'are'} left` };
      state.legendaryUsed = view.legendary.used + action.cost;
    }
  }
  if (update.resistance) {
    const max = legendaryResistanceOf(statBlock);
    if (!max) return { error: 'The stat block has no Legendary Resistance' };
    const now = Math.min(state.resistanceUsed ?? 0, max);
    const used = 'step' in update.resistance ? stepped(now, update.resistance.step, max) : 'used' in update.resistance ? update.resistance.used : now + 1;
    if (used > max) return { error: `Legendary Resistance is used up (${max}/Day)` };
    state.resistanceUsed = used;
  }
  if (update.daily) {
    const entry = dailyEntries(statBlock).find((e) => e.key === update.daily!.key);
    if (!entry) return { error: `The stat block has no entry "${update.daily.key}" with uses a day` };
    const used = 'step' in update.daily ? stepped(Math.min(state.dailyUsed?.[entry.key] ?? 0, entry.max), update.daily.step, entry.max) : update.daily.used;
    if (used > entry.max) return { error: `${entry.key} is used up (${entry.max}/Day)` };
    state.dailyUsed = { ...state.dailyUsed, [entry.key]: used };
  }
  if (update.slot) {
    const { level } = update.slot;
    const slots = spellcastingOf(statBlock).casting.flatMap((t) => t.levels).find((l) => l.level === level)?.slots;
    if (!slots) return { error: `The stat block has no spell slots of level ${level}` };
    const used = 'step' in update.slot ? stepped(Math.min(state.slotsUsed?.[level] ?? 0, slots), update.slot.step, slots) : update.slot.used;
    if (used > slots) return { error: `It has only ${slots} spell slots of level ${level}` };
    state.slotsUsed = { ...state.slotsUsed, [level]: used };
  }
  if (update.spell) {
    const key = update.spell.key.toLowerCase();
    const found = spellcastingView(spellcastingOf(statBlock).casting, state)
      .flatMap((t) => t.perDay.map((spell) => ({ spell, dailyKey: t.dailyKey })))
      .find((s) => s.spell.name === key);
    if (!found) return { error: `The stat block has no spell "${update.spell.key}" with uses a day` };
    const { max } = found.spell;
    const used = 'step' in update.spell ? stepped(found.spell.used, update.spell.step, max) : update.spell.used;
    if (used > max) return { error: `${key} is used up (${max}/Day)` };
    // A trait counted by its name is kept with the other "X/Day" entries.
    if (found.dailyKey) state.dailyUsed = { ...state.dailyUsed, [found.dailyKey]: used };
    else state.spellsUsed = { ...state.spellsUsed, [key]: used };
  }
  if (update.clearDamage) delete state.damagedBy;
  return { state: readCreatureState(state) };
}

/** The spent entries that roll to recharge at the start of the creature's turn. */
export function rechargeDue(statBlock: unknown, stored: unknown): Array<RechargeEntry & { recharge: { min: number } }> {
  const spent = new Set(readCreatureState(stored).spent ?? []);
  return rechargeEntries(statBlock).filter((e): e is RechargeEntry & { recharge: { min: number } } => spent.has(e.key) && 'min' in e.recharge);
}

/**
 * The state as the creature's turn begins: the entries whose roll came up are
 * back, its legendary actions are all there again, and the damage types taken
 * since its last turn began are forgotten (read before, by its turn-start heals).
 * `failed`: this turn's rolls that brought nothing back, by key, in place of older ones.
 */
export function startTurnState(stored: unknown, recharged: readonly string[], failed: Record<string, number> = {}): CreatureCombatState {
  const state = readCreatureState(stored);
  const back = new Set(recharged);
  const spent = (state.spent ?? []).filter((k) => !back.has(k));
  const rechargeRolled = Object.fromEntries(Object.entries(failed).filter(([k]) => spent.includes(k)));
  return readCreatureState({ ...state, spent, rechargeRolled, legendaryUsed: undefined, damagedBy: undefined });
}

/**
 * The state after a rest (SRD 5.1, Monsters: Limited Usage): a short rest
 * gives back the entries that recharge on a d6 ("The ability also recharges
 * when the monster finishes a short or long rest") and those "after a Short or
 * Long Rest"; a long rest those too, the ones "after a Long Rest", and the
 * uses of Legendary Resistance and every other X/Day entry ("must finish a
 * long rest to regain expended uses"), and every legendary action. Spell slots
 * and a spell's uses a day come back with a long rest alone: no SRD caster's
 * text gives any back on a short one.
 */
export function restState(statBlock: unknown, stored: unknown, rest: 'short' | 'long'): { state: CreatureCombatState; restored: string[] } {
  const state = readCreatureState(stored);
  const spent = new Set(state.spent ?? []);
  const restored = rechargeEntries(statBlock)
    .filter((e) => spent.has(e.key) && (rest === 'long' || 'min' in e.recharge || e.recharge.rest === 'short'))
    .map((e) => e.key);
  const next = {
    ...state,
    spent: [...spent].filter((k) => !restored.includes(k)),
    rechargeRolled: Object.fromEntries(Object.entries(state.rechargeRolled ?? {}).filter(([k]) => !restored.includes(k))),
    ...(rest === 'long' && { resistanceUsed: undefined, dailyUsed: undefined, legendaryUsed: undefined, slotsUsed: undefined, spellsUsed: undefined }),
  };
  if (rest === 'long') {
    restored.push(...(state.slotsUsed ? ['Spell slots'] : []), ...Object.keys(state.spellsUsed ?? {}));
    restored.push(...Object.keys(state.dailyUsed ?? {}), ...(state.resistanceUsed ? ['Legendary Resistance'] : []), ...(state.legendaryUsed ? ['Legendary actions'] : []));
  }
  return { state: readCreatureState(next), restored };
}

/** The state after the creature took damage of these types (amounts above 0). */
export function withDamageTaken(stored: unknown, types: readonly string[]): CreatureCombatState {
  const state = readCreatureState(stored);
  return readCreatureState({ ...state, damagedBy: [...(state.damagedBy ?? []), ...types] });
}

/** The state with one more entry used, by key. */
export const withSpent = (stored: unknown, key: string): CreatureCombatState => {
  const state = readCreatureState(stored);
  return readCreatureState({ ...state, spent: [...(state.spent ?? []), key] });
};

/** The same for one of an entry's uses a day. */
export const withDailyUse = (stored: unknown, key: string): CreatureCombatState => {
  const state = readCreatureState(stored);
  return readCreatureState({ ...state, dailyUsed: { ...state.dailyUsed, [key]: (state.dailyUsed?.[key] ?? 0) + 1 } });
};

/** A token's hit points and concentration as a 5E sheet has them, for the rules both share. */
const likeSheet = (token: { hp?: { current: number; max: number; temp?: number } | null }, concentration: CreatureConcentration | undefined) =>
  ({ hp: token.hp ? { current: token.hp.current, maximum: token.hp.max, temporary: token.hp.temp ?? 0 } : undefined, concentration });

/**
 * `after` with the Constitution save it owes where its hit points fell from `before`'s while it concentrates, by the
 * rule a sheet's follow (concentrationSaves.ts withConcentrationSave). `owes`: a save was added.
 */
export function withSaveOwed<T extends { hp?: { current: number; max: number; temp?: number } | null; creatureState?: CreatureCombatState | null }>(before: T, after: T, hindered = false): { token: T; owes: boolean } {
  const held = readCreatureState(after.creatureState).concentration;
  if (!held) return { token: after, owes: false };
  const next = withConcentrationSave(likeSheet(before, readCreatureState(before.creatureState).concentration), likeSheet(after, held), false, hindered).concentration!;
  if (next === held) return { token: after, owes: false };
  return { token: { ...after, creatureState: storedCreatureState({ ...readCreatureState(after.creatureState), concentration: next }) }, owes: !!next.pendingSaves?.length };
}
