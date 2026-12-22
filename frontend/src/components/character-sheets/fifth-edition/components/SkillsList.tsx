/**
 * SkillsList Component
 *
 * The eighteen 5E skills, alphabetical down one column and then the next
 * (one column where the section is narrow), each with its proficiency pip,
 * dice mark and bonus; then the player's own. A row rolls its check where the
 * sheet rolls. Passive scores are with the senses (FifthEditionCharacterView).
 */

import React from 'react';
import { Box, type LucideIcon } from 'lucide-react';
import { rollTarget } from '../../useSheetRolls';
import { PIP, PIP_ON, CAP, OUT_OF_USE } from '../sheetStyle';
import { BlockHeader } from '@/components/ui/Block';
import { SKILL_ICONS } from './skillIcons';
import type { RollWorkings } from '../../RollWorkings';

interface Skill {
  proficient: boolean;
  expertise: boolean;
  bonus: number;
  /** The dice effects add to the check, "+1d4" (a die on every check). */
  dice?: string;
  /** How the bonus is made up, for the hover title and the roll menu. */
  breakdown?: string;
  /** The same as parts with their symbols (RollWorkings). */
  workings?: RollWorkings;
  /** The skill's ability is the form's while the character is in one: the row rests in the muted ink (`dim`) and, where the Equipment slots rule turns it off, rolls nothing (`off`). */
  rest?: 'dim' | 'off';
}

interface SkillsListProps {
  skills: Record<string, Skill>;
  /**
   * Checks the eighteen skills do not cover — tool proficiencies and homebrew.
   * Already carries a derived bonus, so this row draws exactly like the rest.
   */
  customSkills?: { name: string; proficient: boolean; expertise: boolean; bonus: number; dice?: string; rest?: 'dim' | 'off' }[];
  /**
   * Click to roll. Omit outside campaign context. Each row is then a d20 test
   * whose roll menu the sheet's root opens on a right-click or a press and hold.
   */
  onRoll?: (expression: string, purpose: string) => void;
}

/** Skill display names (camelCase to Title Case), alphabetical. */
export const SKILL_NAMES: Record<string, string> = {
  acrobatics: 'Acrobatics',
  animalHandling: 'Animal Handling',
  arcana: 'Arcana',
  athletics: 'Athletics',
  deception: 'Deception',
  history: 'History',
  insight: 'Insight',
  intimidation: 'Intimidation',
  investigation: 'Investigation',
  medicine: 'Medicine',
  nature: 'Nature',
  perception: 'Perception',
  performance: 'Performance',
  persuasion: 'Persuasion',
  religion: 'Religion',
  sleightOfHand: 'Sleight of Hand',
  stealth: 'Stealth',
  survival: 'Survival',
};

const formatBonus = (bonus: number): string => (bonus >= 0 ? `+${bonus}` : `${bonus}`);

/**
 * The mark before a skill: a filled pip for proficiency, a ringed one for
 * expertise, a hollow one for neither. The row names it for a screen reader.
 */
export const ProficiencyDot: React.FC<{ proficient: boolean; expertise: boolean }> = ({ proficient, expertise }) => (
  <span aria-hidden="true" className="flex items-center justify-center">
    <span
      data-mark={expertise ? 'expertise' : proficient ? 'proficient' : 'none'}
      className={`${PIP} ${proficient || expertise ? PIP_ON : ''} ${expertise ? 'outline-[1.5px] outline-offset-[1.5px] outline-(--sheet-accent)' : ''}`}
    />
  </span>
);

const ROW = 'grid w-full min-h-7.5 grid-cols-[0.875rem_minmax(0,1fr)_1rem_2.25rem] items-center gap-x-2 break-inside-avoid rounded-lg border-b border-dotted border-hairline px-1.5 py-1 text-left text-sm pointer-coarse:min-h-11 pointer-coarse:text-base';

export const SkillRow: React.FC<{ name: string; skill: Skill; icon?: LucideIcon; onRoll?: (expression: string, purpose: string) => void }> = ({ name, skill, icon: Icon, onRoll: rolls }) => {
  const onRoll = skill.rest === 'off' ? undefined : rolls;
  const row = skill.rest ? `${ROW} ${OUT_OF_USE}` : ROW;
  const expression = `1d20${skill.dice ?? ''}${formatBonus(skill.bonus)}`;
  const purpose = `${name} Check`;
  const marked = skill.proficient || skill.expertise;
  const content = (
    <>
      <ProficiencyDot proficient={skill.proficient} expertise={skill.expertise} />
      {/* The skill's symbol, 14 px, then its name on the capitals; the player's own skills have none. */}
      <span className="flex min-w-0 items-center gap-1.5">
        {Icon && <Icon aria-hidden="true" className="size-3.5 shrink-0 text-ink-secondary" />}
        <span className={`wrap-break-word ${CAP} text-ink`}>
          {name}
          {/* Its words for a screen reader as a 1 px mark in the line, no sr-only: in two columns WebKit places an absolute box in one long column (the page
              grows past its end), and paints rows with `relative` there too. */}
          {marked && <span role="img" aria-label={skill.expertise ? ' (expertise)' : ' (proficient)'} className="-mr-px inline-block size-px" />}
        </span>
      </span>
      <Box aria-hidden="true" className={`size-[13px] text-ink-muted ${onRoll ? '' : 'invisible'}`} />
      <b className={`text-right font-semibold text-ink tabular-nums ${CAP}`}>{formatBonus(skill.bonus)}</b>
    </>
  );
  // A button where it rolls, so Enter and Space roll it too.
  return onRoll ? (
    <button
      type="button"
      data-skill-row
      className={`${row} cursor-pointer select-none [-webkit-touch-callout:none] hover:bg-(--sheet-accent-bg) focus-visible:outline-2 focus-visible:outline-(--sheet-accent)`}
      onClick={() => onRoll(expression, purpose)}
      {...rollTarget(expression, purpose, 'FIFTH_EDITION', skill.breakdown, undefined, skill.workings)}
    >
      {content}
    </button>
  ) : (
    <div data-skill-row className={row}>{content}</div>
  );
};

export const SkillsList: React.FC<SkillsListProps> = ({ skills, customSkills, onRoll }) => (
  // The list is the container: two columns where it has room for them. Its air to the title and the next section: index.css .sheet-ends-in-skills.
  <div className="@container">
    <div className="columns-1 gap-x-6 @min-[28rem]:columns-2">
      {/* Alphabetical, whatever order the sheet stores them in. */}
      {Object.keys(SKILL_NAMES).filter((key) => skills[key]).map((key) => (
        <SkillRow key={key} name={SKILL_NAMES[key]} skill={skills[key]} icon={SKILL_ICONS[key]} onRoll={onRoll} />
      ))}
    </div>
    {/* The player's own, apart from the standard eighteen. */}
    {customSkills && customSkills.length > 0 && (
      <>
        <BlockHeader as="h4" tone="sub" className="mt-4 mb-2 px-1.5">Your own skills</BlockHeader>
        <div className="columns-1 gap-x-6 @min-[28rem]:columns-2">
          {customSkills.map((custom, index) => (
            <SkillRow key={`${custom.name}-${index}`} name={custom.name} skill={custom} onRoll={onRoll} />
          ))}
        </div>
      </>
    )}
  </div>
);
