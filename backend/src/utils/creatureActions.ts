// Added for Mistwarden on 2026-12-18.
/**
 * What a 5E stat block says about its creature in combat, read from its text:
 * the actions that recharge, its legendary actions and their costs, its
 * Legendary Resistance, a trait that heals it at the start of its turn
 * (Regeneration), its Multiattack as an ordered list, and its lair.
 *
 * Pure: the per-token state these feed (what is spent, what is left) lives on
 * the token, worked by services/creatureCombat.ts. The wording read is the
 * SRD 5.1's (Monsters: Legendary Creatures, the Limited Usage notes, and the
 * creature entries): "(Recharge 5–6)", "(Recharge after a Short or Long
 * Rest)", "can take 3 legendary actions", "(Costs 2 Actions)", "Legendary
 * Resistance (3/Day)", "regains 10 hit points at the start of its turn",
 * "makes three attacks: one with its bite and two with its claws".
 *
 * Server only, on purpose outside utils/rules/ (whose effects/ is twinned in
 * the frontend): the client gets what this reads already worked out, from
 * `token.creature.get` (utils/creatureState.ts CreatureView), never parses a
 * stat block itself.
 *
 * Text that does not read as one of those is never guessed: a recharge or a
 * cost not written so is none, a pool not given is null (the DM sets it), and
 * a condition of a heal that is not data is returned as `unread`, for the
 * DM to judge (the turn hook prompts instead of healing).
 */

import { ABILITY_LABELS } from './rules/fifthEdition';
import { relentlessFor } from './rules/creatureTraits';
import { DAMAGE_TYPES, type AbilityKey, type DamageType, type TurnHook } from './rules/effects/model';

export interface NameDescription { name: string; description: string }

/** The lists of a stat block that hold entries, in the order a stat block prints them. */
export const ENTRY_LISTS = ['traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions'] as const;
export type EntryList = (typeof ENTRY_LISTS)[number];

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The well-formed entries of one list of a stat block. */
export function entriesOf(statBlock: unknown, list: string): NameDescription[] {
  const raw = rec(statBlock)[list];
  return Array.isArray(raw)
    ? raw.flatMap((e) => (typeof rec(e).name === 'string' ? [{ name: rec(e).name as string, description: typeof rec(e).description === 'string' ? (rec(e).description as string) : '' }] : []))
    : [];
}

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** "3" or "three" as a number, or null. */
export function countWord(word: string): number | null {
  const w = word.trim().toLowerCase();
  if (/^\d+$/.test(w)) return Number(w);
  return NUMBER_WORDS[w] ?? null;
}

/** En and em dashes and the minus sign as a hyphen. */
const plainDashes = (text: string): string => text.replace(/[‐-―−]/g, '-');

/** An entry's name without its parenthetical notes: "Fire Breath (Recharge 5–6)" → "Fire Breath". */
export function baseEntryName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * The key an entry's spending is kept under: its name without the note that counts it (recharge, "X/Day", cost), and
 * only that one, so "Smite (Fire) (1/Day)" and "Smite (Cold) (1/Day)" count apart.
 */
function countKey(name: string): string {
  return name.replace(/\s*\((?=[^)]*(?:Recharge|(?:\/|\b(?:per|a|each)\b)\s*Day\b|\b(?:Short|Long)\s+Rest\b|\bCosts?\b))[^)]*\)/gi, '').trim();
}

// ─── Recharge ───────────────────────────────────────────────────

/**
 * How an entry comes back once used: on a d6 roll of `min` or higher at the
 * start of each of the creature's turns ("Recharge 5–6": 5; "Recharge 6": 6),
 * or after a rest ("Recharge after a Short or Long Rest": `short`, either
 * rest; "after a Long Rest": `long`).
 */
export type ActionRecharge = { min: number } | { rest: 'short' | 'long' };

/** The recharge an entry's name gives, or null. */
export function rechargeOf(name: string): ActionRecharge | null {
  const text = plainDashes(name);
  const roll = /\(Recharge\s+(\d)(?:\s*-\s*(\d))?\)/i.exec(text);
  if (roll) {
    const min = Number(roll[1]);
    const max = roll[2] ? Number(roll[2]) : min;
    return min >= 1 && min <= 6 && max === 6 ? { min } : null;
  }
  const note = /\((?:Recharges?\s+(?:after|on|with)\s|(?:1|Once)\s*(?:\/|per\s|every\s|each\s))([^)]*)\)/i.exec(text);
  return note ? restIn(note[1]) : null;
}

