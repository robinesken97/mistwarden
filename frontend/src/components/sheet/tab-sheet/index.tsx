// Added for Mistwarden on 2026-12-23.
/**
 * The Sheet tab: its groups in the sketch's order, each in its own file. On the sheet's wide page they flow through three
 * or four columns, read down then across (columns.ts): what one rolls, what one does, what one has. In the panel and wide alike
 * the boxes are `contents`, so that a turned screen keeps every group as it was.
 */

import { Fragment, useRef, type FC, type ReactNode } from 'react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/utils/cn';
import { NotesContent } from '../SheetWindows';
import FormTraits from '../states/FormTraits';
import type { TabProps } from '../types';
import Actions from './Actions';
import Attacks from './Attacks';
import { useColumns } from './columns';
import Features from './Features';
import Reactions from './Reactions';
import Rest from './Rest';
import Senses from './Senses';
import Skills from './Skills';

const SheetTab: FC<TabProps> = (props) => {
  const wide = !!props.props.wide;
  const column = !!props.props.column;
  const roomForFour = useMediaQuery('(min-width: 1360px)');
  const grid = useRef<HTMLDivElement>(null);
  useColumns(grid, wide ? (roomForFour ? 4 : 3) : 0);
  // Keyed: where it changes its place, React moves it and the focus stays. Wide, the short reactions stand before the long list of actions: the two fill one column.
  const reactions = <Fragment key="reactions"><Reactions {...props} /><FormTraits {...props} /></Fragment>;
  // The boxes order the panel's form; wide, the groups flow through the columns as if there were none.
  const box = (children: ReactNode) => <div data-sheet-col={wide ? 'wide' : 'flat'} className="contents">{children}</div>;
  return (
    <div ref={grid} data-sheet-columns={wide ? '' : undefined} className={wide ? cn('relative mt-6', roomForFour ? '[--columns:4]' : '[--columns:3]') : 'contents'}>
      {box(<>
        <Attacks {...props} />
        {wide && <Skills {...props} />}
        {wide && reactions}
        <Actions {...props} />
        {!wide && reactions}
      </>)}
      {box(<>
        {column && <Features {...props} />}
        {!wide && <Skills {...props} />}
      </>)}
      {box(<>
        {!column && <Features {...props} />}
        <Rest {...props} />
        <Senses {...props} />
        {!column && !props.props.onRoll && !props.props.live && <NotesContent props={props.props} core={props.core} title="Notes" />}
      </>)}
    </div>
  );
};

export default SheetTab;
