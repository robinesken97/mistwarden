// Added for Mistwarden on 2026-12-23.
/** What a slice's file in this folder may add to /dev/sheet, so that the page itself needs no edit. */

import type { FC } from 'react';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { SheetProps, SheetTabId, TabProps } from '@/components/sheet/types';
import type { Character } from '@/types';
import type { EffectView } from '@/types/effects';

export interface DevCase {
  id: string;
  title: string;
  character: Character;
  /** Its turn in a running fight. */
  fight?: boolean;
  /** Sample tabs in place of the real ones. */
  content?: Partial<Record<SheetTabId, FC<TabProps>>>;
  /** Laid over the page's own props (`form`, `rollRules`); `onRoll` and `live` set to undefined make it view only. */
  props?: Partial<SheetProps> & { onOpenLarge?: () => void };
}

export interface DevPart {
  /** Merged into the data of Aldric, up and down. */
  data?: object;
  /** Added to the effects on Aldric. */
  effects?: EffectView[];
  /** Laid over the fake live controls (./live.ts). */
  live?: Partial<SheetLive>;
  /** Sample tabs for Aldric. */
  content?: DevCase['content'];
  /** Sheets of its own, after the page's. */
  cases?: DevCase[];
}
