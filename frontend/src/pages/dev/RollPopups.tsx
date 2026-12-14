// Added for Mistwarden on 2026-12-14.
// ============================================
// The sheet's roll popup of the approved mock ctx with sample data, for
// ui-check at the five widths: a dev-only route (/dev/roll, App.tsx, never in
// a production build). Without a target and with one (a prone hostile 5 ft
// away, an ally beside it, a rogue rolling: Auto sets advantage, Sneak Attack
// applies). /dev/roll?open draws the target list open, ?suggest the campaign
// on Suggest. Sample names are SRD 5.1 or invented.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '@/stores/gameStore';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import { applyRollMode } from '@/utils/rollModes';
import { RollPanel, type RollRules } from '@/components/character-sheets/SheetRollPopup';
import { RollTargetBlock, targetOptions, type RollTable } from '@/components/character-sheets/RollTarget';

const token = (id: string, name: string, x: number, y: number, type: TokenType, disposition: TokenDisposition, conditions: string[] = [], characterId: string | null = null): Token => ({
  id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions, rotation: 0, controlledBy: null, characterId,
}) as unknown as Token;

const ODO = token('odo', 'Odo', 3, 3, TokenType.PLAYER, TokenDisposition.FRIENDLY, [], 'odo-character');
const TOKENS: Token[] = [
  ODO,
  token('fanatic', 'Cult Fanatic', 4, 3, TokenType.NPC, TokenDisposition.HOSTILE, ['prone']),
  token('brann', 'Brann', 5, 4, TokenType.PLAYER, TokenDisposition.FRIENDLY),
  token('captain', 'Bandit Captain', 8, 3, TokenType.NPC, TokenDisposition.HOSTILE),
];

const TABLE: RollTable = { attacker: ODO, map: { feetPerSquare: 5, diagonalRule: 'flat', tokens: TOKENS }, effects: [] };

const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const automation = params.has('suggest') ? 'suggest' : 'auto';

const EXPRESSION = '1d20+7';
const PURPOSE = 'Shortsword Attack';
const SHEET = { classes: [{ name: 'Rogue', level: 5 }] };

const rules = (characterId?: string): RollRules => ({
  kind: 'attack',
  automation,
  frightened: true,
  roll: (mode, situation, target) => applyRollMode(EXPRESSION, PURPOSE, mode, 'FIFTH_EDITION', { kind: 'attack', conditions: ['frightened'], automation: { conditionsOnRolls: automation }, situation, target }),
  sheet: SHEET,
  characterId,
});

const noop = () => {};

/** The popup's frame, as SheetRollPopup draws it, standing in the page. */
function Frame({ children }: { children: React.ReactNode }) {
  return <div className="w-[min(25rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-ink/10 bg-paper shadow-xl">{children}</div>;
}

export default function RollPopups() {
  const open = params.has('open');
  // Seeded before the first render: the Cult Fanatic selected on the map is the target the popup starts with.
  useState(() => useGameStore.setState({ selectedTokenId: 'fanatic', selectedTokenIds: ['fanatic'] }));
  const page = useRef<HTMLElement>(null);
  // ?open: the target select alone with its list open, as the mock draws it (ctx 5); the open menu would cover the chips under it.
  useEffect(() => {
    if (open) page.current?.querySelector<HTMLButtonElement>('[role="combobox"]')?.click();
  }, [open]);
  return (
    <main ref={page} className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Roll popup (dev)</h1>
      <div className="grid items-start gap-6 min-[880px]:grid-cols-[auto_auto] min-[880px]:justify-start">
        {open && (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Target list open</h2>
            <Frame><div className="p-4"><RollTargetBlock options={targetOptions(TABLE)} targetId="fanatic" onTarget={noop} /></div></Frame>
          </section>
        )}
        {!open && <section className="flex flex-col gap-2">
          <h2 className="text-sm text-ink-muted">No target</h2>
          <Frame>
            <RollPanel expression={EXPRESSION} purpose="Attack, Shortsword +7" breakdown="Dexterity +4 + Proficiency +3 = +7" gameSystem="FIFTH_EDITION"
              onRoll={noop} onDone={noop} rules={rules()} table={{ ...TABLE, map: { ...TABLE.map, tokens: [ODO] } }} onInspiredAdvantage={noop} />
          </Frame>
        </section>}
        {!open && <section className="flex flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Target chosen</h2>
          <Frame>
            <RollPanel key="target" expression={EXPRESSION} purpose="Attack, Shortsword +7" breakdown="Dexterity +4 + Proficiency +3 = +7" gameSystem="FIFTH_EDITION"
              onRoll={noop} onDone={noop} rules={rules('odo-character')} table={TABLE} onInspiredAdvantage={noop} />
          </Frame>
        </section>}
      </div>
    </main>
  );
}
