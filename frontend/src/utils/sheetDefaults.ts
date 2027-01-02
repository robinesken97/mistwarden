// Added for Mistwarden on 2027-01-01.
/**
 * What a value typed over on a 5E sheet goes back to: what its classes, species, background and features give, by the
 * library's rows where they are read (`library`) and by the sheet alone where that is enough. Undefined where nothing
 * says it, so that no way back is offered to a guess. Read only: the editor writes what the player presses.
 */

import type { FifthEditionAttack, FifthEditionCharacterData, FifthEditionHitDice, FifthEditionInventoryItem, FifthEditionSpell } from '@/types/game-systems/fifthEdition';
import type { BackgroundRow, CharacterOptions, SpeciesRow } from '@/types/characterOptions';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import { speciesNumbers } from '@/utils/characterBuilder';
import { TWO_HANDED_LINE } from '@/utils/combatRequests';
import { readFeatureEntries, type FeatureEntry, type FeatureUses } from '@/utils/featureEntries';
import { hitDieSize } from '@/utils/hitDice';
import { averageHitDie, spellSlotsFor, withSubclassCasting, type LibraryClass, type LibrarySubclass } from '@/utils/levelUp';
import { appliedItem, appliedSpell } from '@/utils/libraryRows';
import { grantSources, multiclassSource, type GrantSource } from '@/utils/profGrants';
import { nameKey, rowVersions, sameName as same, type OnePerName } from '@/utils/onePerName';
import { hpMaxPerLevelBonus, sheetModifiers } from '@/utils/rules/effects';
import { manualAttackRow, type DerivedAttack } from '@/utils/rules/effects/attacks';
import { resolveMapping, resyncFeatures, type MappingRow } from '@/utils/rules/effects/resync';
import type { FeatureOrigin } from '@/utils/rules/effects/srdFeatures';
import { ABILITY_LABELS, FIFTH_EDITION_SKILLS, sheetClassLevels, spellcastingAbilityKey, type SpellSlotPools } from '@/utils/rules/fifthEdition';
import { castingClasses } from '@/utils/rules/spellAbility';
import { isCanonicalWeaponProperty } from '@/utils/weaponProperties';

type Sheet = FifthEditionCharacterData;

/** The library's rows as far as they are read. */
export interface SheetLibrary {
  classes?: readonly LibraryClass[];
  subclasses?: readonly LibrarySubclass[];
  /** Every book's row, a switched-off one's too (services/api.ts 'numbers'). */
  options?: CharacterOptions;
  mappings?: readonly MappingRow[];
  edition?: string;
  /** The edition is still being read: what it decides is not worked out. */
  editionUnknown?: boolean;
}

/** The sheet's classes where their levels are its level: else nothing can be counted from them. */
function countedClasses(sheet: Sheet) {
  const classes = sheetClassLevels(sheet);
  return classes.length > 0 && classes.reduce((sum, c) => sum + c.level, 0) === sheet.level ? classes : [];
}

/** The size of a class's hit die: the library's, else the one of its pool on the sheet. */
export function hitDieOf(sheet: Sheet, className: string, library: SheetLibrary): number | undefined {
  const row = library.classes?.find((c) => same(c.name, className));
  if (row) return row.progression.hitDie;
  const pools = sheet.hitDice ?? [];
  const pool = pools.find((p) => same(p.class, className)) ?? (pools.length === 1 ? pools[0] : undefined);
  return (pool && hitDieSize(pool.die ?? pool.total ?? '')) ?? undefined;
}

/**
 * The hit point maximum the classes give: the first level's whole die, each further level what it rolled at its level-up or the
 * die's average, Constitution and the features that add to every level. Without what effects add, as the sheet stores it.
 */
export function defaultHitPointMaximum(sheet: Sheet, library: SheetLibrary = {}): number | undefined {
  const classes = countedClasses(sheet);
  if (!classes.length || !sheet.stats?.constitution) return undefined;
  const mods = sheetModifiers(sheet);
  const con = Math.floor((sheet.stats.constitution.score - 10) / 2);
  let total = 0;
  for (const [i, { name, level }] of classes.entries()) {
    const die = hitDieOf(sheet, name, library);
    if (!die) return undefined;
    total += level * (averageHitDie(die) + con + hpMaxPerLevelBonus(sheet, mods, name));
    if (i === 0) total += die - averageHitDie(die);
    for (const rolled of sheet.levelUps ?? []) {
      if (same(rolled.className, name) && rolled.classLevel <= level && rolled.hpRoll !== undefined) total += rolled.hpRoll - (i === 0 && rolled.classLevel === 1 ? die : averageHitDie(die));
    }
  }
  return Math.max(1, total);
}

