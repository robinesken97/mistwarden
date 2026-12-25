// Added for Mistwarden on 2026-12-23.
/**
 * The sheet tab's Actions group (sketch bogen-final): Dash, Disengage, Dodge and More as buttons; More opens the other actions as rows.
 * What a press does is the old turn card's (StandardActions.tsx TurnCard); what is left of the turn stands in the sheet's turn line.
 * Out of a fight, or view only, the actions are read as the old sheet's one line.
 */

import { useState, type FC, type ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { RowGroup } from '@/components/ui/Row';
import Button from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import ActionIcon from '@/components/ui/ActionIcon';
import StateIcon from '@/components/ui/StateIcon';
import { effectState } from '@/utils/tokenStates';
import { escapeWords, useEscape } from '@/components/character/useEscape';
import MoveButton from '@/components/character/MoveButton';
import { useBonusMoves } from '@/components/character/useBonusMoves';
import type { ActionIconName } from '@/components/campaign/map/actionIconData';
import { StandardActionParts } from '@/components/character-sheets/fifth-edition/components/StandardActions';
import { useAttackTarget } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import type { socketClient } from '@/services/socket';
import type { CombatantEntry } from '@/types';
import type { TurnEconomy } from '@/types/economy';
import { activeUntil, TURN_ROWS, type TurnRowKey } from '@/utils/turnActions';
import { cn } from '@/utils/cn';
import SheetRow, { SheetRowButton } from '../SheetRow';
import type { TabProps } from '../types';

/** The buttons of the sketch; every other action is behind More. */
const FRONT = ['dash', 'disengage', 'dodge'] as const;
const isFront = (key: TurnRowKey) => (FRONT as readonly string[]).includes(key);
/** The sketch's `.btn`: 44 px, radius 10, 600, a 20 px symbol 8 px before the word. */
const BUTTON = 'h-11 w-full rounded-[0.625rem] px-3 text-sm font-semibold';

/** At 0 hit points the symbol steps back and the word is muted; the button's fill stays (sketch bogen-zustaende). */
const face = (icon: ReactNode, name: string, dim: boolean) => (
  <span className="flex items-center gap-2">
    <span className={cn('flex text-ink-secondary', dim && 'opacity-[.42]')}>{icon}</span>
    <span className={cn('[text-box:trim-both_cap_alphabetic]', dim && 'text-ink-muted')}>{name}</span>
  </span>
);

const Actions: FC<TabProps> = ({ props, core }) => {
  const characterId = props.character.id;
  const combatant = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.characterId === characterId) : undefined));
  const socket = useOptionalWebSocket()?.socket;
  return (
    <RowGroup title="Actions" data-sheet-actions="">
      {combatant && socket && props.onRoll
        ? <Turn characterId={characterId} combatant={combatant} socket={socket} dim={!!core.down} />
        : <StandardActionParts dim={!!core.down} />}
    </RowGroup>
  );
};

