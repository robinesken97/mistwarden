// Added for Mistwarden on 2026-12-16 (descriptions pilot, dev page only).
// ============================================
// The pilot's detail compositions: what goes inside the real opened rows (pages/dev/Descriptions.tsx has the shells) in look A or B. Facts first
// (RulesFacts), then the text (RulesText); what the row above already says (its line, its ring, its pill) is not said again. Every group is a Block
// (parts 12 px apart), the groups 24 apart (BlockStack).
// ============================================

import { useId, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { BlockStack } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { SourceHint } from '@/components/campaign/LibraryRow';
import RulesText, { Element, RulesChoices, RulesEntries, RulesFacts, type Fact, type RulesLook } from '@/components/common/RulesText';
import { hitDiceSymbol, type FactSymbolName } from '@/components/common/factSymbols';
import { knownFeatureUses } from '@/utils/featureUses';
import { cn } from '@/utils/cn';
import { itemType } from '@/utils/libraryRowContent';
import { ABILITY_KEYS, abilityModifier, formatModifier } from '@/utils/rules/fifthEdition';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import type { NpcStatBlock } from '@/types';
import { FIGHTER } from './srdSamples';
import { MARKS } from './marks';
import { FIGHTER_EQUIPMENT, SPIDER_SENSES, UNITS, featureParts, featuresByLevel, skillChoice } from './units';

type SourceFrom = Parameters<typeof SourceHint>[0]['from'];

/** A unit of text with its hand-made marks. */
const Unit = ({ id, look }: { id: string; look: RulesLook }) => <RulesText text={UNITS[id]} marks={MARKS[id]} look={look} />;

// ── Class ──

/** The groups of a card: each under its accent sub-header, a hairline between them with 16 px of ink on both sides, the text under a head 12 px of ink, rows 16 (index.css). */
const DETAILS = 'library-row-details flex flex-col';

/** The symbol of each fact of a class's head. */
const CLASS_FACT_SYMBOL: Record<string, FactSymbolName> = {
  'Hit Points at 1st Level': 'hitPoints', 'Hit Points at Higher Levels': 'hitPoints', Armor: 'armor', Weapons: 'weapons', Tools: 'tools',
  'Saving Throws': 'savingThrows',
};

/** A fact whose value is a unit of text with its hand-made marks. */
const marked = (label: string, symbol: FactSymbolName, id: string, look: RulesLook, text = UNITS[id]): Fact => ({ label, symbol, text, value: <RulesText text={text} marks={MARKS[id]} look={look} /> });

/** The first column of the class's two-column lists (Proficiencies, Skills): one width, so the second skills column stands under the proficiencies' values. */
const CLASS_COLUMN = '7.5rem';

/** The symbols and names of the skills a class chooses from, two columns: one line each, the symbols under each other. */
function SkillGrid({ skills }: { skills: ReadonlyArray<{ key: string; label: string }> }) {
  return (
    <ul style={{ gridTemplateColumns: `${CLASS_COLUMN} minmax(0, 1fr)` }} className="m-0 grid list-none gap-x-3 gap-y-3 p-0 text-sm leading-5">
      {skills.map((s) => <li key={s.key} className="min-w-0 [text-box:trim-both_cap_alphabetic]"><Element kind="skill" name={s.key}>{s.label}</Element></li>)}
    </ul>
  );
}

type Feature = ReturnType<typeof featuresByLevel>[number];

/** A feature's text, its choices under it as its children. */
function FeatureBody({ feature, look }: { feature: Feature; look: RulesLook }) {
  const id = `fighter:feature:${feature.name}`;
  const { choices } = featureParts(feature.text);
  return (
    <>
      <Unit id={id} look={look} />
      {choices.length > 0 && <RulesChoices choices={choices.map((c) => ({ name: c.name, body: <Unit id={`${id}:${c.name}`} look={look} /> }))} />}
    </>
  );
}

/** The key facts of a feature's row: its level (the class table), its uses (the app's own SRD mapping) or the number of its choices. */
function featureFacts({ name, text, level, again }: Feature): string[] {
  const uses = knownFeatureUses(name, { className: FIGHTER.name, classLevel: level });
  const { choices } = featureParts(text);
  return [
    again.length > 1 ? `Levels ${again.join(', ')}` : `Level ${level}`,
    ...(uses ? [`${uses.max} ${uses.max === 1 ? 'use' : 'uses'}`] : []),
    ...(choices.length > 0 ? [`${choices.length} options`] : []),
  ];
}

/** BODY 2: a feature as a row that opens (ui/Row; the chevron is the button and its press area the whole row, as the sheet's Features & Traits), its text under it on the row's text line. */
function FeatureRow({ feature, look, initially }: { feature: Feature; look: RulesLook; initially: boolean }) {
  const [open, setOpen] = useState(initially);
  const panelId = useId();
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li data-row-item="">
      <Row className="relative hover:bg-ink/[.03]" title={<b>{feature.name}</b>}
        line={<span className="library-row-parts">{featureFacts(feature).map((fact) => <span key={fact}>{fact}</span>)}</span>}
        trailing={(
          <button type="button" aria-expanded={open} aria-controls={panelId} aria-label={feature.name} onClick={() => setOpen(!open)}
            className={cn('-my-2 -mr-[calc(.375rem+var(--chevron-ink-in))] grid h-11 w-8 place-items-center after:absolute after:inset-0 after:content-[\'\'] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-brand', open ? 'text-ink' : 'text-ink-muted')}>
            <Chevron className="size-5" aria-hidden="true" />
          </button>
        )} />
      {open && <div id={panelId} className="flex flex-col gap-3 py-3"><FeatureBody feature={feature} look={look} /></div>}
    </li>
  );
}