/** The die and the number of Hit Dice of a pool, by the class it names. */
export function defaultHitDice(sheet: Sheet, pool: Pick<FifthEditionHitDice, 'class'>, library: SheetLibrary): { die: string; maximum: number } | undefined {
  const held = countedClasses(sheet).find((c) => same(c.name, pool.class));
  const row = library.classes?.find((c) => same(c.name, pool.class));
  return held && row ? { die: `d${row.progression.hitDie}`, maximum: held.level } : undefined;
}

/** SRD 5.1, "Classes": for a sheet whose library cannot be read. */
const SRD_HIT_DICE: Readonly<Record<string, number>> = { barbarian: 12, fighter: 10, paladin: 10, ranger: 10, bard: 8, cleric: 8, druid: 8, monk: 8, rogue: 8, warlock: 8, sorcerer: 6, wizard: 6 };

/** A new row of Hit Dice: the first class of the sheet without one, with its own die; one to fill in where none is known. */
export function newHitDie(sheet: Sheet, library: SheetLibrary): FifthEditionHitDice {
  const classes = sheetClassLevels(sheet);
  const next = classes.find((c) => !(sheet.hitDice ?? []).some((pool) => same(pool.class, c.name))) ?? classes[0];
  const name = next?.name ?? sheet.class ?? '';
  const die = library.classes?.find((c) => same(c.name, name))?.progression.hitDie ?? SRD_HIT_DICE[name.trim().toLowerCase()] ?? 8;
  return { class: name, die: `d${die}`, maximum: 1, remaining: 1 };
}

/** What the one class of a sheet gives now; undefined for several classes, or where its die is not known. The die of the sheet's own pool goes before the library's. */
function givenBy(sheet: Sheet, library: SheetLibrary): { maximum: number; dice: FifthEditionHitDice & { maximum: number } } | undefined {
  const [held, ...more] = countedClasses(sheet);
  if (!held || more.length > 0 || (sheet.hitDice ?? []).length !== 1) return undefined;
  const pool = sheet.hitDice![0];
  const own = same(pool.class, held.name) ? hitDieSize(pool.die ?? pool.total ?? '') : undefined;
  const die = own ?? library.classes?.find((c) => same(c.name, held.name))?.progression.hitDie;
  const dice = { ...pool, class: held.name, die: `d${die}`, maximum: held.level };
  // Without the library, whose die would go before the pool's.
  const maximum = die ? defaultHitPointMaximum({ ...sheet, hitDice: [dice] }) : undefined;
  return maximum === undefined ? undefined : { maximum, dice };
}
const diceWords = (pool: FifthEditionHitDice) => `${pool.class} ${pool.maximum}${pool.die}`.toLowerCase();
const unlike = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

/** What `followed` works from: the sheet as its hit points and as its Hit Dice last stood by other hands than its own, and as it left it. */
export interface Followed { hp: Sheet; dice: Sheet; left: Sheet }

/**
 * A sheet whose class, level or Constitution was typed: the hit point maximum and the Hit Dice go along where they were what the
 * sheet gave, never over a number somebody typed. Who was unhurt stays so, and spent dice stay spent. The boxes commit with every
 * key ("1" on the way to "10"), so the numbers are worked out each time from those that stood before the typing (`before`), and
 * the old level gives them back. The first look (`before` null) changes nothing.
 */
