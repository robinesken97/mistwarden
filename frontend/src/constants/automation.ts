// Added for Mistwarden on 2026-12-12.
/**
 * The Rules tab's automation: the rules in their groups, what each does, the
 * three presets (Digital, Hybrid, Table) and Custom, which is whatever the
 * stored values say when they match no preset. Mirrors backend
 * validators/campaigns.ts (AUTOMATION_RULES, AUTOMATION_DICE).
 */

import { movementRule } from '@/utils/movementCost';
import type { AutomationDice, AutomationMode, AutomationRule, CampaignAutomation, ReactionTimeout } from '@/types/librarySources';

export type AutomationKey = AutomationRule | 'dice';
export type AutomationPreset = 'digital' | 'hybrid' | 'table' | 'custom';
/** Every setting with a value: what the Rules tab and the presets work with. */
export type AutomationValues = Record<AutomationRule, AutomationMode> & { dice: AutomationDice; reactionTimeout: ReactionTimeout };
/** What a preset sets: everything but the time to react, which no preset changes. */
export type AutomationPresetValues = Omit<AutomationValues, 'reactionTimeout'>;

/**
 * What a rule the campaign never set does. The first six are the original defaults; do not change them, but for
 * ammoCharges: `auto` by the owner's decision (14.12.), so Use and the wand die spend a charge as Use always did.
 */
export const AUTOMATION_DEFAULTS: AutomationValues = {
  attackDamage: 'suggest', conditionsOnRolls: 'auto', concentration: 'suggest', deathSaves: 'auto', slotsOnCast: 'auto', ammoCharges: 'auto',
  effectClock: 'auto', damageDefenses: 'suggest', standardActions: 'suggest', opportunityAttacks: 'suggest', reactions: 'suggest', effects: 'suggest', equipSlots: 'suggest', movement: 'auto', dice: 'app',
  reactionTimeout: 'none',
};

/** The choices of the time to react, for its row. */
export const REACTION_TIMEOUT_OPTIONS = [['none', 'No limit'], ['30s', '30 s'], ['60s', '1 min']] as const;

/** The rules the table already follows; the others say "Coming" on their tile. Only what code reads counts. */
export const AUTOMATION_LIVE: ReadonlySet<AutomationKey> = new Set<AutomationKey>(['slotsOnCast', 'concentration', 'deathSaves', 'conditionsOnRolls', 'effects', 'standardActions', 'opportunityAttacks', 'equipSlots', 'attackDamage', 'ammoCharges', 'movement']);

/**
 * Rules whose tile has no mode: nothing reads the stored mode, and the table does the work whatever it says.
 * Damage defenses (#245): a hit that names its damage type is always cut by the sheet's, the stat block's and the effects' resistances,
 * immunities and vulnerabilities (rules/effects/res.ts). Whether effects from other players take hold is the Effects rule's.
 */
export const AUTOMATION_ALWAYS: ReadonlySet<AutomationKey> = new Set<AutomationKey>(['damageDefenses']);

/** Rules with two states, on and off: no Suggest among their segments, and a stored `suggest` reads as on (utils/movementCost.ts movementRule). */
export const AUTOMATION_TWO_STATE: ReadonlySet<AutomationKey> = new Set<AutomationKey>(['movement']);

