import { describe, it, expect, vi } from 'vitest';
import { tokenCopyRequest, trueTokenSize, ownLook, clampTokenPosition, copyController, tokenControllerStanding } from '../tokenCopy';
import type { Token } from '@/types';
import { CampaignRole, TokenLayer, TokenType, TokenDisposition } from '@/types';

const getCharacter = vi.hoisted(() => vi.fn());
vi.mock('@/services/api', () => ({ api: { getCharacter } }));

/**
 * The bug this pins: moving a token to another map rebuilt it from a
 * hand-written list of fields. The list left out `type`, so the server's
 * default made a player's token an NPC, and left out nine more besides,
 * among them darkvision and an NPC's stat block. Three move sites and two
 * duplicate sites each had their own list, and each had forgotten something
 * different.
 */
const full: Token = {
  id: 'tok-1',
  characterId: 'char-1',
  name: 'Aldra',
  imageUrl: '/api/assets/tokens/asset-9',
  position: { x: 4, y: 5 },
  size: { width: 2, height: 3 },
  layer: TokenLayer.TOKEN,
  visible: false,
  controlledBy: 'user-7',
  rotation: 90,
  conditions: ['prone'],
  metadata: { mount: 'pony' },
  type: TokenType.PLAYER,
  disposition: TokenDisposition.FRIENDLY,
  hp: { current: 3, max: 12, temp: 2 },
  showHpBar: true,
  notes: 'knows the password',
  initiative: 17,
  sightRadius: 12,
  displayMode: 'full-art',
  statBlock: { ac: 15, speed: '30 ft.', abilities: { str: 10, dex: 14, con: 12, int: 8, wis: 11, cha: 9 } },
  creatureTemplateId: 'creature-3',
  obscured: true,
  mountedOn: 'tok-horse',
  icon: 'ranger',
  nameHidden: true,
};

describe('tokenCopyRequest', () => {
  it('carries every field the token has, except where it was', () => {
    const request = tokenCopyRequest(full, { x: 0, y: 0 });
    for (const key of Object.keys(full) as (keyof Token)[]) {
      if (key === 'id' || key === 'position' || key === 'mountedOn') continue;
      const expected = key === 'imageUrl' ? 'asset-9' : full[key];
      expect({ key, value: (request as unknown as Record<string, unknown>)[key] }).toEqual({ key, value: expected });
    }
  });

  it('puts the token at the position it is given', () => {
    expect(tokenCopyRequest(full, { x: 11, y: 2 }).position).toEqual({ x: 11, y: 2 });
  });

  it('sends the asset id, not a serving path the server would have to unpick', () => {
    expect(tokenCopyRequest(full, { x: 0, y: 0 }).imageUrl).toBe('asset-9');
    expect(tokenCopyRequest({ ...full, imageUrl: 'asset-9' }, { x: 0, y: 0 }).imageUrl).toBe('asset-9');
    expect(tokenCopyRequest({ ...full, imageUrl: '' }, { x: 0, y: 0 }).imageUrl).toBe('');
  });

  it('never carries the mount, so a copy of a rider stands on its own', () => {
    expect(tokenCopyRequest(full, { x: 0, y: 0 })).not.toHaveProperty('mountedOn');
  });

  it('copies a creature in another form at its true size', () => {
    const bear = { ...full, characterId: null, creatureState: { form: { name: 'bear', size: { width: 1, height: 1 } } } };
    expect(tokenCopyRequest(bear, { x: 0, y: 0 }).size).toEqual({ width: 1, height: 1 });
  });

  it('copies a creature a spell turned into another as itself', () => {
    const was = { statBlock: full.statBlock, hp: full.hp, size: { width: 1, height: 1 }, imageUrl: full.imageUrl, creatureTemplateId: 'creature-3', creatureState: null };
    const snake = { ...full, characterId: null, statBlock: { ...full.statBlock!, ac: 12 }, hp: { current: 60, max: 60, temp: 0 }, size: { width: 3, height: 3 }, imageUrl: '/api/assets/tokens/snake', creatureTemplateId: 'snake', formSight: { darkvision: 60 } as never, turned: { effectId: 'e', name: 'Giant Constrictor Snake', source: { kind: 'spell' as const, name: 'Polymorph' }, was } };
    const request = tokenCopyRequest(snake, { x: 0, y: 0 });
    expect(request).toMatchObject({ statBlock: full.statBlock, hp: full.hp, size: { width: 1, height: 1 }, imageUrl: 'asset-9', creatureTemplateId: 'creature-3' });
    expect(request).not.toHaveProperty('turned');
    expect(request).not.toHaveProperty('formSight');
    expect(trueTokenSize(snake)).toEqual({ width: 1, height: 1 });
  });

  it('never carries the id, so the copy is its own token', () => {
    expect((tokenCopyRequest(full, { x: 0, y: 0 }) as unknown as Record<string, unknown>).id).toBeUndefined();
  });
});