export function ClassLook({ look, open, hitDice, from }: { look: RulesLook; /** The feature open at first. */ open: string; /** A Hit Dice value to show instead of the Fighter's (the die of the symbol follows it). */ hitDice?: string; from: SourceFrom }) {
  const features = featuresByLevel(FIGHTER.featureTexts, FIGHTER.progression.levels);
  const factOf = (label: string): Fact => {
    if (label !== 'Hit Dice') return marked(label, CLASS_FACT_SYMBOL[label], `fighter:fact:${label}`, look);
    // The symbol is the class's own die, read from the value; its first term is the bold figure.
    const text = hitDice ?? UNITS['fighter:fact:Hit Dice'];
    const term = /\d*d\d+/i.exec(text)?.[0];
    return { label, symbol: hitDiceSymbol(text), text, value: <RulesText text={text} marks={term ? [{ find: term, kind: 'num' }] : []} look={look} /> };
  };
  const factsOf = (labels: readonly string[], labelWidth?: string) => <RulesFacts labelWidth={labelWidth} facts={labels.map(factOf)} />;
  const skills = skillChoice(UNITS['fighter:fact:Skills']);
  return (
    <div className={DETAILS}>
      {factsOf(['Hit Dice', 'Hit Points at 1st Level', 'Hit Points at Higher Levels'])}
      <RowGroup as="div" headAs="h4" title="Proficiencies" className="row-group-ruled">{factsOf(['Armor', 'Weapons', 'Tools', 'Saving Throws'], CLASS_COLUMN)}</RowGroup>
      <RowGroup as="div" headAs="h4" title="Skills" note={skills?.lead}>
        {skills ? <SkillGrid skills={skills.skills} /> : <Unit id="fighter:fact:Skills" look={look} />}
      </RowGroup>
      <RowGroup as="div" headAs="h4" title="Equipment" note={FIGHTER_EQUIPMENT.intro}>
        <ul className="m-0 list-none p-0">
          {FIGHTER_EQUIPMENT.choices.map((id) => <li key={id} data-row="" className="py-3"><Unit id={id} look={look} /></li>)}
        </ul>
      </RowGroup>
      <RowGroup as="div" headAs="h4" title="Features">
        <ul className="m-0 list-none p-0">{features.map((f) => <FeatureRow key={f.name} feature={f} look={look} initially={f.name === open} />)}</ul>
      </RowGroup>
      {/* 24 px of ink under the last text; the last row brings 12 of it as its own air. */}
      <div className="mt-3"><SourceHint from={from} /></div>
    </div>
  );
}

// ── Item ──

/** What the row above does not say: the rarity (its ring only has the colour) and the attunement. */
const plain = (label: string, symbol: Fact['symbol'], text: string): Fact => ({ label, symbol, text, value: text });
const itemFacts = (item: ItemSummary): Fact[] => [
  ...(item.rarity ? [plain('Rarity', 'rarity', itemType(item.rarity).label)] : []),
  ...(item.requiresAttunement ? [plain('Attunement', 'attunement', item.attunementNote ? `Required (${item.attunementNote})` : 'Required')] : []),
];

export function ItemBody({ item, look }: { item: ItemSummary; look: RulesLook }) {
  return (
    <>
      <RulesFacts facts={itemFacts(item)} />
      <Unit id="flame-tongue" look={look} />
    </>
  );
}

export function ItemLook({ item, look, from }: { item: ItemSummary; look: RulesLook; from: SourceFrom }) {
  return (
    <BlockStack className="library-row-details">
      <ItemBody item={item} look={look} />
      <SourceHint from={from} />
    </BlockStack>
  );
}

// ── Spell ──