export const AUTOMATION_GROUPS: ReadonlyArray<{ title: string; rules: ReadonlyArray<{ key: AutomationKey; label: string; note: string }> }> = [
  { title: 'Dice', rules: [
    { key: 'dice', label: 'Rolls', note: 'Where dice are rolled. At the table: players type the result.' },
  ] },
  { title: 'Bookkeeping', rules: [
    { key: 'slotsOnCast', label: 'Spell slots on cast', note: 'Spends the slot when a spell is cast.' },
    // shortcut: the sheet's attack does not count ammunition down yet: the rules (utils/rules/itemUse.ts) and the server's item.ammo.spend do, under this rule, once the attack roll on the server calls it; till then the note names charges and uses.
    { key: 'ammoCharges', label: 'Ammunition and charges', note: 'Counts down wand charges and uses.' },
    { key: 'equipSlots', label: 'Equipment slots', note: 'One armor and two hands: takes off what no longer fits.' },
    { key: 'effectClock', label: 'Durations and round clock', note: 'Ends timed effects by turns, rests and passed time.' },
    { key: 'concentration', label: 'Concentration saves', note: 'Asks for the save when a concentrating caster takes damage.' },
  ] },
  { title: 'Combat', rules: [
    { key: 'attackDamage', label: 'Attack and damage', note: 'Rolls or offers the damage after a hit, riders included.' },
    { key: 'damageDefenses', label: 'Damage resistances', note: 'Always applied to a hit that names its damage type.' },
    { key: 'conditionsOnRolls', label: 'Conditions on rolls', note: 'Advantage and disadvantage from conditions.' },
    { key: 'deathSaves', label: 'Death saves', note: 'Prompts the roll at the start of the turn.' },
    { key: 'standardActions', label: 'Standard actions', note: 'Offers Dash, Disengage, Dodge, Help, Hide, Ready, Search, Use an Object, Grapple and Shove on the turn panel.' },
    { key: 'movement', label: 'Movement', note: "Counts the feet moved on a turn and stops at the creature's speed." },
    { key: 'opportunityAttacks', label: 'Opportunity attacks', note: 'Asks when a creature leaves reach without Disengage.' },
    { key: 'reactions', label: 'Reactions', note: 'Asks when a trigger fits a reaction (Shield, Parry).' },
  ] },
  { title: 'Effects', rules: [
    { key: 'effects', label: 'Effects on others', note: "A player's spell or feature on another creature. A player's attack or spell waits for the DM's Apply when its result still changes something." },
  ] },
];

const allModes = (mode: AutomationMode, dice: AutomationDice): AutomationPresetValues => ({
  ...(Object.fromEntries(Object.keys(AUTOMATION_DEFAULTS).filter((k) => k !== 'dice' && k !== 'reactionTimeout').map((k) => [k, mode])) as Record<AutomationRule, AutomationMode>), dice,
});

/** What picking a preset saves, every setting at once but the time to react: pick with `{ ...values, ...preset }`. */
export const AUTOMATION_PRESETS: Record<Exclude<AutomationPreset, 'custom'>, AutomationPresetValues> = {
  digital: allModes('auto', 'app'),
  hybrid: {
    dice: 'table',
    slotsOnCast: 'auto', ammoCharges: 'auto', effectClock: 'auto',
    attackDamage: 'suggest', damageDefenses: 'suggest', standardActions: 'suggest', opportunityAttacks: 'suggest', reactions: 'suggest', concentration: 'suggest',
    conditionsOnRolls: 'auto', deathSaves: 'auto',
    effects: 'suggest', equipSlots: 'suggest', movement: 'auto',
  },
  table: allModes('manual', 'table'),
};

export const AUTOMATION_PRESET_OPTIONS = [['digital', 'Digital'], ['hybrid', 'Hybrid'], ['table', 'Table'], ['custom', 'Custom']] as const;

export const AUTOMATION_PRESET_NOTES: Record<AutomationPreset, string> = {
  digital: 'Digital: the app rolls the dice and applies every rule itself.',
  hybrid: 'Hybrid: dice at the table, the app keeps slots, uses, durations and saves in step.',
  table: 'Table: dice and every rule stay at the table, the app is only sheet and map.',
  custom: 'Custom: your own mix of the rules below.',
};

/** A campaign's settings as stored: one left out has its default, the movement rule the one its other rules give it, so a campaign from before it keeps its preset. */
export const withAutomationDefaults = (stored?: CampaignAutomation | null): AutomationValues => ({ ...AUTOMATION_DEFAULTS, ...stored, movement: movementRule(stored) });

/** The preset the values make: the first whose every setting matches, else Custom. The time to react does not count. */
export function deriveAutomationPreset(values: AutomationPresetValues): AutomationPreset {
  const hit = (Object.keys(AUTOMATION_PRESETS) as Array<keyof typeof AUTOMATION_PRESETS>)
    .find((p) => (Object.keys(AUTOMATION_PRESETS[p]) as AutomationKey[]).every((k) => AUTOMATION_PRESETS[p][k] === values[k]));
  return hit ?? 'custom';
}
