// Added for Mistwarden on 2026-12-15.
// ============================================
// The chat and the play page's roll log with sample data, for ui-check and
// the panel waves: a dev-only route (/dev/log/*, App.tsx, never in a
// production build). The real ChatPanel in the rail (wide) or the dock
// (below 1024 px), the real PlayRollLog in the play page's frame. Requests
// and the socket are answered here (logNotesHarness.tsx); nothing is sent.
//
// ChatPanel reads the campaign id from its route, so the page draws it under
// a Routes of its own: /dev/log is the chat of the sample campaign "dev".
//
// Chat states (combine with &):
//   (none)      GM, 14 messages, an earlier page on the server (Load More)
//   ?player     Ilse's view (no eraser)
//   ?empty      no messages
//   ?loading    history never arrives (skeleton)
//   ?error      history fails (error line, empty list)
//   ?long       60 messages, long names and a long word that must wrap
//   ?sending    typed and sent, the server never answers (Sending)
//   ?notsent    typed and sent, the server refuses (Not sent, Retry, Discard)
//   ?cooldown   a message sent, the cooldown running (Wait line, disabled box)
//   ?to=gm|player   the To list set (the lock line under the box)
//   ?typing=whisper|long   text typed in the box: a /w line, the length warning
//   ?clear      the GM's eraser pressed (confirm dialog)
//   ?newbelow   scrolled up, a message arrives (Jump to newest)
// Play log: ?play, then
//   ?play&open  the list open; &empty none; &problem the bar's alert line; &clear the Clear button; &long 50 entries;
//   &half the open list as 50dvh on a phone (the branch's own is as tall as the screen allows, minus 9rem);
//   &five the five rolls of RailDice's ?s=five (the side-by-side with the Dice panel);
//   &events combat events between ordinary rolls, as the GM is sent them (&events=caster, target or onlooker: as that player is); &attack=head the variant with an attack's d20 in the head;
//   &types the rolls of its ?s=types and a cast: every shape of the right column
// Names: invented.
// ============================================

import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import { MessageType, type DiceRolledEvent, type Message, type MessageHistoryPage } from '@/types';
import api from '@/services/api';
import ChatPanel from '@/components/campaign/ChatPanel';
import { PlayRollLog } from '@/components/character/play/PlayRollLog';
import type { PlayLogEntry } from '@/components/character/play/usePlayRolls';
import { lineText } from '@/utils/logLine';
import { FIVE_ROLLS, LOG_TYPES } from './RailDice';
import { SAMPLE_VIEWERS, sampleEvents, sampleRolls } from './eventSample';
import { ago, button, CAMPAIGN_ID, FAKE_SOCKET, Harness, has, ME, PanelFrame, QUERY, type, useDrive, wait, waitFor } from './logNotesHarness';

const msg = (id: string, userId: string | null, name: string | null, type: MessageType, content: string, minutes: number, extra: Partial<Message> = {}): Message => ({
  id, campaignId: CAMPAIGN_ID, userId, user: name ? { id: userId ?? '', displayName: name } : undefined, type, content, metadata: null, createdAt: ago(minutes), ...extra,
});

const LONG_WORD = 'Supercalifragilisticexpialidocious-and-then-some-more-letters-without-any-break-at-all';

