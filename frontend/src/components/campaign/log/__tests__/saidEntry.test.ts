/** Under whose name a message stands in the log, and that only the DM's own say so (Mistwarden, 2026-12-23). */

import { describe, expect, it } from 'vitest';
import type { CampaignMembership, Character, Message } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { whisperTargets } from '@/utils/chatWhisper';
import { saidEntry, speakerNames } from '../saidEntry';

const DM = CAMPAIGN_ROLE_SHORT.GM;
const member = (userId: string, displayName: string, role: string, characterIds: string[] = []) =>
  ({ id: `ms-${userId}`, userId, role, characterIds, joinedAt: '2026-10-03T18:00:00Z', user: { id: userId, displayName } }) as unknown as CampaignMembership;
const character = (id: string, userId: string, name: string) => ({ id, userId, name }) as Character;
const namesOf = (members: CampaignMembership[], characters: Character[]) => Object.fromEntries(speakerNames(members, characters, whisperTargets(members, characters)));

describe('speakerNames', () => {
  it('names a player by their character, everyone else by their own name', () => {
    expect(namesOf(
      [member('gm', 'Robin', 'GM', ['c0']), member('a', 'Dana', 'PLAYER', ['c1', 'c2']), member('b', 'Mara', 'PLAYER'), member('s', 'Ash', 'SPECTATOR')],
      [character('c0', 'gm', 'Warden'), character('c1', 'a', 'Brann'), character('c2', 'a', 'Skarn')],
    )).toEqual({ gm: 'Robin', a: 'Brann', b: 'Mara', s: 'Ash' });
  });

  it('gives no one a name another member goes by, nor the DM\'s', () => {
    expect(namesOf(
      [member('gm', 'Robin', 'GM'), member('a', 'Dana', 'PLAYER', ['c1']), member('b', 'Mara', 'PLAYER', ['c2']), member('c', 'Finn', 'PLAYER', ['c3']), member('d', 'Ida', 'PLAYER', ['c4']), member('e', 'Jon', 'PLAYER', ['c5'])],
      [character('c1', 'a', 'robin '), character('c2', 'b', DM), character('c3', 'c', 'Brann'), character('c4', 'd', 'Brann'), character('c5', 'e', 'Finn')],
    )).toEqual({ gm: 'Robin', a: 'Dana', b: 'Mara', c: 'Finn', d: 'Ida', e: 'Jon' });
  });
});

describe('saidEntry', () => {
  const members = [member('gm', 'Robin', 'GM'), member('a', DM, 'PLAYER'), member('b', 'Mara', 'PLAYER')];
  const targets = whisperTargets(members, []);
  const about = { viewerId: 'b', dmIds: new Set(['gm']), names: speakerNames(members, [], targets), targets, notSent: {} };
  const message = (more: Partial<Message>): Message => ({ id: 'm1', campaignId: 'c', userId: 'a', type: 'PLAYER', content: 'Hello', metadata: null, createdAt: '2026-12-22T18:00:00Z', ...more }) as Message;

  it('says a message is the DM\'s by its type, a whisper\'s by who sent it, never by a name', () => {
    expect(saidEntry('k', message({ userId: 'gm', type: 'GM' as Message['type'] }), about)).toMatchObject({ dm: true, name: DM });
    expect(saidEntry('k', message({ userId: 'gm', type: 'WHISPER' as Message['type'], recipientId: 'b' }), about)).toMatchObject({ dm: true, name: DM, whisper: { mine: false, canReply: true } });
    expect(saidEntry('k', message({}), about)).toMatchObject({ dm: false });
    expect(saidEntry('k', message({ type: 'WHISPER' as Message['type'], recipientId: 'b' }), about)).toMatchObject({ dm: false });
  });

  it('calls the other end of a whisper the DM where it is, not by their account', () => {
    const whisper = (userId: string, recipientId: string) => saidEntry('k', message({ userId, recipientId, type: 'WHISPER' as Message['type'] }), about);
    expect(whisper('b', 'gm')).toMatchObject({ whisper: { mine: true, peer: DM } });
    expect(whisper('gm', 'b')).toMatchObject({ whisper: { mine: false, peer: DM } });
    expect(whisper('b', 'a')).not.toMatchObject({ whisper: { peer: 'Robin' } });
  });

  it('names a writer who left by the name sent, and one whose account is gone as that', () => {
    expect(saidEntry('k', message({ userId: 'x', user: { id: 'x', displayName: 'Ash' } }), about)).toMatchObject({ name: 'Ash', own: false });
    expect(saidEntry('k', message({ userId: null }), { ...about, viewerId: undefined })).toMatchObject({ name: 'A deleted account', own: false });
  });

  it('heads a sheet\'s line with the name the server said it under, an older one with its player\'s', () => {
    const names = new Map([['a', 'Sol']]);
    const line = (metadata: Message['metadata'], type = 'PLAYER') => saidEntry('k', message({ content: 'Finn casts Healing Word', metadata, type: type as Message['type'] }), { ...about, names });
    expect(line({ sheetName: 'Finn' })).toMatchObject({ name: 'Finn' });
    expect(line(null)).toMatchObject({ name: 'Sol' });
    expect(line({ sheetName: 'Finn' }, 'GM')).toMatchObject({ name: DM });
  });
});
