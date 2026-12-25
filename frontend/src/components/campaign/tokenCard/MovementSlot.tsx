// Added for Mistwarden on 2026-12-14.
// ============================================
// The token card's movement block (page p08, approved move-tele mock cards
// 4 to 7), for a creature in the fight: the figures Moved of the budget and Left, a bar of the
// share of its speed it has used, when the count starts again, then Dash as a
// button row (it spends the action and gives the speed again for the turn;
// where the character's sheet has Cunning Action or Step of the Wind, Use opens
// both ways, MoveButton), and the Automation line. Nothing outside a fight.
//
// The feet moved and the budget are the server's (map/movementBudget.ts),
// which refuses a move past it (backend services/movement.ts), so Left never
// goes below 0: where the speed dropped in the middle of the turn it says 0.
// Unknown speed: Moved alone, no bar.
//
// Below Dash, in the same rows (Mistwarden, 2026-12-14, logic only): Stand
// up while the token is prone (half its walking speed from the movement, prone off;
// the server's `economy.use` standUp), Climb and Swim (each foot costs one
// more without that speed; `economy.set` moving), Fly and Burrow only for a
// creature this viewer knows to have that speed, and for the DM Surprised
// (no move, action or reaction on its first turn; `economy.set` surprised).
//
// With the campaign's movement rule off nothing is counted and nothing says
// so: only Stand up, at no cost, and Surprised are left, under "Turn"; without
// either there is no block.
// ============================================

