// Added for Mistwarden on 2026-12-25.
/**
 * What a feature of an imported book does, marked in its text: a paragraph of its own that starts with a bold label. Each
 * becomes a block of the feature's mapping (rules/effects/srdFeatures.ts FeatureMapping), as an administrator writes one with
 * the feature-mappings route. The labels:
 *
 *   **Always prepared:** Bless, Aid; 5th level: Haste            alwaysSpells
 *   **Added to the spell list:** Light; 5th level: Fly           listSpells
 *   **Uses:** PB per long rest                                   uses (a number as utils/formulaText.ts reads it)
 *   **Die:** add d6 to your checks and saves; 5th level: d8      die ("take d6 off another's attacks")
 *   **Heals:** 2d6 + Wisdom modifier, one creature, 30 feet, bonus action     a `heal`
 *   **Once per creature:** until a long rest                     on what heals in the same text
 *   **Choose:** 2; 6th level: 3 of Keen Wick, Warm Plate         choice
 *   **In items at once:** 2; 6th level: 3                        the choice's options go into items
 *   **In an item:** weapon or armor, +1, attunement, resistance to cold       what an option gives its item
 *   **On a natural 1:** 1d4 fire damage                          an item's drawback on its holder (itemMarkdown.ts); other words are said as they stand
 *
 * Nothing is guessed and nothing is lost: the paragraph stays in the text, and one that does not read is named in the
 * import's warnings. A mapping that is there already keeps every block it has (`storeMarks`): a hand has written it. A feature
 * the SRD table knows keeps the table's rules.
 */

import type { Prisma } from '@prisma/client';
import type { ListSpell } from '../utils/featureEntries';
import { readFormulaText } from '../utils/formulaText';
import { toJson } from '../utils/prisma-json';
import { SRD_FEATURES, baseFeatureName, type FeatureKind, type FeatureMapping } from '../utils/rules/effects/srdFeatures';
import { DAMAGE_TYPES, type DamageType, type DiceFormula, type Effect, type FeatureHeal, type Formula, type OncePer } from '../utils/rules/effects/model';
import type { LevelFormula } from '../utils/rules/fifthEdition';
import { featureMappingSchema } from '../validators/featureMappings';
import { ITEM_KINDS } from '../validators/items';

const LABELS = ['always prepared', 'added to the spell list', 'uses', 'die', 'heals', 'once per creature', 'choose', 'in items at once', 'in an item'] as const;
type Label = (typeof LABELS)[number];
const MARK = /^\s*\*\*([A-Za-z][A-Za-z0-9 ]{2,30}?)(?::\*\*|\*\*:)[ \t]*(.*)$/;

/** The marked paragraphs of a text by their label, the rest of each on one line. */
function marksIn(text: string, labels: readonly string[]): Array<{ label: string; value: string }> {
  return text.split(/\n\s*\n|\n(?=\s*\*\*)/).flatMap((paragraph) => {
    const found = MARK.exec(paragraph.replace(/\s*\n\s*/g, ' '));
    const label = found?.[1].trim().toLowerCase();
    return found && label && labels.includes(label) ? [{ label, value: found[2].trim().replace(/\.$/, '') }] : [];
  });
}

/** "Bless, Aid; 5th level: Haste; Level 9: Fly": each part with the level it names, null for none. */
function byLevel(value: string): Array<{ level: number | null; text: string }> {
  return value.split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const at = /^(?:(\d{1,2})(?:st|nd|rd|th)[- ]level|level (\d{1,2}))\s*:\s*(.+)$/i.exec(part);
    return at ? { level: Number(at[1] ?? at[2]), text: at[3].trim() } : { level: null, text: part };
  });
}

const names = (text: string): string[] => text.split(',').map((n) => n.replace(/[*_]/g, '').trim()).filter(Boolean);