/** The rest named first in a text, with what is joined to it ("a Short Rest or Long Rest"): `short` where a short one is enough. */
function restIn(text: string): { rest: 'short' | 'long' } | null {
  const rest = /\b(?:(?:short|long)(?:\s+rest)?\s+or\s+(?:an?\s+)?)?(?:short|long)\s+rest\b/i.exec(text);
  return rest ? { rest: /short/i.test(rest[0]) ? 'short' : 'long' } : null;
}

/** "3/Day", "1 per day", "twice a day"; 0 where the text says none. */
function perDayIn(text: string): number {
  const m = /\b(\w+)(?:\s+times?)?(?:\s*\/\s*|\s+(?:per|an?|each|every)\s+)day\b/i.exec(text);
  const word = m?.[1].toLowerCase() ?? '';
  return { once: 1, twice: 2 }[word] ?? (/^\d+$/.test(word) ? Number(word) : countWord(word) ?? 0);
}

/**
 * How often an entry may be used: what its name's note says, and for a trait that keeps its creature at 1 hit point
 * (rules/creatureTraits.ts `relentless`) what its text says where the name is silent ("It can't use this trait again until it finishes a long rest.").
 */
function limitOf(list: EntryList, { name, description }: NameDescription): { recharge?: ActionRecharge; max?: number } {
  const recharge = rechargeOf(name);
  if (recharge) return { recharge };
  const max = [...name.matchAll(/\(([^)]*)\)/g)].map((m) => perDayIn(m[1])).find((n) => n > 0);
  if (max) return { max };
  const keeps = list === 'traits' ? relentlessFor({ traits: [{ name, description }] }, undefined, 1) : undefined;
  if (!keeps || keeps.unsure) return {};
  const sentence = description.split(/(?<=[.;])\s+/).find((s) => /\b(?:again|recharges?|once|only|regains?)\b/i.test(s) && restIn(s));
  if (sentence) return { recharge: restIn(sentence)! };
  const daily = perDayIn(description) || (/\bagain\b[^.;]*\b(?:dawn|next day)\b/i.test(description) ? 1 : 0);
  return daily ? { max: daily } : {};
}

/** An entry that recharges: its list, its full name, the key its state is kept under (countKey), and how. */
export interface RechargeEntry { list: EntryList; name: string; key: string; recharge: ActionRecharge }

/** Every entry of the stat block that recharges, in stat block order. */
export function rechargeEntries(statBlock: unknown): RechargeEntry[] {
  return ENTRY_LISTS.flatMap((list) => entriesOf(statBlock, list).flatMap((e) => {
    const { recharge } = limitOf(list, e);
    return recharge ? [{ list, name: e.name, key: countKey(e.name), recharge }] : [];
  }));
}

// ─── Uses a day ─────────────────────────────────────────────────

/** An entry used a number of times a day ("Healing Touch (3/Day)"), keyed like a recharge entry. */
export interface DailyEntry { list: EntryList; name: string; key: string; max: number }

/** Every "(X/Day)" entry of the stat block; Legendary Resistance has a count of its own (legendaryResistanceOf). */
export function dailyEntries(statBlock: unknown): DailyEntry[] {
  return ENTRY_LISTS.flatMap((list) => entriesOf(statBlock, list).flatMap((e) => {
    const { max } = limitOf(list, e);
    return max && !(list === 'traits' && LEGENDARY_RESISTANCE.test(e.name.trim())) ? [{ list, name: e.name, key: countKey(e.name), max }] : [];
  }));
}

// ─── Legendary actions and resistance ───────────────────────────

const LEGENDARY_COUNT = /\bcan take (\w+) legendary actions?\b/i;
const LEGENDARY_RESISTANCE = /^Legendary Resistance\s*\((\d+)\s*\/\s*Day\)/i;

/** One legendary action and what it costs ("(Costs 2 Actions)"; 1 where the name says nothing). */
export interface LegendaryAction { name: string; key: string; cost: number; description: string }

/**
 * The stat block's legendary actions: how many it can take (null where its
 * text does not say), and the options with their costs. The sentence that
 * gives the count is the stat block's `legendaryDescription` (the SRD seed's
 * `legendary_desc`) or, as a Markdown import keeps it, an entry of the list
 * whose text it is; that entry is no option.
 */
