// Added for Mistwarden on 2026-12-26.
/** The sheet's Attacks group alone, as Sheet.tsx draws it: for a test of what stands under an attack, with the table's effects in the store. */

import { useState, type ReactNode } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Attacks from '@/components/sheet/tab-sheet/Attacks';
import { sheetCore } from '@/components/sheet/model/core';
import { character } from '@/components/sheet/__tests__/fixtures';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { TabProps } from '@/components/sheet/types';
import { ToastProvider } from '@/contexts/ToastContext';
import { useEffectsOfCharacter, useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

export interface AttacksView {
  sheet: FifthEditionCharacterData;
  /** On the character, whoever their target character says. */
  applied?: EffectView[];
  live?: SheetLive;
  onRoll?: () => void | Promise<boolean>;
  critFor?: string;
}

function Tab(view: AttacksView) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  const riderPicks = useState({});
  const onRoll = view.onRoll ?? (() => {});
  const props = { character: character(view.sheet), onRoll };
  const core = sheetCore(props, useEffectsOfCharacter('c1'));
  const roll = { rollAttack: () => {}, roll: onRoll, riderPicks, hitFor: null, critFor: view.critFor ?? null, killFor: null } as unknown as TabProps['roll'];
  return <Attacks data={core.data} mods={core.mods} core={core} roll={roll} live={view.live} props={props} openRow={{ key: openRow, toggle: (key) => setOpenRow((now) => (now === key ? null : key)) }} />;
}

const onCharacter = (applied: EffectView[] = []) => useGameStore.setState({ effects: applied.map((view) => ({ ...view, targetCharacterId: 'c1' })) });
const Providers = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}><ToastProvider>{children}</ToastProvider></QueryClientProvider>;

/** The same sheet, read again with something else on it. */
export let redrawAttacks: (next: Partial<AttacksView>) => void;

export function drawAttacks(view: AttacksView) {
  cleanup();
  onCharacter(view.applied);
  let now = view;
  const drawn = render(<Tab {...view} />, { wrapper: Providers });
  redrawAttacks = (next) => act(() => {
    now = { ...now, ...next };
    if (next.applied) onCharacter(next.applied);
    drawn.rerender(<Tab {...now} />);
  });
  return drawn;
}
