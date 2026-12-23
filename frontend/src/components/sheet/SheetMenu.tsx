// Added for Mistwarden on 2026-12-23.
/** The head's "..." button; its menu comes with the slice that wires the sheet into the app. */

import type { FC } from 'react';
import { MoreHorizontal } from 'lucide-react';
import IconButton from '@/components/ui/IconButton';
import type { SheetCore } from './model/core';
import type { SheetProps } from './types';

const SheetMenu: FC<{ props: SheetProps; core: SheetCore }> = () => <IconButton ghost size="hit" icon={MoreHorizontal} label="Sheet menu" />;

export default SheetMenu;
