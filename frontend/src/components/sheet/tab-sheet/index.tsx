// Added for Mistwarden on 2026-12-23.
/**
 * The Sheet tab: its groups in the sketch's order, each in its own file. On the sheet's wide page they stand in columns
 * (read down, then across): what one does, what one knows, what one has from class and species. The panel's form has the
 * same boxes as `contents`, so that a turned screen keeps every group as it was.
 */

import { Fragment, type FC, type ReactNode } from 'react';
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
const COLUMN = 'min-w-0 border-hairline not-first:-ml-6 not-first:border-l not-first:pl-6';

const SheetTab: FC<TabProps> = (props) => {
  const wide = !!props.props.wide;
  const column = !!props.props.column;
  const roomForFour = useMediaQuery('(min-width: 1360px)');
  const four = wide && roomForFour;
  // Several classes mean as many Hit Dice and feature groups, which would make one column run far past the others.
  const many = wide && (props.data.classes?.length ?? 0) > 2;
  const restInKnows = wide && !four && !many;
  // On four columns the reactions begin the second one: the attacks alone make the first the longest.
  // Keyed: where it changes its place in a column, React moves it and the focus stays.
  const reactions = <Fragment key="reactions"><Reactions {...props} /><FormTraits {...props} /></Fragment>;
  const box = (children: ReactNode, className?: string) => (
    <div data-sheet-col={wide ? 'wide' : 'flat'} className={wide ? cn(COLUMN, className) : 'contents'}>{children}</div>
  );
  return (
    // Equal columns 48 px apart, the line in the middle of the gap; 24 px under the tabs, the first heads' ink 28.
    <div className={wide ? cn('mt-6 grid gap-x-12 [&>*>.row-group:first-child>.group-head]:[--sub-air:1.5rem]!', four ? 'grid-cols-4' : many ? 'grid-cols-2' : 'grid-cols-3') : 'contents'}>
      {box(<>
        <Attacks {...props} />
        {/* On the wide page above the Actions: what runs under the fold there is that list, not the reaction. */}
        {wide && !four && reactions}
        <Actions {...props} />
        {!wide && reactions}
      </>)}
      {box(<>
        {four && reactions}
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
        {/* A viewer's sheet has no "..." and so no Biography window: its content is the last group. */}
        {!column && !props.props.onRoll && !props.props.live && <NotesContent props={props.props} core={props.core} title="Biography" />}
      </>, cn(
        // Its groups run across: each of the first line is a column's top, as the first of the others.
        four && 'col-span-2 grid grid-cols-2 [&>[data-rest]]:col-start-2 items-start content-start gap-x-12 [&>.row-group:nth-child(2)>.group-head]:[--sub-air:1.5rem]!',
        many && !four && 'col-span-full! ml-0! grid grid-cols-3 [&>[data-rest]]:col-start-3 items-start gap-x-12 border-l-0! pl-0! [&>.row-group:nth-child(-n+3)>.group-head]:[--sub-air:0rem]!',
      ))}
    </div>
  );
};

export default SheetTab;
