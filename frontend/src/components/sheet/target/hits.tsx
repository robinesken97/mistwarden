// Added for Mistwarden on 2026-12-25.
/** An attack that was sent, read from its event: whether it hit, and the hit whose damage is still to be rolled. */

import { Sparkles, Swords } from 'lucide-react';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import { actorOf, isOpenHit, raiseHit } from '@/stores/targetStore';
import { openSheet } from '@/stores/openSheetStore';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { LOG_BUTTON } from '@/components/campaign/log/Said';
import { CAP } from '@/components/campaign/log/parts';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { spellSymbol } from '@/utils/libraryRowContent';
import { formWord } from './FormQuestion';

/** Null while a reaction or the DM may still change it. Damage rolled, or waited for, is a hit where the outcome itself is the DM's to say. */
function landed(event: CombatEventSent | undefined): boolean | null {
  if (!event || event.stage === 'awaitingReaction' || (event.stage === 'rolled' && !event.awaitsDamage)) return null;
  const outcome = event.targets[0]?.outcome;
  return outcome ? outcome === 'hit' : event.awaitsDamage || event.damage ? true : null;
}

/** Runs `then` once the attack has hit, now or later; never on a miss. */
export function whenHit(eventId: string, then: () => void): void {
  const settle = (events: Record<string, CombatEventSent>) => {
    const hit = landed(events[eventId]);
    if (hit) then();
    return hit !== null;
  };
  if (settle(useCombatEvents.getState().events)) return;
  const stop = useCombatEvents.subscribe(({ events }) => { if (settle(events)) stop(); });
}

const formSymbol = (event: CombatEventSent) => { const { src } = spellSymbol(event.spell?.name); return src ? <SymbolGlyph src={src} /> : <Sparkles aria-hidden="true" className="size-5" />; };
/** Of a hit or a cast that was not sent from here: the bar works out from the sheet what is asked. */
const sourceOf = (event: CombatEventSent, sheet: string) => (event.awaitsForm
  ? { key: event.id, name: event.spell!.name, symbol: formSymbol(event), sheet }
  : { key: event.id, name: event.weapon?.name ?? 'Attack', symbol: <Swords aria-hidden="true" className="size-5" />, sheet });
export const askAgain = (event: CombatEventSent, sheet: string): void => raiseHit(event, sourceOf(event, sheet));

/** Under a log entry (LogList `under`): the way back to a hit whose damage nobody has rolled, or a cast whose form nobody has chosen: a character's in its sheet, another creature's in the creature's own bar. */
export function OpenHitButton({ entryKey }: { entryKey: string }) {
  const event = useCombatEvents((s) => s.events[entryKey.replace(/^event:/, '')]);
  const actor = event ? actorOf(event) : null;
  const token = useGameStore((s) => (actor ? s.tokens[actor.tokenId] : undefined));
  if (!isOpenHit(event) || !actor || !token) return null;
  const { characterId } = token;
  return (
    <button type="button" className={LOG_BUTTON} onClick={() => {
      if (characterId) openSheet({ characterId, tokenId: actor.tokenId, mapId: actor.mapId, quiet: true });
      askAgain(event, characterId ?? actor.tokenId);
    }}>
      {event.awaitsForm ? <Sparkles aria-hidden="true" size={16} strokeWidth={1.6} absoluteStrokeWidth /> : <Swords aria-hidden="true" size={16} strokeWidth={1.6} absoluteStrokeWidth />}
      <span className={CAP}>{event.awaitsForm ? formWord(event) : 'Damage'}</span>
    </button>
  );
}
