// Added for Mistwarden on 2026-12-14.
// ============================================
// The token card's movement block (page p08, approved move-tele mock cards
// 4 to 7), for a creature in the fight: chips Moved and Left, a bar of the
// share of its speed it has used, when the count starts again, then Dash as a
// switch row (it spends the action and doubles the speed for the turn), and
// the Automation line. Nothing outside a fight.
//
// The feet moved are the server's (economy.movementFt, counted from each move
// on the creature's own turn, double into difficult squares); the speed is
// the sheet's or the stat block's (map/movementBudget.ts). Unknown speed:
// Moved alone, no bar. Over the budget a move is allowed (show only, Q1 a).
//
// Below Dash, in the same rows (Mistwarden, 2026-12-14, logic only): Stand
// up while the token is prone (half its speed from the movement, prone off;
// the server's `economy.use` standUp), Climb and Swim (each foot costs one
// more without that speed; `economy.set` moving), and for the DM Surprised
// (no move, action or reaction on its first turn; `economy.set` surprised).
// ============================================

import { useState } from 'react';
import socket from '@/services/socket';
import { movementBudgetFt, standUpCostFt, standUpRefusal, type MoveMode } from '@/utils/movementCost';
import Button from '@/components/ui/Button';
import { Block, BlockHeader, BlockRows, Hint } from '@/components/ui/Block';
import StatusPill from '@/components/ui/StatusPill';
import AutomationHint from '@/components/ui/AutomationHint';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { Row } from '@/components/ui/Row';
import { useTokenSpeed, useTurnMovement } from '@/components/campaign/map/movementBudget';
import { ActionDisc } from './stateTone';
import type { TokenCardSlotProps } from './slotProps';

/** Key facts with a short hairline between them (the meta line of every row). */
function Parts({ parts }: { parts: string[] }) {
  return <span className="library-row-parts text-sm">{parts.map((part) => <span key={part}>{part}</span>)}</span>;
}

/** "Left" in the tone of what is left: green, yellow once a third or less is left, red past the budget. */
export function leftChip(budgetFt: number, movedFt: number): { tone: 'ok' | 'warn' | 'danger'; text: string } {
  const left = budgetFt - movedFt;
  if (left < 0) return { tone: 'danger', text: `Over by ${-left} ft` };
  return { tone: left * 3 <= budgetFt ? 'warn' : 'ok', text: `Left ${left} ft` };
}

export default function MovementSlot(props: TokenCardSlotProps) {
  const moved = useTurnMovement(props.token.id);
  // Its own component, so the sheet is only read for a token in the fight.
  return moved ? <MovementBlock {...props} {...moved} /> : null;
}

const MOVE_LABEL: Record<MoveMode, string> = { climb: 'Climb', swim: 'Swim' };
const MOVE_SPEED: Record<MoveMode, string> = { climb: 'climbing', swim: 'swimming' };

function MovementBlock({ token, interactive, gmView, mayMove, movedFt, dashed, moving, surprised }: TokenCardSlotProps & { movedFt: number; dashed: boolean; moving: MoveMode | null; surprised: boolean }) {
  const speed = useTokenSpeed(token);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const budget = speed === null ? null : movementBudgetFt(speed, { dashed });
  const left = budget === null ? null : leftChip(budget, movedFt);
  const canDash = interactive && (gmView || mayMove === true);
  const prone = (token.conditions ?? []).some((c) => c.trim().toLowerCase() === 'prone');
  // Said on the row before asking: the server checks the same (utils/movementCost.ts standUpRefusal).
  const cannotStand = speed === null ? null : standUpRefusal(speed, { dashed, movementFt: movedFt });
  const send = async (ask: () => ReturnType<typeof socket.setEconomy>) => {
    setBusy(true);
    setRefused(null);
    try {
      const ack = await ask();
      if (!ack.ok) setRefused(ack.error);
    } catch (err) {
      setRefused(err instanceof Error ? err.message : 'No answer from the server');
    } finally {
      setBusy(false);
    }
  };
  const setDash = (on: boolean) => send(() => (on
    ? socket.takeStandardAction({ tokenId: token.id, action: 'dash' })
    // Off drops the doubled budget only: Dash may have been a bonus action, or the action was spent by hand; the turn's chips give an action back.
    : socket.setEconomy({ tokenId: token.id, patch: { dashed: false } })));
  const setMoving = (mode: MoveMode, on: boolean) => send(() => socket.setEconomy({ tokenId: token.id, patch: { moving: on ? mode : null } }));
  return (
    <Block aria-label="Movement this turn">
      <BlockHeader tone="sub" as="div">Movement</BlockHeader>
      <div className="flex flex-wrap gap-1.5">
        <StatusPill size="md" tone="brand">{`Moved ${movedFt} ft`}</StatusPill>
        {left && <StatusPill size="md" tone={left.tone}>{left.text}</StatusPill>}
      </div>
      {budget !== null && budget > 0 && (
        <div
          role="meter"
          aria-label="Movement used"
          aria-valuemin={0}
          aria-valuemax={budget}
          aria-valuenow={Math.min(movedFt, budget)}
          className="h-2.5 overflow-hidden rounded-md bg-ink/8"
        >
          <i className="block h-full rounded-[5px] bg-ink/35" style={{ width: `${Math.min(100, (movedFt / budget) * 100)}%` }} />
        </div>
      )}
      <Hint>Moved is counted from the token&apos;s path and starts again each turn.</Hint>
      {/* A list of its own, no gap: the rows' own 12 / line / 12; 24 px of ink from the note above (index.css .hint + .row-list). */}
      <BlockRows>
      <Row
        lead={<ActionDisc name="dash" />}
        title="Dash"
        line={<Parts parts={['Action', speed === null ? 'Double speed' : `${speed * 2} ft`]} />}
        trailing={<OnOff label="Dash" checked={dashed} disabled={!canDash || busy} onChange={(on) => void setDash(on)} />}
      />
      {prone && (
        <Row
          lead={<ActionDisc name="standUp" />}
          title="Stand up"
          line={<Parts parts={cannotStand ? [cannotStand] : ['Prone', speed === null ? 'Half speed' : `${standUpCostFt(speed)} ft`]} />}
          trailing={<Button variant="soft" disabled={!canDash || busy || !!cannotStand} onClick={() => void send(() => socket.takeStandardAction({ tokenId: token.id, action: 'standUp' }))}>Stand</Button>}
        />
      )}
      {(['climb', 'swim'] as const).map((mode) => (
        <Row
          key={mode}
          lead={<ActionDisc name={mode} />}
          title={MOVE_LABEL[mode]}
          line={<Parts parts={[`Double cost without a ${MOVE_SPEED[mode]} speed`]} />}
          trailing={<OnOff label={MOVE_LABEL[mode]} checked={moving === mode} disabled={!canDash || busy} onChange={(on) => void setMoving(mode, on)} />}
        />
      ))}
      {(gmView || surprised) && (
        <Row
          lead={<ActionDisc name="surprised" />}
          title="Surprised"
          line={<Parts parts={['Loses the first turn', 'No reaction']} />}
          trailing={<OnOff label="Surprised" checked={surprised} disabled={!gmView || !interactive || busy} onChange={(on) => void send(() => socket.setEconomy({ tokenId: token.id, patch: { surprised: on } }))} />}
        />
      )}
      </BlockRows>
      {refused && <Hint className="text-danger-ink">{refused}</Hint>}
      <AutomationHint ruleKey="effectClock">Counted by the app.</AutomationHint>
    </Block>
  );
}
