// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

/**
 * StatBlockEditor
 * GM editor for NPC stat blocks: four sections behind segments (EditorSections), fields on the editors' grid, and each
 * trait or action a row that opens to its fields. Used by the NpcQuickEditor panel and the token template window.
 */

import { elementSymbol } from '@/components/ui/nameSymbol';
import { useCallback, useId, useState, type ReactNode } from 'react';
import { ArrowRightFromLine, Footprints, Heart, Ruler, Shield, Trash2 } from 'lucide-react';
import type { NpcStatBlock } from '@/types';
import { ABILITY_KEYS, CHALLENGE_RATINGS } from '@/utils/rules/fifthEdition';
import { DAMAGE_TYPES, SENSES } from '@/utils/rules/effects/model';
import { FIFTH_EDITION_CONDITIONS } from '@/utils/conditions';
import { conditionState } from '@/utils/tokenStates';
import { actionRolls } from '@/utils/npcRolls';
import { cn } from '@/utils/cn';
import ProficiencyEditor from './ProficiencyEditor';
import FantasyD20ProficiencyEditor from './FantasyD20ProficiencyEditor';
import PrintedSkillsEditor from './PrintedSkillsEditor';
import ChecksField, { type CheckWord } from './ChecksField';
import { creatureModel, scoreLabel, withGameSystem } from './creatureModel';
import NumberField from '@/components/ui/NumberField';
import { changeAbilitiesOrRating } from './statBlockProficiency';
import CrFacts from './CrFacts';
import { withRating } from '@/utils/crTables';
import { readAttributeModifiers, setAttributeModifier } from './fantasyD20StatBlock';
import { STAT_BLOCK_LIMITS, statBlockNumberBounds } from '@/constants/statBlockLimits';
import { Select } from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import AbilityIcon from '@/components/ui/AbilityIcon';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import StateIcon from '@/components/ui/StateIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import { BlockStack } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { RowGroup } from '@/components/ui/Row';
import SheetRow from '@/components/sheet/SheetRow';
import { AddLine } from '@/components/sheet/tab-effects/AddRows';
import { EditorField, EditorHead } from '@/components/campaign/EditorWindow';
import EditorSections from '@/components/campaign/EditorSections';
import { AREA_BOX, FIELD_BOX, NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { ABILITY_OF, damageGroups, reachParts, saveOf } from '@/components/campaign/map/creature/model';
import { entrySymbol, INLINE, REACH_INK, RULER_INK, saveMark } from '@/components/campaign/map/creature/entryParts';

export type StatSection = 'stats' | 'skills' | 'actions' | 'details';

interface StatBlockEditorProps {
  statBlock: NpcStatBlock;
  onChange: (updated: NpcStatBlock) => void;
  /**
   * The campaign's game system. Decides how this stat block is interpreted:
   * 5E derives saves and skills from ability scores and Challenge Rating,
   * Fantasy d20 stores printed modifiers against a creature Level, and Horror
   * d100 stores its scores and skills as typed (creatureModel). Defaults to
   * 5E, which is the shape the stat block was designed around. Every change
   * names the stat block for it, which sets the bounds the server keeps on its
   * scores and skills.
   */
  gameSystem?: string | null;
  /** The linked library creature's description, shown while this stat block has none of its own. */
  inheritedDescription?: string;
  /** The open section, held by a window that shows and hides the editor; left out, the editor holds it. */
  sectionState?: [StatSection, (section: StatSection) => void];
}

type ActionEntry = { name: string; description: string };

const LISTS = [
  ['traits', 'Traits', 'trait'],
  ['actions', 'Actions', 'action'],
  ['bonusActions', 'Bonus actions', 'bonus action'],
  ['reactions', 'Reactions', 'reaction'],
  ['legendaryActions', 'Legendary actions', 'legendary action'],
  ['lairActions', 'Lair actions', 'lair action'],
  ['regionalEffects', 'Regional effects', 'regional effect'],
] as const;

const DAMAGE_WORDS: CheckWord[] = DAMAGE_TYPES.map((type) => ({ word: damageTypeName(type), label: damageTypeName(type), icon: <DamageTypeIcon type={type} /> }));
const CONDITION_WORDS: CheckWord[] = FIFTH_EDITION_CONDITIONS.map((name) => ({ word: name === 'Exhausted' ? 'Exhaustion' : name, label: name, icon: <StateIcon name={conditionState(name).icon} size={16} /> }));
const SENSE_WORDS: CheckWord[] = SENSES.map((sense) => ({ word: sense, label: sense.replace(/^./, (letter) => letter.toUpperCase()) }));

/** A whole number typed into a box of its own; emptied, the field is gone. */
const optionalNumber = (text: string) => (Number.isFinite(parseInt(text, 10)) ? parseInt(text, 10) : undefined);

export default function StatBlockEditor({
  statBlock,
  onChange: onChangeProp,
  gameSystem = 'FIFTH_EDITION',
  inheritedDescription,
  sectionState,
}: StatBlockEditorProps) {
  const onChange = useCallback(
    (updated: NpcStatBlock) => onChangeProp(withGameSystem(updated, gameSystem)),
    [onChangeProp, gameSystem]
  );
  const id = useId();
  const model = creatureModel(gameSystem);
  const { minScore, maxScore } = statBlockNumberBounds(gameSystem);
  const isFantasyD20 = model === 'fantasyD20';
  const fantasyD20Modifiers = readAttributeModifiers(statBlock);
  const own = useState<StatSection>('stats');
  const [section, setSection] = sectionState ?? own;

  const update = (changes: Partial<NpcStatBlock>) => onChange({ ...statBlock, ...changes });

  const text = (field: 'creatureType' | 'alignment' | 'speed' | 'hitDice' | 'languages', label: string, maxLength: number, placeholder?: string, icon?: ReactNode) => (
    <EditorField label={label} icon={icon} htmlFor={`${id}-${field}`}>
      <input
        id={`${id}-${field}`}
        type="text"
        value={statBlock[field] ?? ''}
        onChange={(e) => update({ [field]: field === 'hitDice' || field === 'languages' ? e.target.value || undefined : e.target.value })}
        placeholder={placeholder}
        maxLength={maxLength}
        className={cn(FIELD_BOX, 'w-full')}
      />
    </EditorField>
  );

  const checks = (field: 'damageVulnerabilities' | 'damageResistances' | 'damageImmunities' | 'conditionImmunities' | 'senses', label: string, words: CheckWord[]) => (
    <ChecksField label={label} value={statBlock[field]} words={words} distance={field === 'senses'} bare={field === 'senses'}
      maxLength={STAT_BLOCK_LIMITS.maxDetailLength} onChange={(value) => update({ [field]: value })} />
  );

  return (
    <EditorSections
      label="Stat block section"
      sections={[['stats', 'Stats'], ['skills', 'Skills'], ['actions', 'Actions'], ['details', 'Details']]}
      value={section}
      onChange={setSection}
    >
      {section === 'stats' && (
        <>
          <EditorHead>Basics</EditorHead>
          <div className="field-row grid grid-cols-4 gap-x-2">
            <EditorField label="AC" icon={<Shield />} htmlFor={`${id}-ac`}>
              <NumberField id={`${id}-ac`} value={statBlock.ac} onChange={(ac) => update({ ac })} className={cn(NUMBER_BOX, 'w-full')} />
            </EditorField>
            <EditorField label="Hit points" icon={<Heart />} htmlFor={`${id}-hp`}>
              <input
                id={`${id}-hp`}
                type="number"
                min={1}
                max={99999}
                value={statBlock.hpMax ?? ''}
                onChange={(e) => {
                  const hp = optionalNumber(e.target.value);
                  update({ hpMax: hp && hp > 0 ? Math.min(hp, 99999) : undefined });
                }}
                className={cn(NUMBER_BOX, 'w-full')}
              />
            </EditorField>
            <div className="col-span-2">{text('hitDice', 'Hit dice', STAT_BLOCK_LIMITS.maxHitDiceLength, '2d8 + 2')}</div>
          </div>
          {text('speed', 'Speed', STAT_BLOCK_LIMITS.maxSpeedLength, '30 ft., fly 60 ft.', <Footprints />)}

          {/* Fantasy d20 stat blocks print modifiers ("Str +4") with no score behind them. */}
          <EditorHead>{isFantasyD20 ? 'Attribute modifiers' : 'Ability scores'}</EditorHead>
          <div className="field-row grid grid-cols-6 gap-x-2">
            {ABILITY_KEYS.map((ab) => (
              <div key={ab} className="min-w-0 text-center">
                <FieldLabel as="div" className="mb-3 justify-center!">
                  <span className="flex flex-col items-center gap-1">
                    <AbilityIcon ability={ABILITY_OF[ab]} size={14} />
                    <span className="text-xs font-bold tracking-[.05em] uppercase [text-box:trim-both_cap_alphabetic]">{isFantasyD20 ? ab : scoreLabel(gameSystem, ab)}</span>
                  </span>
                </FieldLabel>
                {isFantasyD20 ? (
                  <NumberField
                    aria-label={`${ab} modifier`}
                    min={-10}
                    max={20}
                    fallback={0}
                    value={fantasyD20Modifiers[ab]}
                    onChange={(value) => onChange(setAttributeModifier(statBlock, ab, value))}
                    className={cn(NUMBER_BOX, 'w-full px-1!')}
                  />
                ) : (
                  <NumberField
                    aria-label={scoreLabel(gameSystem, ab)}
                    min={minScore}
                    max={maxScore}
                    fallback={null}
                    value={statBlock.abilities[ab]}
                    onChange={(value) => {
                      const abilities = { ...statBlock.abilities, [ab]: value };
                      // Only 5E works anything out from a score; bonuses marked as overrides keep their value.
                      if (model === 'derived') onChange(changeAbilitiesOrRating(statBlock, { abilities }));
                      else update({ abilities });
                    }}
                    className={cn(NUMBER_BOX, 'w-full px-1!')}
                  />
                )}
              </div>
            ))}
          </div>

          <EditorHead>Senses</EditorHead>
          {checks('senses', 'Senses', SENSE_WORDS)}
        </>
      )}

      {section === 'skills' &&
        (model === 'fantasyD20' ? (
          <FantasyD20ProficiencyEditor statBlock={statBlock} onChange={onChange} />
        ) : model === 'printed' ? (
          <PrintedSkillsEditor statBlock={statBlock} onChange={onChange} gameSystem={gameSystem} />
        ) : (
          <ProficiencyEditor statBlock={statBlock} onChange={onChange} />
        ))}

      {section === 'actions' && <ActionLists statBlock={statBlock} update={update} />}

      {section === 'details' && (
        <>
          <EditorHead>Basics</EditorHead>
          <div className="field-row grid grid-cols-2 gap-x-2">
            {text('creatureType', 'Creature type', STAT_BLOCK_LIMITS.maxCreatureTypeLength, 'Medium humanoid')}
            {text('alignment', 'Alignment', STAT_BLOCK_LIMITS.maxAlignmentLength, 'Neutral Evil')}
          </div>
          <div className="field-row grid auto-cols-fr grid-flow-col gap-x-2">
            {isFantasyD20 ? (
              // Fantasy d20 rates creatures by Level, not Challenge Rating.
              <EditorField label="Level" htmlFor="statblock-level">
                <input
                  id="statblock-level"
                  type="number"
                  min={-1}
                  max={30}
                  value={statBlock.level ?? ''}
                  onChange={(e) => update({ level: optionalNumber(e.target.value) })}
                  placeholder="5"
                  className={cn(NUMBER_BOX, 'w-full')}
                />
              </EditorField>
            ) : model === 'derived' ? (
              // A select, not free text: CR drives the proficiency bonus, so a typo would silently change every
              // derived save and skill.
              <EditorField label="CR" icon={elementSymbol('challenge')} htmlFor="statblock-cr">
                <Select
                  id="statblock-cr"
                  value={statBlock.challengeRating || ''}
                  onChange={(e) => onChange(withRating(statBlock, e.target.value || undefined))}
                  className={SELECT_BOX}
                >
                  <option value="">—</option>
                  {CHALLENGE_RATINGS.map((cr) => <option key={cr} value={cr}>{cr}</option>)}
                </Select>
              </EditorField>
            ) : null}
            <EditorField label="XP" icon={elementSymbol('xp')} htmlFor={`${id}-xp`}>
              <input id={`${id}-xp`} type="number" value={statBlock.xp ?? ''} onChange={(e) => update({ xp: optionalNumber(e.target.value) })} className={cn(NUMBER_BOX, 'w-full')} />
            </EditorField>
          </div>
          {model === 'derived' && <CrFacts statBlock={statBlock} onChange={onChange} />}
          {text('languages', 'Languages', STAT_BLOCK_LIMITS.maxDetailLength)}

          <EditorHead>Defences</EditorHead>
          {checks('damageVulnerabilities', 'Damage vulnerabilities', DAMAGE_WORDS)}
          {checks('damageResistances', 'Damage resistances', DAMAGE_WORDS)}
          {checks('damageImmunities', 'Damage immunities', DAMAGE_WORDS)}
          {checks('conditionImmunities', 'Condition immunities', CONDITION_WORDS)}

          <EditorHead>Description</EditorHead>
          <textarea
            aria-label="Description"
            value={statBlock.description ?? inheritedDescription ?? ''}
            // An emptied one stays as '', or the library's text would come back.
            onChange={(e) => update({ description: e.target.value })}
            maxLength={STAT_BLOCK_LIMITS.maxCreatureDescriptionLength}
            rows={6}
            className={AREA_BOX}
          />

          <EditorHead>Stat block notes</EditorHead>
          <textarea
            aria-label="Stat block notes"
            value={statBlock.notes || ''}
            onChange={(e) => update({ notes: e.target.value || undefined })}
            maxLength={STAT_BLOCK_LIMITS.maxNotesLength}
            rows={3}
            className={AREA_BOX}
          />
        </>
      )}
    </EditorSections>
  );
}

// ─── Sub-components ──────────────────────────────────────────────

/** The second line of an entry: what the creature block reads out of its text. */
function factsOf(entry: ActionEntry) {
  const rolls = actionRolls(entry);
  const groups = rolls.damage.length ? damageGroups(entry.description) : [];
  const reach = reachParts(entry.description);
  const save = saveOf(entry.description);
  return [
    rolls.attack && <span>{rolls.attack.expression.slice(4)} to hit</span>,
    groups.length > 0 && <DiceTerm groups={groups} size={14} tap={false} />,
    reach.reach && <span><ArrowRightFromLine aria-hidden="true" {...REACH_INK} className={INLINE} />{reach.reach}</span>,
    reach.range && <span><Ruler aria-hidden="true" {...RULER_INK} className={INLINE} />{reach.range}</span>,
    save && <span>{saveMark(save)}</span>,
  ].filter(Boolean);
}

/** Every list of entries: a closed row each, one open at a time, and the row that adds the next. */
function ActionLists({ statBlock, update }: { statBlock: NpcStatBlock; update: (changes: Partial<NpcStatBlock>) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const id = useId();

  // One box without a gap of its own: each group head brings its 28 px.
  return <div>{LISTS.map(([field, title, word]) => {
    const items = statBlock[field] ?? [];
    const change = (index: number, changes: Partial<ActionEntry>) =>
      update({ [field]: items.map((item, i) => (i === index ? { ...item, ...changes } : item)) });
    return (
      <RowGroup key={field} title={title}>
        {items.map((item, i) => {
          const key = `${field}:${i}`;
          return (
            <SheetRow
              key={key}
              symbol={entrySymbol(item.name, !!actionRolls(item).attack)}
              title={item.name || `New ${word}`}
              parts={factsOf(item)}
              chevron
              open={open === key}
              onToggle={() => setOpen(open === key ? null : key)}
              details={{
                body: (
                  <BlockStack>
                    <EditorField label="Name" htmlFor={`${id}-${key}-name`}>
                      <input
                        id={`${id}-${key}-name`}
                        type="text"
                        // A new entry is typed at once; an old one opens to be read, without a keyboard.
                        autoFocus={!item.name && !item.description}
                        value={item.name}
                        onChange={(e) => change(i, { name: e.target.value })}
                        maxLength={STAT_BLOCK_LIMITS.maxEntryNameLength}
                        className={cn(FIELD_BOX, 'w-full')}
                      />
                    </EditorField>
                    <EditorField label="Description" htmlFor={`${id}-${key}-text`}>
                      <textarea
                        id={`${id}-${key}-text`}
                        value={item.description}
                        onChange={(e) => change(i, { description: e.target.value })}
                        maxLength={STAT_BLOCK_LIMITS.maxEntryDescriptionLength}
                        rows={5}
                        className={AREA_BOX}
                      />
                    </EditorField>
                    <Button type="button" variant="soft" className="w-full text-danger-ink!"
                      onClick={() => { setOpen(null); update({ [field]: items.filter((_, at) => at !== i) }); }}>
                      <Trash2 aria-hidden="true" className="size-4" /> Remove {word}
                    </Button>
                  </BlockStack>
                ),
              }}
            />
          );
        })}
        <div data-row-item="">
          <button
            type="button"
            disabled={items.length >= STAT_BLOCK_LIMITS.maxListEntries}
            onClick={() => { setOpen(`${field}:${items.length}`); update({ [field]: [...items, { name: '', description: '' }] }); }}
            className="block w-full py-3 text-left outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
          >
            <AddLine>Add {/^[aeiou]/.test(word) ? 'an' : 'a'} {word}</AddLine>
          </button>
        </div>
      </RowGroup>
    );
  })}</div>;
}