export function followed(sheet: Sheet, before: Followed | null, library: SheetLibrary): { sheet: Sheet; seen: Followed } {
  if (!before) return { sheet, seen: { hp: sheet, dice: sheet, left: sheet } };
  // Numbers changed since by somebody else are the new start, on the sheet as it stood when they were.
  const since = { ...before.left, hp: sheet.hp, hitDice: sheet.hitDice };
  const from = { hp: unlike(sheet.hp, before.left.hp) ? since : before.hp, dice: unlike(sheet.hitDice, before.left.hitDice) ? since : before.dice };
  const next = { ...sheet };
  const now = givenBy(sheet, library);
  const hp = from.hp.hp;
  if (now && hp && givenBy(from.hp, library)?.maximum === hp.maximum) {
    next.hp = now.maximum === hp.maximum ? hp : { ...hp, maximum: now.maximum, current: hp.current >= hp.maximum ? now.maximum : Math.min(hp.current, now.maximum) };
  }
  const [pool] = from.dice.hitDice ?? [];
  const gave = givenBy(from.dice, library)?.dice;
  if (now && pool && gave && diceWords(gave) === diceWords(pool)) {
    const spent = Math.max(0, gave.maximum - pool.remaining);
    next.hitDice = diceWords(now.dice) === diceWords(pool) ? from.dice.hitDice : [{ ...now.dice, remaining: Math.max(0, now.dice.maximum - spent) }];
  }
  const changed = unlike(next.hp, sheet.hp) || unlike(next.hitDice, sheet.hitDice);
  return { sheet: changed ? next : sheet, seen: { ...from, left: next } };
}

/** The books the sheet's features of this origin name. */
const booksOf = (sheet: Pick<Sheet, 'featuresAndTraits'>, kind: FeatureOrigin['kind'], owner: string) =>
  readFeatureEntries(sheet.featuresAndTraits).flatMap((f) => (f.origin?.kind === kind && same(f.origin.owner, owner) && f.origin.source ? [f.origin.source] : []));

/**
 * The rows of one name the sheet may have been made with: the named book's alone, switched off as it may be and none where it is
 * not sent, never another's; of a sheet that names no book each of them, those of the campaign's edition where there are any.
 */
function rowsOn<T extends { source: string; otherEdition?: boolean }>(rows: readonly T[], books: readonly string[]): T[] {
  if (books.length) return rows.filter((r) => books.includes(r.source));
  const own = rows.filter((r) => !r.otherEdition);
  return own.length ? own : [...rows];
}

/** What the species (or subspecies) the sheet names gives, once for each pair of books it may be from. */
function speciesOn(sheet: Pick<Sheet, 'race' | 'featuresAndTraits'>, library: SheetLibrary) {
  const all = library.options?.species ?? [];
  const subOf = (row: SpeciesRow) => row.data.subspecies.find((s) => same(s.name, sheet.race) || same(`${s.name} ${row.name}`, sheet.race));
  const names = new Set(all.filter((r) => same(r.name, sheet.race) || subOf(r)).map((r) => nameKey(r).trim()));
  return [...names].flatMap((name) => {
    const rows = all.filter((r) => same(r.name, name));
    const books = booksOf(sheet, 'species', name);
    // A book that only adds subspecies has no speed: the species itself is another's.
    const whole = rows.filter((r) => r.data.speed !== undefined || rows.every((o) => o.data.speed === undefined));
    const bases = rowsOn(whole, rowsOn(rows, books).every((r) => whole.includes(r)) ? books : []);
    const told = rows.filter(subOf);
    if (!told.length) return bases.map((row) => speciesNumbers(row, undefined));
    const subs = rowsOn(told, [...new Set(told.map((r) => subOf(r)!.name))].flatMap((sub) => booksOf(sheet, 'species', sub))).map((r) => subOf(r)!);
    return bases.flatMap((row) => subs.map((sub) => speciesNumbers({ ...row, data: { ...row.data, subspecies: [sub] } }, sub.name)));
  });
}

/** Of a name's rows the one of the book the sheet's features name, else the first. */
const ofBook = <T extends { source: string }>(rows: readonly T[], books: readonly string[]): T | undefined => rows.find((r) => books.includes(r.source)) ?? rows[0];

/** The species a stored sheet names, as the creator holds its choice: the library's row and subspecies, or the name alone where it has none. */
export function storedSpecies(sheet: Pick<Sheet, 'race' | 'featuresAndTraits'>, species: ReadonlyArray<OnePerName<SpeciesRow>>): { name: string; id?: string; source?: string; subspecies?: string } | null {
  const race = sheet.race?.trim();
  if (!race) return null;
  const rows = species.flatMap((s) => rowVersions<SpeciesRow>(s));
  const subOf = (row: SpeciesRow) => row.data.subspecies.find((s) => same(s.name, race) || same(`${s.name} ${row.name}`, race))?.name;
  const named = rows.filter((r) => same(r.name, race));
  const found = named.length ? named : rows.filter(subOf);
  const row = found.length ? ofBook(found, [...booksOf(sheet, 'species', found[0].name), ...booksOf(sheet, 'species', subOf(found[0]) ?? '')]) : undefined;
  return row ? { name: row.name, id: row.id, source: row.source, subspecies: named.length ? undefined : subOf(row) } : { name: race };
}

