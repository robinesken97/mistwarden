// Added for Mistwarden on 2026-12-25.
// The sheet editor's "Skills" section: the 18 skills, A to Z, and the sheet's own.

import { useState } from 'react';
import type { FifthEditionSkills } from '@/types/game-systems';
import AbilityIcon from '@/components/ui/AbilityIcon';
import NumberField from '@/components/ui/NumberField';
import ProficiencyPip from '@/components/ui/ProficiencyPip';
import CheckChip from '@/components/ui/CheckChip';
import { Select } from '@/components/ui/Select';
import { Row, RowGroup } from '@/components/ui/Row';
import { EditorField } from '@/components/campaign/EditorWindow';
import { NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import type { Ability } from '@/utils/levelUp';
import { abilityCode } from '@/utils/libraryRowMeta';
import {
  FIFTH_EDITION_ABILITY_NAMES, MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE, fifthEditionCustomSkillBonus,
} from '@/utils/rules/fifthEdition';
import { FIFTH_EDITION_CUSTOM_SKILLS_MAX, FIFTH_EDITION_CUSTOM_SKILL_NAME_MAX } from '@/constants/sheetLimits';
import BackTo from '@/components/ui/BackTo';
import { defaultSkillCount, originGivesSkill } from '@/utils/sheetDefaults';
import { noteWords, overNote } from '@/utils/spellTask';
import { Warnings } from '@/components/character/StepTask';
import { cn } from '@/utils/cn';
import ListLimitNote, { listIsFull } from '../../ListLimitNote';
import { SKILL_ICONS } from '../components/skillIcons';
import { nameOption } from '@/components/ui/nameSymbol';
import { addsBack, AddRow, ListRow, NoRows, NumberEntry, RowBack, signed, TextEntry, type EditorForm } from './shared';

const TRIM = '[text-box:trim-both_cap_alphabetic]';
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const skillLabel = (key: string) => capital(key.replace(/([A-Z])/g, ' $1').trim()).replace(' Of ', ' of ');

export default function SkillsSection({ form, abilityOf }: { form: EditorForm; abilityOf: Record<string, string> }) {
  const { data, update, opened, library } = form;
  const [open, setOpen] = useState<number | null>(null);
  const custom = data.customSkills ?? [];
  const over = overNote('skills', Object.values(data.skills ?? {}).filter((s) => s?.proficient || s?.expertise).length, defaultSkillCount(data, library), 'skills chosen');
  const skills = (Object.keys(abilityOf) as (keyof FifthEditionSkills)[]).sort((a, b) => skillLabel(a).localeCompare(skillLabel(b)));

  return (
    <>
      <RowGroup title="Skills" note="Worked out from your ability scores, proficiency and expertise. The dot chooses proficiency and expertise. The box beside each skill is for anything the sheet does not know. Jack of All Trades counts by itself.">
        <div role="status" className="empty:hidden [&:not(:empty)]:pb-4"><Warnings of={over ? [noteWords(over)] : []} /></div>
        <div aria-hidden="true" className="flex justify-end gap-3 pb-2 text-xs text-ink-muted">
          <span className="w-14 text-center">Other</span><span className="w-10 text-center">Bonus</span>
        </div>
        {skills.map((skill) => {
          const row = data.skills?.[skill];
          const level = row?.expertise ? 'expertise' : row?.proficient ? 'proficient' : 'none';
          const Icon = SKILL_ICONS[skill];
          const label = skillLabel(skill);
          const held = opened.skills?.[skill];
          const back = addsBack(
            { level, other: row?.otherBonus ?? 0 },
            { level: held?.expertise ? 'expertise' : held?.proficient ? 'proficient' : 'none', other: held?.otherBonus ?? 0 },
            originGivesSkill(data, skill, library),
            {
              level: (to) => { update(`skills.${skill}.proficient`, to !== 'none'); update(`skills.${skill}.expertise`, to === 'expertise'); },
              other: (bonus) => update(`skills.${skill}.otherBonus`, bonus),
            },
          );
          return (
            <Row key={skill} data-skill-row
              // The pip and the symbol stand for the row, so that the name keeps its room on a phone.
              lead={<span className="flex items-center gap-2">
                <button type="button" id={`skill-prof-${skill}`} aria-label={`${label}: ${level === 'none' ? 'not proficient' : level}`}
                  // Not proficient, proficient, expertise, and round again.
                  onClick={() => {
                    update(`skills.${skill}.proficient`, level !== 'expertise');
                    update(`skills.${skill}.expertise`, level === 'proficient');
                  }}
                  className="relative grid size-4 shrink-0 cursor-pointer place-items-center rounded-full after:absolute after:-inset-3.5 focus-visible:outline-2 focus-visible:outline-brand">
                  <ProficiencyPip level={level} ring />
                </button>
                {Icon && <Icon aria-hidden="true" className="size-4.5 shrink-0 text-ink-secondary" />}
              </span>}
              title={label}
              line={abilityCode(capital(abilityOf[skill]))}
              trailing={<>
                <RowBack label={label} back={back} />
                <NumberField min={MIN_BONUS_OVERRIDE} max={MAX_BONUS_OVERRIDE} fallback={0} value={row?.otherBonus ?? 0}
                  aria-label={`Other bonus to ${label}`} title="Other bonus"
                  onChange={(value) => update(`skills.${skill}.otherBonus`, value)} className={cn(NUMBER_BOX, 'w-14 px-1!')} />
                <span className={cn(TRIM, 'w-10 shrink-0 text-center text-base', level === 'none' ? 'text-ink' : 'font-bold text-brand-ink')}>{signed(row?.bonus ?? 0)}</span>
              </>} />
          );
        })}
      </RowGroup>

      <RowGroup title="Your own skills" note="Tool proficiencies, or anything your table made up. Pick the ability it uses and the bonus is worked out for you.">
        {custom.length === 0 && <NoRows>No skills added yet.</NoRows>}
        {custom.map((own, index) => {
          const bonus = fifthEditionCustomSkillBonus(data, {
            name: own.name, ability: own.ability, proficient: !!own.proficient, expertise: !!own.expertise,
            ...(own.otherBonus !== undefined ? { otherBonus: own.otherBonus } : {}),
          });
          const state = own.expertise ? 'Expertise' : own.proficient ? 'Proficient' : 'Not proficient';
          return (
            <ListRow key={index}
              symbol={<AbilityIcon ability={own.ability as Ability} size={20} />}
              title={own.name || 'New skill'}
              parts={[abilityCode(capital(own.ability)), state, signed(bonus)]}
              open={open === index}
              onToggle={() => setOpen(open === index ? null : index)}
              removeLabel={`Remove ${own.name || 'skill'}`}
              onRemove={() => { setOpen(null); update('customSkills', custom.filter((_, at) => at !== index)); }}
            >
              <TextEntry label="Name" id={`custom-skill-${index}-name`} aria-label={`Name of skill ${index + 1}`} placeholder="e.g. Thieves' Tools"
                autoFocus={!own.name} maxLength={FIFTH_EDITION_CUSTOM_SKILL_NAME_MAX} value={own.name}
                onChange={(value) => update(`customSkills.${index}.name`, value)} />
              <div className="field-row grid grid-cols-2 gap-x-2">
                <EditorField label="Ability">
                  <Select optionIcon={nameOption('ability')} aria-label={`Ability used by ${own.name || 'this skill'}`} value={own.ability} className={cn(SELECT_BOX, 'text-left')}
                    onChange={(e) => update(`customSkills.${index}.ability`, e.target.value)}>
                    {FIFTH_EDITION_ABILITY_NAMES.map((ability) => <option key={ability} value={ability}>{abilityCode(capital(ability))}</option>)}
                  </Select>
                </EditorField>
                <NumberEntry label="Other bonus" id={`custom-skill-${index}-other`} aria-label={`Other bonus to ${own.name || `skill ${index + 1}`}`}
                  min={MIN_BONUS_OVERRIDE} max={MAX_BONUS_OVERRIDE} fallback={0} value={own.otherBonus ?? 0}
                  onChange={(value) => update(`customSkills.${index}.otherBonus`, value)}>
                  {!!own.otherBonus && <BackTo to={0} label={`other bonus to ${own.name || `skill ${index + 1}`}`} onClick={() => update(`customSkills.${index}.otherBonus`, 0)} />}
                </NumberEntry>
              </div>
              <div className="flex justify-center gap-2">
                <CheckChip chip="box" checked={!!own.proficient} onChange={(e) => {
                  update(`customSkills.${index}.proficient`, e.target.checked);
                  if (!e.target.checked) update(`customSkills.${index}.expertise`, false);
                }}>Proficient</CheckChip>
                <CheckChip chip="box" tone="spirit" title="Expertise (double proficiency)" disabled={!own.proficient} checked={!!own.expertise}
                  onChange={(e) => update(`customSkills.${index}.expertise`, e.target.checked)}>Expertise</CheckChip>
              </div>
            </ListRow>
          );
        })}
        <AddRow disabled={listIsFull(data.customSkills, FIFTH_EDITION_CUSTOM_SKILLS_MAX)}
          onClick={() => { setOpen(custom.length); update('customSkills', [...custom, { name: '', ability: 'dexterity', proficient: true, expertise: false }]); }}>
          Add a skill
        </AddRow>
        <ListLimitNote full={listIsFull(data.customSkills, FIFTH_EDITION_CUSTOM_SKILLS_MAX)} max={FIFTH_EDITION_CUSTOM_SKILLS_MAX} />
      </RowGroup>
    </>
  );
}
