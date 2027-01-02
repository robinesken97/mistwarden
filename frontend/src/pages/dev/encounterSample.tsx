// Added for Mistwarden on 2027-01-01.
// The states of the encounter cards over the sample table (/dev/themes-table?encounter=<state>, dev only): for the DM one, three, six, hidden, new,
// failed, waiting, ready, and before a fight near, toofast, attack, join (a fight runs), night (with &strip its banner), each of the first five with &strip as the banner that opens into the card; with ?player ask, several, rolled, failed (what the players' screen shows then: nothing). Nothing is sent: a press only goes on to the next card.

import { useState } from 'react';
import { TableNotice } from '@/components/campaign/DeathSaveTurnNotice';
import { InitiativePromptCard, InitiativeWaitCard, SpottedCard, SpottedStrip } from '@/components/campaign/combat/EncounterCards';
import { AttackStrip, NearStrip, NightCard, NightStrip } from '@/components/campaign/combat/BeforeFightStrips';
import { useBeforeFight, type BeforeFight } from '@/stores/beforeFightStore';
import type { NightView } from '@/types/beforeFight';
import type { EncounterSpottedEvent, EncounterStartAck, SpottedPair, SurpriseWhy } from '@/types/encounters';
import { NO_CHANGES, nobodySurprised } from '@/utils/encounterCard';
import { tooFast } from '@/utils/beforeFight';

type Creature = [id: string, name: string, x: number, y: number];
/** Where each creature of the sample stands, a free square between any two: ThemesTable puts them on the map. */
export const ENCOUNTER_CREATURES: Creature[] = [
  ['ogre', 'Ogre', 10, 5], ['gob1', 'Goblin 1', 9, 8], ['gob2', 'Goblin 2', 11, 9], ['gob3', 'Goblin 3', 11, 7], ['archer', 'Goblin Archer', 13, 9], ['wolf', 'Dire Wolf', 9, 3],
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
  pair('ogre', 'borin'), pair('ogre', 'aria'), pair('gob1', 'borin'), pair('gob1', 'aria'), pair('gob1', 'cael'), pair('gob2', 'borin', UNSEEN, FOG),
  pair('gob3', 'aria', { creatureSees: false }), pair('archer', 'borin', UNSEEN, HIDDEN), pair('archer', 'aria', UNSEEN, HIDDEN), pair('wolf', 'aria', { creatureSees: false }),
];
/** As the server judges each: `surprise` names who notices nobody or cannot be judged, the rest notices. `total`: what the hiding ones rolled, null where nobody did. */
const spotted = (pairs: SpottedPair[], surprise: Partial<EncounterSpottedEvent['surprise']> = {}, total: number | null = 17): EncounterSpottedEvent => {
  const whole: EncounterSpottedEvent['surprise'] = { surprised: [], unknown: [], ...surprise };
  const why = (tokenId: string, others: string[]): SurpriseWhy => {
    const surprised = whole.unknown.includes(tokenId) ? null : whole.surprised.includes(tokenId);
    return {
      tokenId, surprised, reason: total === null ? 'nobodySneaks' : surprised === null ? 'unknown' : surprised ? 'noneNoticed' : 'noticed',
      opponents: others.map((id) => ({ tokenId: id, total, passive: surprised === null ? null : 12, notices: surprised === null ? null : !surprised })),
    };
  };
  const ids = (of: 'creature' | 'character') => [...new Set(pairs.map((p) => p[of].tokenId))];
  const [foes, party] = [ids('creature'), ids('character')];
  return { encounterId: 'enc-1', mapId: 'keep', pairs, surprise: whole, surpriseWhy: [...foes.map((id) => why(id, party)), ...party.map((id) => why(id, foes))] };
};
const SPOTTED: Record<string, EncounterSpottedEvent> = {
  one: spotted([pair('gob1', 'borin')], {}, null),
  three: spotted([pair('gob1', 'borin'), pair('gob3', 'aria', { creatureSees: false }), pair('archer', 'cael', UNSEEN, HIDDEN)], { surprised: ['gob3'] }),
  six: spotted(SIX, { surprised: ['gob3'], unknown: ['wolf'] }),
  hidden: spotted([pair('archer', 'borin', UNSEEN, HIDDEN), pair('archer', 'aria', UNSEEN, HIDDEN)], { surprised: ['aria'], byHearingOnly: ['borin'] }),
  join: { ...spotted([pair('gob1', 'borin'), pair('archer', 'aria', UNSEEN, HIDDEN)], { surprised: ['gob1'] }), duringFight: true },
  new: spotted([pair('gob1', 'borin'), pair('gob2', 'borin'), pair('wolf', 'aria', { creatureSees: false, isNew: true })], { unknown: ['wolf'] }),
};

const missing = (ids: string[]) => ids.map((tokenId) => ({ tokenId, mapId: 'keep', name: NAMES[tokenId], userIds: { borin: ['p2'], cael: ['p3'] }[tokenId] ?? ['p1'] }));
const ROLLED = [{ tokenId: 'aria', name: 'Aria', userIds: ['p1'], value: 17 }];
const CREATURES = [['gob1', 15], ['gob3', 15], ['archer', 9]].map(([id, value]) => ({ tokenId: id as string, name: NAMES[id], value: value as number }));
const FAILED: Extract<EncounterStartAck, { ok: true }>['failed'] = [{ step: 'show', tokenIds: ['archer'], error: 'Still under the fog: reveal the fog there to show it' }];