/** The same for its background. */
export function storedBackground(sheet: Pick<Sheet, 'background' | 'featuresAndTraits'>, backgrounds: ReadonlyArray<OnePerName<BackgroundRow>>): { name: string; id?: string; source?: string } | null {
  const name = sheet.background?.trim();
  if (!name) return null;
  const row = ofBook(backgrounds.flatMap((b) => rowVersions<BackgroundRow>(b)).filter((b) => same(b.name, name)), booksOf(sheet, 'background', name));
  return row ? { name: row.name, id: row.id, source: row.source } : { name };
}

/** The walking speed and darkvision of the species (or subspecies) the sheet names; undefined where its book is not known and the books differ. */
export function speciesDefaults(sheet: Pick<Sheet, 'race' | 'featuresAndTraits'>, library: SheetLibrary): { speed?: number; darkvision: number } | undefined {
  const [first, ...others] = speciesOn(sheet, library).map(({ speed, darkvision }) => ({ speed, darkvision: darkvision ?? 0 }));
  return first && others.every((o) => o.speed === first.speed && o.darkvision === first.darkvision) ? first : undefined;
}

/** Whether the first class gives proficiency in a save. */
export const classGivesSave = (sheet: Sheet, ability: string, library: SheetLibrary): boolean =>
  !!library.classes?.find((c) => same(c.name, sheetClassLevels(sheet)[0]?.name))?.progression.savingThrows?.some((a) => same(a, ability));

/** Whether the species or the background gives proficiency in a skill, by its key. What the class let the player choose is not on the sheet. */
export function originGivesSkill(sheet: Sheet, skill: string, library: SheetLibrary): boolean {
  const label = FIFTH_EDITION_SKILLS.find((s) => s.key === skill)?.label;
  const backgrounds = rowsOn((library.options?.backgrounds ?? []).filter((b) => same(b.name, sheet.background)), booksOf(sheet, 'background', sheet.background ?? '')).map((b) => b.data.skills ?? []);
  // Of a book not known, only what each of them gives.
  return [backgrounds, speciesOn(sheet, library).map((n) => n.skills)].some((lists) => lists.length > 0 && lists.every((l) => l.some((s) => same(s, label))));
}

/** A feature that says it gives a skill, where no row of the library counts it. */
const GIVES_SKILL = /\bgain proficiency (?:in|with)\b[^.]*\bskills?\b/i;

/**
 * How many skills the sheet's species, background, classes and features give; undefined where one of them is not in the library or
 * a feature gives some nothing counts, so that nobody is told of too many by a guess. Of a name several books have, the most one gives.
 */
export function defaultSkillCount(sheet: Sheet, library: SheetLibrary): number | undefined {
  const [first, ...more] = countedClasses(sheet).map((c) => library.classes?.find((l) => same(l.name, c.name)));
  const species = speciesOn(sheet, library);
  const backgrounds = rowsOn((library.options?.backgrounds ?? []).filter((b) => same(b.name, sheet.background)), booksOf(sheet, 'background', sheet.background ?? ''));
  if (library.editionUnknown || !first?.progression.skillChoices || more.some((c) => !c) || !species.length || !backgrounds.length) return undefined;
  const mappings = library.mappings ?? [];
  const features = readFeatureEntries(sheet.featuresAndTraits);
  const skillsOf = (sources: readonly GrantSource[]) => sources.flatMap((s) => s.grants).filter((g) => g.what === 'skill' && g.level !== 'expertise').reduce((n, g) => n + (g.give?.length ?? 0) + (g.pick?.count ?? 0), 0);
  const counted = features.map((f) => skillsOf(grantSources([f], mappings)));
  if (features.some((f, i) => !counted[i] && f.origin?.kind !== 'species' && f.origin?.kind !== 'background' && GIVES_SKILL.test(`${f.name}. ${f.description ?? ''}`))) return undefined;
  const others = more.map((c) => skillsOf([multiclassSource(c!.name, mappings, c!.progression.skillChoices?.from, c!.progression.multiclass?.proficiencies)].filter((s): s is GrantSource => !!s)));
  return first.progression.skillChoices.count + Math.max(...species.map((n) => n.skills.length + (n.skillChoices ?? 0)))
    + Math.max(...backgrounds.map((b) => (b.data.skills?.length ?? 0) + (b.data.skillChoices?.count ?? 0))) + [...counted, ...others].reduce((sum, n) => sum + n, 0);
}

