// Added for Mistwarden on 2026-12-26.
// ============================================
// The DM's card after Greater Restoration or Remove Curse was cast at a
// character that bears changes the spell ends (`character.lasting.offer`,
// services/lastingChanges.ts endBySpell): Greater Restoration ends the one
// chosen, Remove Curse all it ends. A table notice on PromptCard, as the push
// cards are (PushPrompts.tsx). The server keeps no offer: a DM who was away
// ends the change on the character's Effects tab. An answer closes the card for
// every DM (`character.lasting.closed`).
// ============================================

import { useEffect, useState } from 'react';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import PromptCard from '@/components/ui/PromptCard';
import { Who, What } from '@/components/ui/FeedLine';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import { Select } from '@/components/ui/Input';
import { nameSymbol } from '@/components/ui/nameSymbol';
import { lastingSymbol } from './lastingSymbols';
import { SELECT_BOX } from './npcEditor/shared';
import type { LastingChoice, LastingClosed, LastingEndAck, LastingOffer } from '@/types/effects';
import { LASTING_SPELL_NAMES } from '@/utils/rules/effects/lasting';

/** The table's socket, as far as these cards use it. */
export interface LastingSocket {
  onLastingOffer: (callback: (offer: LastingOffer) => void) => void;
  onLastingClosed: (callback: (closed: LastingClosed) => void) => void;
  off: ((event: 'character.lasting.offer', callback: (offer: LastingOffer) => void) => void) & ((event: 'character.lasting.closed', callback: (closed: LastingClosed) => void) => void);
  emitLastingEnd: (request: { characterId: string; eventId: string; ids: string[]; by: LastingOffer['by'] }) => Promise<LastingEndAck>;
}

const keyOf = (offer: LastingOffer) => `${offer.eventId}:${offer.characterId}`;
const labelOf = (c: LastingChoice) => (c.ability ? `${c.ability.toUpperCase()} ${c.kind === 'scoreSet' ? 'set to' : 'lowered by'} ${c.amount}` : c.name);

/** The open cards without what has ended: the answered one, and every choice that lost a change (its words would be stale). */
function without(offers: LastingOffer[], { characterId, ids, eventId }: LastingClosed): LastingOffer[] {
  return offers.flatMap((offer) => {
    if (offer.characterId !== characterId) return [offer];
    if (offer.eventId === eventId) return [];
    const changes = offer.changes.filter((c) => !c.ids.some((id) => ids.includes(id)));
    if (changes.length === offer.changes.length) return [offer];
    return changes.length > 0 ? [{ ...offer, changes }] : [];
  });
}

export function LastingOfferCard({ offer, socket, onDone }: { offer: LastingOffer; socket: Pick<LastingSocket, 'emitLastingEnd'>; onDone: () => void }) {
  const { characterId, eventId, name, by, changes } = offer;
  const [chosen, setChosen] = useState(changes[0].id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = by === 'removeCurse';
  const single = changes.length === 1;
  const answer = (ids: string[]) => socket.emitLastingEnd({ characterId, eventId, by, ids });
  const end = async () => {
    setBusy(true);
    setError('');
    const answered = await answer((all ? changes : changes.filter((c) => c.id === chosen)).flatMap((c) => c.ids));
    setBusy(false);
    if (answered.ok) onDone();
    else setError(answered.error);
  };
  const skip = () => {
    void answer([]);
    onDone();
  };
  const spell = LASTING_SPELL_NAMES[by];
  return (
    <PromptCard
      title={spell}
      icon={<CastSymbol name={spell} className="size-5" />}
      aria-label={`${spell} on ${name}`}
      lead={single || all
        ? <><Who>{name}</Who> bears <What>{changes.map((c) => c.name).join(', ')}</What>.</>
        : <><Who>{name}</Who> has {changes.length} changes this spell can end. Choose one.</>}
      note={single ? `From ${changes[0].source}.` : all ? 'It ends all of them.' : undefined}
      leadAir={!single && !all}
      // The box brings a row's own air with it, so it stands 16 px from the buttons.
      row={!single && !all ? (
        <li className="pb-3">
          <Select aria-label="Which change ends" value={chosen} onChange={(e) => setChosen(e.target.value)} className={SELECT_BOX}
            optionIcon={(key, closed) => {
              const c = changes.find((x) => x.id === key)!;
              return c.ability ? nameSymbol(c.ability, { what: 'ability', size: closed ? 14 : 16 }) : lastingSymbol(c.kind, closed ? 14 : 16);
            }}>
            {changes.map((c) => <option key={c.id} value={c.id}>{`${labelOf(c)}, from ${c.source}`}</option>)}
          </Select>
        </li>
      ) : undefined}
      primary={{ label: all && !single ? 'End all' : 'End it', onClick: () => void end(), loading: busy }}
      secondary={{ label: 'Skip', onClick: skip, disabled: busy }}
    >
      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
    </PromptCard>
  );
}

/** Every waiting offer, each a table notice. Mounted once on the DM's table page (TurnPrompts.tsx TableTurnPrompts). */
export default function LastingOffers({ socket }: { socket: LastingSocket }) {
  const [offers, setOffers] = useState<LastingOffer[]>([]);
  useEffect(() => {
    const offered = (offer: LastingOffer) => setOffers((list) => [...list.filter((x) => keyOf(x) !== keyOf(offer)), offer]);
    const closed = (sent: LastingClosed) => setOffers((list) => without(list, sent));
    socket.onLastingOffer(offered);
    socket.onLastingClosed(closed);
    return () => {
      socket.off('character.lasting.offer', offered);
      socket.off('character.lasting.closed', closed);
    };
  }, [socket]);
  return (
    <>
      {offers.map((offer) => (
        <TableNotice key={keyOf(offer)} data-lasting-card>
          <LastingOfferCard key={offer.changes.map((c) => c.id).join()} offer={offer} socket={socket} onDone={() => setOffers((list) => list.filter((x) => keyOf(x) !== keyOf(offer)))} />
        </TableNotice>
      ))}
    </>
  );
}
