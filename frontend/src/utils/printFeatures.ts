/**
 * What page one of the printed sheet says for each feature, feat and trait:
 * its field (uses, points, rolled values, a printed number or choice), read
 * from what the app already knows about the entry. Page one is for paper, so
 * what is spent is drawn empty.
 */
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { collectSheetFeatures, type FeatureEntry } from './featureEntries';
import { featureLine } from './featureLines';
import type { Found } from '@/components/character-sheets/fifth-edition/components/FeaturePointer';
import { groupFeatures, type FeatureGroup } from './featureGroups';
import { sheetPools } from './featureBlocks';
import { spentByAmount } from '@/components/character-sheets/fifth-edition/components/FeatureGroups';
import { crText, limitsAtLevel } from './rules/transform';
import { grantDieSides, hasSpellcasting, riderDamage, sheetAbilityModifier, srdRider } from './rules/fifthEdition';
import { collectModifiers, featureAuras, holds, sheetTags } from './rules/effects/evaluate';
import { reactionDice } from './rules/effects/reactions';
import { restHooks } from './rules/effects/rest';
import { mappingName, usesUnlimited } from './rules/effects/resync';
import { saveAttackFacts, saveAttackOf } from './rules/effects/saveAttack';
import { baseFeatureName, srdMappingByName } from './rules/effects/srdFeatures';
import { formulaValue } from './rules/effects/formula';
import type { AbilityKey } from './rules/effects/model';

export interface PrintFeature {
  index: number;
  name: string;
  group: FeatureGroup | undefined;
  line?: string;
  mark?: 'bonus' | 'reaction';
  /** A chosen option, or the spell level of a once-a-day spell. */
  choice?: string;
  save?: { dc: number; ability: AbilityKey };
  /** A number or dice the sheet worked out ("3d6", "+2", "10 ft"). */
  value?: string;
  /** Empty circles, one per use. */
  circles?: number;
  /** A box to write in, of this many points or uses. */
  of?: number;
  /** An empty box per die rolled in advance. */
  rolled?: number;
  /** A save DC no ability names (Ki). */
  dc?: number;
  /** A use of its own per level (Mystic Arcanum). */
  levels?: string[];
  /** The die held in stock, or rolled for a use. */
  die?: number;
  per?: string;
}

export const hasField = (f: PrintFeature): boolean => [f.choice, f.save, f.dc, f.levels, f.value, f.circles, f.of, f.rolled, f.die, f.per].some((v) => v !== undefined);

/** Only counted numbers on the sheet: ability scores and proficiencies, and what a species' head says. */
const COUNTED = /^(ability score (improvement|increase)|age|size|speed|alignment|languages?|extra language|(superior )?darkvision|.*proficienc(y|ies).*|.*(weapon|armor|combat) training|keen senses|menacing|skill versatility)$/i;

/** The Spellcasting block says this itself where it prints, so no row and no text repeats it. */
export const toldBySpellcasting = (data: FifthEditionCharacterData, name: string): boolean =>
  hasSpellcasting(data) && /^(spellcasting|pact magic)$/i.test(baseFeatureName(name));

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const sentencesOf = (text: string): string[][] => text.split(/[.!?]+(?:\s|$)|\n{2,}/).map(wordsOf).filter((words) => words.length > 0);

/** Whether `words` are those of `of` in their order, with none but other words of it left out. */
const within = (words: readonly string[], of: readonly string[]): boolean => {
  let at = 0;
  for (const word of of) if (at < words.length && word === words[at]) at += 1;
  return at === words.length;
};
const NEGATIONS = ['not', 'no', 'never', 'nor', 'cannot'];
const negations = (words: readonly string[]) => words.filter((word) => NEGATIONS.includes(word)).length;

/**
 * Whether a feature's stored text is the library's own wording of it, as it reads now or as it read before the library added
 * to it (the sheet keeps the copy made when the feature was gained, and nothing marks an edit). Each sentence must be one of
 * the library's with words left out at most, and with its "not": another word, number or ability makes the text the
 * player's, and so does much of it gone. An older text worded otherwise is then printed beside the Spellcasting block:
 * better twice than a player's words lost. False where the library's text is not known.
 */
export function isRulesWording(stored: string, library: string | null | undefined): boolean {
  const [own, theirs] = [wordsOf(stored), wordsOf(library ?? '')];
  if (!own.length || !theirs.length || own.length < theirs.length * 0.7) return false;
  const known = sentencesOf(library!);
  // A short line (a heading, a note of three words) is the library's only word for word.
  return sentencesOf(stored).every((sentence) => known.some((one) => (sentence.length < 5 ? sentence.join(' ') === one.join(' ') : within(sentence, one) && negations(sentence) === negations(one))));
}

