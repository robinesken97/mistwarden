// Added for Mistwarden on 2026-12-25.
// ============================================
// Dev only (/dev/act?cards, or one state alone with /dev/act?cards=<state>): the table's cards (combat/TableCards.tsx), the reaction card's
// choices (TurnPrompts.tsx) and the notices with a button (Toast.tsx), each state from sample events. The socket is /dev/act's: it answers
// yes and sends nothing. Lair, turning and reminder texts are invented; other names are SRD 5.1.
// ============================================

import { useEffect, type ReactNode } from 'react';
import { ToastFace } from '@/components/Toast';
import { ReactionCard } from '@/components/campaign/TurnPrompts';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { SearchCard } from '@/components/campaign/combat/CheckOutcomes';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import { BurnCard, FallCard, SavesDueCard, CheckPromptCard, CheckRequestCard, EventCard, LairCard, LegendaryLine, TurnedCard, TurningCard, type TableCardSocket } from '@/components/campaign/combat/TableCards';
import { useGameStore } from '@/stores/gameStore';
import { useTableCards, type DueSave, type ToldEvent } from '@/stores/tableCardsStore';
import type { MapArea } from '@/types/areas';
import type { ReactionOffer } from '@/types/economy';
import type { CheckOutcome, CheckPrompt, CheckState, EventPromptCard, LairNotice, UndeadTurnCard } from '@/types/tableCards';

const ok = async () => ({ ok: true as const });
const SOCKET = { requestCheck: ok, answerCheck: ok, closeCheck: ok, closeEventPrompt: ok, markLairAction: ok, resolveTurning: ok, grantDie: ok, setTrapState: ok, showDoor: ok, disarmTrap: ok, advanceAffliction: ok, fall: async () => ({ ok: true as const, fallId: 'f1' }), clearStealth: ok, on: () => {}, off: () => {} } as unknown as TableCardSocket;
const none = () => undefined;

const CHECK: CheckPrompt = { requestId: 'q1', creatureId: 'char-brann', characterId: 'char-brann', tokenId: 'brann', name: 'Brann', check: { kind: 'skill', ability: 'str', skill: 'athletics' }, label: 'Strength (Athletics) Check' };
const asked = (id: string, name: string, result: CheckState['creatures'][number]['result']) => ({ creatureId: id, characterId: null, tokenId: id, name, result });
const REQUEST: CheckState = {
  requestId: 'q1', check: { kind: 'ability', ability: 'dex' }, label: 'Dexterity Check', dc: 12, showDc: false, status: 'open', successes: 1, missing: ['fanatic', 'odo'], verdict: null,
  creatures: [asked('brann', 'Brann', { total: 17, success: true }), asked('fanatic', 'Cult Fanatic', null), asked('odo', 'Odo', null), asked('ilse', 'Ilse', { total: 8, success: false })],
};
const DONE: CheckState = { ...REQUEST, status: 'done', successes: 2, missing: [], verdict: 'success', creatures: [asked('brann', 'Brann', { total: 17, success: true }), asked('odo', 'Odo', { total: 13, success: true }), asked('ilse', 'Ilse', { total: 8, success: false })] };

const PERCEPTION = { check: { kind: 'skill', ability: 'wis', skill: 'perception' }, label: 'Wisdom (Perception) Check' } as const;
/** A search's result: what each creature's check came to. */
const found = (requestId: string, outcomes: Array<[id: string, name: string, total: number, outcome: CheckOutcome, success?: boolean]>, more: Partial<CheckState> = {}): CheckState => ({
  ...DONE, ...PERCEPTION, requestId, dc: null, verdict: null, successes: null, creatures: outcomes.map(([id, name, total, outcome, success = null]) => ({ ...asked(id, name, { total, success }), outcome })), ...more,
});
const PIT = { id: 'pit', label: 'Spiked pit', audience: 'GM', detectDc: 15, disableDc: 13, triggers: [] } as unknown as MapArea;
const AGAINST: CheckOutcome = { kind: 'contest', result: 'won', against: { creatureId: 'fanatic', name: 'Cult Fanatic', total: 9 } };

