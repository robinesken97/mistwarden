// Added for Mistwarden on 2027-01-01.
// The states of the encounter cards over the sample table (/dev/themes-table?encounter=<state>, dev only): for the DM one, three, six, hidden, new,
// failed, waiting, ready; with ?player ask, several, app. Nothing is sent: a press only goes on to the next card.

import { useState } from 'react';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import { InitiativePromptCard, InitiativeWaitCard, SpottedCard } from '@/components/campaign/combat/EncounterCards';
import type { EncounterSpottedEvent, EncounterStartAck, SpottedPair } from '@/types/encounters';

type Creature = [id: string, name: string, x: number, y: number];
/** Where each creature of the sample stands: ThemesTable puts them on the map. */
export const ENCOUNTER_CREATURES: Creature[] = [
  ['ogre', 'Ogre', 10, 5], ['gob1', 'Goblin 1', 9, 8], ['gob2', 'Goblin 2', 10, 9], ['gob3', 'Goblin 3', 11, 7], ['archer', 'Goblin Archer', 12, 9], ['wolf', 'Dire Wolf', 9, 3],
];
const PARTY: Creature[] = [['aria', 'Aria', 5, 6], ['borin', 'Borin', 6, 8], ['cael', 'Cael', 4, 8]];
const NAMES = Object.fromEntries([...ENCOUNTER_CREATURES, ...PARTY].map(([id, name]) => [id, name]));
const PLAYERS: Record<string, string> = { p1: 'Ilse', p2: 'Tomas', p3: 'Mara' };

const pair = (creature: string, character: string, over: Partial<Omit<SpottedPair, 'creature' | 'character'>> = {}, kept: Partial<SpottedPair['creature']> = {}): SpottedPair => {
  const at = (id: string) => [...ENCOUNTER_CREATURES, ...PARTY].find(([key]) => key === id)!;
  const [, , x, y] = at(creature), [, , cx, cy] = at(character);
  return {
    creature: { tokenId: creature, name: NAMES[creature], hidden: false, ...kept }, character: { tokenId: character, name: NAMES[character] },
    creatureSees: true, characterSees: true, distanceFt: Math.max(Math.abs(x - cx), Math.abs(y - cy)) * 5, isNew: false, ...over,
  };
};
const HIDDEN = { hidden: true }, FOG = { underFog: true as const }, UNSEEN = { characterSees: false };
const SIX = [
  pair('ogre', 'borin'), pair('ogre', 'aria'), pair('gob1', 'borin'), pair('gob1', 'aria'), pair('gob1', 'cael'), pair('gob2', 'borin', UNSEEN),
  pair('gob3', 'aria', { creatureSees: false }), pair('archer', 'borin', UNSEEN, HIDDEN), pair('archer', 'aria', UNSEEN, HIDDEN), pair('wolf', 'aria', UNSEEN, FOG),
];
const spotted = (pairs: SpottedPair[], surprise: Partial<EncounterSpottedEvent['surprise']> = {}): EncounterSpottedEvent => ({ encounterId: 'enc-1', mapId: 'keep', pairs, surprise: { surprised: [], unknown: [], ...surprise } });
const SPOTTED: Record<string, EncounterSpottedEvent> = {
  one: spotted([pair('gob1', 'borin')]),
  three: spotted([pair('gob1', 'borin'), pair('gob3', 'aria', { creatureSees: false }), pair('archer', 'cael', UNSEEN, HIDDEN)], { surprised: ['gob3'] }),
  six: spotted(SIX, { surprised: ['cael', 'gob3'], unknown: ['wolf'] }),
  hidden: spotted([pair('archer', 'borin', UNSEEN, HIDDEN), pair('archer', 'aria', UNSEEN, HIDDEN)], { surprised: ['aria'], byHearingOnly: ['borin'] }),
  new: spotted([pair('gob1', 'borin'), pair('gob2', 'borin'), pair('wolf', 'aria', { isNew: true })], { unknown: ['wolf'] }),
};

const missing = (ids: string[]) => ids.map((tokenId) => ({ tokenId, mapId: 'keep', name: NAMES[tokenId], userIds: { borin: ['p2'], cael: ['p3'] }[tokenId] ?? ['p1'] }));
const ROLLED = [{ tokenId: 'aria', name: 'Aria', userIds: ['p1'], value: 17 }];
const FAILED: Extract<EncounterStartAck, { ok: true }>['failed'] = [{ step: 'show', tokenIds: ['archer'], error: 'Still under the fog: reveal the fog there to show it' }];

/** The tokens the chosen state has on the map: only the creatures it tells of; the later cards follow `three`, whose archer the press has shown by then. */
export const encounterTokens = (state: string): Creature[] => ENCOUNTER_CREATURES.filter(([id]) => (SPOTTED[state] ?? SPOTTED.three).pairs.some((p) => p.creature.tokenId === id));
export const keptFromPlayers = (state: string, id: string) => (state in SPOTTED || state === 'failed') && !!(SPOTTED[state] ?? SPOTTED.three).pairs.find((p) => p.creature.tokenId === id)?.creature.hidden;

export default function EncounterSample({ state }: { state: string }) {
  const [at, setAt] = useState(state);
  const wait = (ids: string[], rolled: typeof ROLLED, failed: typeof FAILED = []) => (
    <InitiativeWaitCard missing={missing(ids)} rolled={rolled} failed={failed} nameOf={(id) => NAMES[id]} playerOf={(id) => PLAYERS[id]} onRoll={() => setAt('ready')} onAskAgain={() => undefined} onStart={() => setAt('')} />
  );
  const card = SPOTTED[at] ? <SpottedCard key={at} event={SPOTTED[at]} onStart={() => setAt('waiting')} onDismiss={() => setAt('')} />
    : at === 'waiting' ? wait(['borin', 'cael'], ROLLED)
    : at === 'failed' ? wait(['borin', 'cael'], ROLLED, FAILED)
    : at === 'ready' ? wait([], [...ROLLED, { tokenId: 'borin', name: 'Borin', userIds: ['p2'], value: 11 }, { tokenId: 'cael', name: 'Cael', userIds: ['p3'], value: 8 }])
    : at === 'ask' || at === 'app' ? <InitiativePromptCard tokens={[{ tokenId: 'aria', name: 'Aria' }]} atTable={at === 'ask'} onRoll={() => setAt('')} />
    : at === 'several' ? <InitiativePromptCard tokens={[{ tokenId: 'aria', name: 'Aria' }, { tokenId: 'owl', name: 'Owl' }, { tokenId: 'bear', name: 'Brown Bear' }]} atTable onRoll={() => setAt('')} />
    : null;
  return card && <TableNotice>{card}</TableNotice>;
}
