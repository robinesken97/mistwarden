// Added for Mistwarden on 2026-12-25.
// ============================================
// Dev only (/dev/act?cards, or one state alone with /dev/act?cards=<state>): the table's cards (combat/TableCards.tsx), the reaction card's
// choices (TurnPrompts.tsx) and the notices with a button (Toast.tsx), each state from sample events. The socket is /dev/act's: it answers
// yes and sends nothing. Lair, turning and reminder texts are invented; other names are SRD 5.1.
// ============================================

import type { ReactNode } from 'react';
import { ToastFace } from '@/components/Toast';
import { ReactionCard } from '@/components/campaign/TurnPrompts';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { CheckPromptCard, CheckRequestCard, EventCard, LairCard, LegendaryLine, TurnedCard, TurningCard, type TableCardSocket } from '@/components/campaign/combat/TableCards';
import type { ReactionOffer } from '@/types/economy';
import type { CheckPrompt, CheckState, EventPromptCard, LairNotice, UndeadTurnCard } from '@/types/tableCards';

const ok = async () => ({ ok: true as const });
const SOCKET = { requestCheck: ok, answerCheck: ok, closeCheck: ok, closeEventPrompt: ok, markLairAction: ok, resolveTurning: ok } as unknown as TableCardSocket;
const none = () => undefined;

const CHECK: CheckPrompt = { requestId: 'q1', creatureId: 'char-brann', characterId: 'char-brann', tokenId: 'brann', name: 'Brann', check: { kind: 'skill', ability: 'str', skill: 'athletics' }, label: 'Strength (Athletics) Check' };
const asked = (id: string, name: string, result: CheckState['creatures'][number]['result']) => ({ creatureId: id, characterId: null, tokenId: id, name, result });
const REQUEST: CheckState = {
  requestId: 'q1', check: { kind: 'ability', ability: 'dex' }, label: 'Dexterity Check', dc: 12, showDc: false, status: 'open', successes: 1, missing: ['fanatic', 'odo'], verdict: null,
  creatures: [asked('brann', 'Brann', { total: 17, success: true }), asked('fanatic', 'Cult Fanatic', null), asked('odo', 'Odo', null), asked('ilse', 'Ilse', { total: 8, success: false })],
};
const DONE: CheckState = { ...REQUEST, status: 'done', successes: 2, missing: [], verdict: 'success', creatures: [asked('brann', 'Brann', { total: 17, success: true }), asked('odo', 'Odo', { total: 13, success: true }), asked('ilse', 'Ilse', { total: 8, success: false })] };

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
  ['request', <CheckRequestCard request={REQUEST} socket={SOCKET} />],
  ['request-done', <CheckRequestCard request={DONE} socket={SOCKET} />],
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
  ['reaction-choice', <ReactionCard offer={OFFER} isGm={false} />],
  ['reaction-ally', <ReactionCard offer={{ ...OFFER, id: 'r7', text: "Cult Fanatic's attack hits Tamsin near you.", options: [{ key: 'feature:guard>tamsin', name: 'Warding Guard' }] }} isGm={false} />],
  ['reaction-allies', <ReactionCard offer={{ ...OFFER, id: 'r8', text: "Cult Fanatic's Fireball damages creatures near you.", options: [{ key: 'feature:guard>tamsin', name: 'Warding Guard: Tamsin' }, { key: 'feature:guard>pell', name: 'Warding Guard: Pell' }] }} isGm={false} />],
  ['reaction-attack', <ReactionCard offer={LEAVES} isGm={false} />],
  ['reaction-enters', <ReactionCard offer={{ ...LEAVES, id: 'r4', text: 'Cult Fanatic enters your reach.', options: [{ key: 'attack', name: 'Attack with Longsword' }] }} isGm={false} />],
  ['reaction-spell', <ReactionCard offer={{ ...LEAVES, id: 'r5', options: [{ key: 'attack', name: 'Attack' }, { key: 'spell', name: 'Cast a spell of 1 action at it alone' }] }} isGm={false} />],
  ['reaction-ready', <ReactionCard offer={{ ...LEAVES, id: 'r6', kind: 'ready', text: 'The door opens.', triggerTokenId: null, triggerName: null }} isGm={false} />],
  ['notice-fall', <ToastFace type="info" message="Harpy falls 30 ft: it is prone." action={{ label: 'Apply fall damage', onClick: none }} onClose={none} closeLabel="Dismiss notification" />],
  ['notice-concentration', <ToastFace type="info" message="Brann is at 0 hit points: an incapacitated creature can't concentrate. End Bless on the sheet." action={{ label: 'End concentration', onClick: none }} onClose={none} closeLabel="Dismiss notification" />],
  ['notice-identify', <ToastFace type="info" message="Identify asked on the sheet of Brann: Odd Ring." onClose={none} closeLabel="Dismiss notification" />],
];

export default function TableCardsSample({ only }: { only: string }) {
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