import { useState, type ReactNode } from 'react';
import socket from '@/services/socket';
import { movementBudgetFt, movementRule, standUpCostFt, standUpRefusal, standUpSpeedFt } from '@/utils/movementCost';
import Button from '@/components/ui/Button';
import { Block, BlockHeader, BlockRows, Hint } from '@/components/ui/Block';
import AutomationHint from '@/components/ui/AutomationHint';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { Row } from '@/components/ui/Row';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useTurnMovement, type TurnMovement } from '@/components/campaign/map/movementBudget';
import { useBonusMoves } from '@/components/character/useBonusMoves';
import MoveButton from '@/components/character/MoveButton';
import type { BonusMove } from '@/utils/bonusMoves';
import { useSheetOf } from '@/hooks/useSheetOf';
import { fifthEditionOtherSpeeds } from '@/utils/rules/fifthEdition';
import { collectModifiers } from '@/utils/rules/effects/evaluate';
import { npcSpeedOf } from '@/utils/rules/effects/npcStat';
import { useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import { ActionDisc } from './stateTone';
import type { TokenCardSlotProps } from './slotProps';

/** Key facts with a short hairline between them (the meta line of every row). */
function Parts({ parts }: { parts: string[] }) {
  return <span className="library-row-parts text-sm">{parts.map((part) => <span key={part}>{part}</span>)}</span>;
}

/** "Left" in the tone of what is left: green, yellow once a third or less is left. */
export function leftChip(budgetFt: number, movedFt: number): { tone: 'ok' | 'warn'; text: string } {
  const left = Math.max(0, budgetFt - movedFt);
  return { tone: left * 3 <= budgetFt ? 'warn' : 'ok', text: `Left ${left} ft` };
}

/** Stand up, Dash: one width, so the buttons' right edges and the switches below share a column. */
const SLOT_BUTTON = 'w-[4.75rem]';
/** The notes under the rows: 24 px of ink, the block's 12 and 12 more. */
const AFTER_ROWS = 'mt-3 flex flex-col gap-3';
const LEFT_TONE = { ok: 'text-success-ink', warn: 'text-warning-ink' } as const;

export default function MovementSlot(props: TokenCardSlotProps) {
  const moved = useTurnMovement(props.token.id);
  return moved ? <MovementBlock {...props} {...moved} /> : null;
}

/** The kinds the card has a switch for: two for every creature, two only with that speed. */
type CardMode = 'climb' | 'swim' | SpeedMode;
type SpeedMode = 'fly' | 'burrow';
const SPEED_MODES: readonly SpeedMode[] = ['fly', 'burrow'];
const MOVE_LABEL: Record<CardMode, string> = { climb: 'Climb', swim: 'Swim', fly: 'Fly', burrow: 'Burrow' };
const MOVE_SPEED: Record<CardMode, string> = { climb: 'climbing', swim: 'swimming', fly: 'flying', burrow: 'burrowing' };

function MovementBlock({ token, interactive, gmView, mayMove, formSpeeds, movedFt, budgetFt, walkFt, dashed, dashes, moving, surprised, actionUsed, bonusUsed }: TokenCardSlotProps & TurnMovement) {
  const counted = movementRule(useOptionalCampaign()?.campaign?.automation) === 'auto';
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // The speed the budget is made of: Dash gives it again. Standing up costs half the walking speed.
  const speed = budgetFt === null ? null : budgetFt / movementBudgetFt(1, { dashed, dashes });
  const standSpeed = standUpSpeedFt(walkFt, speed);
  const left = budgetFt === null ? null : leftChip(budgetFt, movedFt);
  const canDash = interactive && (gmView || mayMove === true);
  const prone = (token.conditions ?? []).some((c) => c.trim().toLowerCase() === 'prone');
  // Said on the row before asking: the server checks the same (utils/movementCost.ts standUpRefusal).
  const cannotStand = counted && speed !== null && standSpeed !== null ? standUpRefusal(standSpeed, { dashed, dashes, movementFt: movedFt }, speed) : null;
  const send = async (ask: () => ReturnType<typeof socket.setEconomy>) => {
    setBusy(true);
    setRefused(null);
    try {
      const ack = await ask();
      if (!ack.ok) setRefused(ack.error);
    } catch (err) {
      setRefused(err instanceof Error ? err.message : 'No answer from the server.');
    } finally {
      setBusy(false);
    }
  };
  // Dash spends the action, so it is a button, not a switch. Undo (a mis-tap) drops the doubled budget, and gives the action back when the bonus action is not used
  // (Dash can then only have come from the action); with both used the source is unknown and the turn's chips give an action back.
  const undoDash = () => send(() => socket.setEconomy({ tokenId: token.id, patch: { dashed: false, ...(!bonusUsed && { action: false }) } }));
  const takeDash = () => send(() => socket.takeStandardAction({ tokenId: token.id, action: 'dash' }));
  const dash = {
    dashed: !!dashed, actionUsed, disabled: !canDash || busy, distance: speed === null ? 'Double speed' : `${dashed ? budgetFt : speed * 2} ft`,
    onUse: () => void takeDash(), onUndo: () => void undoDash(),
  };
  const setMoving = (mode: CardMode, on: boolean) => send(() => socket.setEconomy({ tokenId: token.id, patch: { moving: on ? mode : null } }));
  const speedRow = (mode: SpeedMode) => (
    <Row
      key={mode}
      lead={<ActionDisc name={mode} />}
      title={MOVE_LABEL[mode]}
      line={<Parts parts={[`Uses the ${MOVE_SPEED[mode]} speed`]} />}
      trailing={<OnOff label={MOVE_LABEL[mode]} checked={moving === mode} disabled={busy} onChange={(on) => void setMoving(mode, on)} />}
    />
  );
  const standRow = prone && (
    <Row
      lead={<ActionDisc name="standUp" />}
      title="Stand up"
      line={<Parts parts={cannotStand ? [cannotStand] : ['Prone', ...(!counted ? [] : [standSpeed === null ? 'Half speed' : `${standUpCostFt(standSpeed)} ft`])]} />}
      trailing={<Button variant="soft" className={SLOT_BUTTON} disabled={!canDash || busy || !!cannotStand} onClick={() => void send(() => socket.takeStandardAction({ tokenId: token.id, action: 'standUp' }))}>Stand</Button>}
    />
  );
  const surprisedRow = (gmView || surprised) && (
    <Row
      lead={<ActionDisc name="surprised" />}
      title="Surprised"
      line={<Parts parts={['Loses the first turn', 'No reaction']} />}
      trailing={<OnOff label="Surprised" checked={surprised} disabled={!gmView || !interactive || busy} onChange={(on) => void send(() => socket.setEconomy({ tokenId: token.id, patch: { surprised: on } }))} />}
    />
  );
  const problem = refused && <Hint className="text-danger-ink">{refused}</Hint>;
  if (!counted) {
    if (!standRow && !surprisedRow) return null;
    return (
      <Block aria-label="Turn">
        <BlockHeader tone="sub" as="div">Turn</BlockHeader>
        <BlockRows>{standRow}{surprisedRow}</BlockRows>
        {problem && <div className={AFTER_ROWS}>{problem}</div>}
      </Block>
    );
  }
  return (
    <Block aria-label="Movement this turn">
      <BlockHeader
        tone="sub"
        as="div"
        count={budgetFt === null ? `Moved ${movedFt} ft` : `${movedFt} of ${budgetFt} ft`}
        end={left && <span className={LEFT_TONE[left.tone]}>{left.text}</span>}
      >
        Movement
      </BlockHeader>
      {budgetFt !== null && budgetFt > 0 && (
        <div
          role="meter"
          aria-label="Movement used"
          aria-valuemin={0}
          aria-valuemax={budgetFt}
          aria-valuenow={Math.min(movedFt, budgetFt)}
          className="h-2.5 overflow-hidden rounded-md bg-ink/8"
        >
          <i className="block h-full rounded-[5px] bg-ink/35" style={{ width: `${Math.min(100, (movedFt / budgetFt) * 100)}%` }} />
        </div>
      )}
      <Hint>Moved is counted from the token&apos;s path and starts again each turn.</Hint>
      {/* A list of its own, no gap: the rows' own 12 / line / 12; 24 px of ink from the note above (index.css .hint + .row-list). */}
      <BlockRows>
      {token.characterId && canDash
        ? <BonusDashRow {...dash} characterId={token.characterId} tokenId={token.id} say={setRefused} without={{ dashed: false, ...(!bonusUsed && { action: false }) }} />
        : <DashRow {...dash} />}
      {standRow}
      {(['climb', 'swim'] as const).map((mode) => (
        <Row
          key={mode}
          lead={<ActionDisc name={mode} />}
          title={MOVE_LABEL[mode]}
          line={<Parts parts={formSpeeds?.[mode] ? [`${formSpeeds[mode]} ft`, 'No extra cost'] : [`Double cost without a ${MOVE_SPEED[mode]} speed`]} />}
          trailing={<OnOff label={MOVE_LABEL[mode]} checked={moving === mode} disabled={!canDash || busy} onChange={(on) => void setMoving(mode, on)} />}
        />
      ))}
      {canDash && (token.characterId && !formSpeeds
        ? <SheetSpeedRows characterId={token.characterId} token={token} moving={moving} row={speedRow} />
        : <SpeedRows has={(mode) => !!(formSpeeds?.[mode] ?? npcSpeedOf(token.statBlock?.speed, mode))} token={token} moving={moving} row={speedRow} />)}
      {surprisedRow}
      </BlockRows>
      <div className={AFTER_ROWS}>
        {problem}
        <AutomationHint ruleKey="movement">Counted by the app.</AutomationHint>
      </div>
    </Block>
  );
}

interface SpeedRowsProps {
  token: TokenCardSlotProps['token'];
  moving: TurnMovement['moving'];
  row: (mode: SpeedMode) => ReactNode;
}

/**
 * Fly and Burrow, each where the creature has the speed of its own (`has`), an effect on it gives one (the Fly spell), or it
 * is chosen already. A player is sent no stat block, so of a creature without a sheet only an effect tells them.
 */
function SpeedRows({ has, token, moving, row }: SpeedRowsProps & { has: (mode: SpeedMode) => boolean }) {
  const effects = useEffectsOfToken(token);
  const given = collectModifiers({ applied: effects.filter((e) => !e.pending).map((e) => e.effect) });
  return <>{SPEED_MODES.filter((mode) => moving === mode || has(mode) || given.some(({ modifier: m }) => m.kind === 'set' && m.target === `speed.${mode}`)).map(row)}</>;
}

/** The same for a character, whose sheet's features and items say it, unless it is in a form: that one's speeds count then, which the card is not told. */
function SheetSpeedRows({ characterId, ...rows }: SpeedRowsProps & { characterId: string }) {
  const sheet = useSheetOf(characterId);
  const speeds = sheet && !sheet.hp?.form ? fifthEditionOtherSpeeds(sheet).map((s) => s.kind as string) : [];
  return <SpeedRows {...rows} has={(mode) => speeds.includes(mode)} />;
}

interface DashRowProps {
  dashed: boolean;
  actionUsed: boolean;
  disabled: boolean;
  /** The budget the turn has with Dash. */
  distance: string;
  onUse: () => void;
  onUndo: () => void;
  /** Dash as a bonus action, for a sheet that has it (`off`: why not). */
  bonus?: { move: BonusMove; off?: string; onTake: () => void };
}

function DashRow({ dashed, actionUsed, disabled, distance, onUse, onUndo, bonus }: DashRowProps) {
  // Two ways and one of them open: the menu, with Undo as its last row. Else one button.
  const ways = bonus && (!dashed || !actionUsed || !bonus.off) ? bonus : undefined;
  const refusal = !dashed && actionUsed && !(bonus && !bonus.off) ? 'The action is used this turn.' : null;
  return (
    <Row
      lead={<ActionDisc name="dash" />}
      title="Dash"
      line={<Parts parts={[...(refusal ? [refusal] : [actionUsed ? 'Action used' : 'Action', distance])]} />}
      trailing={ways && !disabled
        ? <MoveButton name="Dash" move={ways.move} actionOff={actionUsed} bonusOff={ways.off} back={dashed ? { word: 'Undo', run: onUndo } : undefined}
            onTake={(asBonus) => (asBonus ? ways.onTake() : onUse())} className={SLOT_BUTTON} />
        : <Button variant="soft" className={SLOT_BUTTON} aria-label={dashed ? 'Undo Dash' : 'Use Dash'} disabled={disabled || (!dashed && actionUsed)} onClick={dashed ? onUndo : onUse}>{dashed ? 'Undo' : 'Use'}</Button>}
    />
  );
}

/** The Dash row of a character's token, for who may move it: its sheet says whether the bonus action takes Dash too. */
function BonusDashRow({ characterId, tokenId, say, without, ...row }: DashRowProps & { characterId: string; tokenId: string; say: (problem: string | null) => void; without: { dashed: false; action?: false } }) {
  const economy = useGameStore((s) => s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy) ?? { action: false, bonus: false, reaction: false, movementFt: 0 };
  const turn = useBonusMoves({ characterId, tokenId, economy, socket, say });
  const press = (job: () => Promise<void>) => () => { say(null); void job(); };
  const move = turn.moves.dash;
  return (
    <DashRow
      {...row}
      onUse={press(() => turn.take('dash', false))}
      onUndo={press(() => turn.undo('dash', without))}
      bonus={move && { move, off: turn.why('dash'), onTake: press(() => turn.take('dash', true)) }}
    />
  );
}
