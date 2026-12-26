// Added for Mistwarden on 2026-12-19 (P8).
// ============================================
// The push cards at the table: after a resolved Thunderwave or Gust of Wind,
// each creature that failed its save; after an Eldritch Blast hit, its
// target (Repelling Blast, where the caster's sheet lists it); after a feature's
// save that moves whoever fails it, those. Shown to the
// DM and to the caster's player, on PromptCard in a table notice as the turn
// cards are (TurnPrompts.tsx). Push opens the Push or pull dialog fixed to
// the event's push (`token.push` with `eventId`); Skip puts the card away.
//
// The client keeps only the spells' names and feet, to know which events to
// ask about: each card first asks the server for a preview, and shows only
// where the server grants the push (the invocation on the sheet, not made
// yet, the creature still on the map). The server checks it all again.
// ============================================

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { MoveRight } from 'lucide-react';
import { useGameStore } from '@/stores/gameStore';
import { targetTokenId, useCombatEvents } from '@/stores/combatEventsStore';
import type { Token } from '@/types';
import type { ForcedMoveAck, ForcedMoveRequest } from '@/types/movement';
import { casterTurnBegan, type CombatEventSent, type FightOrder } from '@/utils/rules/effects/combatEvent';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import PushDialog, { pushPreview, type PushGrant } from '@/components/campaign/map/PushDialog';
import PromptCard from '@/components/ui/PromptCard';
import { Who, What } from '@/components/ui/FeedLine';
import { Hint } from '@/components/ui/Block';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import RuleText from '@/components/ui/RuleText';
import { playsToken } from '@/utils/standIns';

/** The spells whose event grants a push, by lower-case name, as the server's PUSH_RULES (backend services/pushGrants.ts). */
export const PUSH_SPELLS: Readonly<Record<string, { source: string; feet: number; direction: 'away' | 'toward'; on: 'fail' | 'hit' }>> = {
  thunderwave: { source: 'Thunderwave', feet: 10, direction: 'away', on: 'fail' },
  'gust of wind': { source: 'Gust of Wind', feet: 15, direction: 'away', on: 'fail' },
  'eldritch blast': { source: 'Repelling Blast', feet: 10, direction: 'away', on: 'hit' },
};

/** One push a card may offer: the grant, and who is pushed. */
export interface PushCandidate extends PushGrant {
  key: string;
  mapId: string;
  tokenId: string;
  on: 'fail' | 'hit';
}

/**
 * The pushes this member may be offered: in the events kept, resolved or applied, of a push spell, for each target
 * on the map with a failed save (or a hit); the DM's all, a player's those whose caster's token they control. In a
 * fight only until the caster's own next turn begins.
 */
export function pushCandidates(
  events: readonly CombatEventSent[],
  tokens: Readonly<Record<string, Pick<Token, 'id' | 'controlledBy' | 'characterId'>>>,
  viewer: { userId: string; isGm: boolean; fight: FightOrder | null },
): PushCandidate[] {
  const out: PushCandidate[] = [];
  for (const event of events) {
    const rule = event.spell ? PUSH_SPELLS[event.spell.name.trim().toLowerCase()]
      : event.feature?.move ? { source: event.feature.name, feet: event.feature.move, direction: 'either' as const, on: 'fail' as const } : undefined;
    if (!rule || (event.stage !== 'resolved' && event.stage !== 'applied')) continue;
    // The server's age rule (pushGrants.ts): in a fight until the caster's next turn begins (below); outside one an event made outside a fight (the server also gives it 60 seconds, and ends it once a later event is resolved).
    if ((event.round === null) !== (viewer.fight === null)) continue;
    if (event.reactions?.some((r) => r.cancels)) continue;
    const actor = event.actor && 'tokenId' in event.actor ? event.actor : null;
    const caster = actor ? tokens[actor.tokenId] : undefined;
    if (!actor || !caster || !(viewer.isGm || playsToken(viewer.userId, caster))) continue;
    const turnTokenId = event.turn && 'tokenId' in event.turn ? event.turn.tokenId : null;
    if (viewer.fight && event.round !== null && casterTurnBegan({ round: event.round, turnTokenId }, actor.tokenId, viewer.fight)) continue;
    for (const target of event.targets) {
      const tokenId = targetTokenId(target);
      if (!tokenId || !tokens[tokenId] || target.outcome !== rule.on) continue;
      out.push({
        key: `${event.id}:${tokenId}`, eventId: event.id, mapId: actor.mapId, tokenId, fromTokenId: actor.tokenId,
        feet: rule.feet, direction: rule.direction, source: rule.source, on: rule.on,
      });
    }
  }
  return out;
}