/** `dim`: at 0 hit points the buttons and rows step back with the attacks; they stay pressable. */
function Turn({ characterId, combatant, socket, dim = false }: { characterId: string; combatant: CombatantEntry; socket: typeof socketClient; dim?: boolean }) {
  const campaign = useOptionalCampaign();
  const mode = campaign?.campaign?.automation?.standardActions ?? 'suggest';
  const isGm = campaign?.userRole === 'GM';
  // A creature has no character (''): its effects and its Dodging stand on its token.
  const effects = useEffectsOfToken({ id: combatant.tokenId, characterId });
  const dodging = effects.find((e) => e.effect.name === 'Dodging' && !e.pending);
  const target = useAttackTarget(characterId);
  const { showToast } = useToast();
  const escape = useEscape(combatant.tokenId, ({ text, refused, free }) => showToast(text, refused ? 'error' : free ? 'success' : 'info'));
  const [asking, setAsking] = useState<'ready' | 'shove' | null>(null);
  const [trigger, setTrigger] = useState('');
  const [more, setMore] = useState<boolean | null>(null);

  const tokenId = combatant.tokenId;
  const economy: TurnEconomy = combatant.economy ?? { action: false, bonus: false, reaction: false, movementFt: 0 };
  const turn = useBonusMoves({ characterId, tokenId, economy, socket, say: (problem) => showToast(problem, 'error') });
  const said = (answer: { ok: boolean; error?: string }) => { if (!answer.ok) showToast(answer.error ?? 'The server refused it', 'error'); };
  // In By hand the server never marks the slot, so a used action does not lock the buttons there.
  const actionGone = economy.action && mode !== 'manual';

  const use = (key: TurnRowKey, extra: { trigger?: string; shove?: 'prone' | 'push' } = {}) => {
    if (key === 'grapple' || key === 'shove') {
      if (!target?.tokenId || target.tokenId === tokenId) { showToast('Select the creature on the map first.', 'info'); return; }
      if (key === 'shove' && !extra.shove) { setAsking(asking === 'shove' ? null : 'shove'); return; }
      setAsking(null);
      void socket.startContest({ tokenId, targetTokenId: target.tokenId, mapId: combatant.mapId, kind: key, ...(extra.shove && { shove: extra.shove }) }).then(said);
      return;
    }
    if (key === 'ready' && !extra.trigger) { setAsking(asking === 'ready' ? null : 'ready'); return; }
    setAsking(null);
    // Dash and Disengage go through the one guard their Bonus button has.
    if (key === 'dash' || key === 'disengage') { void turn.take(key, false); return; }
    void socket.takeStandardAction({ tokenId, action: key, ...(extra.trigger && { trigger: extra.trigger }) }).then(said);
  };
  // Active taken back: the flag cleared, Dodging ended.
  const undo = (key: TurnRowKey) => {
    if (key === 'dash') void turn.undo('dash', { dashed: false });
    else if (key === 'disengage') void turn.undo('disengage', { disengaged: false });
    else if (key === 'ready') void socket.setEconomy({ tokenId, patch: { readied: null } }).then(said);
    else if (key === 'dodge' && dodging?.canEnd) socket.emitEffectEnd(dodging.id);
  };

  /** One action's button: `label` its face in the grid, none in a row (where it says Use, Active or Fire). */
  const button = (key: TurnRowKey, name: string, label?: ReactNode): ReactNode => {
    const until = activeUntil(key, economy, !!dodging);
    const gone = actionGone || (key === 'ready' && economy.reaction) || (key === 'disengage' && !!until);
    const way = key === 'dash' || key === 'disengage' || key === 'hide' ? key : null;
    const move = way ? turn.moves[way] : undefined;
    const bonusOff = way && move ? turn.why(way) : undefined;
    const back = until && (key === 'dash' || key === 'disengage') ? () => undo(key) : undefined;
    const byBonus = !!back && !!move && turn.byBonus(key as 'dash' | 'disengage');
    const look = label ? BUTTON : 'w-18 px-0 text-sm';
    const active = cn(look, 'bg-fill-on! text-brand-ink!');
    // The DM says the trigger happened: the player gets the reaction card (ready.fire).
    if (key === 'ready' && until && isGm) return <Button variant="soft-accent" aria-label={`Fire ${combatant.name}'s readied action`} onClick={() => void socket.fireReady(tokenId).then(said)} className={look}>Fire</Button>;
    // Two ways and one of them open: the menu. Else what is taken reads Active and a press takes it back.
    if (way && move && (!until || !gone || !bonusOff)) {
      return <MoveButton name={name} move={move} actionOff={gone} bonusOff={bonusOff} back={back && { word: 'Take back', run: back }} onTake={(bonus) => void turn.take(way, bonus)} className={until && label ? active : look} display={label} />;
    }
    if (until) {
      return (
        <Button variant="soft" aria-pressed="true" title={until} aria-label={`${name}${byBonus ? ' as a bonus action' : ''} is active. Take it back`} onClick={() => undo(key)}
          disabled={key === 'dodge' && !dodging?.canEnd} className={active}>{label ?? 'Active'}</Button>
      );
    }
    return (
      <Button variant="soft" aria-label={`Use ${name}`} aria-expanded={key === 'ready' || key === 'shove' ? asking === key : undefined}
        disabled={gone} onClick={() => use(key)} className={look}>{label ?? 'Use'}</Button>
    );
  };

  const rest = TURN_ROWS.filter((row) => !isFront(row.key));
  // An action in force behind More is shown without a press.
  const open = more ?? rest.some((row) => activeUntil(row.key, economy, false));
  return (
    <div data-turn-actions="">
      <div className="grid grid-cols-2 gap-2">
        {effects.filter(escape.can).map((view) => (
          <div key={view.id} className="col-span-2" data-turn-action="escape">
            <Button variant="soft" disabled={actionGone || escape.pending} onClick={() => escape.escape(view)} className={BUTTON}>{face(<StateIcon name={effectState(view).icon} size={20} />, escapeWords(view), dim)}</Button>
          </div>
        ))}
        {FRONT.map((key) => {
          const name = TURN_ROWS.find((row) => row.key === key)!.name;
          return <div key={key} data-turn-action={key}>{button(key, name, face(<ActionIcon name={key as ActionIconName} size={20} />, name, dim))}</div>;
        })}
        {/* Open, it wears the opened row's lighter surface and lilac edge. */}
        <Button variant="soft" aria-expanded={open} onClick={() => setMore(!open)} className={cn(BUTTON, open && 'bg-hover! shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-brand-ink)_50%,transparent)]')}>
          {face(<Ellipsis aria-hidden="true" className="size-5" />, 'More', dim)}
        </Button>
      </div>
      {open && rest.map(({ key, name, meta }) => {
        const until = activeUntil(key, economy, false);
        return (
          // Each row under a hairline, the first too: the buttons are no group head. The last gives its air to the next head.
          <div key={key} data-turn-action={key} className="border-t border-hairline last:[&_.row]:pb-0! [div:not([data-turn-action])+&]:mt-3">
            <SheetRow symbol={<ActionIcon name={key as ActionIconName} size={20} />} title={name} dim={dim}
              parts={[until ? <span className="text-brand-ink">{until}</span> : meta]} trailing={button(key, name)} />
            {asking === 'ready' && key === 'ready' && (
              <form className="flex gap-3 pb-3 pl-13" onSubmit={(e) => { e.preventDefault(); if (trigger.trim()) use('ready', { trigger: trigger.trim() }); }}>
                <Input aria-label="Trigger" placeholder="When the door opens" maxLength={200} value={trigger} onChange={(e) => setTrigger(e.target.value)} className="min-h-11 min-w-0 flex-1" autoFocus />
                <SheetRowButton type="submit" disabled={!trigger.trim()} aria-label="Ready the action with this trigger">Ready</SheetRowButton>
              </form>
            )}
            {asking === 'shove' && key === 'shove' && (
              <div className="grid grid-cols-2 gap-2 pb-3 pl-13">
                <Button variant="soft" onClick={() => use('shove', { shove: 'prone' })} aria-label={`Shove ${target?.name ?? 'the target'} prone`}>Prone</Button>
                <Button variant="soft" onClick={() => use('shove', { shove: 'push' })} aria-label={`Shove ${target?.name ?? 'the target'} 5 feet away`}>Push 5 ft</Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The same buttons under a creature's block. */
export { Turn as TurnActions };
export default Actions;