/** Oldest first; the server's page is this reversed. */
const FILLED: Message[] = [
  msg('s1', null, null, MessageType.SYSTEM, 'The session has started.', 95, { metadata: { action: 'session.started' } }),
  msg('m1', 'p2', 'Tomas', MessageType.PLAYER, 'Anyone else hear that scratching behind the door?', 90),
  msg('m2', 'p3', 'Mara', MessageType.PLAYER, 'Yes. I would rather not open it first.', 88),
  msg('m3', 'dm', 'Arlo', MessageType.GM, 'The scratching stops. Something heavy shifts on the other side, and dust sifts down from the lintel.', 85),
  msg('m4', 'p1', 'Ilse', MessageType.PLAYER, 'I put my ear to the wood and listen. Tamsin is quiet about it.', 80),
  msg('m5', 'p3', 'Mara', MessageType.WHISPER, 'Psst. I think the lock is trapped, do not let Tomas near it.', 70, { recipientId: ME.id, recipient: { id: ME.id, displayName: ME.displayName } }),
  msg('m6', ME.id, ME.displayName, MessageType.WHISPER, 'Understood. I will take a look from the side.', 68, { recipientId: 'p3', recipient: { id: 'p3', displayName: 'Mara' } }),
  msg('m7', 'p1', 'Ilse', MessageType.WHISPER, 'Anything odd about the hinges, Arlo?', 60, { recipientId: 'dm', recipient: { id: 'dm', displayName: 'Arlo' } }),
  msg('m8', 'dm', 'Arlo', MessageType.WHISPER, 'They are oiled. Someone uses this door every day.', 58, { recipientId: 'p1', recipient: { id: 'p1', displayName: 'Ilse' } }),
  msg('m9', 'p2', 'Tomas', MessageType.PLAYER, `${LONG_WORD} is what the old sign over the door says, in case that helps anyone.`, 40),
  msg('s2', null, null, MessageType.SYSTEM, 'The session is paused.', 30, { metadata: { action: 'session.paused' } }),
  msg('s3', null, null, MessageType.SYSTEM, 'The session has resumed.', 25, { metadata: { action: 'session.resumed' } }),
  msg('m10', 'p1', 'Ilse', MessageType.PLAYER, 'Ready when you are.', 4),
  msg('m11', 'dm', 'Arlo', MessageType.GM, 'The lock clicks. Roll initiative.', 1),
];

const NAMES: Array<[string, string]> = [['p1', 'Ilse'], ['p2', 'Tomas the Unbelievably Persistent Keeper of the Third Lantern'], ['p3', 'Mara'], ['dm', 'Arlo']];
const LONG: Message[] = Array.from({ length: 60 }, (_, i) => {
  const [id, name] = NAMES[i % NAMES.length];
  const text = i % 7 === 0 ? `${LONG_WORD} ${LONG_WORD}` : i % 5 === 0 ? 'A longer message that has to wrap over several lines of the narrow column, with a few more words to be sure.' : `Message number ${i + 1}.`;
  return msg(`l${i}`, id, name, id === 'dm' ? MessageType.GM : MessageType.PLAYER, text, 200 - i * 3);
});

const messages = has('empty') || has('loading') || has('error') ? [] : has('long') ? LONG : FILLED;
const stub = api as unknown as Record<string, unknown>;
stub.getMessages = (): Promise<MessageHistoryPage> => {
  if (has('loading')) return new Promise(() => {});
  if (has('error')) return Promise.reject(new Error('Could not reach the server.'));
  return Promise.resolve({ messages: [...messages].reverse(), pagination: { limit: 50, hasMore: !has('empty'), nextCursor: has('empty') ? null : 'older' } });
};
stub.clearJoinLeaveMessages = async () => ({ message: 'ok', deleted: 0 });

/** What the box is given by `?typing`. */
const TYPED: Record<string, string> = {
  whisper: '/w Mara I think the lock is trapped, ',
  long: 'x'.repeat(1850),
};