const due = (name: string, tokenId: string, ...saves: DueSave[]): [string, ToldEvent] => [`Save due:${tokenId}`, { effect: 'Save due', text: `${name}: save due.`, tokenId, saves }];
const FEVER: DueSave = { effectId: 'e1', affliction: 'cackle-fever', name: 'Cackle Fever', ability: 'con', dc: 13, count: 1, hidden: true };
const TINCTURE: DueSave = { effectId: 'e2', affliction: 'pale-tincture', name: 'Pale Tincture', ability: 'con', dc: 16, count: 2, hidden: false };
const PLAGUE: DueSave = { ...FEVER, effectId: 'e3', affliction: 'sewer-plague', name: 'Sewer Plague', dc: 11 };
const DUE = [due('Brann', 'brann', FEVER), due('Odo', 'odo', TINCTURE), due('Ilse', 'ilse', PLAGUE)];
const ROLLED = [
  due('Brann', 'brann', { ...FEVER, count: 0, total: 15, passed: true, text: 'The DC drops by 4 to 9.' }), due('Odo', 'odo', { ...TINCTURE, count: 0, total: 8, passed: false, text: 'Failed save. It takes 1d6 poison damage.' }),
  due('Ilse', 'ilse', PLAGUE),
];
/** Saves that do roll: each fails, and the card goes on to its result. */
const FAILS = { advanceAffliction: async ({ id }: { id: string }) => ({ ok: true as const, id, recovered: false, save: { total: 8, passed: false }, text: ['Failed save. It takes 1d6 poison damage.'] }) } as unknown as TableCardSocket;
function LiveSaves() {
  const told = useTableCards((s) => s.told);
  useEffect(() => { useTableCards.setState({ told: Object.fromEntries(DUE) }); return () => useTableCards.setState({ told: {} }); }, []);
  return <SavesDueCard told={Object.entries(told)} socket={FAILS} atTable={false} onClose={none} />;
}
const burning = (minutesLeft: number): ToldEvent => ({ effect: 'Burn time', text: minutesLeft ? `Brann: the torch goes out in ${minutesLeft} minutes.` : 'Brann: the torch has burned out.', characterId: 'char-brann', burning: { characterId: 'char-brann', gear: 'torch', minutesLeft } });

const falls = (more: object = {}): ToldEvent => ({ effect: 'Falling', text: 'Skeleton falls 30 ft: it is prone.', tokenId: 'skeleton', fall: { id: 'f1', expression: '3d6', ...more } });

const EVENT: EventPromptCard = { id: 'p1', labels: ['Lingering injury'], who: { name: 'Brann', characterId: 'char-brann' }, save: { ability: 'con', dc: 15 }, tableId: 't1', note: 'On a fail, roll on the injury table.' };
const ARRIVED: EventPromptCard = { id: 'p3', labels: ['Lantern Warden'], who: { name: 'Skeleton', tokenId: 'skeleton', mapId: 'm1' }, note: '+6 hit points, +3 damage, attacks count as magical', boons: { mapId: 'm1', tokenIds: ['skeleton'] } };
const EVENTS: EventPromptCard = {
  ...EVENT, id: 'p2', labels: ['Lingering injury', 'Morale'],
  entries: [{ label: 'Lingering injury', save: { ability: 'con', dc: 15 }, tableId: 't1', note: 'On a fail, roll on the injury table.' }, { label: 'Morale', save: { ability: 'wis' } }],
};

const LAIR: LairNotice['lairs'][number] = {
  tokenId: 'fanatic', mapId: 'm1', name: 'Emberwyrm', used: null, usedLast: 'Smoke fills the hall until the next round.',
  lairActions: [{ name: 'Lair Actions', description: 'On initiative count 20 the lair does one of these:\n- Smoke fills the hall until the next round.\n- The floor shakes, and loose stones fall from the roof.\n- Embers burst from the forge.' }],
};

const TURNING: UndeadTurnCard = {
  id: 'u1', mode: 'suggest', mapId: 'm1', clericTokenId: 'brann', clericName: 'Brann', dc: 14,
  targets: [
    { tokenId: 'skeleton', name: 'Skeleton', challengeRating: '1/4', destroyedOnFail: true },
    { tokenId: 'ghoul', name: 'Ghoul', challengeRating: '1', destroyedOnFail: false, advantage: 'Turning Defiance' },
    { tokenId: 'wight', name: 'Wight', challengeRating: '3', destroyedOnFail: false },
  ],
};

