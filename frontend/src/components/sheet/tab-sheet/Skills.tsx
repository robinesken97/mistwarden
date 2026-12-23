// Added for Mistwarden on 2026-12-23.
/** The Sheet tab's Skills group (5d S2): the pip, the skill's symbol, its ability and the figure; a press rolls it. */

import { createElement, type FC, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { BlockHeader } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { optionIcon, SymbolGlyph } from '@/components/campaign/OptionIcon';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { rollTarget } from '@/components/character-sheets/useSheetRolls';
import { classPicture } from '@/utils/libraryRowContent';
import { formatModifier } from '@/utils/rules/fifthEdition';
import type { TabProps } from '../types';
import { skillViews, type SkillMark, type SkillView } from './rest/model';

const TRIM = '[text-box:trim-both_cap_alphabetic]';

const MARK: Record<SkillMark, { words: string; look: string }> = {
  none: { words: 'Not proficient.', look: 'border-[1.5px] border-ink/30' },
  half: { words: 'Half proficiency.', look: 'border-[1.5px] border-brand-ink bg-[linear-gradient(90deg,var(--color-brand-ink)_50%,transparent_50%)]' },
  proficient: { words: 'Proficient.', look: 'bg-brand-ink' },
  // Ring and dot inside the pip's 10 px, so the ring stands on the content line and the dots keep one column.
  expertise: { words: 'Expertise.', look: 'border-[1.5px] border-brand-ink bg-brand-ink bg-clip-content p-px' },
};

// Hover and focus are 8 shorter than the row at each end: the sketch's 44 would reach up to the group head.
const FILL = 'before:absolute before:inset-x-0 before:inset-y-2 before:-z-10 before:rounded-lg hover:before:bg-fill focus-visible:before:outline-2 focus-visible:before:outline-brand';

function Row({ skill, onRoll, gameSystem, fallback }: { skill: SkillView; onRoll?: (expression: string, purpose: string) => unknown; gameSystem: string | null; fallback?: ReactNode }) {
  const Icon = SKILL_ICONS[skill.key];
  const rolls = skill.rest === 'off' ? undefined : onRoll;
  const strong = skill.mark === 'proficient' || skill.mark === 'expertise';
  const inside = (
    <>
      <span role="img" aria-label={MARK[skill.mark].words} className={cn('size-2.5 shrink-0 rounded-full', MARK[skill.mark].look)} />
      {/* The player's own skills have no symbol of their own: they show the class's. */}
      <span className="grid w-4.5 shrink-0 place-items-center text-ink-secondary">{Icon ? <Icon aria-hidden="true" className="size-4.5" /> : fallback}</span>
      <span className={cn(TRIM, 'min-w-0 flex-1 wrap-break-word text-base leading-5', skill.rest ? 'text-ink-muted' : 'text-ink')}>{skill.name}</span>
      <span className={cn(TRIM, 'w-8 shrink-0 text-xs leading-5 font-bold tracking-[0.05em] text-ink-muted')}>{skill.ability}</span>
      <span className={cn(TRIM, 'w-7 shrink-0 text-center text-base leading-5', skill.rest ? 'text-ink-muted' : strong ? 'font-bold text-brand-ink' : 'font-medium text-ink-secondary')}>{formatModifier(skill.bonus).replace('-', '\u2212')}</span>
    </>
  );
  const row = 'flex flex-1 items-center gap-3 text-left';
  return (
    <div data-row-item="">
      {/* The wrapper takes the hairline, so that line and row are 44 together. */}
      <div className="flex min-h-11 flex-col">
        {rolls ? (
          <button type="button" data-skill-row
            className={cn(row, 'relative isolate -mx-2 cursor-pointer select-none px-2 outline-hidden [-webkit-touch-callout:none]', FILL)}
            onClick={() => void rolls(skill.expression, skill.purpose)}
            {...rollTarget(skill.expression, skill.purpose, gameSystem, skill.breakdown, undefined, skill.workings)}>
            {inside}
          </button>
        ) : <div data-skill-row className={row}>{inside}</div>}
      </div>
    </div>
  );
}

const Skills: FC<TabProps> = ({ core, roll, props }) => {
  const { skills, own } = skillViews(core);
  const onRoll = props.onRoll ? roll.rollCheck : undefined;
  // The list is pulled up to its head and 2 into the next one, as the sketch: a row's text stands centred in its 44.
  const cls = core.data.classes?.[0]?.name ?? core.data.class;
  const picture = cls ? classPicture({ name: cls }) : undefined;
  const classSymbol = !cls ? undefined : picture ? <SymbolGlyph src={picture} className="size-4.5" /> : createElement(optionIcon('class', cls), { className: 'size-4.5', strokeWidth: 1.8 });
  const rows = (list: SkillView[]) => <div className="-mt-[2.25px] -mb-[1.25px]">{list.map((skill) => <Row key={skill.key} skill={skill} onRoll={onRoll} gameSystem={props.character.gameSystem} fallback={classSymbol} />)}</div>;
  return (
    <>
      {skills.length > 0 && (
        <RowGroup as="div">
          <BlockHeader tone="sub" size={16}>Skills</BlockHeader>
          {rows(skills)}
        </RowGroup>
      )}
      {own.length > 0 && (
        <RowGroup as="div">
          <BlockHeader tone="sub" size={16}>Your own skills</BlockHeader>
          {rows(own)}
        </RowGroup>
      )}
    </>
  );
};

export default Skills;
