// Added for Mistwarden on 2026-12-14 (p07 act).
/**
 * The turn card of the act mock (cards 1 to 5), in the sheet's Actions
 * section while the character is in a fight: what it still has this turn as
 * chips (green ready, yellow used, grey the feet of movement left; a tapped
 * chip changes it by hand, `economy.set`), then the ten standard actions as
 * library rows with Use in a fixed slot (`economy.use`; Grapple and Shove
 * start a contest against the creature selected on the map). An action in
 * force reads Active, and line 2 says until when in the accent; tapping
 * Active takes it back; a readied action reads Fire for the DM (ready.fire). Ready asks for its trigger, Shove for prone or push,
 * in the row's details. Out of a fight the economy does not exist: the
 * section keeps its one line of the standard actions.
 */

import { useState, type ReactNode } from 'react';
import { ArrowRight, ChevronsRight, EyeOff, Hourglass, Key, Link, Search, Shield, Users, Wind, type LucideIcon } from 'lucide-react';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { TurnEconomy } from '@/types/economy';
import type { CombatantEntry } from '@/types';
import type { socketClient } from '@/services/socket';
import { useGameStore, useEffectsOfCharacter } from '@/stores/gameStore';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { BlockHeader } from '@/components/ui/Block';
import AutomationHint from '@/components/ui/AutomationHint';
import Button from '@/components/ui/Button';
import StatusPill from '@/components/ui/StatusPill';
import { Input } from '@/components/ui/Input';
import { spellSymbol } from '@/utils/libraryRowContent';
import { movementLeftFt } from '@/utils/movementCost';
import { activeUntil, TURN_ROWS, type TurnRowKey } from '@/utils/turnActions';
import { cn } from '@/utils/cn';

const ICONS: Record<TurnRowKey, LucideIcon> = {
  dash: ChevronsRight, disengage: Wind, dodge: Shield, help: Users, hide: EyeOff,
  ready: Hourglass, search: Search, useObject: Key, grapple: Link, shove: ArrowRight,
};

/** The grey ring of a rule's row (mock `.ring.r-gry`). */
const GREY_RING = spellSymbol(null).ring;
/** The Use slot: as wide as "Active" in the soft button. */
const USE_SLOT = 80;
/** An opened row's details start in the text column: 40 px symbol + 12 px gap. */
const DETAILS = 'flex gap-3 pb-2.5 pl-[3.25rem]';

type Slot = 'action' | 'bonus' | 'reaction';
const SLOT_WORDS: Record<Slot, string> = { action: 'Action', bonus: 'Bonus action', reaction: 'Reaction' };

/** One slot of the economy as a chip: green ready, yellow used. A button, so the player can set it by hand. */
function SlotChip({ slot, spent, onToggle }: { slot: Slot; spent: boolean; onToggle?: () => void }) {
  const words = `${SLOT_WORDS[slot]} ${spent ? 'used' : 'ready'}`;
  const chip = <StatusPill size="md" tone={spent ? 'warn' : 'ok'} className="w-full justify-center">{words}</StatusPill>;
  if (!onToggle) return chip;
  return (
    // 44 px to the finger around the 24 px chip; the grid's 8 px gap is part of it.
    <button type="button" onClick={onToggle} aria-label={`${words}. Mark it ${spent ? 'ready' : 'used'}`}
      className="-my-2.5 rounded-full py-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
      {chip}
    </button>
  );
}

export interface StandardActionsProps {
  data: FifthEditionCharacterData;
  characterId: string | null | undefined;
  /** The creature selected on the map (useAttackTarget): Grapple and Shove go against it. */
  target?: { tokenId?: string; name: string };
  /** What the section shows out of a fight. */
  fallback: ReactNode;
}

export default function StandardActions({ fallback, ...props }: StandardActionsProps) {
  const { characterId } = props;
  const combatant = useGameStore((s) => (s.combat.active && characterId ? s.combat.combatants.find((c) => c.characterId === characterId) : undefined));
  const socket = useOptionalWebSocket()?.socket;
  return combatant && socket ? <TurnCard {...props} combatant={combatant} socket={socket} /> : <>{fallback}</>;
}

