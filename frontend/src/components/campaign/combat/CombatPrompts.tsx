// Added for Mistwarden on 2026-12-19.
// ============================================
// The combat event cards at the table, in the table notices' place (TableNotice), read from stores/combatEventsStore:
// - CombatSavePrompts: the saves asked of this member's creatures (combat.save.prompt), on the table page and on a character's play page.
// - GmCombatCards: the events that wait for the GM, one at a time: a result to apply, an applied one whose effect was not set, the saves
//   still to come, a hit whose damage nobody has rolled. Later puts a card away; with every card put away one button says what waits and brings them back.
//   What was applied and can be taken back waits behind a button of its own, also where the app applied it at once: nothing is asked there.
// The server decides who may answer and what is already answered; its refusal is said by the socket's `error` listeners (TableRefusals), never
// here (the play page has no such listener and passes onRefused). After a reload or a rejoin the server sends what is open again, so an answered prompt does not come back.
// ============================================

import { useEffect, useState } from 'react';
import { ChevronUp } from 'lucide-react';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import { eventTitle, gmName, notSetCards, ResultCard, SavePromptCard, SavesCard, WaitingHitCard } from '@/components/campaign/combat/CombatCards';
import { ATTACK_RESULT, COMBAT_CARD } from '@/components/campaign/tour/tourSteps';
import { cn } from '@/utils/cn';
import Button from '@/components/ui/Button';
import { useSheetOf } from '@/hooks/useSheetOf';
import { cardKey, eventsAwaitingApply, eventsInProgress, promptKey, targetTokenId, useCombatEvents } from '@/stores/combatEventsStore';
import { useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import type { DoneAck, Token } from '@/types';
import type { CampaignAutomation } from '@/types/librarySources';
import { collectModifiers, npcStatValue } from '@/utils/rules/effects';
import { ABILITY_LABELS, fifthEditionSaveBreakdown } from '@/utils/rules/fifthEdition';
import type { CombatEventSent, CombatSaveAnswer, CombatSavePrompt } from '@/utils/rules/effects/combatEvent';
import type { AbilityKey } from '@/utils/rules/effects/model';
import { eventHead } from '@/utils/combatEventRows';
import { takenBackNote, undoCards, type Undo } from '@/utils/undoCards';
import { useUndo, type StepSign, type Taken } from '@/stores/undoStore';
import { rollDiceExpression, rollDiceTerms } from '@/utils/rules/effects/evaluate';
import { useSheetView } from '@/components/sheet/useSheetView';

/** What the cards send (services/socket.ts). */
export interface CombatSocket {
  answerSave: (answer: CombatSaveAnswer) => Promise<DoneAck>;
  resolveCombatEvent: (eventId: string) => Promise<DoneAck>;
  applyCombatEvent: (eventId: string) => Promise<DoneAck>;
  /** Only the DM's cards ask for it. */
  spareCombatTarget?: (eventId: string, tokenId: string, on: boolean) => Promise<DoneAck>;
  undoCombatEvent: (eventId: string, how?: Omit<Undo, 'label'>, quiet?: boolean) => Promise<DoneAck>;
}
interface Props { socket: CombatSocket; automation: CampaignAutomation | null | undefined }

/** A creature's save bonus as the server adds it (effectClock.ts saveRoller): its sheet or stat block with the effects on it; null where this member cannot tell (no sheet to read, a form). `dice`: a sheet's added dice (Bless). */
function useSaveBonus(token: Token | undefined, characterId: string | null, { tokenId, dice: sent }: CombatSavePrompt): { bonus: (ability: AbilityKey) => number | null; dice: (ability: AbilityKey) => string } {
  const sheet = useSheetOf(characterId);
  const effects = useEffectsOfToken({ id: tokenId, characterId });
  const applied = effects.filter((e) => !e.pending && !e.effect.off).map((e) => e.effect);
  const dice = (ability: AbilityKey) => `${sheet ? rollDiceExpression(rollDiceTerms([`save.${ability}`, 'save.all'], collectModifiers({ sheet, applied }), sheet)) : ''}${sent?.[ability] ?? ''}`;
  const bonus = (ability: AbilityKey) => {
    if (characterId) {
      if (!sheet || (sheet.hp as { form?: unknown } | undefined)?.form) return null;
      return fifthEditionSaveBreakdown(sheet, ABILITY_LABELS[ability].toLowerCase(), collectModifiers({ sheet, applied })).total;
    }
    return token?.statBlock ? npcStatValue(token.statBlock, `save.${ability}`, collectModifiers({ applied }))?.value ?? null : null;
  };
  return { bonus, dice };
}

function SavePrompt({ prompt, socket, atTable, onRefused }: { prompt: CombatSavePrompt; socket: CombatSocket; atTable: boolean; /** Where nothing listens to the socket's `error` (the play page). */ onRefused?: (error: string) => void }) {
  const event = useCombatEvents((s) => s.events[prompt.eventId]) as CombatEventSent | undefined;
  const token = useGameStore((s) => s.tokens[prompt.tokenId]) as Token | undefined;
  const creature = event?.targets.find((t) => targetTokenId(t) === prompt.tokenId)?.creature;
  // The play page has no map: the event names the sheet.
  const characterId = token?.characterId ?? (creature && 'characterId' in creature ? creature.characterId : null) ?? null;
  const save = useSaveBonus(token, characterId, prompt);
  // The creature's own switch: a creature without a sheet has none.
  const { realDice } = useSheetView(characterId ?? '');
  const [busy, setBusy] = useState(false);
  const answer = async (a: CombatSaveAnswer) => {
    setBusy(true);
    const done = await socket.answerSave(a);
    setBusy(false);
    if (done.ok) useCombatEvents.getState().promptAnswered(a.eventId, a.tokenId, prompt.at);
    else {
      onRefused?.(done.error);
      // Refused for good (the creature is gone, or the save was answered elsewhere): no event comes to close it, and it would stay in front of the next prompt.
      if (/answered already|not yours to answer/.test(done.error)) useCombatEvents.getState().promptAnswered(a.eventId, a.tokenId, prompt.at);
    }
  };
  return <SavePromptCard prompt={prompt} event={event} token={token} bonusOf={save.bonus} diceOf={save.dice} atTable={atTable} realDice={!!characterId && realDice} busy={busy} onAnswer={(a) => void answer(a)} />;
}

/** The open save prompts of a player. Not for a GM, who is sent every one: theirs are the rows of SavesCard. */
export function CombatSavePrompts({ socket, automation, onRefused }: Props & { onRefused?: (error: string) => void }) {
  // One at a time: with several creatures in one Fireball the next comes up once this one is answered.
  const prompt = Object.values(useCombatEvents((s) => s.prompts))[0];
  if (!prompt) return null;
  return (
    <TableNotice key={`${promptKey(prompt.eventId, prompt.tokenId)}:${prompt.at ?? ''}`} data-save-prompt><SavePrompt prompt={prompt} socket={socket} atTable={automation?.dice === 'table'} onRefused={onRefused} /></TableNotice>
  );
}

/** What this DM asked for or applied is a step of the table's Undo once it is applied (stores/undoStore.ts). */
function useCombatUndo(events: Record<string, CombatEventSent>, socket: CombatSocket): void {
  const mine = useUndo((s) => s.events);
  useEffect(() => {
    for (const id of mine) {
      const event = events[id];
      if (event?.stage !== 'applied' || !event.undoable) continue;
      const { weapon, against } = eventHead(event);
      const title = weapon?.name ?? eventTitle(event);
      const on = event.targets.length === 1 ? gmName(event.targets[0].creature) : event.targets.length && `${event.targets.length} targets`;
      const sign: StepSign = event.spell ? { kind: 'spell', name: event.spell.name } : weapon ? { kind: 'weapon', name: weapon.name } : { kind: event.kind === 'heal' ? 'heal' : against?.kind === 'dc' ? 'save' : 'attack' };
      const ask = async (again: boolean): Promise<Taken> => {
        const done = await socket.undoCombatEvent(id, again ? { again } : {}, true);
        // No connection, or no answer: the step stays. A refusal of the server's is for good (taken back on its card, the fight is over).
        if (!done.ok) return { ...done, ...(!('local' in done) && { gone: true as const }) };
        const now = useCombatEvents.getState().events[id] as CombatEventSent | undefined;
        const note = now?.targets.some((t) => t.leftAsIs || t.ranOn) ? takenBackNote(now) : null;
        return { ok: true, said: note ? `${title}: ${note}` : `${title} is ${again ? 'applied again' : 'taken back'}.` };
      };
      useUndo.getState().eventStood(id);
      useUndo.getState().did({ label: on ? `${title}: ${on}` : title, sign, undo: () => ask(false), redo: () => ask(true) });
    }
  }, [events, mine, socket]);
}

export function GmCombatCards({ socket, automation }: Props) {
  const events = useCombatEvents((s) => s.events);
  const later = useCombatEvents((s) => s.later);
  const setLater = useCombatEvents((s) => s.setLater);
  const closed = useCombatEvents((s) => s.closed);
  const [busy, setBusy] = useState(false);
  const [appliedOpen, setAppliedOpen] = useState(false);
  useCombatUndo(events, socket);
  const slice = { events, prompts: {}, offers: {} };
  const results = eventsAwaitingApply(slice);
  const refused = notSetCards({ events, closed });
  // shortcut: an attack whose reaction cards a server restart dropped has no card here (it would flash before each reaction card), and nothing else resolves it: the GM's Next does not skip it either (it only sees the cards in memory). Resolving such an event on the GM's reload is not built.
  const saving = eventsInProgress(slice).filter((e) => e.targets.some((t) => t.pending));
  const waiting = eventsInProgress(slice).filter((e) => e.awaitsDamage && e.stage === 'rolled' && !saving.includes(e));
  const cards = [...results, ...refused, ...saving, ...waiting];
  const undoAsked = useCombatEvents((s) => s.undoAsked);
  const applied = undoCards({ events, closed }).filter((e) => !refused.includes(e) && e.id !== undoAsked);
  // Opened from its entry in the log: the card itself, not the button it waits behind.
  const asked = undoAsked === null || refused.some((e) => e.id === undoAsked) ? undefined : events[undoAsked];

  const act = async (work: Promise<DoneAck>) => {
    setBusy(true);
    await work;
    setBusy(false);
  };
  const close = (id: string) => useCombatEvents.getState().close(id);
  const undo = (id: string) => ({ label: _label, ...how }: Undo) => void act(socket.undoCombatEvent(id, how));
  const undoCard = (e: CombatEventSent) => <TableNotice key={cardKey(e)} data-combat-card><ResultCard event={e} effectsMode={automation?.effects ?? 'suggest'} busy={busy} onApply={() => undefined} onDone={() => close(e.id)} onUndo={undo(e.id)} /></TableNotice>;
  const undoing = (applied.length > 0 || asked) && (
    <>
      {asked && undoCard(asked)}
      {applied.length > 0 && <TableNotice key="applied" data-combat-applied><Button variant="soft" className="w-full justify-between" aria-expanded={appliedOpen} onClick={() => setAppliedOpen(!appliedOpen)}>{applied.length === 1 ? `Undo ${eventTitle(applied[0])}` : `Undo one of ${applied.length} results`}<ChevronUp aria-hidden="true" className={cn('size-5 shrink-0 text-ink-secondary', appliedOpen && 'rotate-180')} /></Button></TableNotice>}
      {appliedOpen && applied.map(undoCard)}
    </>
  );
  const spare = (id: string) => (socket.spareCombatTarget ? (tokenId: string, on: boolean) => void act(socket.spareCombatTarget!(id, tokenId, on)) : undefined);
  if (cards.length === 0) return undoing || null;
  const event = cards.find((e) => !later.has(cardKey(e)));
  if (!event) {
    const toApply = results.length;
    const words = cards.length === 1 ? `${eventTitle(cards[0])} waits for ${toApply ? 'your Apply' : waiting.length ? 'its damage' : 'saves'}` : `${cards.length} results and saves wait`;
    return <>{undoing}<TableNotice data-combat-waiting data-tour={COMBAT_CARD}><Button variant="soft" className="w-full justify-between" onClick={() => setLater(new Set())}>{words}<ChevronUp aria-hidden="true" className="size-5 shrink-0 text-ink-secondary" /></Button></TableNotice></>;
  }
  const putAway = () => setLater(new Set(later).add(cardKey(event)));
  // A hit may ask several saves, one after the other: a press means the one on the card, never the next.
  const at = event.askedSaves?.findIndex((s) => !s.answer) ?? -1;
  const ofHit = at >= 0;
  const answer = (choice: 'roll' | 'pass') => (tokenId: string) => void act(socket.answerSave({ eventId: event.id, tokenId, choice, ...(ofHit && { at }) }));
  return (
    <>{undoing}<TableNotice key={cardKey(event)} data-combat-card data-tour={cn(COMBAT_CARD, event.stage === 'resolved' && ATTACK_RESULT)}>
      {event.stage === 'resolved' || event.stage === 'applied'
        ? <ResultCard event={event} effectsMode={automation?.effects ?? 'suggest'} busy={busy} onApply={() => void act(socket.applyCombatEvent(event.id))} onDone={() => close(event.id)} onUndo={undo(event.id)} onSpare={spare(event.id)} onLater={putAway} />
        : waiting.includes(event) ? <WaitingHitCard event={event} busy={busy} onLater={putAway} onResolve={() => void act(socket.resolveCombatEvent(event.id))} />
        : (
          <SavesCard event={event} busy={busy} onLater={putAway} onSpare={spare(event.id)} onResolve={() => (ofHit ? answer('roll')(event.askedSaves![at].tokenId) : void act(socket.resolveCombatEvent(event.id)))} onRoll={answer('roll')} onPass={answer('pass')} />
        )}
    </TableNotice></>
  );
}