/** The spellcasting class and ability the sheet's classes give; the class typed stays where it is one that casts. */
export function defaultSpellcasting(sheet: Sheet): { class: string; ability: string } | undefined {
  // What is typed in the two boxes is what is asked about, so it has no say.
  const casting = castingClasses({ ...sheet, spellcasting: { ...sheet.spellcasting, class: '', ability: '' } });
  const own = casting.find((c) => same(c.name, sheet.spellcasting?.class)) ?? casting[0];
  return own && { class: own.name, ability: ABILITY_LABELS[own.ability] };
}

export const sameAbility = (a: string | undefined, b: string | undefined) => spellcastingAbilityKey(a) === spellcastingAbilityKey(b);

/** The slot totals of the sheet's classes; undefined until the library says how each of them casts, and where the books of a subclass that may cast differ or its own is not listed. */
export function defaultSlots(sheet: Sheet, library: SheetLibrary): SpellSlotPools | undefined {
  const levels = countedClasses(sheet);
  const progressionOf = (name: string) => {
    const row = library.classes?.find((c) => same(c.name, name));
    const held = sheet.classes?.find((c) => same(c.name, name))?.subclass;
    const sub = library.subclasses?.find((s) => same(s.name, held) && (!s.className || same(s.className, name)));
    if (!row || !sub || row.progression.casterKind !== 'none') return row?.progression;
    const [first, ...others] = rowsOn(rowVersions<LibrarySubclass>(sub), booksOf(sheet, 'subclass', sub.name)).map((s) => withSubclassCasting(row, s).progression);
    return others.every((o) => JSON.stringify(o) === JSON.stringify(first)) ? first : undefined;
  };
  if (library.editionUnknown || !levels.length || !levels.every((c) => progressionOf(c.name))) return undefined;
  return spellSlotsFor(levels, progressionOf, library.edition);
}

