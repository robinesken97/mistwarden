// Added for Mistwarden on 2026-12-23.
// ============================================
// /dev/log/stream: the new log's list on an evening of rolls, combat events and messages, two rounds, a pause and an older page,
// through hooks/useLogStream.ts itself (the server's answers are made up here, nothing is saved). Dev only.
//   ?player          Ilse's view, else the DM's
//   ?empty ?hidden   nothing yet; secret rolls only, with the eye closed
//   ?notsent ?sending  what a message does that is written with the box at the foot
//   ?n=800           that many entries in one page; `await window.logArrive()` in the console times one arriving event
//   ?sketch=talk|whisper|fail|sending|older|reroll  the states of the approved sketch (leiste-neu), handed to the list as they are
//   ?sketch=zeigen   talk and whispers with one roll between them
//   &old             with ?sketch=older: the join line is from the day before
// ============================================

import { Profiler, useEffect, useMemo, useState } from 'react';
import LogList, { type LogListProps } from '@/components/campaign/log/LogList';
import { RerollButton } from '@/components/campaign/log/useLogReroll';
import type { LogBlock, LogMessage } from '@/components/campaign/log/model';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { WIDE_TAB_LOOKS } from '@/components/campaign/sessionTabs';
import { CampaignContext, useCampaign } from '@/contexts/CampaignContext';
import { useLogStream } from '@/hooks/useLogStream';
import { api } from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { MessageType, type CampaignLogItem, type Message, type Token } from '@/types';
import { sampleEvents, sampleRolls } from './eventSample';
import { CAMPAIGN_ID, FAKE_SOCKET, Harness, PLAYER, QUERY, ago, has } from './logNotesHarness';
import { EVENING } from './logRows/samples';

// Dark as the app's default theme says it: some colours hang on the scheme (a disc's outer edge).
document.documentElement.dataset.scheme = 'dark';

const viewer = PLAYER ? 'caster' : 'gm';
// The DM may take back what is applied: the entry's menu.
const EVENTS = Object.values(sampleEvents(viewer)).map((e) => (PLAYER || e.stage !== 'applied' ? e : { ...e, undoable: true as const }));
// The sample's rolls under the harness' members, so a player's roll is known as a player's.
const MEMBER: Record<string, string> = { 'u-dm': 'dm', 'u-ilse': 'p1', 'u-odo': 'p2', 'u-brann': 'p3' };
const ROLLS = sampleRolls(viewer).map((r): ReturnType<typeof sampleRolls>[number] => ({ ...r, userId: MEMBER[r.userId ?? ''] ?? r.userId }));
const NAMES: Record<string, string> = { dm: 'Arlo', p1: 'Mara', p2: 'Tomas' };

const said = (id: string, userId: string | null, minutes: number, content: string, more: Partial<Message> = {}): CampaignLogItem => ({
  kind: 'message',
  message: {
    id, campaignId: CAMPAIGN_ID, userId, content, metadata: null, createdAt: ago(minutes), ...(userId && { user: { id: userId, displayName: NAMES[userId] } }),
    type: userId === null ? MessageType.SYSTEM : userId === 'dm' ? MessageType.GM : MessageType.PLAYER, ...more,
  },
});
const whisper = (to: string) => ({ type: MessageType.WHISPER, recipientId: to, recipient: { id: to, displayName: NAMES[to] } });

const EVENING_ITEMS: CampaignLogItem[] = [
  ...EVENTS.map((event): CampaignLogItem => ({ kind: 'event', event, rolls: ROLLS.filter((r) => r.combatEventId === event.id) })),
  ...ROLLS.filter((r) => !r.combatEventId).map((roll): CampaignLogItem => ({ kind: 'roll', roll })),
  said('m1', 'p2', 27, 'Stay close. I take the bridge.'),
  said('m2', 'dm', 26, 'Something moves under the planks.'),
  said('m3', null, 16, 'The session was paused.'),
  said('m4', null, 14, 'The session was resumed.'),
  said('m5', 'p1', 7, 'Can I slip past the Captain unseen?', whisper('dm')),
  said('m6', 'dm', 6, 'Roll Stealth. He is watching the door, and the lantern over the steps is still lit.', whisper('p1')),
  said('m7', 'p2', 1, 'Wait, the floor is wet.'),
];

const timeOf = (i: CampaignLogItem) => (i.kind === 'roll' ? i.roll.timestamp : i.kind === 'event' ? i.event.createdAt : i.message.createdAt);
const newestFirst = (items: CampaignLogItem[]) => [...items].sort((a, b) => (timeOf(a) < timeOf(b) ? 1 : -1));

