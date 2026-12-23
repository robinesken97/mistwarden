// Added for Mistwarden on 2026-12-23.
/** What a press on the hit points opens, under them in the head: damage, healing, temporary hit points (5d S5). */

import type { FC } from 'react';
import type { SheetCore } from './model/core';
import type { SheetProps } from './types';

const HitPointPanel: FC<{ props: SheetProps; core: SheetCore; open: boolean; onClose: () => void }> = () => null;

export default HitPointPanel;