function Chat() {
  useDrive(async () => {
    const box = await waitFor(() => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Chat message"]'));
    if (!box) return;
    const to = QUERY.get('to');
    if (to) { // The app's Select keeps a hidden native select after its button, which carries the value and the change.
    const sel = document.querySelector('#chat-recipient')?.nextElementSibling as HTMLSelectElement | null; if (sel) { type(sel, to === 'gm' ? 'dm' : 'p3'); await wait(100); } }
    const typed = TYPED[QUERY.get('typing') ?? ''];
    if (typed) { type(box, typed); return; }
    if (has('sending') || has('notsent') || has('cooldown')) {
      type(box, 'On my way, wait for me at the stairs.');
      await wait(100);
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    }
    if (has('clear')) button('Clear old join and leave messages')?.click();
    if (has('newbelow')) {
      const log = document.querySelector<HTMLElement>('[role=log][aria-label="Chat messages"]');
      if (log) { log.scrollTop = 0; log.dispatchEvent(new Event('scroll', { bubbles: true })); }
      await wait(300);
      FAKE_SOCKET.emit('chat.message', { id: 'live1', userId: 'p2', userName: 'Tomas', type: MessageType.PLAYER, content: 'Did anyone see that?', timestamp: new Date().toISOString() });
    }
  });
  return <PanelFrame tab="chat"><ChatPanel /></PanelFrame>;
}

// ---- the play page's roll log ----

/** `kept` as dice-parser.ts sets it: every die, or, with kh1 / kl1, the one that counts (the others are struck through). */
const die = (sides: number, results: number[], notation = `${results.length}d${sides}`, kept: number[] = results) => ({ type: 'dice' as const, notation, sides, count: results.length, results, kept });
/** The sheet's own player (Ilse): the log's viewer, so a roll by the DM or by Tomas is "someone else" (ME is the DM unless ?player). */
const OWNER = { id: 'p1', displayName: 'Ilse' };
const roll = (n: number, minutes: number, who: string, purpose: string, expression: string, rolls: object[], result: number, over: Partial<DiceRolledEvent> = {}): PlayLogEntry => ({
  key: `r${n}`, kind: 'roll',
  roll: { id: `r${n}`, userId: OWNER.id, userName: OWNER.displayName, characterName: who, expression, result, purpose, timestamp: ago(minutes), breakdown: { expression, total: result, formula: '', rolls }, ...over } as unknown as DiceRolledEvent,
});

/** Oldest first. */
const PLAY: PlayLogEntry[] = [
  roll(1, 50, 'Tamsin', 'Initiative', '1d20+3', [die(20, [14]), { type: 'modifier', value: 3 }], 17, { kind: 'initiative', label: '' }),
  roll(2, 45, 'Tamsin', 'Shortsword Attack (Advantage)', '2d20kh1+6', [die(20, [18, 7], '2d20kh1', [18]), { type: 'modifier', value: 6 }], 24, { kind: 'attack', label: 'Shortsword' }),
  roll(3, 44, 'Tamsin', 'Shortsword Damage', '1d6+4', [die(6, [5]), { type: 'modifier', value: 4 }], 9, { kind: 'damage', label: 'Shortsword', userId: 'p4', userName: 'Wilhelma' }),
  roll(4, 40, 'Tamsin', 'Dexterity Saving Throw', '1d20+5', [die(20, [11]), { type: 'modifier', value: 5 }], 16, { kind: 'save', label: 'Dexterity' }),
  { key: 'l1', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('casts', 'Fireball', '3rd level', '8d6 = 27')}`, timestamp: ago(30) },
  roll(5, 28, 'Brann', 'Stealth Check (Disadvantage)', '2d20kl1+2', [die(20, [4, 16], '2d20kl1', [4]), { type: 'modifier', value: 2 }], 6, { kind: 'check', label: 'Stealth', userId: 'p2', userName: 'Tomas' }),
  { key: 'l2', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('uses', 'Wand of Sparks', '5 of 7 charges left', '1d4+1 = 3')}`, timestamp: ago(20) },
  roll(6, 15, 'Tamsin', 'Cure Wounds Healing (1st level, 1d8+3)', '1d8+3', [die(8, [6]), { type: 'modifier', value: 3 }], 9, { userId: 'dm', userName: 'Arlo' }),
  roll(7, 10, 'A very long character name that has to wrap inside the row', 'Perception Check · Poisoned', '1d20+1', [die(20, [9]), { type: 'modifier', value: 1 }], 10, { kind: 'check', label: 'Perception · Poisoned' }),
  roll(8, 2, 'Tamsin', 'Mysterious die', '1d100', [die(100, [63])], 63),
];
/** The same five rolls as the Dice panel's ?s=five, for the side-by-side (play: ?play&five). */
const PLAY_FIVE: PlayLogEntry[] = FIVE_ROLLS.map((r) => ({ key: r.id as string, kind: 'roll', roll: r }));
/** ?play&types: every shape of the right column (0, 1, 2, 3 and 4 types, a heal, 8d6, advantage) and a cast between them, from the Dice panel's ?s=types. */
const PLAY_TYPES: PlayLogEntry[] = [
  ...LOG_TYPES.slice(0, 3).map((r) => ({ key: r.id as string, kind: 'roll' as const, roll: r })),
  { key: 'l1', kind: 'line', who: 'Tamsin', text: `Tamsin ${lineText('casts', 'Fireball', '3rd level', '8d6 = 27')}`, timestamp: ago(30) },
  ...LOG_TYPES.slice(3).map((r) => ({ key: r.id as string, kind: 'roll' as const, roll: r })),
];
/** ?play&events: combat events, as this viewer was sent them. */
const EVENTS_FOR = has('events') ? SAMPLE_VIEWERS.find((v) => v === QUERY.get('events')) ?? 'gm' : null;
const PLAY_LONG: PlayLogEntry[] = Array.from({ length: 50 }, (_, i) => ({ ...PLAY[i % PLAY.length], key: `p${i}` }) as PlayLogEntry);

