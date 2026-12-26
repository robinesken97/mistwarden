// Added for Mistwarden on 2026-12-14 (p07 act).
/**
 * The turn card of the act mock (cards 1 to 5), in the sheet's Actions
 * section while the character is in a fight: what it still has this turn as
 * four fields in a row (ui/TurnFields: Ready or Used, the feet moved of the
 * budget, the movement gone while the campaign's movement rule is off; a tapped
 * field changes it by hand, `economy.set`, the bonus action's taking back the Dash or Disengage that marked it), then the ten standard actions as
 * library rows with Use in a fixed slot (`economy.use`; Grapple and Shove
 * start a contest against the creature selected on the map). An action in
 * force reads Active, and line 2 says until when in the accent; tapping
 * Active takes it back; a readied action reads Fire for the DM (ready.fire). Ready asks for its trigger, Shove for prone or push,
 * in the row's details. Where the sheet has Cunning Action or Step of the Wind
 * (useBonusMoves), Use on Dash, Disengage and Hide opens the two ways (MoveButton);
 * Active stands there once neither is left to take. Out of a fight the economy does not exist: the
 * section keeps its one line of the standard actions.
 */

import { useState, type ReactNode } from 'react';
import type { TurnEconomy } from '@/types/economy';
import type { CombatantEntry } from '@/types';
import type { socketClient } from '@/services/socket';
import { useGameStore, useEffectsOfCharacter } from '@/stores/gameStore';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useBonusMoves } from '@/components/character/useBonusMoves';
import MoveButton from '@/components/character/MoveButton';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { ActionDisc } from '@/components/campaign/tokenCard/stateTone';
import { RowGroup } from '@/components/ui/Row';
import { AutomationLink } from '@/components/ui/AutomationHint';
import Button from '@/components/ui/Button';
import TurnFields from '@/components/ui/TurnFields';
import { Input } from '@/components/ui/Input';
import ActionIcon from '@/components/ui/ActionIcon';
import Tooltip from '@/components/ui/Tooltip';
import { PART_ICON } from './FactList';
import { movementRule } from '@/utils/movementCost';
import { activeUntil, TURN_ROWS, type TurnRowKey } from '@/utils/turnActions';
import type { ActionIconName } from '@/components/campaign/map/actionIconData';
import { cn } from '@/utils/cn';

/** The Use slot: as wide as "Active" in the soft button. */
const USE_SLOT = 80;
/** An opened row's details start in the text column: 40 px symbol + 12 px gap. */
const DETAILS = 'flex gap-3 pb-2.5 pl-[3.25rem]';

export interface StandardActionsProps {
  characterId: string | null | undefined;
  /** The creature selected on the map (useAttackTarget): Grapple and Shove go against it. */
  target?: { tokenId?: string; name: string };
  /** What the section shows out of a fight. */
  fallback: ReactNode;
}

/** Out of a fight: each action as an inline part, its symbol (the one its row in a fight has) and name, a short hairline between two, whole parts wrapping; the row's gist is the tooltip. */
export function StandardActionParts({ dim }: { dim?: boolean }) {
  return (
    <p className="parts-line text-sm">
      <span className="library-row-parts">
        {TURN_ROWS.map(({ key, name, meta }) => (
          <Tooltip key={key} content={meta} tap className={cn('whitespace-nowrap', dim ? 'text-ink-muted' : 'text-ink')}>
            <ActionIcon name={key as ActionIconName} size={14} className={cn(PART_ICON, 'text-ink-secondary', dim && 'opacity-[.42]')} />{name}
          </Tooltip>
        ))}
      </span>
    </p>
  );
}

/** "(action, bonus, reaction)" in a sentence: the turn fields' symbols (ui/TurnFields) before the words. */
export { TurnSlotWords } from '@/components/ui/TurnFields';

export default function StandardActions({ fallback, ...props }: StandardActionsProps) {
  const { characterId } = props;
  const combatant = useGameStore((s) => (s.combat.active && characterId ? s.combat.combatants.find((c) => c.characterId === characterId) : undefined));
  const socket = useOptionalWebSocket()?.socket;
  return combatant && socket ? <TurnCard {...props} combatant={combatant} socket={socket} /> : <>{fallback}</>;
}

