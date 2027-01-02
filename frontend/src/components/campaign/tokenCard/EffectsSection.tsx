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
// A disease or a poison has the DM's next step under its line
// (AfflictionSteps.tsx), and what the server said to it under the list.
// ============================================

import { HiddenMark } from '@/components/ui/HiddenMark';
import { useState, type ReactNode } from 'react';
import { useGameStore } from '@/stores/gameStore';
import { PREVIEW_OFF, useTableChrome } from '@/stores/tableChromeStore';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import type { EffectView } from '@/types/effects';
import { CampaignRole, type Token } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { effectLeft, timeSpan, wardLeft } from '@/utils/effectView';
import { effectState } from '@/utils/tokenStates';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { afflictionStep } from '@/constants/afflictions';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import DcPart from '@/components/ui/DcPart';
import { ABILITY_NAME, mayEscape, useEscape } from '@/components/character/useEscape';
import EffectRow, { type EffectRowAction } from '@/components/ui/EffectRow';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import { zoneRowParts } from '@/components/campaign/map/areaWords';
import { KIND_RING } from '@/utils/spellKinds';
import { StateDisc } from './stateTone';
import AfflictionSteps, { type AfflictionSaid } from './AfflictionSteps';
import type { TokenCardSlotProps } from './slotProps';
import { usePending } from '@/hooks/usePending';

/** The most effects the card lists; the rest are counted in a line under them. */
export const EFFECTS_SHOWN = 6;
/** A slot's width: 52 px for Hide and End, so the text keeps its room on a phone; 72 where a row of the list says Accept or Decline. */
const slotFor = (wide: boolean) => (wide ? 72 : 52);

/** Who put an effect there, by the token or character it came from, as this viewer may name it. */
function sourceName(view: EffectView, tokens: Record<string, Token>): string | undefined {
  const all = Object.values(tokens);
  const from = (view.sourceTokenId && tokens[view.sourceTokenId])
    || (view.sourceCharacterId && all.find((t) => t.characterId === view.sourceCharacterId));
  return from ? tokenDisplayName(from) : undefined;
}

/** The time left, short enough to share line 2 with who and with what: "10 rounds", "1 round"; a clockless effect as the sheet says it ("while concentrating"). */
function timeLeft(view: EffectView): string {
  return view.remainingRounds !== null ? timeSpan(view.remainingRounds) : effectLeft(view);
}

/** Line 2 of an effect that hands its creature over (ctrl mock 10): who controls it now, in the accent, and the control's rounds left (else the effect's). */
function controlParts(view: EffectView, controller: string): ReactNode[] {
  const rounds = view.control?.remainingRounds;
  return [<b key="by" className="font-semibold text-ink">{controller}</b>, rounds != null ? `${rounds} ${rounds === 1 ? 'round' : 'rounds'}` : timeLeft(view)];
}

/** A part of its own, so the token's card, which offers no Escape, asks for no connection. */
function EscapeButton({ view, tokenId, say }: { view: EffectView; tokenId: string; say: (said: AfflictionSaid) => void }) {
  const escape = useEscape(tokenId, ({ text, refused }) => say({ text, ...(refused && { refused }) }));
  return (
    <>
      <Button variant="soft" aria-label={`Escape, ${view.effect.name}`} disabled={escape.pending || !escape.can(view)} onClick={() => escape.escape(view)}>Escape</Button>
      {escape.dialog}
    </>
  );
}

export interface EffectsSectionProps extends TokenCardSlotProps {
  effects: EffectView[];
  onEnd?: (id: string) => void | Promise<unknown>;
  onAccept?: (id: string) => void | Promise<unknown>;
  onHide?: (id: string, hidden: boolean) => void;
  /** Whether its effects offer Escape: in the creature's own block, not on the token's card. */
  escapes?: boolean;
  /** Ends what a creature concentrates on, with all it holds up: the GM's, in the creature's own block. Without it the concentration is not listed. */
  onEndConcentration?: () => void | Promise<unknown>;
}

