// Added for Mistwarden on 2027-01-01.
/**
 * HeadTabs whose owner draws much with each tab: the tab shows pressed at once, and the owner is told once that is on the
 * screen (hooks/useAfterPaint.ts). The look and the keys are HeadTabs' own.
 */

import type { ComponentProps } from 'react';
import { useShowsFirst } from '@/hooks/useAfterPaint';
import HeadTabs from './HeadTabs';

export default function PressedTabs<Id extends string>(props: ComponentProps<typeof HeadTabs<Id>>) {
  const [next, press] = useShowsFirst<Id | null>(null);
  return <HeadTabs {...props} active={next ?? props.active} onSelect={(tab) => press(tab, () => props.onSelect(tab))} />;
}
