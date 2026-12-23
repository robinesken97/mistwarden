// Added for Mistwarden on 2026-12-23.
/** The Sheet tab: its groups in the sketch's order, each in its own file. */

import type { FC } from 'react';
import FormTraits from '../states/FormTraits';
import type { TabProps } from '../types';
import Actions from './Actions';
import Attacks from './Attacks';
import Features from './Features';
import Reactions from './Reactions';
import Rest from './Rest';
import Senses from './Senses';
import Skills from './Skills';

const SheetTab: FC<TabProps> = (props) => (
  <>
    <Attacks {...props} />
    <Actions {...props} />
    <Reactions {...props} />
    <FormTraits {...props} />
    <Skills {...props} />
    <Features {...props} />
    <Rest {...props} />
    <Senses {...props} />
  </>
);

export default SheetTab;
