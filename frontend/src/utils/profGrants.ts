// Added for Mistwarden on 2026-12-13.
/**
 * Proficiencies and expertise a feature gives, written into the sheet once as
 * the feature is gained (the level-up, the builder). The mapping's `grants`
 * (rules/effects/srdFeatures.ts, the instance's rows before the SRD table)
 * say what: some given outright, some for the player to pick.
 *
 * Free entry wins: a grant only ever adds. A proficiency, expertise or box
 * entry the sheet has stays; nothing is taken away, and everything written is
 * a plain value the player can change by hand. Nothing is evaluated later.
 * A pick not made grants nothing, more picks than the count are the DM's to
 * allow, and one that does not fit (a skill held
 * already, a name outside the list) is dropped, so the level-up can prepare on
 * every render.
 *
 * A skill or a tool given outright to a character who has it already is offered
 * as a pick of another one in its place (SRD 5.1: skills and tools alone).
 *
 * A sentence that offers a choice ("Artisan's tools of your choice: ..."),
 * as a species' text may stand in a box, is never a held proficiency, and
 * goes as the thing is chosen.
 *
 * Skills and saves are flags with a stored total: the total moves by the
 * proficiency bonus the flag adds, so "Other" does not move. The four boxes
 * (armor, weapons, tools, languages) take names; a name the box holds is
 * not added twice.
 */

import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { FIFTH_EDITION_SKILLS, ABILITY_LABELS, type AbilityKey } from '@/utils/rules/fifthEdition';
import { resolveMapping, type FeatureOrigin, type GrantWhat, type MappingRow, type ProfGrant } from '@/utils/rules/effects';
import { readFeatureEntries } from '@/utils/featureEntries';
import { INSTRUMENTS } from '@/utils/rules/spellComponents';
import { flattenProficiencyGroups, readProficiencyGroups, type ProficiencyGroups } from '@/utils/proficiencies';

/** The SRD's languages, for a pick that names none. */
export const SRD_LANGUAGES = ['Common', 'Dwarvish', 'Elvish', 'Giant', 'Gnomish', 'Goblin', 'Halfling', 'Orc', 'Abyssal', 'Celestial', 'Draconic', 'Deep Speech', 'Infernal', 'Primordial', 'Sylvan', 'Undercommon', 'Aquan', 'Auran', 'Ignan', 'Terran'];

/** A feature of the sheet, or a class's first level (`multiclass`), that may give proficiencies. */
export interface GrantSource { id: string; feature: string; grants: ProfGrant[]; classList?: string[]; /** Gained twice already: a pick of another in its place. */ instead?: string; /** What the same class gives beside it: giving it again is no second. */ carried?: readonly string[] }

/** One choice the player makes: `count` of `from` (free text where absent), `chosen` so far. */
export interface GrantOffer { id: string; feature: string; what: GrantWhat; expertise: boolean; count: number; from?: string[]; chosen: string[]; /** The proficiency held twice that this pick stands in for. */ instead?: string }

/** Picks by offer id. */
export type GrantPicks = Record<string, string[]>;

const lower = (s: string) => s.trim().toLowerCase();

/**
 * The grants of the features of `features` (from index `first`) that have an
 * origin, by the instance's mappings before the SRD table. Where a feature
 * name repeats under one origin (Expertise at two levels) each is its own
 * source, numbered in order.
 */
export function grantSources(features: readonly unknown[], rows: readonly MappingRow[], first = 0): GrantSource[] {
  const seen = new Map<string, number>();
  const out: GrantSource[] = [];
  features.forEach((raw, i) => {
    const entry = typeof raw === 'object' && raw ? readFeatureEntries([raw])[0] : undefined;
    if (!entry?.origin) return;
    const grants = resolveMapping(entry.origin, entry.name, rows)?.mapping.grants;
    if (!grants?.length || i < first) return;
    const base = `${entry.origin.kind}:${lower(entry.origin.owner)}:${lower(entry.name)}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ id: `${base}#${n}`, feature: entry.name, grants });
  });
  return out;
}

/**
 * What a first level in `className`, after another class, gives, with the class's skill list for a pick from it: the instance's mapping,
 * else what the class's row states (`own`, an empty list for nothing), else the SRD's Multiclassing table.
 */
export function multiclassSource(className: string, rows: readonly MappingRow[], classSkills: readonly string[] = [], own?: readonly ProfGrant[]): GrantSource | undefined {
  const origin: FeatureOrigin = { kind: 'class', owner: className };
  const mapped = resolveMapping(origin, 'Multiclass Proficiencies', rows);
  const grants = own && mapped?.from !== 'instance' ? [...own] : mapped?.mapping.grants;
  return grants?.length ? { id: `class:${lower(className)}:multiclass proficiencies#0`, feature: `${className}: multiclass proficiencies`, grants, classList: [...classSkills] } : undefined;
}

