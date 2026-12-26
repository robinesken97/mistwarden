// Added for Mistwarden on 2026-12-26.
// ============================================
// The DM's card after Greater Restoration or Remove Curse was cast at a
// character that bears changes the spell ends (`character.lasting.offer`,
// services/lastingChanges.ts endBySpell): Greater Restoration ends the one
// chosen, Remove Curse all it ends. A table notice on PromptCard, as the push
// cards are (PushPrompts.tsx). The server keeps no offer: a DM who was away
// ends the change on the character's Effects tab.
// ============================================

import { useEffect, useState } from 'react';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import PromptCard from '@/components/ui/PromptCard';
import { Who, What } from '@/components/ui/FeedLine';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import { Select } from '@/components/ui/Input';
import { SELECT_BOX } from './npcEditor/shared';
import type { LastingEndAck, LastingOffer } from '@/types/effects';
import { LASTING_SPELL_NAMES } from '@/utils/rules/effects/lasting';

/** The table's socket, as far as these cards use it. */
export interface LastingSocket {
  onLastingOffer: (callback: (offer: LastingOffer) => void) => void;
  off: (event: string, callback: (offer: LastingOffer) => void) => void;
  emitLastingEnd: (request: { characterId: string; id?: string; by?: LastingOffer['by'] }) => Promise<LastingEndAck>;
}

const keyOf = (offer: LastingOffer) => `${offer.characterId}:${offer.by}`;

export function LastingOfferCard({ offer, socket, onDone }: { offer: LastingOffer; socket: Pick<LastingSocket, 'emitLastingEnd'>; onDone: () => void }) {
  const { characterId, name, by, changes } = offer;
  const [chosen, setChosen] = useState(changes[0].id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = by === 'removeCurse';
  const single = changes.length === 1;
  const end = async () => {
    setBusy(true);
    setError('');
    const answer = await socket.emitLastingEnd(all ? { characterId, by } : { characterId, id: chosen, by });
    setBusy(false);
    if (answer.ok) onDone();
    else setError(answer.error);
  };
  const spell = LASTING_SPELL_NAMES[by];
  return (
    <PromptCard
      title={spell}
      icon={<CastSymbol name={spell} className="size-5" />}
      aria-label={`${spell} on ${name}`}
      lead={single || all
        ? <><Who>{name}</Who> bears <What>{changes.map((c) => c.name).join(', ')}</What>.</>
        : <><Who>{name}</Who> bears {changes.length} changes it can end.</>}
      note={single ? `From ${changes[0].source}.` : all ? 'It ends all of them.' : 'It ends one. Choose which.'}
      leadAir={!single && !all}
      // The box brings a row's own air with it, so it stands 16 px from the buttons.
      row={!single && !all ? (
        <li className="pb-3">
          <Select aria-label="Which change ends" value={chosen} onChange={(e) => setChosen(e.target.value)} className={SELECT_BOX}>
            {changes.map((c) => <option key={c.id} value={c.id}>{`${c.name}, from ${c.source}`}</option>)}
          </Select>
        </li>
      ) : undefined}
      primary={{ label: all && !single ? 'End all' : 'End it', onClick: () => void end(), loading: busy }}
      secondary={{ label: 'Skip', onClick: onDone, disabled: busy }}
    >
      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
    </PromptCard>
  );
}

/** Every waiting offer, each a table notice. Mounted once on the DM's table page (TurnPrompts.tsx TableTurnPrompts). */
export default function LastingOffers({ socket }: { socket: LastingSocket }) {
  const [offers, setOffers] = useState<LastingOffer[]>([]);
  useEffect(() => {
    // A later cast on the same character replaces the card.
    const offered = (offer: LastingOffer) => setOffers((list) => [...list.filter((x) => keyOf(x) !== keyOf(offer)), offer]);
    socket.onLastingOffer(offered);
    return () => socket.off('character.lasting.offer', offered);
  }, [socket]);
  return (
    <>
      {offers.map((offer) => (
        <TableNotice key={keyOf(offer)} data-lasting-card>
          <LastingOfferCard key={offer.changes.map((c) => c.id).join()} offer={offer} socket={socket} onDone={() => setOffers((list) => list.filter((x) => x !== offer))} />
        </TableNotice>
      ))}
    </>
  );
}