function TurnCard({ data, characterId, target, combatant, socket }: Omit<StandardActionsProps, 'fallback'> & { combatant: CombatantEntry; socket: typeof socketClient }) {
  const campaign = useOptionalCampaign();
  const mode = campaign?.campaign?.automation?.standardActions ?? 'suggest';
  const isGm = campaign?.userRole === 'GM';
  const dodging = useEffectsOfCharacter(characterId).find((e) => e.effect.name === 'Dodging' && !e.pending);
  const { showToast } = useToast();
  const [open, setOpen] = useState<'ready' | 'shove' | null>(null);
  const [trigger, setTrigger] = useState('');

  const tokenId = combatant.tokenId;
  const economy: TurnEconomy = combatant.economy ?? { action: false, bonus: false, reaction: false, movementFt: 0 };
  const said = (answer: { ok: boolean; error?: string }) => { if (!answer.ok) showToast(answer.error ?? 'The server refused it', 'error'); };
  const set = (patch: Parameters<typeof socket.setEconomy>[0]['patch']) => void socket.setEconomy({ tokenId, patch }).then(said);
  // In By hand the server never marks the slot, so a used action does not lock the buttons there.
  const actionGone = economy.action && mode !== 'manual';

  const use = (key: TurnRowKey, extra: { trigger?: string; shove?: 'prone' | 'push' } = {}) => {
    if (key === 'grapple' || key === 'shove') {
      if (!target?.tokenId) { showToast('Select the creature on the map first', 'info'); return; }
      if (key === 'shove' && !extra.shove) { setOpen(open === 'shove' ? null : 'shove'); return; }
      setOpen(null);
      void socket.startContest({ tokenId, targetTokenId: target.tokenId, mapId: combatant.mapId, kind: key, ...(extra.shove && { shove: extra.shove }) }).then(said);
      return;
    }
    if (key === 'ready' && !extra.trigger) { setOpen(open === 'ready' ? null : 'ready'); return; }
    setOpen(null);
    void socket.takeStandardAction({ tokenId, action: key, ...(extra.trigger && { trigger: extra.trigger }) }).then(said);
  };
  // Active taken back: the flag cleared, Dodging ended.
  const undo = (key: TurnRowKey) => {
    if (key === 'dash') set({ dashed: false });
    else if (key === 'disengage') set({ disengaged: false });
    else if (key === 'ready') set({ readied: null });
    else if (key === 'dodge' && dodging?.canEnd) socket.emitEffectEnd(dodging.id);
  };

  const speed = typeof data.speed === 'number' ? data.speed : null;
  const name = combatant.name;
  return (
    <div data-turn-actions className="mt-3 border-t border-ink/12 pt-3">
      <BlockHeader tone="sub">Standard actions</BlockHeader>
      {/* 12 px ink to ink: a 14/20 line brings 4 px of air over its capitals. */}
      <p className="mt-2 text-sm leading-5 text-ink-muted">What {name} still has this turn. Green is ready, yellow is used.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <SlotChip slot="action" spent={economy.action} onToggle={() => set({ action: !economy.action })} />
        <SlotChip slot="bonus" spent={economy.bonus} onToggle={() => set({ bonus: !economy.bonus })} />
        <SlotChip slot="reaction" spent={economy.reaction} onToggle={() => set({ reaction: !economy.reaction })} />
        <StatusPill size="md" tone="muted" className="w-full justify-center">
          {speed === null ? `Moved ${economy.movementFt} ft` : `Move ${Math.max(0, movementLeftFt(speed, economy))} ft`}
        </StatusPill>
      </div>
      <ul aria-label="Standard actions" className="mt-2.5 border-t border-ink/12">
        {TURN_ROWS.map(({ key, name: row, meta }) => {
          const Icon = ICONS[key];
          const until = activeUntil(key, economy, !!dodging);
          const gone = actionGone || (key === 'ready' && economy.reaction);
          return (
            <StaticLibraryRow
              key={key}
              data-turn-action={key}
              symbol={<SymbolDisc ring={GREY_RING} className="size-10"><Icon className="size-5" strokeWidth={1.75} /></SymbolDisc>}
              name={row}
              parts={[until ? <span className="text-brand-ink">{until}</span> : meta]}
              slots={[{
                width: USE_SLOT,
                node: key === 'ready' && until && isGm
                  // The DM says the trigger happened: the player gets the reaction card (ready.fire).
                  ? <Button variant="soft-accent" aria-label={`Fire ${name}'s readied action`} onClick={() => void socket.fireReady(tokenId).then(said)} className="w-full">Fire</Button>
                  : until
                  ? (
                    <Button variant="soft" aria-pressed="true" aria-label={`${row} is active. Take it back`} onClick={() => undo(key)}
                      disabled={key === 'dodge' && !dodging?.canEnd} className="w-full bg-fill-on! text-brand-ink!">Active</Button>
                  )
                  : (
                    <Button variant="soft" aria-label={`Use ${row}`} aria-expanded={key === 'ready' || key === 'shove' ? open === key : undefined}
                      disabled={gone} onClick={() => use(key)} className="w-full">Use</Button>
                  ),
              }]}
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
      <div className="mt-0.5">
        <AutomationHint ruleKey="standardActions">
          {mode === 'manual' ? 'Use does not mark the action. Tap a chip to mark it by hand.' : 'Use marks the action as used above. Tap a yellow chip to undo it by hand.'}
        </AutomationHint>
      </div>
    </div>
  );
}
