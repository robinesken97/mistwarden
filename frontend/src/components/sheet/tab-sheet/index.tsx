// Added for Mistwarden on 2026-12-23.
/**
 * The Sheet tab: its groups in the sketch's order, each in its own file. On the sheet's wide page they stand in columns
 * (read down, then across): what one does, what one knows, what one has from class and species. The panel's form has the
 * same boxes as `contents`, so that a turned screen keeps every group as it was.
 */

import type { FC, ReactNode } from 'react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/utils/cn';
import { NotesContent } from '../SheetWindows';
import FormTraits from '../states/FormTraits';
import type { TabProps } from '../types';
import Actions from './Actions';
import Attacks from './Attacks';
import Features from './Features';
import Reactions from './Reactions';
import Rest from './Rest';
import Senses from './Senses';
import Skills from './Skills';

/** Columns with different jobs, a hairline between them (rules 7). */
const COLUMN = 'min-w-0 border-hairline px-6 first:pl-0 last:pr-0 not-first:border-l';

const SheetTab: FC<TabProps> = (props) => {
  const wide = !!props.props.wide;
  const column = !!props.props.column;
  const roomForFour = useMediaQuery('(min-width: 1360px)');
  const four = wide && roomForFour;
  // Several classes mean as many Hit Dice and feature groups, which would make one column run far past the others.
  const many = wide && (props.data.classes?.length ?? 0) > 2;
  const restInKnows = wide && !four && !many;
  // With Rest off their column, the reactions begin the second one: the attacks alone make the first the longest.
  const reactions = <><Reactions {...props} /><FormTraits {...props} /></>;
  const reactionsNext = four && !many;
  const box = (children: ReactNode, className?: string) => (
    <div data-sheet-col={wide ? 'wide' : 'flat'} className={wide ? cn(COLUMN, className) : 'contents'}>{children}</div>
  );
  return (
    <div className={wide ? cn('grid [&>*>.row-group:first-child>.group-head]:[--sub-air:0rem]!', many ? 'grid-cols-2' : four ? 'grid-cols-[1.15fr_1fr_2fr]' : 'grid-cols-3') : 'contents'}>
      {box(<>
        <Attacks {...props} />
        <Actions {...props} />
        {!reactionsNext && reactions}
      </>)}
      {box(<>
        {reactionsNext && reactions}
        {/* One column (brief): the features with their uses before the skills. */}
        {column && <Features {...props} />}
        <Skills {...props} />
        {wide && <Senses {...props} />}
        {restInKnows && <Rest {...props} />}
      </>)}
      {box(<>
        {!column && <Features {...props} />}
        {!restInKnows && <Rest {...props} />}
        {!wide && <Senses {...props} />}
        {/* A viewer's sheet has no "..." and so no Notes window: its content is the last group. */}
        {!column && !props.props.onRoll && !props.props.live && <NotesContent props={props.props} core={props.core} title="Notes" />}
      </>, cn(
        // Its groups run across: each of the first line is a column's top, as the first of the others.
        many && 'col-span-full! grid grid-cols-3 items-start gap-x-6 border-l-0! pl-0! [&>.row-group:nth-child(-n+3)>.group-head]:[--sub-air:0rem]!',
        !many && four && 'grid grid-cols-2 items-start content-start gap-x-6 [&>.row-group:nth-child(2)>.group-head]:[--sub-air:0rem]!',
      ))}
    </div>
  );
};

export default SheetTab;