/** The play page's frame (CharacterPlayPage.tsx 196 to 204): main, a back-link row, the bar (`children`), then the sheet's place. */
export function PlayFrame({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-page pb-4 sm:px-4 sm:pt-4" style={has('half') ? ({ '--play-log-max': '50dvh' } as CSSProperties) : undefined}>
      <div className="mx-auto flex w-full max-w-[1100px] flex-col items-start gap-1 px-3 pb-2 pt-3 sm:px-0 sm:pt-0">
        <span className="text-sm text-ink-secondary">Back</span>
      </div>
      {children}
      <div data-play-sheet className="mx-auto h-96 w-full max-w-[1100px] border-moss-green/30 bg-soft-cream p-3 sm:rounded-xl sm:border-2 sm:p-6">
        <p className="text-sm text-ink-muted">The character sheet stands here (placeholder for this page, not a component).</p>
      </div>
    </main>
  );
}

function Play() {
  const entries = useMemo(() => (EVENTS_FOR ? sampleRolls(EVENTS_FOR).map((r): PlayLogEntry => ({ key: r.id as string, kind: 'roll', roll: r })) : has('empty') ? [] : has('long') ? PLAY_LONG : has('five') ? PLAY_FIVE : has('types') ? PLAY_TYPES : PLAY), []);
  useDrive(() => { if (has('open')) document.querySelector<HTMLElement>('[data-play-log] button[aria-expanded]')?.click(); });
  return (
    <PlayFrame>
      <PlayRollLog
        entries={entries}
        events={EVENTS_FOR ? sampleEvents(EVENTS_FOR) : undefined}
        viewerIsGm={EVENTS_FOR === 'gm'}
        attackInHead={QUERY.get('attack') === 'head'}
        userId={has('five') || has('types') ? ME.id : OWNER.id}
        gmUserIds={new Set(['dm'])}
        where={has('clear') ? 'No campaign. Rolls stay on this page and in this browser.' : 'Rolls go to the table of The Lantern Road.'}
        problem={has('problem') ? 'The change was not saved. Check the connection and try again.' : null}
        onClear={has('clear') ? () => {} : undefined}
      />
    </PlayFrame>
  );
}

export default function LogDev() {
  return <Harness tab="chat">{has('play') ? <Play /> : <ChatRoute />}</Harness>;
}

function ChatRoute() {
  return (
    <Routes location={{ pathname: '/dev/log/c/dev', search: '', hash: '', state: null, key: 'dev' }}>
      <Route path="c/:id" element={<Chat />} />
    </Routes>
  );
}
