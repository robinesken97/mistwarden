// Added for Mistwarden on 2027-01-02. Duplicated directory: see model.ts.
/**
 * The good and bad properties of an artifact (SRD 5.1 gives the Orb of Dragonkind two minor beneficial ones, a minor and a major
 * detrimental one, and leaves which to the DM). The tables are this app's own, ten lines for each kind.
 *
 * A property is a text, and where the app can count it also modifiers. Rolled ones are copied, so each may be edited. The DM
 * keeps them all (backend services/itemLore.ts); a row's `artifact` holds those its owner knows, and only these count, while the item
 * is in use as any item's effects are (evaluate.ts).
 */

import { readEffects, type Effect, type Modifier } from './model';

export const ARTIFACT_KINDS = ['minorGood', 'majorGood', 'minorBad', 'majorBad'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];
export interface ArtifactProperty { id: string; kind: ArtifactKind; text: string; modifiers?: Modifier[] }
/** The most properties one item keeps. */
export const ARTIFACT_PROPERTIES_MAX = 20;

type Line = Omit<ArtifactProperty, 'id' | 'kind'>;
export const ARTIFACT_TABLES: Readonly<Record<ArtifactKind, readonly Line[]>> = {
  minorGood: [
    { text: 'Your eyes catch the faintest glow: you have darkvision out to 60 feet.', modifiers: [{ kind: 'sense', sense: 'darkvision', feet: 60 }] },
    { text: 'Winter does not bite you: you have resistance to cold damage.', modifiers: [{ kind: 'resist', damage: ['cold'], level: 'resistance' }] },
    { text: 'Your step is light: your walking speed increases by 5 feet.', modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: 5 }] },
    { text: 'Small sounds reach you: you have a +2 bonus to Wisdom (Perception) checks.', modifiers: [{ kind: 'bonus', target: 'skill.perception', amount: 2 }] },
    { text: 'You are quick to act: you have a +2 bonus to initiative.', modifiers: [{ kind: 'bonus', target: 'initiative', amount: 2 }] },
    { text: 'Water carries you: you have a swimming speed of 30 feet.', modifiers: [{ kind: 'set', target: 'speed.swim', value: 30, ifHigher: true }] },
    { text: 'Your hands are steady: you have a +2 bonus to Dexterity (Sleight of Hand) checks.', modifiers: [{ kind: 'bonus', target: 'skill.sleightOfHand', amount: 2 }] },
    { text: 'You always know which way is north and how long it is until sunrise.' },
    { text: 'Candles and lamps within 30 feet of you light or go out as you wish.' },
    { text: 'You can read the last words written by anyone whose grave you touch.' },
  ],
  majorGood: [
    { text: 'A calm lies over you: you have a +1 bonus to all saving throws.', modifiers: [{ kind: 'bonus', target: 'save.all', amount: 1 }] },
    { text: 'Nothing holds your gaze in terror: you cannot be frightened.', modifiers: [{ kind: 'conditionImmunity', conditions: ['frightened'] }] },
    { text: 'Your blood runs strong: your hit point maximum increases by 10.', modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 10 }] },
    { text: 'The dark hides nothing: you have blindsight out to 15 feet.', modifiers: [{ kind: 'sense', sense: 'blindsight', feet: 15 }] },
    { text: 'You shrug off blasts and bolts: you have resistance to lightning and thunder damage.', modifiers: [{ kind: 'resist', damage: ['lightning', 'thunder'], level: 'resistance' }] },
    { text: 'Your blows find their mark: you have a +1 bonus to attack rolls.', modifiers: [{ kind: 'bonus', target: 'attack.all', amount: 1 }] },
    { text: 'The air bears you: you have a flying speed of 20 feet.', modifiers: [{ kind: 'set', target: 'speed.fly', value: 20, ifHigher: true }] },
    { text: 'Death lets go of you easily: you have advantage on death saving throws.', modifiers: [{ kind: 'roll', on: { kind: 'death' }, mode: 'adv' }] },
    { text: 'Once between long rests you can ask the item one question about its past, and it answers truly.' },
    { text: 'Once between long rests a door, lid or gate you touch opens, whatever holds it shut.' },
  ],
  minorBad: [
    { text: 'Your voice has an edge that puts people off: you have a -2 penalty to Charisma (Persuasion) checks.', modifiers: [{ kind: 'bonus', target: 'skill.persuasion', amount: -2 }] },
    { text: 'Your steps ring out: you have disadvantage on Dexterity (Stealth) checks.', modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'dex', skill: 'stealth' }, mode: 'dis' }] },
    { text: 'You are slow to rouse: you have a -2 penalty to initiative.', modifiers: [{ kind: 'bonus', target: 'initiative', amount: -2 }] },
    { text: 'Beasts mistrust you: you have disadvantage on Wisdom (Animal Handling) checks.', modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'wis', skill: 'animalHandling' }, mode: 'dis' }] },
    { text: 'The item drags at you: your walking speed decreases by 5 feet.', modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: -5 }] },
    { text: 'You forget the name of everyone you meet by the next morning, unless you write it down.' },
    { text: 'Milk sours and bread grows stale within an hour of your touching it.' },
    { text: 'Your shadow moves a moment after you do, and people notice.' },
    { text: 'You talk in your sleep, and what you say is true.' },
    { text: 'Rain falls on you under any sky, a few drops at a time.' },
  ],
  majorBad: [
    { text: 'Fire seeks you out: you have vulnerability to fire damage.', modifiers: [{ kind: 'resist', damage: ['fire'], level: 'vulnerability' }] },
    { text: 'The item feeds on you: your hit point maximum decreases by 10.', modifiers: [{ kind: 'bonus', target: 'hpMax', amount: -10 }] },
    { text: 'Your will wears thin: you have disadvantage on Wisdom saving throws.', modifiers: [{ kind: 'roll', on: { kind: 'save', ability: 'wis' }, mode: 'dis' }] },
    { text: 'Your guard has a gap: you have a -1 penalty to Armor Class.', modifiers: [{ kind: 'bonus', target: 'ac', amount: -1 }] },
    { text: 'Your limbs turn heavy: you have disadvantage on Strength checks and Strength saving throws.', modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'str' }, mode: 'dis' }, { kind: 'roll', on: { kind: 'save', ability: 'str' }, mode: 'dis' }] },
    { text: 'Death pulls at you: you have disadvantage on death saving throws.', modifiers: [{ kind: 'roll', on: { kind: 'death' }, mode: 'dis' }] },
    { text: 'At each new moon the item names a thing it wants, and gives you no benefit until it has it.' },
    { text: 'An old enemy of the item knows, within a mile, where you are.' },
    { text: 'Whoever you have slept beside dreams of the item, and some of them come looking for it.' },
    { text: 'If you part from the item for a day, you can think of nothing but getting it back.' },
  ],
};

/**
 * `count` lines of a kind, each once, none whose text is in `has`; fewer where the table has no more. `random`: from 0 up to 1, as
 * Math.random.
 */
export function drawProperties(kind: ArtifactKind, count: number, has: ReadonlySet<string>, random: () => number): Line[] {
  const left = ARTIFACT_TABLES[kind].filter((line) => !has.has(line.text));
  const drawn: Line[] = [];
  while (drawn.length < count && left.length > 0) drawn.push(...left.splice(Math.floor(random() * left.length), 1));
  return JSON.parse(JSON.stringify(drawn)) as Line[];
}

/** What the properties a row shows do, as effects of the item. */
export function artifactEffects(row: unknown): Effect[] {
  const { artifact, name } = (row ?? {}) as { artifact?: unknown; name?: unknown };
  if (!Array.isArray(artifact)) return [];
  const source = { kind: 'item' as const, name: typeof name === 'string' ? name : 'Artifact' };
  return artifact.slice(0, ARTIFACT_PROPERTIES_MAX).flatMap((p: Partial<ArtifactProperty> | null) => (p && Array.isArray(p.modifiers) ? readEffects([{ name: source.name, source, modifiers: p.modifiers }]) ?? [] : []));
}