/** A name that carries its choice ("Fighting Style: Defense"; with `suffixed`, "Favored Enemy (Undead)"). */
function nameAndChoice(name: string, suffixed: boolean): [string, string | undefined] {
  const chosen = /^(Fighting Style|Hunter's Prey|Defensive Tactics|Multiattack|Superior Hunter's Defense|Pact Boon|Draconic Ancestor|Circle of the Land):\s*(.+)$/i.exec(name)
    ?? (suffixed ? /^(.+?)\s*\(([^()]+)\)\s*$/.exec(name) : null);
  return chosen ? [chosen[1]!, chosen[2]!.replace(/ level$/i, '')] : [name, undefined];
}

/** The bonus action or reaction a feature takes: what its own modifiers say, else its rules text. */
function markOf(actions: ReadonlyArray<string | undefined>, text: string): PrintFeature['mark'] {
  if (actions.includes('reaction') || /\b(as a|use your|uses your|use a) reaction\b/i.test(text)) return 'reaction';
  if (actions.includes('bonus') || /\b(as a|use your|uses your|use a) bonus action\b/i.test(text)) return 'bonus';
  return undefined;
}

const PER: Record<string, string | undefined> = { short: 'short', long: 'long', dawn: 'dawn' };

/** Uses SRD 5.1 gives that the app counts nowhere: for paper alone, by mappingName. */
const PAPER_USES: Record<string, string> = { 'arcane recovery': 'long', 'natural recovery': 'long', 'stroke of luck': 'short', 'divine intervention': '7 days' };
/** The class level each Mystic Arcanum comes at (SRD 5.1). */
const ARCANUM: Array<[number, string]> = [[11, '6th'], [13, '7th'], [15, '8th'], [17, '9th']];

/** The modifiers that stand whatever the moment: the sheet's own, without its conditions of today and without a state that is off. */
export function standingModifiers(data: FifthEditionCharacterData) {
  const tags = sheetTags(data);
  return collectModifiers({ sheet: data }).filter(({ source, modifier: m }) => source.kind !== 'condition' && (!('when' in m) || !m.when || holds(m.when as Parameters<typeof holds>[0], tags)));
}

/**
 * Page one's rows: class and subclass features at the left, then feats, species traits, what was typed in and the background's at the right.
 * `found`: the library's answers for the features the sheet holds as pointers, one per collected feature (FeaturePointer's usePointerTexts).
 */