/** The spellcasting block with the totals of `pools`, what is spent and the slots made from sorcery points kept. */
export function withSlots(casting: NonNullable<Sheet['spellcasting']>, pools: SpellSlotPools): NonNullable<Sheet['spellcasting']> {
  const slots = Object.fromEntries(([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((level) => {
    const total = (pools.slots[level - 1] ?? 0) + (casting.createdSlots?.[String(level) as '1'] ?? 0);
    return [level, { total, expended: Math.min(casting.slots?.[level]?.expended ?? 0, total) }];
  })) as unknown as NonNullable<Sheet['spellcasting']>['slots'];
  const { pactSlots: was, ...rest } = casting;
  return { ...rest, slots, ...(pools.pact && { pactSlots: { ...pools.pact, expended: Math.min(was?.expended ?? 0, pools.pact.total) } }) };
}

/** The uses a feature's mapping counts on this sheet: `uses` absent where it counts none at this level. Undefined where no mapping does. */
export function defaultUses(sheet: Sheet, features: readonly FeatureEntry[], index: number, library: SheetLibrary): { uses?: FeatureUses } | undefined {
  const feature = features[index];
  if (!feature?.origin || !resolveMapping(feature.origin, feature.name, library.mappings ?? [])?.mapping.uses) return undefined;
  const asked = features.map((f, i) => (i === index ? { ...f, blocksMode: { ...f.blocksMode, uses: 'computed' as const } } : f));
  const { features: _templates, ...rest } = sheet as Sheet & { features?: unknown };
  const synced = resyncFeatures({ ...rest, featuresAndTraits: asked }, library.mappings ?? [], {}).sheet as Sheet;
  const entry = synced.featuresAndTraits?.[index] as FeatureEntry | undefined;
  // A later entry of one tracker has its uses counted on the first and is left as it is.
  return { uses: entry?.uses };
}

/** The worked-out attack a row of one's own was made from: of the same item or feature. A homemade attack of the same name is none. */
export const workedOutOf = (attack: FifthEditionAttack, worked: readonly DerivedAttack[]): DerivedAttack | undefined => {
  const from = attack.derivedFrom;
  return from && worked.find(({ derivedFrom: w }) => w.inventoryIndex === from.inventoryIndex && w.feature === from.feature
    // The place now holds another item of the library.
    && (!from.libraryItemId || !w.libraryItemId || from.libraryItemId === w.libraryItemId));
};

/** The row with the worked-out numbers again: to hit, damage, range, the rules' properties and the further damage lines. Its name, notes, own properties and own damage lines stay. */
export function attackAsWorkedOut(attack: FifthEditionAttack, worked: DerivedAttack): FifthEditionAttack {
  const row = manualAttackRow(worked);
  const properties = [...row.properties, ...(attack.properties ?? []).filter((p) => !isCanonicalWeaponProperty(p) && !row.properties.some((w) => same(w, p)))];
  // The weapon's own dice for both hands, in a line or rolled by the row itself, stand in for the line typed by any name.
  const bothHands = worked.oneHandedDamageRoll !== undefined || row.additionalDamage?.some((d) => TWO_HANDED_LINE.test(d.label));
  const lines = [...(row.additionalDamage ?? []), ...(attack.additionalDamage ?? []).filter((d) => !(bothHands && TWO_HANDED_LINE.test(d.label ?? '')) && !row.additionalDamage?.some((w) => same(w.label, d.label)))];
  const { additionalDamage: _was, ...kept } = attack;
  return {
    ...kept, attackBonus: row.attackBonus, damageRoll: row.damageRoll, damageType: row.damageType, range: row.range, properties,
    ...(lines.length > 0 && { additionalDamage: lines }),
  };
}

/** Whether the row's numbers are no longer the worked-out ones. */
export function attackDiffers(attack: FifthEditionAttack, worked: DerivedAttack): boolean {
  const facts = (a: FifthEditionAttack) => JSON.stringify([
    a.attackBonus, a.damageRoll, a.damageType ?? '', a.range ?? 0, [...(a.properties ?? [])].map((p) => p.toLowerCase()).sort(),
    (a.additionalDamage ?? []).map((d) => JSON.stringify([d.label ?? '', d.damageRoll, d.damageType ?? ''])).sort(),
  ]);
  return facts(attack) !== facts(attackAsWorkedOut(attack, worked));
}

/** What the item fields of the editor hold, in one form for both sides. */
const itemFacts = ({ weight, value, armor, acBonus, requiresAttunement, heals }: FifthEditionInventoryItem) =>
  JSON.stringify([weight ?? 0, value ?? 0, armor ? [armor.kind, armor.base, armor.bonus ?? 0, armor.strengthReq ?? 0] : null, acBonus ?? 0, !!requiresAttunement, !!heals]);

/**
 * The row with the numbers of its library item again: weight, value, armor, attunement. Its name stays (the DM may have named it for a
 * player who does not know what it is), and so do quantity, notes, charges and effects. A magic variant keeps what makes it one.
 */
export function itemAsInLibrary(row: FifthEditionInventoryItem, item: ItemSummary): FifthEditionInventoryItem {
  const variant = !!(row.libraryBonus || row.libraryBaseItemId);
  const from = appliedItem(variant ? row : { ...row, armor: undefined }, item);
  return {
    ...row, weight: from.weight, value: from.value, armor: from.armor, acBonus: variant ? row.acBonus : undefined,
    requiresAttunement: from.requiresAttunement, attuned: from.requiresAttunement ? row.attuned : false, heals: undefined,
  };
}

export const itemDiffers = (row: FifthEditionInventoryItem, item: ItemSummary): boolean => itemFacts(row) !== itemFacts(itemAsInLibrary(row, item));

/** Whether the spell's name, level, ritual or concentration is no longer the library's. */
export const spellDiffers = (row: FifthEditionSpell, spell: SpellSummary): boolean => {
  const facts = (s: FifthEditionSpell) => JSON.stringify([s.name, s.level, !!s.ritual, !!s.concentration]);
  return facts(row) !== facts(appliedSpell(row, spell));
};
