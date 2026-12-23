// Added for Mistwarden on 2026-12-23.
/** Over the hit points in a changed form (Wild Shape): the switch between the form's sheet and the own one (5d S5). */

import type { FC } from 'react';
import type { SheetCore } from '../model/core';
import type { SheetProps } from '../types';

const FormSwitch: FC<{ props: SheetProps; core: SheetCore; onPage: (own: boolean) => void }> = () => null;

export default FormSwitch;