export function printFeatures(data: FifthEditionCharacterData, found: ReadonlyArray<Found | null | undefined> = []): { own: PrintFeature[]; other: PrintFeature[] } {
  const features = collectSheetFeatures(data);
  const groupOf = new Map(groupFeatures(data, features).flatMap((group) => group.items.map((item) => [item.index, group] as const)));
  const pools = sheetPools(data);
  const mods = standingModifiers(data).filter((m) => m.source.kind === 'feature');
  const auras = featureAuras(mods, data);

  const row = (entry: FeatureEntry, index: number): PrintFeature => {
    const group = groupOf.get(index);
    const own = (source: string) => mappingName(baseFeatureName(source)) === mappingName(baseFeatureName(entry.name));
    const mine = mods.filter((m) => own(m.source.name)).map((m) => m.modifier);
    // A typed feature's parentheses are part of its name; a builder's or a mapped one's hold its choice.
    const [name, choice] = nameAndChoice(entry.name, !!entry.origin);
    const out: PrintFeature = { index, name, group, ...(choice && { choice }) };
    const read = found[index];
    const text = read ? read.text ?? '' : entry.description ?? '';
    // The level in the feature's own class, where the sheet has classes.
    const classLevel = group?.level ?? data.classes?.find((c) => c.name === group?.ofClass)?.level ?? data.level;
    const line = featureLine(entry.name, { origin: entry.origin, level: classLevel, short: read?.short, text });
    if (line) out.line = line;
    const mark = markOf(mine.map((m) => ('action' in m ? m.action : m.kind === 'reaction' ? 'reaction' : undefined)), text);
    if (mark) out.mark = mark;

    const mapping = srdMappingByName(entry.name)?.mapping;
    const pool = pools.find((p) => p.index === index);
    const die = entry.grant ? grantDieSides(entry.grant, data) : entry.die?.die !== undefined ? formulaValue(entry.die.die, data) : undefined;
    if (die) out.die = die;
    if (pool && pool.max > 0) {
      out.of = pool.max;
      // Points healed by the amount are hit points (Lay on Hands).
      if (spentByAmount(entry)) out.value = 'HP';
      out.per = PER[pool.recharge];
    } else if (entry.uses) {
      if (entry.uses.max > 6) out.of = entry.uses.max;
      else out.circles = entry.uses.max;
      out.per = PER[entry.uses.recharge];
    } else if (mapping?.uses && usesUnlimited(mapping.uses, data)) out.per = 'unlimited';
    // Font of Inspiration and its like: a short rest gives every use back, so the row says so.
    const max = out.of ?? out.circles;
    const refills = ({ hook }: { hook: { pool: string | string[]; amount: Parameters<typeof formulaValue>[0] } }) =>
      [hook.pool].flat().map(baseFeatureName).includes(baseFeatureName(entry.name)) && formulaValue(hook.amount, data) >= max!;
    if (max && restHooks(data, 'regain').some(refills)) out.per = PER.short;
    if (entry.foretold) out.rolled = entry.foretold.count;

    const save = saveAttackOf(data, entry);
    const facts = save && saveAttackFacts(data, save);
    if (facts && !('problem' in facts)) {
      out.save = { dc: facts.dc, ability: facts.ability };
      if (facts.dice) out.value = facts.dice;
    }
    const rider = entry.rider && srdRider(entry.name, entry.rider);
    const extra = rider && riderDamage(entry.name, rider, data);
    if (extra && !('problem' in extra)) out.value = extra.dice ? extra.expression.replace(/^\+/, '') : extra.expression;
    for (const m of mine) {
      if (m.kind === 'attack' && m.attack.die) out.value = `d${formulaValue(m.attack.die.sides, data)}`;
      if (m.kind === 'heal' && m.dice) {
        const flat = 'amount' in m && m.amount !== undefined ? formulaValue(m.amount, data) : 0;
        out.value = `${formulaValue(m.dice.count, data)}d${m.dice.sides}${flat ? ` + ${flat}` : ''}`;
      }
      if (m.kind === 'reaction' && m.reaction.do === 'reduce') out.value = reactionDice(m.reaction, data)?.replace('+', ' + ') ?? undefined;
    }
    const aura = auras.find((a) => own(a.name));
    if (aura) out.value = `${aura.feet} ft`;
    if (mapping?.transform) {
      const cr = limitsAtLevel(mapping.transform, classLevel).maxCr;
      if (cr !== null) out.value = `CR ${crText(cr)}`;
    }
    const known = mappingName(baseFeatureName(name));
    const uncounted = out.circles === undefined && out.of === undefined;
    if (uncounted && PAPER_USES[known]) {
      out.circles = 1;
      out.per = PAPER_USES[known];
    }
    if (uncounted && known === 'mystic arcanum') {
      // One use a level; a row that names its level has that one alone.
      const levels = out.choice ? [out.choice] : ARCANUM.filter(([at]) => classLevel >= at).map(([, level]) => level);
      if (levels.length) {
        delete out.choice;
        out.levels = levels;
        out.per = 'long';
      }
    }
    if (known === 'ki' && data.stats?.wisdom) out.dc = 8 + data.proficiencyBonus + sheetAbilityModifier(data, 'wisdom');
    return out;
  };

  // What is played with first: the rows with a field, then those with a sentence, then bare names.
  const weight = (r: PrintFeature) => (hasField(r) ? 0 : r.line ? 1 : 2);
  const rows = features.flatMap((entry, index) => (COUNTED.test(entry.name.trim()) || toldBySpellcasting(data, entry.name) ? [] : [row(entry, index)]));
  const kind = (r: PrintFeature) => r.group?.kind ?? 'Other';
  const RIGHT = ['Feat', 'Species', 'Other', 'Background'];
  const own = rows.filter((r) => !RIGHT.includes(kind(r)));
  // groupFeatures orders classes before their subclasses; the rows follow it.
  const order = [...groupOf.values()];
  own.sort((a, b) => weight(a) - weight(b) || order.indexOf(a.group!) - order.indexOf(b.group!) || a.index - b.index);
  return { own, other: rows.filter((r) => RIGHT.includes(kind(r))).sort((a, b) => weight(a) - weight(b) || RIGHT.indexOf(kind(a)) - RIGHT.indexOf(kind(b)) || a.index - b.index) };
}
