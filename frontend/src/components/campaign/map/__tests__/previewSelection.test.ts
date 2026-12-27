import { describe, it, expect } from 'vitest';
import {
  encodePreviewSelection,
  decodePreviewSelection,
  previewOwnFor,
  previewMemoryUser,
  previewOptions,
  defaultPreviewSelection,
  reconcilePreviewSelection,
  tokensShownInPreview,
  previewControlsFor,
  previewRevealsFor,
  previewTokens,
  previewSheetNamed,
  previewHp,
  previewPlane,
  resolvePreviewSelection,
  followStepTokens,
  type PreviewSelection, spiritToolsOffered } from '../previewSelection';
import type { CampaignMembership, Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { TokenLayer, TokenType } from '@/types';

const token = (over: Partial<Token> & { id: string; name: string }): Token => ({
  characterId: null,
  imageUrl: '',
  position: { x: 0, y: 0 },
  size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN,
  visible: true,
  controlledBy: null,
  rotation: 0,
  conditions: [],
  metadata: {},
  type: TokenType.NPC,
  ...over,
} as Token);

const member = (userId: string, role: string, displayName: string): Pick<CampaignMembership, 'userId' | 'role' | 'user'> =>
  ({ userId, role, user: { displayName } } as unknown as Pick<CampaignMembership, 'userId' | 'role' | 'user'>);

const hero = token({ id: 'hero', name: 'Hero', type: TokenType.PLAYER, controlledBy: 'alice' });
const wizard = token({ id: 'wizard', name: 'Wizard', type: TokenType.PLAYER, characterId: 'char-bob', controlledBy: 'bob' });
// Bound to Bob's character but controlled by nobody: not Bob's, as the server sees it.
const orphan = token({ id: 'orphan', name: 'Orphan', type: TokenType.PLAYER, characterId: 'char-bob' });
/** As the DM's page knows them (utils/tokenSides.ts): Bob's character is one. */
const partySides = new Map([['orphan', 'party' as const]]);
const goblin = token({ id: 'goblin', name: 'Goblin' });
const ghost = token({ id: 'ghost', name: 'Ghost', layer: TokenLayer.SPIRIT });
const chest = token({ id: 'chest', name: 'Chest', type: TokenType.OBJECT });
const all = [goblin, hero, chest, wizard, ghost, orphan];

// A player never looks through a token the server would not send them.
const hiddenRogue = token({ id: 'rogue', name: 'Rogue', type: TokenType.PLAYER, controlledBy: 'alice', visible: false });
const spiritMonk = token({ id: 'monk', name: 'Monk', type: TokenType.PLAYER, controlledBy: 'alice', layer: TokenLayer.SPIRIT });
const withUnseen = [...all, hiddenRogue, spiritMonk];

describe('encoding', () => {
  it.each<PreviewSelection>([
    { kind: 'player', userId: 'alice' },
    { kind: 'token', tokenId: 'hero' },
    { kind: 'party' },
    { kind: 'selected' },
  ])('round-trips %j', (selection) => {
    expect(decodePreviewSelection(encodePreviewSelection(selection))).toEqual(selection);
  });

  it('refuses anything else', () => {
    expect(decodePreviewSelection('')).toBeNull();
    expect(decodePreviewSelection('player:')).toBeNull();
    expect(decodePreviewSelection('goblin:hero')).toBeNull();
  });
});

describe('previewOwnFor', () => {
  it('a player: the tokens they control; a character binding alone is not control', () => {
    const own = previewOwnFor({ kind: 'player', userId: 'bob' }, 'material');
    expect(all.filter(own).map((t) => t.id)).toEqual(['wizard']);
    const alice = previewOwnFor({ kind: 'player', userId: 'alice' }, 'material');
    expect(all.filter(alice).map((t) => t.id)).toEqual(['hero']);
  });

  it('a token: that token only, whoever controls it', () => {
    const own = previewOwnFor({ kind: 'token', tokenId: 'goblin' }, 'material');
    expect(all.filter(own).map((t) => t.id)).toEqual(['goblin']);
  });

  it('the party: every player-type token on its side, controlled or not, no villain\'s', () => {
    const own = previewOwnFor({ kind: 'party' }, 'material', partySides);
    expect(previewOwnFor({ kind: 'party' }, 'material', new Map([['orphan', 'hostile']]))(orphan)).toBe(false);
    expect(all.filter(own).map((t) => t.id)).toEqual(['hero', 'wizard', 'orphan']);
  });

  it('nothing selected: nobody', () => {
    expect(all.filter(previewOwnFor(null, 'material'))).toEqual([]);
  });

  it('a hidden token, or one on the other plane, never supplies sight', () => {
    // On the material plane a player is sent neither a hidden token nor a
    // spirit one, and on the spirit plane no material one.
    const alice = { kind: 'player', userId: 'alice' } as const;
    expect(withUnseen.filter(previewOwnFor(alice, 'material')).map((t) => t.id)).toEqual(['hero']);
    expect(withUnseen.filter(previewOwnFor(alice, 'spirit')).map((t) => t.id)).toEqual(['monk']);
    const party = previewOwnFor({ kind: 'party' }, 'material', partySides);
    expect(withUnseen.filter(party).map((t) => t.id)).toEqual(['hero', 'wizard', 'orphan']);
    expect(withUnseen.filter(previewOwnFor({ kind: 'token', tokenId: 'rogue' }, 'material'))).toEqual([]);
    expect(withUnseen.filter(previewOwnFor({ kind: 'token', tokenId: 'monk' }, 'material'))).toEqual([]);
    expect(withUnseen.filter(previewOwnFor({ kind: 'token', tokenId: 'monk' }, 'spirit')).map((t) => t.id)).toEqual(['monk']);
  });
});

// Which plane the previewed viewer is on, by the server's rule: the spirit
// plane for everyone while the GM has it open, else for a player who controls
// a visible token on the spirit layer. A preview that stayed on the material
// plane drew a player whose token had crossed over as darkness, with no
// token to see through, while their own screen showed the spirit layer.
describe('previewPlane', () => {
  const alice = { kind: 'player', userId: 'alice' } as const;
  const bob = { kind: 'player', userId: 'bob' } as const;

  it('a player with a visible token on the spirit layer is in the spirit realm', () => {
    expect(previewPlane(alice, withUnseen, false)).toBe('spirit');
    expect(previewPlane(bob, withUnseen, false)).toBe('material');
  });

  it('a hidden spirit token does not take its player across', () => {
    const hiddenMonk = { ...spiritMonk, visible: false };
    expect(previewPlane(alice, [hero, hiddenMonk], false)).toBe('material');
  });

  it('a token preview is on that token\'s plane', () => {
    expect(previewPlane({ kind: 'token', tokenId: 'monk' }, withUnseen, false)).toBe('spirit');
    expect(previewPlane({ kind: 'token', tokenId: 'hero' }, withUnseen, false)).toBe('material');
  });

  it('everyone is on the spirit plane while the DM has it open to all, and the party only then', () => {
    expect(previewPlane(bob, withUnseen, true)).toBe('spirit');
    expect(previewPlane({ kind: 'token', tokenId: 'hero' }, withUnseen, true)).toBe('spirit');
    expect(previewPlane({ kind: 'party' }, withUnseen, true)).toBe('spirit');
    expect(previewPlane({ kind: 'party' }, withUnseen, false)).toBe('material');
    expect(previewPlane(null, withUnseen, false)).toBe('material');
  });
});

describe('tokensShownInPreview', () => {
  const viewport = { gridSize: 50, mapHeight: 20 };
  const own = (t: Token) => t.id === 'hero';

  it('with lighting off: every visible token on the material plane', () => {
    expect(tokensShownInPreview(withUnseen, own, null, viewport, 'material').map((t) => t.id)).toEqual(['goblin', 'hero', 'chest', 'wizard', 'orphan']);
  });

  it('on the spirit plane: every visible spirit token, and nothing from the material plane', () => {
    expect(tokensShownInPreview(withUnseen, own, null, viewport, 'spirit').map((t) => t.id)).toEqual(['ghost', 'monk']);
  });

  it('with lighting on: the viewer\'s own tokens and whatever the rule says they can see', () => {
    // The goblin stands at the origin; everything else is placed out of sight.
    const placed = withUnseen.map((t) => (t.id === 'goblin' ? t : { ...t, position: { x: 9, y: 9 } }));
    const canSee = (cx: number, cy: number) => cx < 100 && cy > 900;
    expect(tokensShownInPreview(placed, own, canSee, viewport, 'material').map((t) => t.id)).toEqual(['goblin', 'hero']);
  });

  it('never a hidden or off-plane token, even one the rule could see', () => {
    expect(tokensShownInPreview(withUnseen, own, () => true, viewport, 'material').map((t) => t.id)).toEqual(['goblin', 'hero', 'chest', 'wizard', 'orphan']);
  });
});

describe('previewMemoryUser', () => {
  const seated = [member('dm', 'GM', 'The DM'), member('alice', 'PLAYER', 'Alice'), member('bob', 'PLAYER', 'Bob'), member('watcher', 'SPECTATOR', 'Watcher')];

  it('a player preview shows that player\'s remembered ground', () => {
    expect(previewMemoryUser({ kind: 'player', userId: 'bob' }, all, seated)).toBe('bob');
  });

  it("a token preview shows the memory of whoever controls it", () => {
    // Previewing one character's view is the in-person table's way of asking
    // "what does this character know", and what they have already explored is
    // part of that. Memory belongs to a person, so it comes from the token's
    // controller.
    expect(previewMemoryUser({ kind: 'token', tokenId: 'hero' }, all, seated)).toBe('alice');
    expect(previewMemoryUser({ kind: 'token', tokenId: 'wizard' }, all, seated)).toBe('bob');
  });

  it('shows none for a token nobody controls, and none for a token that has gone', () => {
    expect(previewMemoryUser({ kind: 'token', tokenId: 'goblin' }, all, seated)).toBeNull();
    expect(previewMemoryUser({ kind: 'token', tokenId: 'orphan' }, all, seated)).toBeNull();
    expect(previewMemoryUser({ kind: 'token', tokenId: 'not-on-this-map' }, all, seated)).toBeNull();
  });

  it('shows none for the party, where several memories would be laid over each other', () => {
    expect(previewMemoryUser({ kind: 'party' }, all, seated)).toBeNull();
    expect(previewMemoryUser(null, all, seated)).toBeNull();
  });

  // Memory is written as the previewed person, and the server takes that
  // only for a member of the campaign. A token still names whoever controlled
  // it after they leave or stop playing; its preview then shows and writes no
  // memory, rather than having every write refused.
  it("shows none for a token whose controller has left the campaign or only watches it", () => {
    const leftBehind = token({ id: 'left', name: 'Left', type: TokenType.PLAYER, controlledBy: 'carol' });
    const watched = token({ id: 'watched', name: 'Watched', type: TokenType.PLAYER, controlledBy: 'watcher' });
    expect(previewMemoryUser({ kind: 'token', tokenId: 'left' }, [leftBehind], seated)).toBeNull();
    expect(previewMemoryUser({ kind: 'token', tokenId: 'watched' }, [watched], seated)).toBeNull();
  });
});


describe('previewOptions', () => {
  const members = [member('dm', 'GM', 'The DM'), member('bob', 'PLAYER', 'Bob'), member('watcher', 'SPECTATOR', 'Watcher')];

  it('lists players, then the party, then player tokens, then the rest, spirit ones named as such', () => {
    expect(previewOptions(members, all).map((o) => [o.group, o.value, o.label])).toEqual([
      ['players', 'player:bob', 'Bob'],
      ['tokens', 'party', 'All player tokens'],
      ['tokens', 'token:hero', 'Hero'],
      ['tokens', 'token:orphan', 'Orphan'],
      ['tokens', 'token:wizard', 'Wizard'],
      ['tokens', 'token:chest', 'Chest'],
      ['tokens', 'token:ghost', 'Ghost (spirit)'],
      ['tokens', 'token:goblin', 'Goblin'],
    ]);
  });

  it('offers no party entry without a player-type token', () => {
    expect(previewOptions([], [goblin]).map((o) => o.value)).toEqual(['token:goblin']);
  });

  it('does not offer a hidden token, and no party entry when every player token is hidden', () => {
    expect(previewOptions([], [goblin, hiddenRogue]).map((o) => o.value)).toEqual(['token:goblin']);
    expect(previewOptions([], withUnseen).map((o) => o.value)).not.toContain('token:rogue');
  });
});

describe('reconcilePreviewSelection', () => {
  it('keeps a selection the picker still offers', () => {
    const sel: PreviewSelection = { kind: 'token', tokenId: 'goblin' };
    expect(reconcilePreviewSelection(sel, [], all)).toBe(sel);
  });

  it('falls back when the chosen token is hidden from players', () => {
    const sel: PreviewSelection = { kind: 'token', tokenId: 'rogue' };
    expect(reconcilePreviewSelection(sel, [], withUnseen)).toEqual({ kind: 'party' });
  });

  it('falls back when the token is gone from the map', () => {
    const sel: PreviewSelection = { kind: 'token', tokenId: 'goblin' };
    expect(reconcilePreviewSelection(sel, [member('bob', 'PLAYER', 'Bob')], [hero])).toEqual({ kind: 'player', userId: 'bob' });
    expect(reconcilePreviewSelection(sel, [], [])).toBeNull();
    expect(reconcilePreviewSelection(null, [], all)).toBeNull();
  });
});

describe('defaultPreviewSelection', () => {
  it('starts on the first player when there is one', () => {
    expect(defaultPreviewSelection([member('bob', 'PLAYER', 'Bob')], all)).toEqual({ kind: 'player', userId: 'bob' });
  });

  it('starts on the party for a table with no player accounts', () => {
    expect(defaultPreviewSelection([member('dm', 'GM', 'The DM')], all)).toEqual({ kind: 'party' });
  });

  it('falls back to the first token, then to nothing', () => {
    expect(defaultPreviewSelection([], [goblin])).toEqual({ kind: 'token', tokenId: 'goblin' });
    expect(defaultPreviewSelection([], [])).toBeNull();
  });
});

describe('previewControlsFor', () => {
  const alicesOwn = token({ id: 'a', name: 'Alice', controlledBy: 'alice', type: TokenType.PLAYER });
  const bobsOwn = token({ id: 'b', name: 'Bob', controlledBy: 'bob', type: TokenType.PLAYER });

  it('a player controls the tokens they control', () => {
    const controls = previewControlsFor({ kind: 'player', userId: 'alice' });
    expect(controls(alicesOwn)).toBe(true);
    expect(controls(bobsOwn)).toBe(false);
  });

  it('a token preview is its own controller', () => {
    const controls = previewControlsFor({ kind: 'token', tokenId: 'b' });
    expect(controls(bobsOwn)).toBe(true);
    expect(controls(alicesOwn)).toBe(false);
  });

  it('the party controls nothing: several people share the screen, and no one of them is sent the whole token', () => {
    const controls = previewControlsFor({ kind: 'party' });
    expect(controls(alicesOwn)).toBe(false);
    expect(controls(bobsOwn)).toBe(false);
    expect(previewControlsFor(null)(alicesOwn)).toBe(false);
  });
});

describe('previewTokens', () => {
  const viewport = { gridSize: 50, mapHeight: 10 };
  const nobody = () => false;

  it('shows an obscured token the previewed player does not control as the server sends it', () => {
    const veiled = token({ id: 'v', name: 'Goblin', imageUrl: '/api/assets/tokens/v', obscured: true, conditions: ['prone'], hp: { current: 3, max: 9, temp: 0 } });
    const [seen] = previewTokens([veiled], nobody, nobody, null, viewport, 'material');
    expect(seen.name).toBe('');
    expect(seen.imageUrl).toBe('');
    expect(seen.conditions).toEqual([]);
    expect(seen.hp).toBeNull();
    expect(seen.obscured).toBe(true);
    expect(seen.id).toBe('v');
  });

  it('leaves the previewed player\'s own obscured token whole, and plain tokens untouched', () => {
    const own = token({ id: 'o', name: 'Familiar', obscured: true, controlledBy: 'alice' });
    const plain = token({ id: 'p', name: 'Cultist' });
    const alice = (t: Token) => t.controlledBy === 'alice';
    const seen = previewTokens([own, plain], alice, alice, null, viewport, 'material');
    expect(seen.map((t) => t.name)).toEqual(['Familiar', 'Cultist']);
  });

  it('strips what the viewer is not sent of a token they do not control: hit points with the bar off, darkvision', () => {
    // The hover card and the downed fade read these; a real player has neither.
    const barOff = token({ id: 'b', name: 'Orc', hp: { current: 0, max: 10, temp: 0 }, showHpBar: false, sightRadius: 12 });
    const barOn = token({ id: 'o', name: 'Ogre', hp: { current: 5, max: 9, temp: 0 }, showHpBar: true });
    const seen = previewTokens([barOff, barOn], nobody, nobody, null, viewport, 'material');
    expect(seen.find((t) => t.id === 'b')).not.toHaveProperty('hp');
    expect(seen.find((t) => t.id === 'b')).not.toHaveProperty('sightRadius');
    expect(seen.find((t) => t.id === 'o')?.hp).toEqual({ current: 5, max: 9, temp: 0 });
  });

  it('masks every obscured token in the party view, whose sight comes from tokens nobody on the screen controls alone', () => {
    const rogue = token({ id: 'r', name: 'Disguised Rogue', imageUrl: '/api/assets/tokens/r', obscured: true, controlledBy: 'alice', type: TokenType.PLAYER });
    const party = previewOwnFor({ kind: 'party' }, 'material', partySides);
    const controls = previewControlsFor({ kind: 'party' });
    const [seen] = previewTokens([rogue], party, controls, null, viewport, 'material');
    expect(seen.name).toBe('');
    expect(seen.imageUrl).toBe('');
    expect(seen.controlledBy).toBeNull();
  });

  it('drops what the preview would not show at all, before masking', () => {
    const hidden = token({ id: 'h', name: 'Ambusher', visible: false, obscured: true });
    expect(previewTokens([hidden], nobody, nobody, null, viewport, 'material')).toEqual([]);
  });

  // Mistwarden, 2026-12-05.
  it('shows an obscured token unmasked to the player it is revealed to, as the server sends it, and to nobody else', () => {
    const figure = token({ id: 'f', name: 'Hooded Figure', obscured: true, revealedTo: ['alice'] });
    const asAlice = previewRevealsFor({ kind: 'player', userId: 'alice' });
    const [seen] = previewTokens([figure], nobody, nobody, null, viewport, 'material', asAlice);
    expect(seen).toMatchObject({ name: 'Hooded Figure', obscured: false });
    expect(seen).not.toHaveProperty('revealedTo');
    for (const other of [{ kind: 'player', userId: 'bob' }, { kind: 'party' }, { kind: 'token', tokenId: 'f' }] as const) {
      expect(previewTokens([figure], nobody, nobody, null, viewport, 'material', previewRevealsFor(other))[0].name).toBe('');
    }
  });
});

/**
 * Follow my selection: the preview looks through whichever token the GM has
 * selected. It must never fall back to the GM's own view, which on a
 * projector would show every hidden token and the whole fog.
 */
describe('Follow my selection', () => {
  it('is kept by the picker whatever the tokens, even with none on the map', () => {
    const follow: PreviewSelection = { kind: 'selected' };
    expect(reconcilePreviewSelection(follow, [], all)).toBe(follow);
    expect(reconcilePreviewSelection(follow, [], [])).toBe(follow);
  });

  it('looks through the selected token', () => {
    expect(resolvePreviewSelection({ kind: 'selected' }, 'wizard')).toEqual({ kind: 'token', tokenId: 'wizard' });
    const own = previewOwnFor(resolvePreviewSelection({ kind: 'selected' }, 'wizard'), 'material');
    expect(all.filter(own).map((t) => t.id)).toEqual(['wizard']);
  });

  it('with nothing to follow, is a view with no tokens of its own, never no view at all', () => {
    const resolved = resolvePreviewSelection({ kind: 'selected' }, null);
    expect(resolved).not.toBeNull();
    expect(resolved?.kind).toBe('token');
    expect(withUnseen.filter(previewOwnFor(resolved, 'material'))).toEqual([]);
    expect(previewMemoryUser(resolved, withUnseen, [member('alice', 'PLAYER', 'Alice')])).toBeNull();
    expect(previewPlane(resolved, withUnseen, false)).toBe('material');
  });

  it('leaves every other choice as it is', () => {
    const party: PreviewSelection = { kind: 'party' };
    expect(resolvePreviewSelection(party, 'wizard')).toBe(party);
    expect(resolvePreviewSelection({ kind: 'player', userId: 'alice' }, 'wizard')).toEqual({ kind: 'player', userId: 'alice' });
    expect(resolvePreviewSelection(null, 'wizard')).toBeNull();
  });
});

describe('what Follow my selection steps through', () => {
  const near = token({ id: 'near', name: 'Near', type: TokenType.PLAYER, controlledBy: 'alice' });
  const far = token({ id: 'far', name: 'Far', type: TokenType.PLAYER, controlledBy: 'bob' });
  const hidden = token({ id: 'hidden', name: 'Hidden', type: TokenType.PLAYER, visible: false });
  const monk = token({ id: 'monk', name: 'Monk', type: TokenType.PLAYER, layer: TokenLayer.SPIRIT });
  const seenGoblin = token({ id: 'seen-goblin', name: 'Goblin' });
  const unseenGoblin = token({ id: 'unseen-goblin', name: 'Goblin' });
  const everyone = [near, far, hidden, monk, seenGoblin, unseenGoblin];
  const ids = (list: readonly Token[]) => list.map((t) => t.id).sort();

  it('is what the preview draws and every visible party token on its plane, wherever it stands', () => {
    expect(ids(followStepTokens(everyone, [near, seenGoblin], 'material'))).toEqual(['far', 'near', 'seen-goblin']);
  });

  it('is the party alone before anything is followed', () => {
    expect(ids(followStepTokens(everyone, [], 'material'))).toEqual(['far', 'near']);
    expect(ids(followStepTokens(everyone, [], 'spirit'))).toEqual(['monk']);
  });

  it('never holds a hidden token, nor a creature the preview cannot see', () => {
    const list = ids(followStepTokens(everyone, [near], 'material'));
    expect(list).not.toContain('hidden');
    expect(list).not.toContain('unseen-goblin');
  });
});

describe('the sheet a previewed token names (previewSheetNamed)', () => {
  const sheets = {
    characters: [{ id: 'pc', userId: 'p1' }, { id: 'npc', userId: 'gm' }, { id: 'bar', userId: 'gm' }, { id: 'played', userId: 'gm' }],
    memberships: [{ userId: 'gm', role: 'GM' }, { userId: 'p1', role: 'PLAYER' }, { userId: 'p2', role: 'PLAYER' }] as Array<Pick<CampaignMembership, 'userId' | 'role'>>,
    viewerUserId: 'p2',
  };
  const shown = [
    token({ id: 'a', name: 'a', characterId: 'npc' }),
    token({ id: 'b', name: 'b', characterId: 'bar', showHpBar: true }),
    token({ id: 'c', name: 'c', characterId: 'pc' }),
    token({ id: 'd', name: 'd', characterId: 'played', controlledBy: 'p2' }),
  ];
  const controls = (t: Token) => t.controlledBy === 'p2';

  it('names a PC, a bar-on NPC and one the viewer plays; not another NPC sheet', () => {
    const named = previewSheetNamed(sheets, shown, controls);
    expect(['pc', 'bar', 'played'].every(named)).toBe(true);
    expect(named('npc')).toBe(false);
    expect(named('gone')).toBe(false);
  });
  it('previewTokens sends the NPC token with null and the PC token with its id', () => {
    const sent = previewTokens(shown, controls, controls, null, { gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 } as never, 'material', () => false, sheets);
    expect(sent.find((t) => t.id === 'a')?.characterId).toBeNull();
    expect(sent.find((t) => t.id === 'c')?.characterId).toBe('pc');
  });
  it('names none without the campaign\'s sheets', () => {
    expect(previewSheetNamed(null, shown, controls)('pc')).toBe(false);
  });
  it('names none by a bar on a token whose name or identity is kept, as the server does (tokenSentTo)', () => {
    for (const secret of [{ nameHidden: true }, { obscured: true }]) {
      const kept = [token({ id: 'k', name: 'k', characterId: 'bar', showHpBar: true, ...secret })];
      expect(previewSheetNamed(sheets, kept, controls)('bar')).toBe(false);
    }
  });

  it("keeps the link of a hidden name from all but the sheet's owner, and gives the hit points the server gives with it", () => {
    const hp = { current: 7, max: 20, temp: 0 };
    const hidden = [
      token({ id: 'x', name: 'x', characterId: 'bar', showHpBar: true, nameHidden: true }),
      token({ id: 'y', name: 'y', characterId: 'npc', nameHidden: true }),
      token({ id: 'z', name: 'z', characterId: 'own', nameHidden: true }),
    ];
    const mine = { ...sheets, characters: [...sheets.characters, { id: 'own', userId: 'p2' }], hp: { bar: hp, npc: hp, own: hp } };
    const sent = previewTokens(hidden, controls, controls, null, { gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 } as never, 'material', () => false, mine);
    expect(sent.map((t) => [t.id, t.characterId, t.hp ?? null])).toEqual([['x', null, hp], ['y', null, null], ['z', 'own', null]]);
    expect(previewSheetNamed(mine, hidden, controls)('bar')).toBe(false);
  });
});

describe('the hit points of a sheet in Player Preview (previewHp)', () => {
  const cache = { pc: { current: 15, max: 16, temp: 2 }, other: { current: 4, max: 9, temp: 0 } };
  const gives = (amount: number, more: Partial<EffectView> = {}) => ({
    id: `e${amount}`, targetCharacterId: 'pc', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
    effect: { id: `e${amount}`, name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount }] }, ...more,
  }) as unknown as EffectView;

  it('are without what an effect hidden from the players gives, the current ones no higher', () => {
    expect(previewHp(cache, [gives(5, { hidden: true })])).toEqual({ ...cache, pc: { current: 11, max: 11, temp: 2 } });
  });

  it('are the GM’s own where nothing is hidden, or the hidden one only waits', () => {
    expect(previewHp(cache, [gives(5), gives(3, { hidden: true, pending: true })])).toEqual(cache);
  });
});

describe('spiritToolsOffered', () => {
  const off = { spiritLayerTool: false, spiritLayerEnabled: false };
  const on = (layer: TokenLayer) => [{ layer }];
  it('follows the campaign switch, and stays while players see the layer or the map has a token on it', () => {
    expect(spiritToolsOffered(off, on(TokenLayer.TOKEN), { spiritLayerUrl: null })).toBe(false);
    expect(spiritToolsOffered(null, [], null)).toBe(false);
    expect(spiritToolsOffered({ ...off, spiritLayerTool: true }, [], null)).toBe(true);
    expect(spiritToolsOffered({ ...off, spiritLayerEnabled: true }, [], null)).toBe(true);
    expect(spiritToolsOffered(off, on(TokenLayer.SPIRIT), null)).toBe(true);
    expect(spiritToolsOffered(off, [], { spiritLayerUrl: '/api/assets/maps/crypt-spirit' })).toBe(true);
  });
});