/** The request a card's push sends: the grant's full feet, away from its caster. */
export const grantRequest = (c: PushCandidate, preview: boolean): ForcedMoveRequest => ({
  mapId: c.mapId, tokenId: c.tokenId, fromTokenId: c.fromTokenId, feet: c.feet, direction: c.direction === 'either' ? 'away' : c.direction, source: c.source, eventId: c.eventId,
  ...(preview && { preview: true }),
});

/**
 * One push card. Asks the server first; shows nothing where it refuses (the invocation is not on the sheet, the
 * push is made). `push` is the socket's (services/socket.ts pushToken).
 */
export function PushCard({ candidate, push, onDone, frame = (card) => card }: {
  /** What the card stands in once there is one: a table notice. */
  frame?: (card: ReactNode) => ReactNode;
  candidate: PushCandidate;
  push: (data: ForcedMoveRequest) => Promise<ForcedMoveAck>;
  onDone: () => void;
}) {
  const target = useGameStore((s) => s.tokens[candidate.tokenId]) as Token | undefined;
  const caster = useGameStore((s) => s.tokens[candidate.fromTokenId]) as Token | undefined;
  const [answer, setAnswer] = useState<ForcedMoveAck | null>(null);
  const [open, setOpen] = useState(false);

  // Asked once per push (the candidate is made anew each render; its fields are what it is).
  const { mapId, tokenId, fromTokenId, feet, direction, source, eventId, on, key } = candidate;
  useEffect(() => {
    let live = true;
    void push(grantRequest({ mapId, tokenId, fromTokenId, feet, direction, source, eventId, on, key }, true))
      .then((ack) => { if (live) setAnswer(ack); }, () => undefined);
    return () => { live = false; };
  }, [push, mapId, tokenId, fromTokenId, feet, direction, source, eventId, on, key]);

  if (!answer?.ok || !target || !caster) return null;
  const name = tokenDisplayName(target);
  const either = candidate.direction === 'either';
  const verb = either ? 'Move' : candidate.direction === 'away' ? 'Push' : 'Pull';
  return (
    <>
      {frame(<PromptCard
        title={candidate.source}
        icon={MoveRight}
        aria-label={`${verb} ${name}`}
        lead={candidate.on === 'fail'
          ? <><Who>{name}</Who> fails its save against <What>{candidate.source}</What>.</>
          : <><Who>{tokenDisplayName(caster)}</Who> hits <What>{name}</What> with <What>Eldritch Blast</What>.</>}
        note={<><RuleText text={`${verb} it up to ${candidate.feet}\u00a0ft ${either ? 'away from or toward' : candidate.direction === 'away' ? 'away from' : 'toward'}`} /> {tokenDisplayName(caster)}.</>}
        primary={{ label: verb, onClick: () => setOpen(true) }}
        secondary={{ label: 'Skip', onClick: onDone }}
      >
        {!either && <Hint>{pushPreview(answer.result, candidate.feet)}</Hint>}
      </PromptCard>)}
      {open && (
        <PushDialog token={target} mapId={candidate.mapId} origins={[caster]} push={push} grant={candidate} onPushed={onDone} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

/** Every push card of this member, each a table notice. Mounted once on the table page (TurnPrompts.tsx TableTurnPrompts). */
export function TablePushPrompts({ userId, isGm, socket }: {
  userId: string;
  isGm: boolean;
  /** The table's socket (TableTurnPrompts reads it), or a stand-in. */
  socket: { pushToken: (data: ForcedMoveRequest) => Promise<ForcedMoveAck> } | null | undefined;
}) {
  const events = useCombatEvents((s) => s.events);
  const tokens = useGameStore((s) => s.tokens);
  const combat = useGameStore((s) => s.combat);
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set());
  const push = useCallback((data: ForcedMoveRequest): Promise<ForcedMoveAck> => (
    socket ? socket.pushToken(data) : Promise.resolve({ ok: false as const, error: 'Not connected.', local: true as const })
  ), [socket]);
  if (!socket) return null;
  const cards = pushCandidates(Object.values(events), tokens, { userId, isGm, fight: combat.active ? combat : null }).filter((c) => !done.has(c.key));
  return (
    <>
      {cards.map((c) => (
        // Framed only once the server has said yes: an empty notice would count as a waiting card.
        <PushCard key={c.key} candidate={c} push={push} onDone={() => setDone((was) => new Set(was).add(c.key))} frame={(card) => <TableNotice data-push-card>{card}</TableNotice>} />
      ))}
    </>
  );
}