/** SRD 5.1, "Tools": the artisan's tools. */
const ARTISAN_TOOLS = ["Alchemist's supplies", "Brewer's supplies", "Calligrapher's supplies", "Carpenter's tools", "Cartographer's tools", "Cobbler's tools", "Cook's utensils", "Glassblower's tools", "Jeweler's tools", "Leatherworker's tools", "Mason's tools", "Painter's supplies", "Potter's tools", "Smith's tools", "Tinker's tools", "Weaver's tools", "Woodcarver's tools"];
/** SRD 5.1, "Tools": what may stand in for a tool gained twice. */
const ALL_TOOLS = [...ARTISAN_TOOLS, ...INSTRUMENTS.map((name) => name.charAt(0).toUpperCase() + name.slice(1)), 'Disguise kit', 'Forgery kit', 'Herbalism kit', "Navigator's tools", "Poisoner's kit", "Thieves' tools"];

/** The pick that stands in for `name`, a skill, tool or language gained twice from places no grant tells of (the builder's species and background). */
export const twiceSource = (what: 'skill' | 'tool', name: string): GrantSource =>
  ({ id: `twice:${what}:${lower(name)}`, feature: `${name}, gained twice`, instead: name, grants: [{ what, pick: { count: 1, ...(what === 'tool' && { from: ALL_TOOLS }) } }] });

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };

/**
 * The choice a class's tool proficiencies offer at its first level, where they are a sentence that offers one ("Three
 * musical instruments of your choice"): as a source of its own, with the sentence it stands for. A list it names no
 * kind of is one the player types into.
 */
export function classToolSource(className: string, sentence: string | undefined): { source: GrantSource; sentence: string } | undefined {
  const text = sentence?.trim();
  if (!text || !/\bof your choice\b|^choose\b/i.test(text)) return undefined;
  const count = NUMBERS[/\b(one|two|three|four)\b/i.exec(text)?.[1].toLowerCase() ?? 'one'];
  const from = [
    ...(/artisan/i.test(text) ? ARTISAN_TOOLS : []),
    ...(/instrument/i.test(text) ? INSTRUMENTS.map((name) => name.charAt(0).toUpperCase() + name.slice(1)) : []),
  ];
  return {
    sentence: text.charAt(0).toUpperCase() + text.slice(1),
    source: { id: `class:${lower(className)}:tool choice#0`, feature: `${className}: tools`, grants: [{ what: 'tool', pick: { count, ...(from.length ? { from } : {}) } }] },
  };
}

// ── Reading the sheet ──

const skillKeyOf = (name: string) => {
  const flat = lower(name).replace(/\s+/g, '');
  return FIFTH_EDITION_SKILLS.find((d) => d.label.toLowerCase().replace(/\s+/g, '') === flat || d.key.toLowerCase() === flat)?.key;
};
const saveKeyOf = (name: string): string | undefined => {
  const n = lower(name);
  const short = (Object.keys(ABILITY_LABELS) as AbilityKey[]).find((k) => k === n || ABILITY_LABELS[k].toLowerCase() === n);
  return short && ABILITY_LABELS[short].toLowerCase();
};

type SkillRow = { proficient?: boolean; expertise?: boolean; bonus?: number };
const skillRows = (sheet: FifthEditionCharacterData) => (sheet.skills ?? {}) as unknown as Record<string, SkillRow>;
const saveRows = (sheet: FifthEditionCharacterData) => (sheet.savingThrows ?? {}) as unknown as Record<string, SkillRow>;
const rankOf = (row: SkillRow | undefined) => (row?.expertise ? 2 : row?.proficient ? 1 : 0);

const BOX: Partial<Record<GrantWhat, keyof ProficiencyGroups>> = { armor: 'armor', weapon: 'weapons', tool: 'tools', language: 'languages' };
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whether a box's text names `name` (case and a plural's s aside): "Battleaxe, handaxe and warhammer" names "Handaxe". */
export const boxHas = (text: string, name: string): boolean => new RegExp(`(^|[^a-z])${escape(lower(name).replace(/s$/, ''))}(s|es)?($|[^a-z])`).test(lower(text));

