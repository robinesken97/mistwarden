// Added for Mistwarden on 2026-12-23.
/**
 * The Sheet tab: its groups, each in its own file, in one order at every size: what one rolls and does first (the short
 * reactions before the list of actions, the features with their uses before the skills), then what one knows and the rest.
 * On the sheet's wide page they fill three or four columns (columns.ts); the panel has them under each other.
 */

import { useRef, type FC } from 'react';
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
  const { wide, column, onRoll, live } = props.props;
  const roomForFour = useMediaQuery('(min-width: 1360px)');
  const grid = useRef<HTMLDivElement>(null);
  useColumns(grid, wide ? (roomForFour ? 4 : 3) : 0);
  return (
    <div ref={grid} data-sheet-columns={wide ? '' : undefined} className={wide ? cn('relative mt-6', roomForFour ? '[--columns:4]' : '[--columns:3]') : 'contents'}>
      <Attacks {...props} />
      <Reactions {...props} />
      <FormTraits {...props} />
      <Actions {...props} />
      <Features {...props} />
      <Skills {...props} />
      <Senses {...props} />
      <Rest {...props} />
      {/* A viewer's sheet has no "..." and so no Biography window: its content is the last group. */}
      {!column && !onRoll && !live && <NotesContent props={props.props} core={props.core} title="Biography" />}
    </div>
  );
};

export default SheetTab;