export function legendaryOf(statBlock: unknown): { count: number | null; actions: LegendaryAction[] } {
  const listed = entriesOf(statBlock, 'legendaryActions');
  const own = rec(statBlock).legendaryDescription;
  const lead = typeof own === 'string' ? own : '';
  const fromLead = LEGENDARY_COUNT.exec(lead);
  const preamble = listed.find((e) => LEGENDARY_COUNT.test(e.description) && !/\(Costs?\b/i.test(e.name) && /legendary actions?/i.test(e.name));
  const fromList = preamble ? LEGENDARY_COUNT.exec(preamble.description) : null;
  const count = countWord((fromLead ?? fromList)?.[1] ?? '');
  const actions = listed.filter((e) => e !== preamble).map((e) => {
    const cost = /\(Costs?\s+(\w+)\s+Actions?\)/i.exec(e.name);
    return { name: e.name, key: countKey(e.name), cost: (cost && countWord(cost[1])) || 1, description: e.description };
  });
  return { count: count && count > 0 ? count : null, actions };
}

/** Legendary Resistance's uses a day ("Legendary Resistance (3/Day)"), or null where the stat block has none. */
export function legendaryResistanceOf(statBlock: unknown): number | null {
  for (const e of entriesOf(statBlock, 'traits')) {
    const m = LEGENDARY_RESISTANCE.exec(e.name.trim());
    if (m && Number(m[1]) > 0) return Number(m[1]);
  }
  return null;
}

// ─── Turn-start healing (Regeneration) ──────────────────────────

/**
 * A trait that gives the creature hit points at the start of its turn, as a
 * turn hook of the effect engine (effects/model.ts TurnHook) with the stop
 * conditions its text gives as data:
 * - `damagedBy`: the trait does not work at the start of the creature's next
 *   turn after it took damage of one of these types;
 * - `needsHp`: it works only while the creature has at least 1 hit point;
 * - `regenFromZero`: the text says the creature can start its turn at 0 and
 *   still regenerate ("dies only if it starts its turn with 0 hit points and
 *   doesn't regenerate"), so at 0 it heals, and dies where the trait does not
 *   work;
 * - `unread`: any condition that is not data ("isn't in sunlight", "damage
 *   from holy water"): the DM judges it, the hook only prompts.
 */
export interface TurnStartHeal {
  trait: string;
  amount: number;
  hook: TurnHook;
  damagedBy: DamageType[];
  needsHp: boolean;
  regenFromZero: boolean;
  unread: string[];
}

const sentencesOf = (text: string): string[] => text.replace(/\s+/g, ' ').split(/(?<=\.)\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);

/** "acid or fire", "acid, fire, or radiant" → the types and the words that are no type. */
function damageTypesIn(list: string): { types: DamageType[]; other: string[] } {
  const types: DamageType[] = [];
  const other: string[] = [];
  for (const part of list.split(/,\s*(?:or\s+)?|\s+or\s+/).map((p) => p.trim()).filter(Boolean)) {
    const word = part.toLowerCase();
    if ((DAMAGE_TYPES as readonly string[]).includes(word)) types.push(word as DamageType);
    else other.push(part);
  }
  return { types, other };
}

/** Every trait of the stat block that heals it at the start of its turn. */
export function turnStartHeals(statBlock: unknown): TurnStartHeal[] {
  return entriesOf(statBlock, 'traits').flatMap((e) => {
    const sentences = sentencesOf(e.description);
    const at = sentences.findIndex((s) => /\bregains (\d+) hit points at the start of its turn\b/i.test(s));
    if (at < 0) return [];
    const main = /^(.*?)\bregains (\d+) hit points at the start of its turn\b(.*)$/i.exec(sentences[at])!;
    const amount = Number(main[2]);
    if (!(amount > 0)) return [];
    const unread: string[] = [];
    const damagedBy: DamageType[] = [];
    let needsHp = false;
    let regenFromZero = false;
    // What follows "at the start of its turn" in the same sentence: conditions joined by "and".
    const tail = main[3].replace(/\.$/, '').trim();
    if (tail) {
      const conditions = tail.replace(/^(?:if|while)\s+/i, '').split(/\s+and\s+/);
      for (const c of conditions) {
        if (/^(?:it )?has at least 1 hit point$/i.test(c.trim())) needsHp = true;
        else unread.push(c.trim());
      }
    }
    sentences.forEach((s, n) => {
      if (n === at) return;
      const stop = /^If the .+? takes (.+?) damage(.*?), this trait doesn't function at the start of the .+?'s next turn\.$/i.exec(s.replace(/’/g, "'"));
      if (stop) {
        // "radiant damage or damage from holy water": the types are data, the rest is the DM's.
        const { types, other } = damageTypesIn(stop[1]);
        damagedBy.push(...types);
        const rest = stop[2].replace(/^\s*or\s+/i, '').trim();
        if (other.length || rest) unread.push(`takes ${[...other, rest].filter(Boolean).join(' or ')}`.trim());
        return;
      }
      if (/^The .+? dies only if it starts its turn with 0 hit points and doesn't regenerate\.$/i.test(s.replace(/’/g, "'"))) {
        regenFromZero = true;
        return;
      }
      unread.push(s);
    });
    const hook: TurnHook = { at: 'turnStart', of: 'target', action: { heal: amount } };
    return [{ trait: e.name, amount, hook, damagedBy: [...new Set(damagedBy)], needsHp, regenFromZero, unread }];
  });
}

/** What a turn-start heal does now, from the creature's hit points and the damage types it took since its last turn began. */
export type TurnStartHealOutcome =
  | { do: 'heal'; amount: number }
  | { do: 'stopped'; by: DamageType[] }
  | { do: 'dies' }
  | { do: 'prompt'; why: string[] };

export function turnStartHealOutcome(heal: TurnStartHeal, hp: { current: number } | null | undefined, damagedBy: readonly string[]): TurnStartHealOutcome {
  const current = typeof hp?.current === 'number' ? hp.current : null;
  const by = heal.damagedBy.filter((t) => damagedBy.includes(t));
  const atZero = current !== null && current <= 0;
  if (by.length) return heal.regenFromZero && atZero ? { do: 'dies' } : { do: 'stopped', by };
  if (heal.needsHp && atZero) return { do: 'stopped', by: [] };
  // The text does not say what happens at 0 hit points: the DM's call, not a guess.
  if (atZero && !heal.needsHp && !heal.regenFromZero) return { do: 'prompt', why: ['it is at 0 hit points'] };
  if (heal.unread.length) return { do: 'prompt', why: heal.unread };
  if (current === null) return { do: 'prompt', why: ['its token keeps no hit points'] };
  return { do: 'heal', amount: heal.amount };
}

// ─── Multiattack ────────────────────────────────────────────────

/**
 * One step of a Multiattack, in order: `use` an action or trait by name
 * ("can use its Frightful Presence"), or `attack` `count` times with an
 * entry (`action`: the stat block entry's name where one matches, else
 * null with the words as written in `label`).
 */
export interface MultiattackStep { kind: 'use' | 'attack'; count: number; label: string; action: string | null }

/**
 * The stat block's Multiattack as an ordered list. `complete` says every
 * part of the text was read into a step; where it is false (a choice: "or",
 * "as many as it has heads") the steps hold what was read and the text is
 * the rule. Null where the stat block has no Multiattack.
 */
export function multiattackOf(statBlock: unknown): { text: string; steps: MultiattackStep[]; complete: boolean } | null {
  const lists = ['actions', 'bonusActions'].flatMap((l) => entriesOf(statBlock, l));
  const entry = lists.find((e) => /^Multiattack\b/i.test(e.name.trim()));
  if (!entry) return null;
  const names = lists.filter((e) => e !== entry).map((e) => e.name);
  const match = (words: string): string | null => {
    const want = words.toLowerCase().replace(/\s+attacks?$/, '').trim();
    const forms = [want, want.replace(/ies$/, 'y'), want.replace(/(?:es|s)$/, ''), want.replace(/s$/, '')];
    return names.find((n) => forms.includes(baseEntryName(n).toLowerCase())) ?? null;
  };
  const text = entry.description.trim();
  const steps: MultiattackStep[] = [];
  let complete = true;
  for (const sentence of sentencesOf(text)) {
    const s = sentence.replace(/\.$/, '');
    if (/\bor\b|\binstead\b|\bas many\b|\bif\b/i.test(s)) {
      complete = false;
      continue;
    }
    const use = /\bcan use its (.+?)(?:\s+and then\b.*)?$/i.exec(s);
    if (use && !/\bmakes\b/i.test(use[1])) {
      steps.push({ kind: 'use', count: 1, label: use[1], action: match(use[1]) });
      continue;
    }
    // "makes three attacks: one with its bite and two with its claws"
    const split = /\bmakes (\w+) (?:\w+ )?attacks:\s*(.+)$/i.exec(s);
    if (split) {
      const total = countWord(split[1]);
      const parts = split[2].split(/,\s*(?:and\s+)?|\s+and\s+/).map((p) => p.trim()).filter(Boolean);
      let sum = 0;
      for (const p of parts) {
        const m = /^(\w+) with its (.+)$/i.exec(p);
        const n = m ? countWord(m[1]) : null;
        if (!m || !n) {
          complete = false;
          continue;
        }
        sum += n;
        steps.push({ kind: 'attack', count: n, label: m[2], action: match(m[2]) });
      }
      if (total !== sum) complete = false;
      continue;
    }
    // "makes two attacks with its scimitar", "makes two claw attacks", "makes two melee attacks"
    const plain = /\bmakes (\w+) (?:([\w' -]+?) )?attacks?(?: with its ([\w' -]+))?$/i.exec(s);
    const n = plain ? countWord(plain[1]) : null;
    if (plain && n) {
      const what = plain[3] ?? plain[2] ?? '';
      const action = what && !/^(?:melee|ranged|weapon|melee weapon|ranged weapon)$/i.test(what) ? match(what) : null;
      steps.push({ kind: 'attack', count: n, label: what || 'attack', action });
      continue;
    }
    // "makes two attacks, only one of which can be a bite attack": the count is data, the limit is the text's.
    const counted = /\bmakes (\w+) attacks?\b/i.exec(s);
    const c = counted ? countWord(counted[1]) : null;
    if (c) steps.push({ kind: 'attack', count: c, label: 'attack', action: null });
    complete = false;
  }
  return { text, steps, complete: complete && steps.length > 0 };
}

// ─── Lair ───────────────────────────────────────────────────────

/** The creature's lair as its stat block keeps it (a Markdown import's "Lair Actions" and "Regional Effects"), or null. */
export function lairOf(statBlock: unknown): { lairActions: NameDescription[]; regionalEffects: NameDescription[] } | null {
  const lairActions = entriesOf(statBlock, 'lairActions');
  const regionalEffects = entriesOf(statBlock, 'regionalEffects');
  return lairActions.length || regionalEffects.length ? { lairActions, regionalEffects } : null;
}

/** A roll a regional effect names: dice ("lasts for 1d10 days", "7 (2d6) fire damage") or a chance in a hundred. `words`: the text it stands in. */
export interface RegionalRoll { expression: string; chance?: number; words: string }
/** A save or a check it names, for the DM to ask for. */
export interface RegionalCheck { ability: AbilityKey; skill?: string; dc: number; save: boolean }
export interface RegionalEffect extends NameDescription { rolls: RegionalRoll[]; checks: RegionalCheck[] }

const ABILITY = Object.entries(ABILITY_LABELS).map(([key, label]) => [label.toLowerCase(), key as AbilityKey] as const);
const ABILITY_NAMES = ABILITY.map(([name]) => name).join('|');
const ROLLED = /\b(?:\d+ \((\d*d\d+(?: ?[+-] ?\d+)?)\)|(\d*d\d+(?: ?[+-] ?\d+)?)|(\d{1,2}) ?(?:%|percent)(?= chance\b))( [a-z]+(?: damage)?)?/gi;
/** What each regional effect of a stat block has to roll, in the order of its text. */
export function regionalEffectsOf(statBlock: unknown): RegionalEffect[] {
  return (lairOf(statBlock)?.regionalEffects ?? []).map(({ name, description }) => {
    const text = plainDashes(description);
    return {
      name, description,
      rolls: [...text.matchAll(ROLLED)].map(([words, average, plain, chance]) => (chance
        ? { expression: '1d100', chance: Number(chance), words: words.trim() }
        : { expression: (average ?? plain).replace(/ /g, '').replace(/^d/i, '1d'), words: words.trim() })),
      checks: [...text.matchAll(new RegExp(`\\bDC (\\d+) (${ABILITY_NAMES})(?: \\(([A-Za-z ]+)\\))? (saving throw|check|save)\\b`, 'gi'))].map(([, dc, ability, skill, what]) => ({
        ability: ABILITY.find(([n]) => n === ability.toLowerCase())![1], ...(skill && { skill }), dc: Number(dc), save: !/check/i.test(what),
      })),
    };
  });
}