/** A number that steps up with the level: "2; 6th level: 3". `read` turns each part into its number. */
function steps(value: string, className: string, read: (text: string) => number | null): number | LevelFormula | null {
  const rows = byLevel(value).map(({ level, text }) => ({ level: level ?? 1, value: read(text) }));
  if (rows.length === 0 || rows.some((r) => r.value === null)) return null;
  return rows.length === 1 && rows[0].level === 1 ? rows[0].value : { class: className, steps: rows as Array<{ level: number; value: number }> };
}
const count = (text: string): number | null => (/^\d{1,3}$/.test(text) ? Number(text) : null);

const RECHARGE: Record<string, 'short' | 'long' | 'dawn'> = { 'short rest': 'short', 'short or long rest': 'short', 'short or a long rest': 'short', rest: 'short', 'long rest': 'long', day: 'dawn', dawn: 'dawn' };
const ROLLS: Record<string, string> = { attack: 'attack', check: 'check', 'ability check': 'check', save: 'save', 'saving throw': 'save', damage: 'damage', 'damage roll': 'damage', 'attack roll': 'attack' };

function readDie(value: string, className: string) {
  const [first, ...rest] = value.split(';');
  const said = /^(add|take) (d\d{1,2}) (to|off) (your|another's|an ally's|another creature's) (.+)$/i.exec(first.trim().replace(/’/g, "'"));
  if (!said || (said[1].toLowerCase() === 'add') !== (said[3].toLowerCase() === 'to')) return null;
  const on = said[5].split(/,|\band\b|\bor\b/).map((w) => ROLLS[w.trim().toLowerCase().replace(/s$/, '')]);
  const die = steps([said[2], ...rest].join(';'), className, (text) => (/^d\d{1,2}$/.test(text) ? Number(text.slice(1)) : null));
  if (die === null || on.some((o) => !o)) return null;
  return { do: said[1].toLowerCase() === 'add' ? 'add' : 'reduce', on: [...new Set(on)], whose: said[4].toLowerCase() === 'your' ? 'own' : 'other', die };
}

/** "2d6 + Wisdom modifier": the dice and what is added. */
function readAmount(text: string): { dice?: DiceFormula; amount?: Formula } | null {
  const dice = /^(\d{1,2})d(\d{1,2})(?:\s*(?:\+|plus)\s*(.+))?$/i.exec(text.trim());
  const amount = readFormulaText(dice ? dice[3] ?? '' : text);
  if (dice) return dice[3] && amount === null ? null : { dice: { count: Number(dice[1]), sides: Number(dice[2]) as DiceFormula['sides'] }, ...(amount !== null && { amount }) };
  return amount === null ? null : { amount };
}

function readHeal(value: string): FeatureHeal | null {
  const [much, ...parts] = value.split(',').map((p) => p.trim().toLowerCase().replace(/^an? /, ''));
  const amount = readAmount(much);
  if (!amount) return null;
  const heal: FeatureHeal = { ...amount, to: 'self', action: 'action' };
  for (const part of parts) {
    const feet = /^(?:within )?(\d{1,4}) (?:feet|ft\.?)$/.exec(part);
    if (feet) heal.feet = Number(feet[1]);
    else if (part === 'one creature') heal.to = 'one';
    else if (part === 'touch') heal.feet = 5;
    else if (part === 'bonus action' || part === 'action') heal.action = part === 'action' ? 'action' : 'bonus';
    else if (part !== 'self') return null;
  }
  return heal;
}

function readInItem(value: string, name: string): FeatureMapping['imbue'] | null {
  const imbue: NonNullable<FeatureMapping['imbue']> = {};
  const resist: DamageType[] = [];
  for (const part of value.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean)) {
    const kinds = part.split(/\s+or\s+/);
    const resisted = /^resistance to ([a-z]+)(?: damage)?$/.exec(part)?.[1];
    if (kinds.every((k) => (ITEM_KINDS as readonly string[]).includes(k))) imbue.into = [...(imbue.into ?? []), ...kinds];
    else if (/^\+[1-3]$/.test(part)) imbue.bonus = Number(part) as 1 | 2 | 3;
    else if (part === 'attunement') imbue.attunement = true;
    else if ((DAMAGE_TYPES as readonly string[]).includes(resisted ?? '')) resist.push(resisted as DamageType);
    else return null;
  }
  return { ...imbue, ...(resist.length > 0 && { effects: [{ name, source: { kind: 'item', name }, modifiers: [{ kind: 'resist', damage: resist, level: 'resistance' }] }] }) };
}