const OFFER: ReactionOffer = {
  id: 'r1', kind: 'event', eventId: 'ev', reactorTokenId: 'brann', mapId: 'm1', reactorName: 'Brann', triggerTokenId: 'fanatic', triggerName: 'Cult Fanatic', text: "Cult Fanatic's attack hits you.", mode: 'auto', expiresAt: null,
  options: [{ key: 'spell:shield', name: 'Shield', slotLevels: [1, 2] }, { key: 'feature:uncanny dodge', name: 'Uncanny Dodge' }],
};
const LEAVES: ReactionOffer = { ...OFFER, id: 'r2', kind: 'opportunityAttack', eventId: undefined, text: 'Cult Fanatic leaves your reach.', options: undefined };

const STATES: Array<[string, ReactNode]> = [
  ['check', <CheckPromptCard prompt={CHECK} socket={SOCKET} atTable={false} />],
  ['check-dc', <CheckPromptCard prompt={{ ...CHECK, dc: 13, check: { kind: 'save', ability: 'dex' }, label: 'Dexterity Save' }} socket={SOCKET} atTable />],
  ['check-helped', <CheckPromptCard prompt={{ ...CHECK, ...PERCEPTION, helped: true, d20: { mode: 'advantage' } }} socket={SOCKET} atTable={false} />],
  ['check-table', <CheckPromptCard prompt={{ ...CHECK, ...PERCEPTION, helped: true, d20: { mode: 'advantage' } }} socket={SOCKET} atTable />],
  ['request', <CheckRequestCard request={REQUEST} socket={SOCKET} />],
  ['request-done', <CheckRequestCard request={DONE} socket={SOCKET} />],
  ['found-trap', <CheckRequestCard request={found('q-pit', [['brann', 'Brann', 17, { kind: 'trap', found: true, areaId: 'pit', mapId: 'm1', name: 'Spiked pit' }, true], ['odo', 'Odo', 8, { kind: 'trap', found: false }, false]], { dc: 15, successes: 1 })} socket={SOCKET} />],
  ['found-hidden', <CheckRequestCard request={found('q-hid', [['brann', 'Brann', 17, { kind: 'hidden', found: true, creatures: [{ tokenId: 'skeleton', name: 'Skeleton', stealth: 12, found: true }, { tokenId: 'ghoul', name: 'Ghoul', stealth: 19, found: false, light: 'dim' }] }]])} campaignId="dev" socket={SOCKET} />],
  ['contest', <CheckRequestCard request={found('q-con', [['brann', 'Brann', 17, AGAINST]], { check: REQUEST.check, label: 'Dexterity Check', creatures: [{ ...asked('brann', 'Brann', { total: 17, success: null }), outcome: AGAINST }, { ...asked('fanatic', 'Cult Fanatic', { total: 9, success: null }), against: true }] })} socket={SOCKET} />],
  // "Roll for Cult Fanatic" is refused: its bonus is typed in its own row.
  ['contest-own', <CheckRequestCard request={found('q-own', [], { status: 'open', check: REQUEST.check, label: 'Dexterity Check', missing: ['fanatic'], creatures: [asked('brann', 'Brann', { total: 17, success: null }), { ...asked('fanatic', 'Cult Fanatic', null), against: true }] })} socket={{ ...SOCKET, answerCheck: async () => ({ ok: false as const, error: 'Cult Fanatic has no bonus to read for this: the DM can give one' }) }} />],
  ['disarm', <CheckRequestCard request={found('q-dis', [['brann', 'Brann', 17, { kind: 'disarm', success: true, applied: false, areaId: 'pit', disarm: { areaId: 'pit', tokenId: 'brann', total: 17, how: 'tools', setsOff: false, requestId: 'q-dis' } }, true]], { check: { kind: 'tool', ability: 'dex', tool: 'thieves' }, label: "Thieves' Tools Check", dc: 13, successes: 1 })} socket={SOCKET} />],
  ['search', <SearchCard event={{ effect: 'Search', text: 'Brann searches: 17.', characterId: 'char-brann', outcome: { kind: 'hidden', found: true, creatures: [{ tokenId: 'skeleton', name: 'Skeleton', stealth: 12, found: true }] } }} socket={SOCKET} campaignId="dev" onClose={none} />],
  ['burn-low', <BurnCard event={burning(10)} onClose={none} />],
  ['burn-out', <BurnCard event={burning(0)} onClose={none} />],
  ['fall', <FallCard event={falls()} socket={SOCKET} onClose={none} />],
  ['fall-table', <FallCard event={falls({ types: true })} socket={SOCKET} onClose={none} />],
  ['fall-short', <FallCard event={falls({ expression: null })} socket={SOCKET} onClose={none} />],
  ['saves-due', <SavesDueCard told={DUE} socket={SOCKET} atTable={false} onClose={none} />],
  ['saves-rolled', <SavesDueCard told={ROLLED} socket={SOCKET} atTable={false} onClose={none} />],
  ['saves-live', <LiveSaves />],
  ['saves-one', <SavesDueCard told={DUE.slice(0, 1)} socket={SOCKET} atTable={false} onClose={none} />],
  ['saves-by-hand', <SavesDueCard told={DUE.slice(0, 1).map(([key, event]) => [key, { ...event, saves: event.saves!.slice(0, 1).map((s) => ({ ...s, byHand: true })) }] as (typeof DUE)[number])} socket={SOCKET} atTable={false} onClose={none} />],
  ['saves-table', <SavesDueCard told={DUE.slice(0, 2)} socket={SOCKET} atTable onClose={none} />],
  ['reminder', <EventCard card={EVENT} socket={SOCKET} campaignId="dev" />],
  ['summoned', <EventCard card={ARRIVED} socket={SOCKET} campaignId="dev" />],
  ['reminder-two', <EventCard card={EVENTS} socket={SOCKET} campaignId="dev" />],
  ['reminder-more', <EventCard card={{ id: 'p3', labels: [], who: null, more: 4 }} socket={SOCKET} campaignId="dev" />],
  ['lair', <LairCard lair={LAIR} held socket={SOCKET} onClose={none} />],
  ['lair-words', <LairCard lair={{ ...LAIR, lairActions: [], usedLast: null }} held={false} socket={SOCKET} onClose={none} />],
  ['legendary', <LegendaryLine notice={{ creatures: [{ tokenId: 'fanatic', mapId: 'm1', name: 'Emberwyrm', left: 2 }, { tokenId: 'x', mapId: 'm1', name: 'Vampire', left: 3 }] }} onClose={none} />],
  ['turning', <TurningCard card={TURNING} socket={SOCKET} />],
  ['turning-by-hand', <TurningCard card={{ ...TURNING, id: null, mode: 'manual', feature: 'Turn the Unholy' }} socket={SOCKET} />],
  ['turning-none', <TurningCard card={{ ...TURNING, id: null, targets: [] }} socket={SOCKET} />],
  ['turned', <TurnedCard onClose={none} told={{ mapId: 'm1', clericTokenId: 'brann', dc: 14, results: [
    { tokenId: 'skeleton', name: 'Skeleton', outcome: 'destroyed', total: 6 }, { tokenId: 'ghoul', name: 'Ghoul', outcome: 'turned', total: 11 },
    { tokenId: 'wight', name: 'Wight', outcome: 'stands', total: 17 }, { tokenId: 'shade', name: 'Shadow', outcome: 'byHand', total: null, note: 'Make its Wisdom saving throw by hand, DC 14' }] }} />],
  ['turned-player', <TurnedCard onClose={none} told={{ mapId: 'm1', clericTokenId: 'brann', results: [{ tokenId: 'fanatic', outcome: 'turned' }] }} />],
  ['reaction-one', <ReactionCard offer={{ ...OFFER, id: 'r3', options: [OFFER.options![0]] }} isGm={false} />],
  ['reaction-typed', <ReactionCard offer={{ ...OFFER, id: 'r9', text: "You failed the save against Cult Fanatic's Hold Person.", options: [{ key: 'feature:indomitable', name: 'Indomitable', typed: true }] }} isGm={false} />],
  ['reaction-choice', <ReactionCard offer={OFFER} isGm={false} />],
  ['reaction-ally', <ReactionCard offer={{ ...OFFER, id: 'r7', text: "Cult Fanatic's attack hits Tamsin near you.", options: [{ key: 'feature:guard>tamsin', name: 'Warding Guard' }] }} isGm={false} />],
  ['reaction-allies', <ReactionCard offer={{ ...OFFER, id: 'r8', text: "Cult Fanatic's Fireball damages creatures near you.", options: [{ key: 'feature:guard>tamsin', name: 'Warding Guard: Tamsin' }, { key: 'feature:guard>pell', name: 'Warding Guard: Pell' }] }} isGm={false} />],
  ['reaction-form', <ReactionCard offer={{ ...OFFER, id: 'r10', reactorTokenId: 'korga', reactorName: 'Korga', title: 'Wild Weapons', text: 'Wild Weapons: which weapon?', triggerTokenId: null, triggerName: null, free: true, options: [{ key: 'fangs', name: 'Fangs' }, { key: 'claws', name: 'Claws' }, { key: 'tail', name: 'Tail' }] }} isGm={false} />],
  ['reaction-table', <ReactionCard offer={{ ...OFFER, id: 'r11', reactorTokenId: 'korga', reactorName: 'Korga', title: 'Wild Luck', text: 'Wild Luck: roll 1d8 on its table?', triggerTokenId: null, triggerName: null, free: true, options: [{ key: 'Wild Luck', name: 'Wild Luck', dice: '1d8' }] }} isGm={false} />],
  ['reaction-die', <ReactionCard offer={{ ...OFFER, id: 'r12', options: [{ key: 'die:0:bardic inspiration', name: 'Bardic Inspiration: d8 on Armor Class', dice: '1d8' }] }} isGm={false} />],
  ['reaction-attack', <ReactionCard offer={LEAVES} isGm={false} />],
  ['reaction-enters', <ReactionCard offer={{ ...LEAVES, id: 'r4', text: 'Cult Fanatic enters your reach.', options: [{ key: 'attack', name: 'Attack with Longsword' }] }} isGm={false} />],
  ['reaction-spell', <ReactionCard offer={{ ...LEAVES, id: 'r5', options: [{ key: 'attack', name: 'Attack' }, { key: 'spell', name: 'Cast a spell of 1 action at it alone' }] }} isGm={false} />],
  ['reaction-ready', <ReactionCard offer={{ ...LEAVES, id: 'r6', kind: 'ready', text: 'The door opens.', triggerTokenId: null, triggerName: null }} isGm={false} />],
  ['notice-fall', <ToastFace type="info" message="Harpy fell 30 ft: 11 bludgeoning damage, prone." action={{ label: 'Take back', onClick: none }} onClose={none} closeLabel="Dismiss notification" />],
  ['notice-concentration', <ToastFace type="info" message="Brann is at 0 hit points: an incapacitated creature can't concentrate. End Bless on the sheet." action={{ label: 'End concentration', onClick: none }} onClose={none} closeLabel="Dismiss notification" />],
  ['notice-identify', <ToastFace type="info" message="Identify asked on the sheet of Brann: Odd Ring." onClose={none} closeLabel="Dismiss notification" />],
];

export default function TableCardsSample({ only }: { only: string }) {
  useEffect(() => {
    useAreasOnScreen.setState({ areas: [PIT] });
    const hidden = (id: string, name: string) => ({ id, name, type: 'NPC', disposition: 'hostile', visible: false });
    useGameStore.setState((s) => ({ tokens: { ...s.tokens, skeleton: hidden('skeleton', 'Skeleton'), ghoul: hidden('ghoul', 'Ghoul') } as never, tokensMapId: 'm1' }));
  }, []);
  // A table notice stands over the page: the legendary line shows only on its own address.
  const shown = STATES.filter(([name]) => !only || name === only).map(([name, card]) => [name, name === 'legendary' && !only ? null : card] as const);
  return (
    <div className="grid grid-cols-1 items-start gap-6 min-[820px]:grid-cols-2 min-[1440px]:grid-cols-3">
      {shown.map(([name, card]) => (
        <section key={name} data-card-state={name} className="flex flex-col gap-3">
          <a className="text-sm text-ink-muted underline" href={`/dev/act?cards=${name}`}>{name}</a>
          {card}
        </section>
      ))}
      {/* The one line of the legendary actions is a table notice: it needs the table's place for them. */}
      <TableNoticeHost />
    </div>
  );
}