/** A sentence of a box that offers a choice, with the options it lists up to their "or". */
const CHOICE_SENTENCE = /(?:^|, )[^,]*\bof your choice\b(?::(?:[^,]*,)*?\s*or [^,]*)?/gi;
const tidy = (text: string) => text.replace(/^,\s*/, '');
/** A box's text without the sentences that offer a choice. */
const heldText = (text: string) => tidy(text.replace(CHOICE_SENTENCE, ''));
/**
 * A box's text without the sentence the choice from `from` has made: the one that names every option of it, so that
 * another source's open sentence stays (a Dwarf's, when a Monk picks smith's tools for the class).
 */
const settled = (text: string, from: readonly string[]) => tidy(text.replace(CHOICE_SENTENCE, (sentence) => (from.every((o) => boxHas(sentence, o)) ? '' : sentence)));

const heldInBox = (sheet: FifthEditionCharacterData, what: GrantWhat, name: string) => {
  const box = BOX[what];
  return !!box && boxHas(heldText(readProficiencyGroups(sheet)[box]), name);
};

// ── Writing the sheet ──

/** `sheet` with the names added to the box, as the structured boxes and the flat list the older readers use; the same sheet where nothing is new. */
function withBoxEntries(sheet: FifthEditionCharacterData, what: GrantWhat, names: readonly string[], chosenFrom?: readonly string[]): FifthEditionCharacterData {
  const box = BOX[what];
  if (!box) return sheet;
  const groups = readProficiencyGroups(sheet);
  const added: string[] = [];
  const kept = chosenFrom?.length ? settled(groups[box], chosenFrom) : groups[box];
  for (const name of names.map((n) => n.trim()).filter(Boolean)) {
    if (!boxHas([heldText(kept), ...added].join(', '), name)) added.push(name);
  }
  if (!added.length && kept === groups[box]) return sheet;
  const next: ProficiencyGroups = { ...groups, [box]: [kept, ...added].filter((p) => p.trim()).join(', ') };
  const own = sheet.proficiencies && !Array.isArray(sheet.proficiencies) ? sheet.proficiencies : {};
  return { ...sheet, proficiencies: { ...own, ...next }, proficienciesAndLanguages: flattenProficiencyGroups(next) };
}

/** `sheet` with a skill or a save raised to `rank` (1 proficient, 2 expertise), its stored total moved by the proficiency bonus it adds; the same sheet where it is held already. */
function withRank(sheet: FifthEditionCharacterData, what: 'skill' | 'save', key: string, rank: 1 | 2): FifthEditionCharacterData {
  const rows = what === 'skill' ? skillRows(sheet) : saveRows(sheet);
  const row = rows[key];
  if (!row || rankOf(row) >= rank) return sheet;
  const gain = (rank - rankOf(row)) * (sheet.proficiencyBonus ?? 0);
  const next = { ...row, proficient: true, ...(what === 'skill' ? { expertise: rank === 2 } : {}), ...(typeof row.bonus === 'number' ? { bonus: row.bonus + gain } : {}) };
  const out = { ...sheet, [what === 'skill' ? 'skills' : 'savingThrows']: { ...rows, [key]: next } } as FifthEditionCharacterData;
  if (what === 'skill' && key === 'perception' && typeof sheet.passivePerception === 'number') out.passivePerception = sheet.passivePerception + gain;
  return out;
}

const heldAs = (sheet: FifthEditionCharacterData, what: GrantWhat, name: string): boolean => {
  if (what === 'skill') { const key = skillKeyOf(name); return !!key && rankOf(skillRows(sheet)[key]) >= 1; }
  if (what === 'save') { const key = saveKeyOf(name); return !!key && rankOf(saveRows(sheet)[key]) >= 1; }
  return heldInBox(sheet, what, name);
};

function give(sheet: FifthEditionCharacterData, what: GrantWhat, name: string, expertise: boolean, chosenFrom?: readonly string[]): FifthEditionCharacterData {
  if (what === 'skill') { const key = skillKeyOf(name); return key ? withRank(sheet, 'skill', key, expertise ? 2 : 1) : sheet; }
  if (what === 'save') { const key = saveKeyOf(name); return key ? withRank(sheet, 'save', key, 1) : sheet; }
  return withBoxEntries(sheet, what, [name], chosenFrom);
}

/** The picks of `ids` that fit `options` (when there is a list), each once. More than the offer's count stay: the picker warns. */
const fitting = (chosen: readonly string[] | undefined, options: readonly string[] | undefined): string[] => {
  const out: string[] = [];
  for (const c of chosen ?? []) {
    const hit = options ? options.find((o) => lower(o) === lower(c)) : c.trim();
    if (hit && !out.some((o) => lower(o) === lower(hit))) out.push(hit);
  }
  return out;
};

/**
 * What a species', background's or class's own row wrote on the sheet already, by the kind of source: a feature of that same
 * row that gives it again is the same proficiency, not a second.
 */