export function SpellLook({ spell, id, look, from }: { spell: SpellSummary; id: string; look: RulesLook; from: SourceFrom }) {
  // The official entry's four facts in its order; the range is the field's own text. The row above has the school and the level, and says the range too.
  const facts: Fact[] = [
    ...(spell.castingTime ? [plain('Casting Time', 'castingTime', spell.castingTime)] : []),
    ...(spell.range ? [plain('Range', 'distance', spell.range)] : []),
    ...(spell.components ? [plain('Components', 'components', spell.components)] : []),
    ...(spell.duration ? [plain('Duration', 'duration', spell.duration)] : []),
    ...(spell.concentration ? [plain('Concentration', 'concentration', 'Required')] : []),
    ...(spell.ritual ? [plain('Ritual', 'ritual', 'Can be cast as a ritual')] : []),
  ];
  return (
    <BlockStack className="library-row-details">
      <RulesFacts facts={facts} />
      <Unit id={id} look={look} />
      <SourceHint from={from} />
    </BlockStack>
  );
}

// ── Creature ──

/** The six scores in one row, as the owner ticked them: the symbol, the short name, the score, its modifier, each on its own line. */
function AbilityTiles({ abilities }: { abilities: NpcStatBlock['abilities'] }) {
  return (
    <div className="grid grid-cols-6 text-center">
      {ABILITY_KEYS.map((key) => (
        <div key={key} className="flex flex-col items-center gap-1">
          <AbilityIcon ability={({ str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' } as const)[key]} size={14} className="text-ink-secondary" />
          <span className="text-xs leading-4 font-bold tracking-[.05em] text-ink-secondary uppercase [text-box:trim-both_cap_alphabetic]">{key}</span>
          <span className="text-base leading-5 font-semibold text-ink [font-variant-numeric:lining-nums] [text-box:trim-both_cap_alphabetic]">{abilities[key]}</span>
          <span className="text-sm leading-5 text-ink-muted [font-variant-numeric:lining-nums] [text-box:trim-both_cap_alphabetic]">{formatModifier(abilityModifier(abilities[key]))}</span>
        </div>
      ))}
    </div>
  );
}

/** The senses, one after the other: each one a whole part that wraps as a unit; one wider than the column breaks inside, but never between a word and its figure (a no-break space before every figure). */
const Senses = ({ look, list }: { look: RulesLook; list: readonly string[] }) => (
  <div className="flex flex-wrap gap-x-1 gap-y-3">
    {list.map((sense) => (
      <RulesText key={sense} className="min-w-0" text={sense.replace(/ (?=\d)/g, '\u00a0')} marks={MARKS[`spider:sense:${sense}`] ?? []} look={look} />
    ))}
  </div>
);

/** The label column both lists share: "Armor Class" with its symbol (120 px: the head's own label column). */
const CREATURE_LABELS = '7.5rem';

export function CreatureLook({ statBlock, look, senses, from }: { statBlock: NpcStatBlock; look: RulesLook; /** The sense list to show (a long one, to try the wrapping). */ senses?: readonly string[]; from: SourceFrom }) {
  // The row above has the challenge rating, the size and the type ("Large Beast"), so the size is not a fact here.
  const unit = (label: string, symbol: FactSymbolName, id: string, text?: string) => marked(label, symbol, id, look, text);
  return (
    <div className={DETAILS}>
      <BlockStack>
        <RulesFacts labelWidth={CREATURE_LABELS} facts={[
          plain('Armor Class', 'armorClass', String(statBlock.ac)),
          unit('Hit Points', 'hitPoints', 'spider:fact:Hit Points'),
          unit('Speed', 'speed', 'spider:fact:Speed', statBlock.speed),
        ]} />
        <AbilityTiles abilities={statBlock.abilities} />
        <RulesFacts labelWidth={CREATURE_LABELS} facts={[
          unit('Skills', 'skills', 'spider:fact:Skills'),
          plain('Alignment', 'alignment', statBlock.alignment ?? ''),
          { label: 'Senses', symbol: 'senses', text: (senses ?? SPIDER_SENSES).join(' '), value: <Senses look={look} list={senses ?? SPIDER_SENSES} /> },
          plain('Experience', 'experience', `${statBlock.xp} XP`),
        ]} />
      </BlockStack>
      <RowGroup as="div" headAs="h4" title="Traits" className="row-group-ruled">
        <RulesEntries entries={(statBlock.traits ?? []).map((t) => ({ name: t.name, body: <Unit id={`spider:trait:${t.name}`} look={look} /> }))} />
      </RowGroup>
      <RowGroup as="div" headAs="h4" title="Actions">
        <RulesEntries entries={(statBlock.actions ?? []).map((a) => ({ name: a.name, body: <Unit id={`spider:action:${a.name}`} look={look} /> }))} />
      </RowGroup>
      <div className="mt-6"><SourceHint from={from} /></div>
    </div>
  );
}