/** A copy of an item under new ids, that many minutes earlier and a round before. */
function earlier(item: CampaignLogItem, suffix: string, minutes: number): CampaignLogItem {
  const before = (at: string) => new Date(Date.parse(at) - minutes * 60_000).toISOString();
  const roll = <T extends (typeof ROLLS)[number]>(r: T) => ({ ...r, id: `${r.id}${suffix}`, timestamp: before(r.timestamp), ...(r.combatEventId && { combatEventId: `${r.combatEventId}${suffix}` }) });
  if (item.kind === 'roll') return { kind: 'roll', roll: roll(item.roll) };
  if (item.kind === 'message') return { kind: 'message', message: { ...item.message, id: `${item.message.id}${suffix}`, createdAt: before(item.message.createdAt) } };
  const { event } = item;
  const re = <T extends { rollId?: string | null } | null | undefined>(sent: T): T => (sent?.rollId ? { ...sent, rollId: `${sent.rollId}${suffix}` } : sent);
  return {
    kind: 'event',
    rolls: item.rolls.map(roll),
    event: {
      ...event, id: `${event.id}${suffix}`, createdAt: before(event.createdAt), round: event.round === null ? null : Math.max(1, event.round - 1),
      roll: re(event.roll), damage: re(event.damage), targets: event.targets.map((t) => ({ ...t, roll: re(t.roll) })),
    },
  };
}

const NEWEST = newestFirst(EVENING_ITEMS);
const OLDER = newestFirst([...EVENING_ITEMS.filter((i) => i.kind !== 'message').map((i) => earlier(i, '-r1', 40)), said('m0', null, 72, 'Tamsin joined the table.')]);

const many = Number(QUERY.get('n')) || 0;
const MANY = many ? Array.from({ length: Math.ceil(many / NEWEST.length) }, (_, n) => (n === 0 ? NEWEST : NEWEST.map((i) => earlier(i, `-${n}`, 45 * n)))).flat().slice(0, many) : null;

api.getCampaignLog = async (_id, params) => {
  const secretRoll = ROLLS.find((r) => r.secret) ?? { ...ROLLS[0], secret: true };
  const items = has('empty') ? [] : has('hidden') ? [{ kind: 'roll' as const, roll: secretRoll }] : MANY ?? (params?.cursor ? OLDER : NEWEST);
  const more = !MANY && !has('empty') && !has('hidden') && !params?.cursor;
  return { items, pagination: { limit: items.length, hasMore: more, nextCursor: more ? 'older' : null } };
};

const token = (id: string, name: string, type: string, characterId?: string) => ({ id, name, type, disposition: type === 'player' ? 'friendly' : 'hostile', characterId }) as unknown as Token;
useGameStore.setState({
  tokens: Object.fromEntries([token('ilse', 'Ilse', 'player', 'c-ilse'), token('odo', 'Odo', 'player', 'c-odo'), token('brann', 'Brann', 'player', 'c-brann'), token('goblin', 'Skarn', 'npc'), token('imp', 'Imp', 'npc')].map((t) => [t.id, t])),
});

declare global {
  interface Window { logArrive?: () => Promise<{ render: number; total: number }> }
}
let rendering = 0;

function Live() {
  const log = useLogStream(CAMPAIGN_ID);
  const { setShowSecret } = log;
  useEffect(() => {
    if (has('hidden')) setShowSecret(false);
  }, [setShowSecret]);
  useEffect(() => {
    // The React work of the list, and all of it from the socket's message to the frame after.
    window.logArrive = async () => {
      const hit = NEWEST.find((i) => i.kind === 'event' && i.event.kind === 'attack');
      if (!hit || hit.kind !== 'event') throw new Error('no event to send');
      rendering = 0;
      const start = performance.now();
      FAKE_SOCKET.emit('combat.event', { ...hit.event, id: `live-${start}`, createdAt: new Date().toISOString() });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return { render: rendering, total: performance.now() - start };
    };
  }, []);
  return (
    <Profiler id="log" onRender={(_id, _phase, actual) => { rendering += actual; }}>
      <LogList {...log} onUndo={(e) => console.info('undo', e.id)} onWhisperBack={(m) => console.info('whisper back', m.id)} />
    </Profiler>
  );
}

// ── The sketch's states ──

const wrote = (key: string, name: string, time: string, text: string, more: Partial<LogMessage> = {}): LogMessage => {
  const at = new Date();
  const [h, m] = time.split(':').map(Number);
  at.setHours(h, m, 0, 0);
  return { kind: 'message', key, at: at.toISOString(), name, dm: name === CAMPAIGN_ROLE_SHORT.GM, own: false, text, whisper: null, state: { kind: 'sent' }, message: { id: key } as Message, ...more };
};
const TALK = [wrote('s1', 'Brann', '20:41', 'Stay close. I take the bridge.'), wrote('s2', CAMPAIGN_ROLE_SHORT.GM, '20:41', 'Something moves under the planks.')];
const WHISPERS = [
  wrote('s3', 'Odo', '20:42', 'Can I slip past the Captain unseen?', { whisper: { mine: true, peer: CAMPAIGN_ROLE_SHORT.GM, canReply: true } }),
  wrote('s4', CAMPAIGN_ROLE_SHORT.GM, '20:42', 'Roll Stealth. He is watching the door.', { whisper: { mine: false, peer: CAMPAIGN_ROLE_SHORT.GM, canReply: true } }),
];

