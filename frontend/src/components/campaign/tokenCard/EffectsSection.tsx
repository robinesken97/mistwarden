// Added for Mistwarden on 2026-12-14.
// ============================================
// The token card's effects (approved token mock, cards 7 and 8): the table's
// effects on what the token stands for, under a header with the count. Each
// an effect row (ui/EffectRow): its symbol in a ring of its kind's colour,
// the name, line 2 with the time left (or that it waits for the DM), who
// put it there and with what, a Hidden chip on one the GM keeps from the
// players (a player is never sent it). In the card that stays open, two
// fixed slots: Accept (a proposal, for the GM) or Hide (the GM's DM-only
// switch), then End (Decline for a proposal), each where this viewer may.
// ============================================

import type { ReactNode } from 'react';
import { useGameStore } from '@/stores/gameStore';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import type { EffectView } from '@/types/effects';
import { CampaignRole, type Token } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { effectLeft } from '@/utils/effectView';
import { effectState } from '@/utils/tokenStates';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { Block, BlockHeader } from '@/components/ui/Block';
import EffectRow, { type EffectRowAction } from '@/components/ui/EffectRow';
import StatusPill from '@/components/ui/StatusPill';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import { zoneRowParts } from '@/components/campaign/map/areaWords';
import { STATE_KIND_TONE, StateDisc } from './stateTone';
import type { TokenCardSlotProps } from './slotProps';
import { usePending } from '@/hooks/usePending';

/** The most effects the card lists; the rest are counted in a line under them. */
export const EFFECTS_SHOWN = 6;
/** A slot's width: 64 px for Hide and End, 72 where a row of the list says Accept or Decline. */
const slotFor = (wide: boolean) => (wide ? 72 : 64);

/** Who put an effect there, by the token or character it came from, as this viewer may name it. */
function sourceName(view: EffectView, tokens: Record<string, Token>): string | undefined {
  const all = Object.values(tokens);
  const from = (view.sourceTokenId && tokens[view.sourceTokenId])
    || (view.sourceCharacterId && all.find((t) => t.characterId === view.sourceCharacterId));
  return from ? tokenDisplayName(from) : undefined;
}

/** The time left, short enough to share line 2 with who and with what: "10 rounds", "1 round"; a clockless effect as the sheet says it ("while concentrating"). */
function timeLeft(view: EffectView): string {
  return view.remainingRounds !== null ? `${view.remainingRounds} ${view.remainingRounds === 1 ? 'round' : 'rounds'}` : effectLeft(view);
}

/** Line 2 of an effect that hands its creature over (ctrl mock 10): who controls it now, in the accent, and the control's rounds left (else the effect's). */
function controlParts(view: EffectView, controller: string): ReactNode[] {
  const rounds = view.control?.remainingRounds;
  return [<span key="by" className="text-brand-ink">{controller}</span>, rounds != null ? `${rounds} ${rounds === 1 ? 'round' : 'rounds'}` : timeLeft(view)];
}

export interface EffectsSectionProps extends TokenCardSlotProps {
  effects: EffectView[];
  onEnd?: (id: string) => void | Promise<unknown>;
  onAccept?: (id: string) => void | Promise<unknown>;
  onHide?: (id: string, hidden: boolean) => void;
}

export default function EffectsSection({ effects, interactive, onEnd, onAccept, onHide }: EffectsSectionProps) {
  // End, Decline and Accept wait for their answer, so a double click sends once.
  const inFlight = usePending();
  const tokens = useGameStore((s) => s.tokens);
  const areas = useAreasOnScreen((s) => s.areas);
  const memberships = useOptionalCampaign()?.campaign?.memberships;
  const controllerName = (id: string | null) => (id === null ? CAMPAIGN_ROLE_SHORT[CampaignRole.GM] : memberships?.find((m) => m.userId === id)?.user?.displayName ?? 'A player');
  if (effects.length === 0) return null;
  const shown = effects.slice(0, EFFECTS_SHOWN);
  // The hover card has no buttons; the open card one fixed slot per kind, so each lines up across the rows.
  const end = interactive && !!onEnd && shown.some((v) => v.canEnd);
  const first = interactive && ((!!onAccept && shown.some((v) => v.canAccept)) || !!onHide);
  const proposal = shown.some((v) => v.pending);
  const widths = [...(first ? [slotFor(proposal && !!onAccept)] : []), ...(end ? [slotFor(proposal)] : [])];
  const actionsOf = (view: EffectView): Array<EffectRowAction | null> => [
    ...(first ? [
      view.pending
        ? (view.canAccept && onAccept ? { label: 'Accept', disabled: inFlight.pending(`accept:${view.id}`), onClick: () => void inFlight.run(`accept:${view.id}`, () => onAccept(view.id)) } : null)
        : (onHide ? { label: 'Hide', pressed: view.hidden === true, onClick: () => onHide(view.id, !view.hidden) } : null),
    ] : []),
    ...(end ? [view.canEnd && onEnd ? { label: view.pending ? 'Decline' : 'End', disabled: inFlight.pending(`end:${view.id}`), onClick: () => void inFlight.run(`end:${view.id}`, () => onEnd(view.id)) } : null] : []),
  ];
  return (
    <Block>
      <BlockHeader tone="sub" as="div" count={effects.length} className="justify-between">Effects</BlockHeader>
      {/* The first row 12 px of ink under the sub-header: its 10 px padding given back. */}
      <ul aria-label="Effects" className="-mt-2.5">
        {shown.map((view) => {
          const state = effectState(view);
          const by = sourceName(view, tokens);
          const source = view.effect.source.name;
          // A zone or aura (p04, mock 14): whom it follows and what it does; it ends when the token leaves, so it has no End.
          const zone = view.effect.source.kind === 'area';
          return (
            <EffectRow
              key={view.id}
              icon={<StateDisc icon={state.icon} kind={state.kind} />}
              ring={STATE_KIND_TONE[state.kind].ring}
              name={view.effect.name}
              parts={zone
                ? zoneRowParts(view.effect, by, areas.find((a) => a.id === view.effect.source.id))
                : view.control && !view.pending ? controlParts(view, controllerName(view.control.controlledBy))
                : [view.pending ? 'Waiting for the DM' : timeLeft(view), by, source !== view.effect.name ? source : undefined].filter((p): p is string => !!p)}
              chips={view.hidden ? <StatusPill size="md" tone="warn">Hidden</StatusPill> : undefined}
              actions={actionsOf(view)}
              slotWidth={widths}
            />
          );
        })}
        {effects.length > shown.length && <li className="border-t border-ink/12 py-2.5 text-[13px] leading-[18px] text-ink-muted">and {effects.length - shown.length} more</li>}
      </ul>
    </Block>
  );
}