export default function EffectsSection({ token, gmView, effects, interactive, onEnd, onAccept, onHide, escapes = false, onEndConcentration }: EffectsSectionProps) {
  // End, Decline and Accept wait for their answer, so a double click sends once.
  const inFlight = usePending();
  const previewing = useTableChrome((s) => s.playerPreview);
  const tokens = useGameStore((s) => s.tokens);
  const areas = useAreasOnScreen((s) => s.areas);
  const memberships = useOptionalCampaign()?.campaign?.memberships;
  const controllerName = (id: string | null) => (id === null ? CAMPAIGN_ROLE_SHORT[CampaignRole.GM] : memberships?.find((m) => m.userId === id)?.user?.displayName ?? 'A player');
  // The answer to a step, of the token it was taken on: it outlives the row, which a step replaces or ends.
  const [said, setSaid] = useState<(AfflictionSaid & { tokenId: string }) | null>(null);
  const answer = said?.tokenId === token.id ? said : null;
  const note = answer && <Hint role={answer.refused ? 'alert' : 'status'} className={answer.refused && 'text-danger-ink'}>{answer.text}</Hint>;
  const concentration = gmView && onEndConcentration ? token.creatureState?.concentration : undefined;
  if (effects.length === 0 && !concentration) return note && <Block>{note}</Block>;
  const shown = effects.slice(0, EFFECTS_SHOWN);
  // The hover card has no buttons; the open card one fixed slot per kind, so each lines up across the rows.
  const end = interactive && !!onEnd && shown.some((v) => v.canEnd);
  // Accepting a proposal is the DM's alone, so the player preview has no Accept.
  const accept = previewing ? undefined : onAccept;
  const off = previewing ? { reason: PREVIEW_OFF } : {};
  const first = interactive && ((!!accept && shown.some((v) => v.canAccept)) || !!onHide);
  const proposal = shown.some((v) => v.pending);
  const widths = [...(first ? [slotFor(proposal && !!accept)] : []), ...(end ? [slotFor(proposal)] : [])];
  const actionsOf = (view: EffectView): Array<EffectRowAction | null> => [
    ...(first ? [
      view.pending
        ? (view.canAccept && accept ? { label: 'Accept', disabled: inFlight.pending(`accept:${view.id}`), onClick: () => void inFlight.run(`accept:${view.id}`, () => accept(view.id)) } : null)
        : (onHide ? { label: 'Hide', pressed: view.hidden === true, onClick: () => onHide(view.id, !view.hidden) } : null),
    ] : []),
    ...(end ? [view.canEnd && onEnd ? { label: view.pending ? 'Decline' : 'End', disabled: inFlight.pending(`end:${view.id}`), ...off, onClick: () => void inFlight.run(`end:${view.id}`, () => onEnd(view.id)) } : null] : []),
  ];
  return (
    <Block>
      <BlockHeader tone="sub" as="div" count={effects.length + (concentration ? 1 : 0)}>Effects</BlockHeader>
      <ul aria-label="Effects">
        {concentration && (
          <EffectRow
            icon={<StateDisc icon="concentrating" kind="concentration" />} ring={KIND_RING.concentration} bare
            name={`Concentrating on ${concentration.spell}`}
            parts={concentration.round ? [`Since round ${concentration.round}`] : undefined}
            under={<Button variant="soft" disabled={inFlight.pending('concentration')} onClick={() => void inFlight.run('concentration', async () => { await onEndConcentration?.(); })}>End concentration</Button>}
          />
        )}
        {shown.map((view) => {
          const state = effectState(view);
          const ring = state.ring;
          const by = sourceName(view, tokens);
          const source = view.effect.source.name;
          // A zone or aura (p04, mock 14): whom it follows and what it does; it ends when the token leaves, so it has no End.
          const zone = view.effect.source.kind === 'area';
          // A condition the area gave names it as `cond:<bond>:<areaId>` (backend areaConditions.ts); a `free` one goes on without it.
          const areaId = view.effect.source.id?.replace(/^cond:(inside|bound):/, '');
          const step = gmView && interactive && !view.pending ? afflictionStep(view.effect.source.id) : null;
          return (
            <EffectRow
              key={view.id}
              icon={<StateDisc icon={state.icon} kind={ring} />}
              ring={KIND_RING[ring]}
              bare
              name={view.effect.name}
              parts={zone && !view.pending
                ? zoneRowParts(view.effect, by, areas.find((a) => a.id === areaId))
                : view.control && !view.pending ? controlParts(view, controllerName(view.control.controlledBy))
                : [view.effect.escape && !view.pending && <DcPart key="escape" dc={view.effect.escape.dc} ability={view.effect.escape.ability && ABILITY_NAME[view.effect.escape.ability]} />, !view.pending && wardLeft(view.effect), view.pending ? 'Waiting for the DM' : timeLeft(view), by, source !== view.effect.name ? source : undefined].filter(Boolean)}
              chips={view.hidden ? <HiddenMark /> : undefined}
              under={interactive && escapes && mayEscape(view) ? <EscapeButton view={view} tokenId={token.id} say={(words) => setSaid({ ...words, tokenId: token.id })} /> : step && <AfflictionSteps id={view.id} name={view.effect.name} step={step} say={(words) => setSaid(words && { ...words, tokenId: token.id })} />}
              actions={actionsOf(view)}
              slotWidth={widths}
            />
          );
        })}
        {effects.length > shown.length && <li className="border-t border-hairline py-2.5 text-[13px] leading-[18px] text-ink-muted">and {effects.length - shown.length} more</li>}
      </ul>
      {note}
    </Block>
  );
}
