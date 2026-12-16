// Added for Mistwarden on 2026-12-16 (descriptions pilot, dev page only).
// ============================================
// The pilot's detail compositions: what goes inside the real opened rows (pages/dev/Descriptions.tsx has the shells) in look A or B. Facts first
// (RulesFacts), then the text (RulesText); what the row above already says (its line, its ring, its pill) is not said again. Every group is a Block
// (parts 12 px apart), the groups 24 apart (BlockStack).
// ============================================

import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { BlockStack } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { SourceHint } from '@/components/campaign/LibraryRow';
import RulesText, { Element, RulesChoices, RulesEntries, RulesHead, type Fact, type RulesLook } from '@/components/common/RulesText';
import type { FactSymbolName } from '@/components/common/factSymbols';
import { AREA_ELEMENT_STYLES } from '@/components/campaign/map/layers/drawAreas';
import { areaInWords } from '@/utils/spells';
import { knownFeatureUses } from '@/utils/featureUses';
import { cn } from '@/utils/cn';
import { itemType } from '@/utils/libraryRowContent';
import { DAMAGE_TYPES } from '@/utils/rules/effects/model';
import { ABILITY_KEYS, abilityModifier, formatModifier } from '@/utils/rules/fifthEdition';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import type { NpcStatBlock } from '@/types';
import { FIGHTER } from './srdSamples';
import { FEATURE_ACTION, MARKS } from './marks';
import { FIGHTER_EQUIPMENT, SPIDER_SENSES, UNITS, classParts, featureParts, featuresByLevel, skillChoice } from './units';

type SourceFrom = Parameters<typeof SourceHint>[0]['from'];

type Head = 1 | 2;

/** A unit of text with its hand-made marks. */
const Unit = ({ id, look }: { id: string; look: RulesLook }) => <RulesText text={UNITS[id]} marks={MARKS[id]} look={look} />;

// ── Class ──

/** The groups of a card: each under its accent sub-header, a hairline between them with 16 px of ink on both sides, the text under a head 12 px of ink, rows 16 (index.css). */
const DETAILS = 'library-row-details flex flex-col';

/** The symbol of each fact of a class's head. */
const CLASS_FACT_SYMBOL: Record<string, FactSymbolName> = {
  'Hit Dice': 'hitDice', 'Hit Points at 1st Level': 'hitPoints', 'Hit Points at Higher Levels': 'hitPoints', Armor: 'armor', Weapons: 'weapons', Tools: 'tools',
  'Saving Throws': 'savingThrows',
};

/** A fact whose value is a unit of text with its hand-made marks. */
const marked = (label: string, symbol: FactSymbolName, id: string, look: RulesLook, text = UNITS[id]): Fact => ({ label, symbol, text, value: <RulesText text={text} marks={MARKS[id]} look={look} /> });