export type Carried = Partial<Record<FeatureOrigin['kind'], readonly string[]>>;

/**
 * Works the sources through: the sheet with every fixed grant and every pick
 * written, and the choices still to make or made. Proficiencies first, in
 * order, then expertise (which doubles what is held by then).
 */
function run(sheet: FifthEditionCharacterData, sources: readonly GrantSource[], picks: GrantPicks, carried: Carried): { sheet: FifthEditionCharacterData; offers: GrantOffer[] } {
  let out = sheet;
  const offers: GrantOffer[] = [];
  const allSkills = FIFTH_EDITION_SKILLS.map((d) => d.label);
  for (const expertisePass of [false, true]) {
    for (const source of sources) {
      source.grants.forEach((grant, gi) => {
        const expertise = grant.level === 'expertise';
        if (expertise !== expertisePass) return;
        const twice: string[] = [];
        for (const name of grant.give ?? []) {
          const same = [...(carried[source.id.split(':')[0] as FeatureOrigin['kind']] ?? []), ...(source.carried ?? [])].some((c) => boxHas(c, name));
          if (!expertise && !same && (grant.what === 'skill' || grant.what === 'tool') && heldAs(out, grant.what, name)) twice.push(name);
          out = give(out, grant.what, name, expertise);
        }
        for (const name of twice) {
          const id = `${source.id}/${gi}/${lower(name)}`;
          const options = (grant.what === 'skill' ? allSkills : ALL_TOOLS).filter((s) => !heldAs(out, grant.what, s));
          const picked = fitting(picks[id], options);
          for (const chosen of picked) out = give(out, grant.what, chosen, false);
          offers.push({ id, feature: source.feature, what: grant.what, expertise, count: 1, from: options, chosen: picked, instead: name });
        }
        if (!grant.pick) return;
        const id = `${source.id}/${gi}`;
        const listed = grant.pick.from ?? (grant.pick.fromClassList && source.classList?.length ? source.classList : undefined);
        const chosen = (list: readonly string[] | undefined) => fitting(picks[id], list);
        // Expertise doubles a skill held; a skill pick is one not held; the rest are named by the player or taken from the list.
        const options = grant.what === 'skill'
          ? (expertise ? allSkills.filter((s) => { const k = skillKeyOf(s); return !!k && rankOf(skillRows(out)[k]) === 1; }) : (listed ?? allSkills).filter((s) => !heldAs(out, 'skill', s)))
          : grant.what === 'language' ? (listed ?? SRD_LANGUAGES).filter((s) => !heldAs(out, 'language', s)) : listed?.filter((s) => !heldAs(out, grant.what, s));
        const picked = chosen(options);
        for (const name of picked) out = give(out, grant.what, name, expertise, picked.length >= grant.pick.count ? grant.pick.from : undefined);
        offers.push({ id, feature: source.feature, what: grant.what, expertise, count: grant.pick.count, ...(options ? { from: options } : {}), chosen: picked, ...(source.instead && { instead: source.instead }) });
      });
    }
  }
  return { sheet: out, offers };
}

/** The sheet with the sources' fixed grants and the picks written. */
export const applyGrants = (sheet: FifthEditionCharacterData, sources: readonly GrantSource[], picks: GrantPicks = {}, carried: Carried = {}): FifthEditionCharacterData => run(sheet, sources, picks, carried).sheet;

/** The choices the sources offer on this sheet, with what `picks` chose; `from` lists what may still be chosen. */
export const grantOffers = (sheet: FifthEditionCharacterData, sources: readonly GrantSource[], picks: GrantPicks = {}, carried: Carried = {}): GrantOffer[] => run(sheet, sources, picks, carried).offers;

/** What an offer asks for, as a phrase after "Choose": "two skills to double", "one tool". */
export function offerLabel(o: GrantOffer): string {
  const words = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
  return `${words[o.count] ?? o.count} ${offerNoun(o)}${o.instead ? ` in place of ${o.instead}` : ''}`;
}

/** The group head over an offer's options, the count beside it saying how many: "Skills to double", "Tool". */
export function offerHead(o: GrantOffer): string {
  return `${offerNoun(o).replace(/^./, (c) => c.toUpperCase())}${o.instead ? ` in place of ${o.instead}` : ''}`;
}

function offerNoun(o: GrantOffer): string {
  const noun = { skill: 'skill', save: 'saving throw', tool: 'tool', weapon: 'weapon', armor: 'armor', language: 'language' }[o.what];
  return `${noun}${o.count > 1 && o.what !== 'armor' ? 's' : ''}${o.expertise ? ' to double' : ''}`;
}