describe('clampTokenPosition', () => {
  const map = { width: 10, height: 8 };

  it('keeps the whole footprint on the map, not just its corner', () => {
    // A 2x3 token on a 10x8 map can start at x=8 and y=5 at the furthest.
    expect(clampTokenPosition({ x: 20, y: 20 }, { width: 2, height: 3 }, map)).toEqual({ x: 8, y: 5 });
  });

  it('leaves a position that already fits alone', () => {
    expect(clampTokenPosition({ x: 3, y: 4 }, { width: 1, height: 1 }, map)).toEqual({ x: 3, y: 4 });
  });

  it('never goes negative, however small the map', () => {
    expect(clampTokenPosition({ x: 5, y: 5 }, { width: 4, height: 4 }, { width: 2, height: 2 })).toEqual({ x: 0, y: 0 });
  });
});

describe('copyController', () => {
  const members = [
    { userId: 'dm', role: CampaignRole.GM },
    { userId: 'player', role: CampaignRole.PLAYER },
    { userId: 'watcher', role: CampaignRole.SPECTATOR },
  ];

  it('keeps a controller who is still a player', () => {
    expect(copyController('player', members)).toBe('player');
  });

  // controlledBy is never cleared when a member leaves or stops playing, and
  // the server refuses a new token for anyone but a player, so copying the
  // stale id made Duplicate fail on a token that moves and draws fine.
  it.each([
    ['who became a spectator', 'watcher'],
    ['who became the DM', 'dm'],
    ['who left the campaign', 'gone'],
  ])('drops a controller %s', (_why, id) => {
    expect(copyController(id, members)).toBeNull();
  });

  it('keeps nobody as nobody', () => {
    expect(copyController(null, members)).toBeNull();
    expect(copyController(undefined, members)).toBeNull();
  });
});

describe('tokenControllerStanding', () => {
  const members = [
    { userId: 'dm', role: CampaignRole.GM, user: { displayName: 'Dee' } },
    { userId: 'player', role: CampaignRole.PLAYER, user: { displayName: 'Pia' } },
    { userId: 'watcher', role: CampaignRole.SPECTATOR, user: { displayName: 'Wes' } },
  ];

  it('names a controller who is a player', () => {
    expect(tokenControllerStanding('player', members)).toEqual({ kind: 'player', name: 'Pia' });
  });

  // The Token Manager called anyone named on a token "Player", and Edit
  // Token had no entry for them, while they could no longer move it.
  it.each([
    ['who became a spectator', 'watcher', 'Wes'],
    ['who became the DM', 'dm', 'Dee'],
    ['who left the campaign', 'gone', null],
  ])('says a controller %s is no longer a player', (_why, id, name) => {
    expect(tokenControllerStanding(id, members)).toEqual({ kind: 'not a player', name });
  });

  it('says nobody controls a token with no controller', () => {
    expect(tokenControllerStanding(null, members)).toEqual({ kind: 'nobody' });
  });
});

describe('ownLook', () => {
  const formed: Token = { ...full, imageUrl: '/api/assets/tokens/snake', size: { width: 3, height: 3 }, formSight: { darkvision: 0, blindsight: 2, truesight: 0 } };
  const sheetWith = (tokenId: string) => getCharacter.mockResolvedValue({ character: { data: { hp: { form: { looks: [{ tokenId, imageUrl: '/api/assets/tokens/asset-9', size: { width: 1, height: 1 } }] } } } } });

  it('gives a character\'s token in a form the picture and size the sheet kept for it, without the form\'s senses', async () => {
    sheetWith('tok-1');
    const own = await ownLook(formed);
    expect(own).toMatchObject({ imageUrl: '/api/assets/tokens/asset-9', size: { width: 1, height: 1 } });
    expect(own).not.toHaveProperty('formSight');
    expect(getCharacter).toHaveBeenCalledWith('char-1');
  });

  it('keeps the picture of one put on the map after the form, which has none kept', async () => {
    sheetWith('another');
    const own = await ownLook(formed);
    expect(own.imageUrl).toBe('/api/assets/tokens/snake');
    expect(own).not.toHaveProperty('formSight');
  });

  it('asks for no sheet where the token is in no form', async () => {
    getCharacter.mockClear();
    expect(await ownLook(full)).toBe(full);
    expect(getCharacter).not.toHaveBeenCalled();
  });
});