function TurnCard({ characterId, target, combatant, socket }: Omit<StandardActionsProps, 'fallback'> & { combatant: CombatantEntry; socket: typeof socketClient }) {
  const campaign = useOptionalCampaign();
  const mode = campaign?.campaign?.automation?.standardActions ?? 'suggest';
  const isGm = campaign?.userRole === 'GM';
  const dodging = useEffectsOfCharacter(characterId).find((e) => e.effect.name === 'Dodging' && !e.pending);
  const { showToast } = useToast();
  const [open, setOpen] = useState<'ready' | 'shove' | null>(null);
  const [trigger, setTrigger] = useState('');

  const tokenId = combatant.tokenId;
  const economy: TurnEconomy = combatant.economy ?? { action: false, bonus: false, reaction: false, movementFt: 0 };
  const turn = useBonusMoves({ characterId: characterId!, tokenId, economy, socket, say: (problem) => showToast(problem, 'error') });
  const said = (answer: { ok: boolean; error?: string }) => { if (!answer.ok) showToast(answer.error ?? 'The server refused it', 'error'); };
  const set = (patch: Parameters<typeof socket.setEconomy>[0]['patch']) => void socket.setEconomy({ tokenId, patch }).then(said);
  // In By hand the server never marks the slot, so a used action does not lock the buttons there.
  const actionGone = economy.action && mode !== 'manual';

  const use = (key: TurnRowKey, extra: { trigger?: string; shove?: 'prone' | 'push' } = {}) => {
    if (key === 'grapple' || key === 'shove') {
      if (!target?.tokenId) { showToast('Select the creature on the map first.', 'info'); return; }
      if (key === 'shove' && !extra.shove) { setOpen(open === 'shove' ? null : 'shove'); return; }
      setOpen(null);
      void socket.startContest({ tokenId, targetTokenId: target.tokenId, mapId: combatant.mapId, kind: key, ...(extra.shove && { shove: extra.shove }) }).then(said);
      return;
    }
    if (key === 'ready' && !extra.trigger) { setOpen(open === 'ready' ? null : 'ready'); return; }
    setOpen(null);
    // Dash and Disengage go through the one guard their Bonus button has.
    if (key === 'dash' || key === 'disengage') { void turn.take(key, false); return; }
    void socket.takeStandardAction({ tokenId, action: key, ...(extra.trigger && { trigger: extra.trigger }) }).then(said);
  };
  // Active taken back: the flag cleared, Dodging ended.
  const undo = (key: TurnRowKey) => {
    if (key === 'dash') void turn.undo('dash', { dashed: false });
    else if (key === 'disengage') void turn.undo('disengage', { disengaged: false });
    else if (key === 'ready') set({ readied: null });
    // With the Dodge on record the server ends Dodging and gives back what it took.
    else if (key === 'dodge' && economy.taken?.some((t) => t.action === 'dodge')) void turn.undo('dodge', {});
    else if (key === 'dodge' && dodging?.canEnd) socket.emitEffectEnd(dodging.id);
  };

  const counted = movementRule(campaign?.campaign?.automation) === 'auto';
  const budget = economy.budgetFt ?? null;
  const name = combatant.name;
  return (
    <RowGroup data-turn-actions="" as="div" note={<>{mode === 'manual' ? `What ${name} still has this turn. Use does not mark it, tap a field to do that by hand.` : `What ${name} still has this turn. Use marks it, tap a field to free or mark it by hand.`} <AutomationLink ruleKey="standardActions" /></>}>
      <TurnFields action={economy.action} bonus={economy.bonus} reaction={economy.reaction} movementFt={economy.movementFt} budgetFt={budget} counted={counted}
        onToggle={(slot) => turn.tapField(slot, () => set({ [slot]: !economy[slot] }))} />
      <ul aria-label="Standard actions" className="mt-3 border-t border-hairline">
        {TURN_ROWS.map(({ key, name: row, meta }) => {
          const until = activeUntil(key, economy, !!dodging);
          const gone = actionGone || (key === 'ready' && economy.reaction) || (key === 'disengage' && !!until);
          const way = key === 'dash' || key === 'disengage' || key === 'hide' ? key : null;
          const move = way ? turn.moves[way] : undefined;
          const bonusOff = way && move ? turn.why(way) : undefined;
          const back = until && (key === 'dash' || key === 'disengage') ? () => undo(key) : undefined;
          const byBonus = !!back && !!move && turn.byBonus(key as 'dash' | 'disengage');
          const button = key === 'ready' && until && isGm && !economy.readied?.released
            // The DM says the trigger happened: the player gets the reaction card (ready.fire).
            ? <Button variant="soft-accent" aria-label={`Fire ${name}'s readied action`} onClick={() => void socket.fireReady(tokenId).then(said)} className="w-full">Fire</Button>
            // Two ways and one of them open: the menu. Else what is taken reads Active and a press takes it back.
            : way && move && (!until || !gone || !bonusOff)
            ? <MoveButton name={row} move={move} actionOff={gone} bonusOff={bonusOff} back={back && { word: 'Take back', run: back }} onTake={(bonus) => void turn.take(way, bonus)} className="w-full" />
            : until
            ? (
              <Button variant="soft" aria-pressed="true" aria-label={`${row}${byBonus ? ' as a bonus action' : ''} is active. Take it back`} onClick={() => undo(key)}
                disabled={key === 'dodge' && !dodging?.canEnd} className="w-full bg-fill-on! text-brand-ink!">Active</Button>
            )
            : (
              <Button variant="soft" aria-label={`Use ${row}`} aria-expanded={key === 'ready' || key === 'shove' ? open === key : undefined}
                disabled={gone} onClick={() => use(key)} className="w-full">Use</Button>
            );
          return (
            <StaticLibraryRow
              key={key}
              data-turn-action={key}
              symbol={<ActionDisc name={key} />}
              name={row}
              parts={[until ? <span className="text-brand-ink">{until}</span> : meta]}
              slots={[{ width: USE_SLOT, node: button }]}
            >
              {open === 'ready' && key === 'ready' && (
                <form className={DETAILS} onSubmit={(e) => { e.preventDefault(); if (trigger.trim()) use('ready', { trigger: trigger.trim() }); }}>
                  <Input aria-label="Trigger" placeholder="When the door opens" maxLength={200} value={trigger} onChange={(e) => setTrigger(e.target.value)} className="min-h-11 min-w-0 flex-1" autoFocus />
                  <Button type="submit" variant="soft-accent" disabled={!trigger.trim()} aria-label="Ready the action with this trigger">Ready</Button>
                </form>
              )}
              {open === 'shove' && key === 'shove' && (
                <div className={cn(DETAILS, 'grid grid-cols-2')}>
                  <Button variant="soft" onClick={() => use('shove', { shove: 'prone' })} aria-label={`Shove ${target?.name ?? 'the target'} prone`}>Prone</Button>
                  <Button variant="soft" onClick={() => use('shove', { shove: 'push' })} aria-label={`Shove ${target?.name ?? 'the target'} 5 feet away`}>Push 5 ft</Button>
                </div>
              )}
            </StaticLibraryRow>
          );
        })}
      </ul>
    </RowGroup>
  );
}