/** The mapping a feature's marked paragraphs give, and what of them does not read. `className`: whose levels its steps count; every class together where absent. */
export function readFeatureMarks(name: string, text: string, className = '*'): { mapping: FeatureMapping; warnings: string[] } {
  const mapping: Record<string, unknown> = {};
  const warnings: string[] = [];
  const marks = marksIn(text, LABELS);
  const refuse = (label: string, why = 'does not read') => { warnings.push(`"${name}": "${label[0].toUpperCase()}${label.slice(1)}" ${why}: kept as text only`); };
  const last = new Map(marks.map((m) => [m.label as Label, m.value]));
  const value = (label: Label) => last.get(label);
  const set = (label: Label, key: string, read: (text: string) => unknown) => {
    const said = value(label);
    if (said === undefined) return;
    const block = read(said);
    // Each block is held to the limits a mapping written by hand is held to.
    if (block === null || !featureMappingSchema.safeParse({ [key]: block }).success) refuse(label);
    else mapping[key] = JSON.parse(JSON.stringify(block));
  };
  set('always prepared', 'alwaysSpells', (said) => byLevel(said).map(({ level, text: list }) => ({ level: level ?? 1, spells: names(list) })));
  set('added to the spell list', 'listSpells', (said) => byLevel(said).flatMap(({ level, text: list }): ListSpell[] => (level === null ? names(list) : [{ level, spells: names(list) }])));
  set('uses', 'uses', (said) => {
    const [, much, rest] = /^(.+?)\s*(?:per|\/|each|every)\s*(.+)$/i.exec(said) ?? [];
    const max = much === undefined ? null : readFormulaText(much);
    const recharge = RECHARGE[rest?.trim().toLowerCase() ?? ''];
    return max === null || !recharge ? null : { max, recharge };
  });
  set('die', 'die', (said) => readDie(said, className));
  const rest = /^until (?:it (?:finishes|has finished) )?(?:a|its next) (short(?: or (?:a )?long)?|long) rest$/i.exec(value('once per creature') ?? '')?.[1].toLowerCase();
  const until: OncePer | undefined = !rest ? undefined : rest.startsWith('short') ? 'short' : 'long';
  set('heals', 'effects', (said) => {
    const heal = readHeal(said);
    return heal && [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'heal', ...heal, ...(until && { oncePerTarget: until }) }] }];
  });
  if (value('once per creature') !== undefined && (!until || !mapping.effects)) refuse('once per creature', until ? 'names nothing that heals in this text' : undefined);
  set('choose', 'choice', (said) => {
    const [, many, options] = /^(.+?) of (.+)$/i.exec(said) ?? [];
    const picks = many === undefined ? null : steps(many, className, count);
    const atOnce = value('in items at once');
    const active = atOnce === undefined ? undefined : steps(atOnce, className, count);
    return picks === null || active === null ? null : { name: name.replace(/\s*\([^)]*\)\s*$/, ''), count: picks, options: names(options).map((option) => ({ name: option })), ...(active !== undefined && { imbue: { active } }) };
  });
  if (value('in items at once') !== undefined && !mapping.choice) refuse('in items at once', 'needs a "Choose" that reads');
  set('in an item', 'imbue', (said) => readInItem(said, name));
  return { mapping: mapping as FeatureMapping, warnings };
}