/** The symbols and names of the skills a class chooses from, two columns: one line each, the symbols under each other. */
function SkillGrid({ skills }: { skills: ReadonlyArray<{ key: string; label: string }> }) {
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 text-sm leading-5">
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

/** The key facts of a feature's row: its level (the class table), what it costs on a turn (marks.ts, by hand), its uses (the app's own SRD mapping) or the number of its choices. */
function featureFacts({ name, text, level, again }: Feature): string[] {
  const uses = knownFeatureUses(name, { className: FIGHTER.name, classLevel: level });
  const { choices } = featureParts(text);
  return [
    again.length > 1 ? `Levels ${again.join(', ')}` : `Level ${level}`,
    ...(FEATURE_ACTION[name] ? [FEATURE_ACTION[name]] : []),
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

export function ClassLook({ look, head, body, open, from }: { look: RulesLook; head: Head; body: Head; /** Body 2: the feature open at first. */ open: string; from: SourceFrom }) {
  const { facts } = classParts(FIGHTER.description);
  const features = featuresByLevel(FIGHTER.featureTexts, FIGHTER.progression.levels);
  const factsOf = (labels: readonly string[]) => (
    <RulesHead head={head} facts={facts.filter(([label]) => labels.includes(label)).map(([label]) => marked(label, CLASS_FACT_SYMBOL[label], `fighter:fact:${label}`, look))} />
  );
  const skills = skillChoice(UNITS['fighter:fact:Skills']);
  return (
    <div className={DETAILS}>
      {factsOf(['Hit Dice', 'Hit Points at 1st Level', 'Hit Points at Higher Levels'])}
      <RowGroup as="div" headAs="h4" title="Proficiencies" className="row-group-ruled">{factsOf(['Armor', 'Weapons', 'Tools', 'Saving Throws'])}</RowGroup>
      <RowGroup as="div" headAs="h4" title="Skills" count={skills?.lead}>
        {skills ? <SkillGrid skills={skills.skills} /> : <Unit id="fighter:fact:Skills" look={look} />}
      </RowGroup>
      <RowGroup as="div" headAs="h4" title="Equipment" note={FIGHTER_EQUIPMENT.intro}>
        <ul className="m-0 list-none p-0">
          {FIGHTER_EQUIPMENT.choices.map((id) => <li key={id} data-row="" className="py-3"><Unit id={id} look={look} /></li>)}
        </ul>
      </RowGroup>
      {body === 1
        ? [...new Set(features.map((f) => f.level))].map((level) => (
          <RowGroup key={level} as="div" headAs="h4" title={`Level ${level}`}>
            <RulesEntries entries={features.filter((f) => f.level === level).map((f) => ({ name: f.name, body: <FeatureBody feature={f} look={look} /> }))} />
          </RowGroup>
        ))
        : (
          <RowGroup as="div" headAs="h4" title="Features">
            <ul className="m-0 list-none p-0">{features.map((f) => <FeatureRow key={f.name} feature={f} look={look} initially={f.name === open} />)}</ul>
          </RowGroup>
        )}
      {/* 24 px of ink under the last text; the last row of body 2 brings 12 of it as its own air. */}
      <div className={body === 1 ? 'mt-6' : 'mt-3'}><SourceHint from={from} /></div>
    </div>
  );
}

// ── Item ──

/** What the row above does not say: the rarity (its ring only has the colour) and the attunement. */
const plain = (label: string, symbol: FactSymbolName, text: string): Fact => ({ label, symbol, text, value: text });
const itemFacts = (item: ItemSummary): Fact[] => [
  ...(item.rarity ? [plain('Rarity', 'rarity', itemType(item.rarity).label)] : []),
  ...(item.requiresAttunement ? [plain('Attunement', 'attunement', item.attunementNote ? `Required (${item.attunementNote})` : 'Required')] : []),
];

export function ItemBody({ item, look, head }: { item: ItemSummary; look: RulesLook; head: Head }) {
  return (
    <>
      <RulesHead head={head} facts={itemFacts(item)} />
      <Unit id="flame-tongue" look={look} />
    </>
  );
}

export function ItemLook({ item, look, head, from }: { item: ItemSummary; look: RulesLook; head: Head; from: SourceFrom }) {
  return (
    <BlockStack className="library-row-details">
      <ItemBody item={item} look={look} head={head} />
      <SourceHint from={from} />
    </BlockStack>
  );
}

// ── Spell ──

/** A damage type's element reads with its damage symbol ("Fire"), the others ("Water") plain. */
const elementWords = (element: string, name: string): ReactNode => (
  (DAMAGE_TYPES as readonly string[]).includes(element) ? <Element kind="dmg" name={element}>{name}</Element> : name
);

export function SpellLook({ spell, id, look, head, from }: { spell: SpellSummary; id: string; look: RulesLook; head: Head; from: SourceFrom }) {
  // The row above has the level, the school and the range, so the range is not a fact here.
  const facts: Fact[] = [
    ...(spell.castingTime ? [plain('Casting time', 'castingTime', spell.castingTime)] : []),
    ...(spell.duration ? [plain('Duration', 'duration', spell.duration)] : []),
    ...(spell.area ? [{
      label: 'Area', symbol: 'area' as const, text: `${areaInWords(spell.area)}, ${AREA_ELEMENT_STYLES[spell.element].name}`,
      value: <>{areaInWords(spell.area)}, {elementWords(spell.element, AREA_ELEMENT_STYLES[spell.element].name)}</>,
    }] : []),
    ...(spell.components ? [plain('Components', 'components', spell.components)] : []),
    ...(spell.concentration ? [plain('Concentration', 'concentration', 'Required')] : []),
    ...(spell.ritual ? [plain('Ritual', 'ritual', 'Can be cast as a ritual')] : []),
  ];
  return (
    <BlockStack className="library-row-details">
      <RulesHead head={head} facts={facts} />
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

/** The senses, each one unbreakable piece: a line ends between two senses, never between "darkvision" and its range. */
const Senses = ({ look }: { look: RulesLook }) => (
  <div className="flex flex-wrap gap-x-1 gap-y-3 whitespace-nowrap">{SPIDER_SENSES.map((sense) => <Unit key={sense} id={`spider:sense:${sense}`} look={look} />)}</div>
);

/** The label column both lists share: "Armor Class" with its symbol, so "passive Perception 10" still fits beside it on a 360 px phone. */
const CREATURE_LABELS = '6.25rem';

export function CreatureLook({ statBlock, look, head, from }: { statBlock: NpcStatBlock; look: RulesLook; head: Head; from: SourceFrom }) {
  // The row above has the challenge rating, the size and the type ("Large Beast"), so the size is not a fact here.
  const unit = (label: string, symbol: FactSymbolName, id: string, text?: string) => marked(label, symbol, id, look, text);
  return (
    <div className={DETAILS}>
      <BlockStack>
        <RulesHead head={head} labelWidth={CREATURE_LABELS} facts={[
          plain('Armor Class', 'armorClass', String(statBlock.ac)),
          unit('Hit Points', 'hitPoints', 'spider:fact:Hit Points'),
          unit('Speed', 'speed', 'spider:fact:Speed', statBlock.speed),
        ]} />
        <AbilityTiles abilities={statBlock.abilities} />
        <RulesHead head={head} labelWidth={CREATURE_LABELS} facts={[
          unit('Skills', 'skills', 'spider:fact:Skills'),
          plain('Alignment', 'alignment', statBlock.alignment ?? ''),
          { label: 'Senses', symbol: 'senses', text: statBlock.senses ?? '', value: <Senses look={look} /> },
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