const NIGHT: NightView = { restMinutes: 480, restedMinutes: 180, brokenMinutes: 0, by: { text: '3 wolves', creatures: [{ count: 3, name: 'Wolf' }] }, awake: [{ characterId: 'char-borin', name: 'Borin' }], asleep: [{ characterId: 'char-aria', name: 'Aria' }, { characterId: 'char-cael', name: 'Cael' }] };
const PACES: Record<string, BeforeFight['pace']> = {
  fast: { pace: 'fast', passivePerceptionModifier: -5, canUseStealth: false }, normal: { pace: 'normal', passivePerceptionModifier: 0, canUseStealth: false }, slow: { pace: 'slow', passivePerceptionModifier: 0, canUseStealth: true },
};
/** ?pace=fast|normal|slow, ?hiding: the party and two goblins hide, ?canwatch: who can stand watch (the long rest's window). */
export function sampleBefore(q: URLSearchParams) {
  useBeforeFight.setState({
    pace: PACES[q.get('pace') ?? ''] ?? null,
    ...(q.has('canwatch') && { canWatch: [...NIGHT.awake, ...NIGHT.asleep] }),
    ...(q.get('canwatch') === 'broken' && { night: NIGHT }),
    ...(q.has('hiding') && { hiding: { mapId: 'keep', hidden: [['aria', 17], ['borin', 9], ['cael', 21], ['gob1', 14], ['gob3', 12]].map(([tokenId, total]) => ({ tokenId: tokenId as string, total: total as number })) } }),
  });
}

const OWN = [{ tokenId: 'aria', name: 'Aria', adds: 'Bonus +3' }, { tokenId: 'owl', name: 'Owl', adds: 'Bonus +1' }, { tokenId: 'bear', name: 'Brown Bear', adds: 'No bonus' }];

/** The tokens the chosen state has on the map: only the creatures it tells of; the later cards follow `three`, whose archer the press has shown by then. */
export const encounterTokens = (state: string): Creature[] => ENCOUNTER_CREATURES.filter(([id]) => (SPOTTED[state] ?? SPOTTED.three).pairs.some((p) => p.creature.tokenId === id));
export const keptFromPlayers = (state: string, id: string) => (state in SPOTTED || state === 'failed') && !!(SPOTTED[state] ?? SPOTTED.three).pairs.find((p) => p.creature.tokenId === id)?.creature.hidden;

export default function EncounterSample({ state, player, strip }: { state: string; player: boolean; strip: boolean }) {
  // The player beside the DM's failed start has rolled and is told nothing of it.
  const [at, setAt] = useState(player && state === 'failed' ? 'rolled' : state);
  const [looked, setLooked] = useState(!strip);
  const [changes, setChanges] = useState(NO_CHANGES);
  const wait = (ids: string[], rolled: typeof ROLLED, failed: typeof FAILED = []) => (
    <InitiativeWaitCard missing={missing(ids)} rolled={rolled} creatures={CREATURES} failed={failed} surprised={['gob3']} judged={['gob3']} nameOf={(id) => NAMES[id]} playerOf={(id) => PLAYERS[id]} onRoll={() => setAt('ready')} onRetry={() => setAt('waiting')} onCallOff={() => setAt('')} onStart={() => setAt('')} />
  );
  const spot = SPOTTED[at] && { event: SPOTTED[at], nobody: nobodySurprised(SPOTTED[at]), onStart: () => setAt('waiting'), onDismiss: () => setAt('') };
  if (spot && !looked) return <SpottedStrip {...spot} onLook={() => setLooked(true)} />;
  const over = () => setAt('');
  if (at === 'near' || at === 'toofast') return <NearStrip event={{ encounterId: 'n', mapId: 'keep', groups: [{ creatures: ['gob1', 'gob2', 'gob3'].map((id) => ({ tokenId: id, name: NAMES[id], hidden: false })), nearestFt: 60, isNew: true }] }} tooFast={at === 'toofast' ? tooFast(PACES.fast) : undefined} onDismiss={over} onAsk={over} />;
  if (at === 'attack') {
    const event = { mapId: 'keep', attacker: { tokenId: 'aria', name: 'Aria' }, target: { tokenId: 'gob1', name: NAMES.gob1 }, surprise: { surprised: ['gob1'], unknown: [] }, surpriseWhy: [] };
    return <AttackStrip event={event} nobody="" onDismiss={over} onStart={() => setAt('waiting')} />;
  }
  if (at === 'night' && !looked) return <NightStrip night={NIGHT} onDismiss={over} onLook={() => setLooked(true)} onResume={over} onFight={() => setAt('waiting')} />;
  const card = at === 'night' ? <NightCard night={NIGHT} onResume={over} onFight={() => setAt('waiting')} onEnd={over} onWake={() => undefined} onDismiss={over} />
    : spot ? <SpottedCard key={at} {...spot} changes={changes} onChange={setChanges} />
    : at === 'waiting' ? wait(['borin', 'cael'], ROLLED)
    : at === 'failed' ? wait(['borin', 'cael'], ROLLED, FAILED)
    : at === 'ready' ? wait([], [...ROLLED, { tokenId: 'borin', name: 'Borin', userIds: ['p2'], value: 11 }, { tokenId: 'cael', name: 'Cael', userIds: ['p3'], value: 8 }])
    : at === 'ask' ? <InitiativePromptCard key={at} tokens={OWN.slice(0, 1)} onRoll={() => setAt('rolled')} onClose={() => setAt('')} />
    : at === 'rolled' ? <InitiativePromptCard key={at} tokens={[{ ...OWN[0], value: 17 }]} onRoll={() => undefined} onClose={() => setAt('')} />
    : at === 'several' ? <InitiativePromptCard tokens={OWN} onRoll={() => setAt('')} onClose={() => setAt('')} />
    : null;
  return card && <TableNotice>{card}</TableNotice>;
}