/** The sample rows' clock times on the day the page is looked at. */
function onToday(at: string) {
  const then = new Date(at);
  const day = new Date();
  day.setHours(then.getHours(), then.getMinutes(), 0, 0);
  return day.toISOString();
}
const TONIGHT: LogBlock[] = EVENING.map((b) => {
  if (b.kind === 'round') return b;
  if (b.kind !== 'group') return { ...b, at: onToday(b.at) };
  return { ...b, head: b.head && { ...b.head, at: onToday(b.head.at) }, entries: b.entries.map((e) => ({ ...e, at: onToday(e.at) })) };
});

const SKETCHES: Record<string, LogBlock[]> = {
  talk: [...TONIGHT, ...TALK],
  // The owner's picture: talk and whispers with one roll between them.
  zeigen: [...TALK, ...TONIGHT.flatMap((b) => (b.kind === 'group' && b.key === 'odo-perception' ? [{ ...b, head: b.head && { ...b.head, at: TALK[1].at } }] : [])), ...WHISPERS],
  whisper: [...TONIGHT, ...TALK, ...WHISPERS],
  fail: [...TONIGHT, wrote('s5', 'Odo', '20:42', 'Wait, the floor is wet.', { own: true, state: { kind: 'notSent', reason: 'no connection' } })],
  sending: [...TONIGHT, wrote('s5', 'Odo', '20:42', 'Wait, the floor is wet.', { own: true, state: { kind: 'sending' } })],
  // `&old`: the join line is from the day before, and says which.
  older: [{ kind: 'system', key: 's0', at: ago(has('old') ? 24 * 60 : 60), text: `${QUERY.get('who') ?? 'Tamsin'} joined the table.` }, ...TONIGHT, ...TALK],
  reroll: TONIGHT,
};

function Sketch({ name }: { name: string }) {
  const blocks = SKETCHES[name] ?? SKETCHES.talk;
  const last = [...blocks].reverse().find((b) => b.kind === 'group');
  const lastEntry = last?.kind === 'group' ? last.entries[last.entries.length - 1].key : null;
  const [latest, setLatest] = useState<LogListProps['latest']>(null);
  // "Load more" is read at the top with something new below.
  useEffect(() => {
    if (name !== 'older') return;
    const t = setTimeout(() => {
      const list = document.querySelector<HTMLElement>('[data-log-scroll]');
      if (list) list.scrollTop = 0;
      setTimeout(() => setLatest({ key: 'new', own: false, secret: false }), 100);
    }, 200);
    return () => clearTimeout(t);
  }, [name]);
  return (
    <LogList
      blocks={blocks} loading={false} error={null} reload={() => {}} hasOlder={name === 'older'} loadOlder={async () => {}} loadingOlder={false}
      olderCount={0} quiet={false} latest={latest} onAtNewest={() => {}} showSecret hasSecret={false} retry={() => {}} discard={() => {}} onWhisperBack={() => {}}
      under={name === 'reroll' ? (key) => key === lastEntry && (
        <div className="flex w-full flex-col items-center gap-2 pt-2"><RerollButton /></div>
      ) : undefined}
    />
  );
}

/** The harness' campaign with a character for each player, so that messages are signed with the character's name. */
function WithCharacters({ children }: { children: React.ReactNode }) {
  const context = useCampaign();
  const value = useMemo(() => ({
    ...context,
    campaign: context.campaign && {
      ...context.campaign,
      characters: [{ id: 'c1', name: 'Ilse', userId: 'p1' }, { id: 'c2', name: 'Odo', userId: 'p2' }] as never,
      memberships: context.campaign.memberships?.map((m) => (m.userId === 'p2' ? { ...m, characterIds: ['c2'] } : m)),
    },
  }), [context]);
  return <CampaignContext.Provider value={value}>{children}</CampaignContext.Provider>;
}

export default function LogStreamDev() {
  const sketch = QUERY.get('sketch');
  // The Log's symbol is the two dice (the sketch's rail).
  const look = WIDE_TAB_LOOKS.log;
  return (
    <Harness tab="log">
      <WithCharacters>
        <main className="flex h-dvh justify-start bg-canvas">
          <section aria-label="Log" className="flex min-h-0 w-full max-w-96 flex-col bg-surface">
            <PanelHeader icon={look.icon} title="Log" />
            {sketch ? <Sketch name={sketch} /> : <Live />}
          </section>
        </main>
      </WithCharacters>
    </Harness>
  );
}