/** What an item's text says happens on a natural 1 of an attack with it, as effects of the item; null for an item that says nothing. */
export function readNaturalOne(name: string, text: string): Effect[] | null {
  const said = marksIn(text, ['on a natural 1'])[0]?.value;
  if (!said) return null;
  const harm = /^(?:its (?:wielder|holder) takes )?(\d{1,2})d(\d{1,2}) ([a-z]+) damage$/i.exec(said);
  const type = harm?.[3].toLowerCase() as DamageType | undefined;
  const reads = !!harm && Number(harm[1]) >= 1 && [4, 6, 8, 10, 12, 20].includes(Number(harm[2])) && (DAMAGE_TYPES as readonly string[]).includes(type!);
  return [{
    name, source: { kind: 'item', name }, modifiers: [],
    trigger: { on: 'natural1', action: reads ? { damage: { count: Number(harm![1]), sides: Number(harm![2]) as DiceFormula['sides'] }, type: type! } : { prompt: said.replace(/[*_]/g, '').slice(0, 200) } },
  }];
}

// ── Into the instance's mappings ──

/** A feature of an imported entry: where it comes from, its name and its text. */
export interface MarkedFeature { kind: FeatureKind; owner: string; name: string; text: string; className?: string }

/** The name of a block as the import's report says it. */
const SAID: Record<string, string> = {
  alwaysSpells: 'always prepared spells', listSpells: 'spells on the list', uses: 'uses', die: 'a die', effects: 'healing', choice: 'a choice', imbue: 'what an item gains',
};

/**
 * The blocks these texts mark, written into the instance's mappings; what was read, kept or refused comes back as warnings for
 * the import's report. A block a mapping has already is never written over, whoever wrote it. A dry run reads and writes nothing.
 */
export async function storeMarks(db: Prisma.TransactionClient, source: string, features: readonly MarkedFeature[], dryRun: boolean): Promise<string[]> {
  const warnings: string[] = [];
  for (const feature of features) {
    const read = readFeatureMarks(feature.name, feature.text, feature.className);
    warnings.push(...read.warnings);
    const blocks = Object.keys(read.mapping);
    const [owner, name] = [feature.owner.trim().toLowerCase(), baseFeatureName(feature.name)];
    if (blocks.length === 0) continue;
    // A mapping's key holds no colon (validators/featureMappings.ts).
    if (!owner || !name || owner.includes(':') || name.includes(':')) { warnings.push(`"${feature.name}": a name with a colon has no rules of its own: kept as text only`); continue; }
    const key = { kind: feature.kind, owner, name };
    const found = await db.featureMapping.findUnique({ where: { kind_owner_name: key } });
    // An instance's mapping speaks instead of the SRD table's, whole: one block of a mark would switch the others off.
    if (!found && (SRD_FEATURES[`${key.kind}:${owner}:${name}`] ?? SRD_FEATURES[`${key.kind}:*:${name}`])) {
      warnings.push(`"${feature.name}": the app has rules for this feature already: kept as text only`);
      continue;
    }
    const had = (found?.mapping ?? {}) as Record<string, unknown>;
    const fresh = Object.fromEntries(Object.entries(read.mapping).filter(([block]) => had[block] === undefined));
    const kept = blocks.filter((block) => !(block in fresh) && JSON.stringify(featureMappingSchema.safeParse(had).data?.[block as keyof FeatureMapping]) !== JSON.stringify(read.mapping[block as keyof FeatureMapping]));
    if (kept.length > 0) warnings.push(`"${feature.name}": its mapping keeps its own ${kept.map((b) => SAID[b] ?? b).join(', ')}`);
    if (Object.keys(fresh).length === 0) continue;
    warnings.push(`"${feature.name}": read as rules: ${Object.keys(fresh).map((b) => SAID[b] ?? b).join(', ')}`);
    if (dryRun) continue;
    const mapping = toJson({ ...had, ...fresh });
    await db.featureMapping.upsert({ where: { kind_owner_name: key }, create: { ...key, source, mapping }, update: { mapping } });
  }
  return warnings;
}
