// Added for Mistwarden on 2026-12-23.
/** The Sheet tab's Skills group (5d S2): the pip, the skill's symbol, its ability and the figure; a press rolls it. */

import { createElement, type FC, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { BlockHeader } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import ProficiencyPip from '@/components/ui/ProficiencyPip';
import { optionIcon, SymbolGlyph } from '@/components/campaign/OptionIcon';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { rollTarget } from '@/components/character-sheets/useSheetRolls';
import { classPicture } from '@/utils/libraryRowContent';
import { formatModifier } from '@/utils/rules/fifthEdition';
import { isTokenDowned } from '@/components/campaign/map/tokenHitTest';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalToast } from '@/components/character/useSheetActions';
import { useCharacterHp, useGameStore } from '@/stores/gameStore';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import type { RollMode } from '@/utils/rollModes';
import type { TabProps } from '../types';
import { useOwnToken } from './ownToken';
import { skillViews, type SkillMark, type SkillView } from './rest/model';

const TRIM = '[text-box:trim-both_cap_alphabetic]';

const WORDS: Record<SkillMark, string> = { none: 'Not proficient.', half: 'Half proficiency.', proficient: 'Proficient.', expertise: 'Expertise.' };

// Hover and focus are 8 shorter than the row at each end: the sketch's 44 would reach up to the group head.
const FILL = 'before:absolute before:inset-x-0 before:inset-y-2 before:-z-10 before:rounded-lg hover:before:bg-fill focus-visible:before:outline-2 focus-visible:before:outline-brand';

function Row({ skill, onRoll, gameSystem, fallback, d20 }: { d20?: boolean | undefined; skill: SkillView; onRoll?: (expression: string, purpose: string) => unknown; gameSystem: string | null; fallback?: ReactNode }) {
  const Icon = SKILL_ICONS[skill.key];
  const rolls = skill.rest === 'off' ? undefined : onRoll;
  const strong = skill.mark === 'proficient' || skill.mark === 'expertise';
  const inside = (
    <>
      <ProficiencyPip level={skill.mark} role="img" aria-label={WORDS[skill.mark]} />
      {/* The player's own skills have no symbol of their own: they show the class's. */}
      <span className="grid w-4.5 shrink-0 place-items-center text-ink-secondary">{Icon ? <Icon aria-hidden="true" className="size-4.5" /> : fallback}</span>
      <span className={cn(TRIM, 'min-w-0 flex-1 wrap-break-word text-base leading-5', skill.rest ? 'text-ink-muted' : 'text-ink')}>{skill.name}</span>
      <span className={cn(TRIM, 'w-8 shrink-0 text-xs leading-5 font-bold tracking-[0.05em] text-ink-muted')}>{skill.ability}</span>
      <span className={cn(TRIM, d20 ? 'w-16 whitespace-nowrap' : 'w-7', 'shrink-0 text-center text-base leading-5', skill.rest ? 'text-ink-muted' : strong ? 'font-bold text-brand-ink' : 'font-medium text-ink-secondary')}>{d20 && 'd20 '}{formatModifier(skill.bonus).replace('-', '\u2212')}</span>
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

const AID_WORDS = { stable: 'stable', failed: 'not stabilized (DC 10)', outOfReach: 'too far to stabilize: 5 feet' } as const;

/**
 * With another character's fallen token selected, a press on Medicine is the check that stabilizes it (SRD 5.1,
 * Stabilizing a Creature): the server rolls it and writes the result. Null with no such token, where the press rolls as ever.
 */
function useFirstAid(characterId: string, rollMode: RollMode | undefined): (() => Promise<void>) | null {
  const socket = useOptionalWebSocket()?.socket;
  const own = useOwnToken(characterId);
  const target = useGameStore((s) => (s.selectedTokenId ? s.tokens[s.selectedTokenId] : undefined));
  const hp = useCharacterHp();
  const showToast = useOptionalToast();
  const campaign = useOptionalCampaign();
  // The server rolls it on the table's map alone: while the DM views another one, the press rolls as ever.
  if (own && own.mapId !== campaign?.campaign?.currentMapId) return null;
  if (!showToast || !socket || !own || !target?.characterId || target.characterId === characterId || !isTokenDowned(target, hp)) return null;
  return async () => {
    const answer = await socket.rollFirstAid({ tokenId: own.tokenId, targetTokenId: target.id, ...(rollMode && rollMode !== 'normal' && { mode: rollMode }) });
    if (!answer.ok) return showToast(answer.error, 'error');
    if (answer.firstAid) showToast(`${tokenDisplayName(target)}: ${AID_WORDS[answer.firstAid]}`, answer.firstAid === 'stable' ? 'success' : 'info');
    else showToast(`Medicine ${answer.total}`, 'info');
  };
}

const Skills: FC<TabProps> = ({ core, roll, props }) => {
  const { skills, own } = skillViews(core);
  const plain = props.onRoll && !props.realDice ? roll.rollCheck : undefined;
  const aid = useFirstAid(props.character.id, props.rollMode);
  // The list is pulled up to its head and 2 into the next one, as the sketch: a row's text stands centred in its 44.
  const cls = core.data.classes?.[0]?.name ?? core.data.class;
  const picture = cls ? classPicture({ name: cls }) : undefined;
  const classSymbol = !cls ? undefined : picture ? <SymbolGlyph src={picture} className="size-4.5" /> : createElement(optionIcon('class', cls), { className: 'size-4.5', strokeWidth: 1.8 });
  const rows = (list: SkillView[]) => <div className="-mt-[2.25px] -mb-[1.25px]">{list.map((skill) => <Row key={skill.key} skill={skill} onRoll={skill.key === 'medicine' && plain && aid ? aid : plain} d20={props.realDice} gameSystem={props.character.gameSystem} fallback={classSymbol} />)}</div>;
  return (
    <>
      {skills.length > 0 && (
        <RowGroup as="div" data-fills="">
          <BlockHeader tone="sub" size={16}>Skills</BlockHeader>
          {rows(skills)}
        </RowGroup>
      )}
      {own.length > 0 && (
        <RowGroup as="div" data-fills="">
          <BlockHeader tone="sub" size={16}>Your own skills</BlockHeader>
          {rows(own)}
        </RowGroup>
      )}
    </>
  );
};

export default Skills;
