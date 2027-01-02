/**
 * The token menu as data: which items a viewer is offered on a token, in
 * what order, how each looks and what each does. Pure, so each rule is
 * checked here alone; MapCanvasMenus.test.tsx checks the menu MapCanvas
 * draws from it.
 */

import { describe, it, expect, vi, type Mock } from 'vitest';
import { CampaignRole, TokenLayer, TokenType, type Token } from '@/types';
import { findCommand, submenuRows, type MenuCommand, type MenuItem } from '@/components/ui/menu';
import { tokenMenuHasItems, tokenMenuItems, type TokenMenuActions, type TokenMenuContext } from '../tokenMenuItems';

function token(extra: Partial<Token> = {}): Token {
  return {
    id: 'tok-1', name: 'Goblin', imageUrl: '', characterId: null, position: { x: 2, y: 3 }, size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null,
    metadata: {}, disposition: null, hp: null, showHpBar: false, initiative: null, ...extra,
  };
}

/** A spy that stands in for any of the actions. */
const spy = () => vi.fn<(...args: unknown[]) => void>();

function actions(): Record<Exclude<keyof TokenMenuActions, 'statBlock'>, Mock<(...args: unknown[]) => void>> {
  return {
    viewSheet: spy(), rollCharacter: spy(), grantTemporaryHp: spy(), rotate: spy(), resize: spy(), rollCreature: spy(), edit: spy(),
    addToInitiative: spy(), duplicate: spy(), saveAsTemplate: spy(), setVisible: spy(), setObscured: spy(), setNameHidden: spy(),
    setLayer: spy(), moveToMap: spy(), mountOn: spy(), dismount: spy(), setMountActs: spy(), takeBackRide: spy(), unseat: spy(), remove: spy(), teleport: spy(), placeCreatures: spy(), push: spy(),
    rollGroup: spy(), setInLair: spy(), setReckless: spy(), outOfBreath: spy(), weakness: spy(), afflict: spy(), setHeight: spy(), applyEffect: spy(), lastingChange: spy(), senseTraps: spy(), setTakeAlong: spy(), hide: spy(), stopHiding: spy(), wake: spy(),
  };
}

function context(extra: Partial<TokenMenuContext> = {}): TokenMenuContext {
  return {
    role: CampaignRole.GM,
    mayViewSheet: false,
    mayRoll: false,
    mayGrantTemporaryHp: false,
    mayRotate: true,
    mapId: 'map-a',
    maps: [{ id: 'map-a', name: 'Map A' }, { id: 'map-b', name: 'Map B' }, { id: 'map-c', name: 'Map C' }],
    busy: { crossing: false, moving: false },
    spiritOffered: true,
    actions: actions(),
    ...extra,
  };
}

/** Each row as its label, a rule as ---, a submenu with its choices in brackets. */
const labels = (items: MenuItem[]) => items.map((i) => {
  if (i.kind === 'separator') return '---';
  if (i.kind !== 'command' || !i.children) return i.label;
  return `${i.label} [${i.children.map((c) => c.label).join(', ')}]`;
});
const ids = (items: MenuItem[]) => items.map((i) => i.id);
/** The ids with each submenu's choices in place of its row. */
const allIds = (items: MenuItem[]) => items.flatMap((i) => (i.kind === 'command' && i.children ? i.children.map((c) => c.id) : [i.id]));
function commandOf(items: MenuItem[], id: string): MenuCommand {
  const item = items.find((i) => i.id === id);
  if (!item || item.kind !== 'command') throw new Error(`no command ${id}`);
  return item;
}
/** Presses a command or a submenu's choice, wherever it stands. */
function press(items: MenuItem[], id: string): void {
  const found = findCommand(items, id);
  if (!found) throw new Error(`no command ${id}`);
  found.run();
}
/** A submenu's choices as rows, to look at one. */
const rowsOf = (items: MenuItem[], id: string) => submenuRows(commandOf(items, id).children ?? []);

const TURNS = 'Rotate [Rotate Left, Rotate Right]';
const SIZES = 'Size [0.5 × 0.5, 1 × 1, 2 × 2, 3 × 3, 4 × 4]';
const MOVE = 'Move to scene [Map B, Map C]';
const SEEN = 'Players see [Hide from Players, Obscure Identity, Hide Name]';
const MORE = 'More [Sense traps, Spirit layer, Duplicate, Save to Library]';
/** Height offers the ground and these feet. */
const FEET = [5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120];
const HEIGHTS = `Height [On the ground, ${FEET.map((ft) => `${ft} ft`).join(', ')}]`;
const HEIGHT_IDS = [0, ...FEET].map((ft) => `height:${ft}`);
/** A creature's menu for the DM, after its play group's first row. */
const GM_REST = ['---', 'Add to Initiative', '---', TURNS, SIZES, HEIGHTS, MOVE, '---', SEEN, '---', 'Edit', MORE, '---', 'Remove from Map'];

describe('what a viewer who is not the DM is offered', () => {
  it.each([CampaignRole.PLAYER, CampaignRole.SPECTATOR, null])('as %s: the sheet, its rolls and the turns, as allowed', (role) => {
    const pc = token({ characterId: 'char-1', type: TokenType.PLAYER });
    expect(labels(tokenMenuItems(pc, context({ role, mayViewSheet: true, mayRoll: true, mayRotate: true }))))
      .toEqual(['View Character Sheet', 'Roll', '---', TURNS]);
    expect(labels(tokenMenuItems(pc, context({ role, mayViewSheet: true, mayRoll: false, mayRotate: false }))))
      .toEqual(['View Character Sheet']);
    expect(tokenMenuItems(token(), context({ role, mayRotate: false }))).toEqual([]);
  });

  it('offers Teleport on a token they may move, and only then (p08)', () => {
    const pc = token({ characterId: 'char-1', type: TokenType.PLAYER });
    const ctx = context({ role: CampaignRole.PLAYER, mayRotate: false, mayTeleport: true });
    const items = tokenMenuItems(pc, ctx);
    expect(labels(items)).toEqual(['Teleport']);
    press(items, 'teleport');
    expect(ctx.actions.teleport).toHaveBeenCalledWith(pc);
    expect(tokenMenuItems(pc, context({ role: CampaignRole.PLAYER, mayRotate: false }))).toEqual([]);
  });

  it('offers Push or pull where the viewer may push the token, after Teleport (D2)', () => {
    const goblin = token();
    const ctx = context({ role: CampaignRole.PLAYER, mayRotate: false, mayTeleport: true, mayPush: true });
    const items = tokenMenuItems(goblin, ctx);
    expect(labels(items)).toEqual(['Teleport', 'Push or pull']);
    press(items, 'push');
    expect(ctx.actions.push).toHaveBeenCalledWith(goblin);
    expect(labels(tokenMenuItems(goblin, context({ role: CampaignRole.PLAYER, mayRotate: false })))).toEqual([]);
  });

  it('offers no sheet or roll for a token with no character, whatever the context says', () => {
    expect(labels(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER, mayViewSheet: true, mayRoll: true, mayRotate: false }))))
      .toEqual([]);
  });
});

describe("the DM's items", () => {
  it('on a creature: its play, the fight, its place, what players see, the token and Remove, ruled between', () => {
    const items = tokenMenuItems(token(), context());
    expect(labels(items)).toEqual(['Roll', 'Apply effect', ...GM_REST]);
    expect(allIds(items)).toEqual([
      'roll-creature', 'apply-effect', 'separator-fight', 'add-to-initiative', 'separator-place', 'rotate-left', 'rotate-right',
      'size:0.5', 'size:1', 'size:2', 'size:3', 'size:4', ...HEIGHT_IDS, 'map:map-b', 'map:map-c', 'separator-see', 'visibility', 'identity', 'name',
      'separator-token', 'edit', 'sense-traps', 'plane', 'duplicate', 'save-as-template', 'separator-remove', 'remove',
    ]);
  });

  it("on a character: its sheet and Roll first, and no creature's Roll, whatever the token's type", () => {
    for (const type of [TokenType.PLAYER, TokenType.NPC, undefined]) {
      const items = tokenMenuItems(token({ characterId: 'char-1', type }), context({ mayViewSheet: true, mayRoll: true }));
      expect(labels(items)).toEqual(['View Character Sheet', 'Roll', 'Apply effect', 'Lasting change', ...GM_REST]);
      expect(ids(items).slice(0, 2)).toEqual(['view-sheet', 'roll']);
      expect(allIds(items)).not.toContain('roll-creature');
    }
  });

  it("offers the DM a lasting change on a character's token alone", () => {
    const hero = token({ characterId: 'char-1' });
    const ctx = context({ mayViewSheet: true });
    press(tokenMenuItems(hero, ctx), 'lasting-change');
    expect(ctx.actions.lastingChange).toHaveBeenCalledWith(hero);
    expect(allIds(tokenMenuItems(token(), context({ mayViewSheet: true })))).not.toContain('lasting-change');
    expect(allIds(tokenMenuItems(hero, context()))).not.toContain('lasting-change');
    expect(allIds(tokenMenuItems(hero, context({ role: CampaignRole.PLAYER, mayViewSheet: true })))).not.toContain('lasting-change');
  });

  it('takes a token with no type for a creature, and for a player with a character', () => {
    expect(labels(tokenMenuItems(token({ type: undefined }), context()))).toContain('Roll');
    expect(labels(tokenMenuItems(token({ type: undefined, characterId: 'gone' }), context()))).not.toContain('Roll');
  });

  it('offers no Roll for a player token or an object without a character', () => {
    for (const type of [TokenType.PLAYER, TokenType.OBJECT]) {
      expect(labels(tokenMenuItems(token({ type }), context()))).not.toContain('Roll');
    }
  });

  it('keeps an object on its plane', () => {
    expect(labels(tokenMenuItems(token({ type: TokenType.OBJECT }), context()))).toContain('More [Duplicate, Save to Library]');
  });

  it('offers Add to Initiative only on a map', () => {
    expect(labels(tokenMenuItems(token(), context({ mapId: null })))).not.toContain('Add to Initiative');
  });

  it('offers Add to Initiative for a token that is not in the order yet', () => {
    expect(labels(tokenMenuItems(token(), context({ creature: { inOrder: false } })))).toContain('Add to Initiative');
    expect(labels(tokenMenuItems(token(), context({ creature: { inOrder: true } })))).not.toContain('Add to Initiative');
  });

  it('keeps each switch under its name and checks what is on', () => {
    const items = tokenMenuItems(token({ visible: false, obscured: true, layer: TokenLayer.SPIRIT }), context());
    expect(rowsOf(items, 'players-see').map((i) => i.kind === 'command' && [i.label, i.checked]))
      .toEqual([['Hide from Players', true], ['Obscure Identity', true], ['Hide Name', false]]);
    expect(findCommand(items, 'plane')).toMatchObject({ label: 'Spirit layer', checked: true });
    expect(findCommand(tokenMenuItems(token(), context()), 'plane')).toMatchObject({ label: 'Spirit layer', checked: false });
  });

  it('draws one rule above Remove from Map', () => {
    expect(labels(tokenMenuItems(token(), context({ maps: [{ id: 'map-a', name: 'Map A' }] }))).slice(-3))
      .toEqual([MORE, '---', 'Remove from Map']);
  });

  it('leaves the DM items out for anyone else, even with every permission', () => {
    expect(labels(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER })))).toEqual([TURNS]);
  });

  it('offers Place creatures to the DM on a character that may have cast, and to nobody else', () => {
    const pc = token({ characterId: 'char-1' });
    const gm = context({ role: CampaignRole.GM, mayPlaceCreatures: true });
    press(tokenMenuItems(pc, gm), 'place-creatures');
    expect(gm.actions.placeCreatures).toHaveBeenCalledWith(pc);
    for (const ctx of [context({ role: CampaignRole.GM }), context({ role: CampaignRole.PLAYER, mayPlaceCreatures: true })]) {
      expect(allIds(tokenMenuItems(pc, ctx))).not.toContain('place-creatures');
    }
  });

  it('opens Apply effect for the DM alone, and only where the map can', () => {
    const ctx = context();
    const goblin = token();
    press(tokenMenuItems(goblin, ctx), 'apply-effect');
    expect(ctx.actions.applyEffect).toHaveBeenCalledWith(goblin);
    expect(allIds(tokenMenuItems(goblin, context({ role: CampaignRole.PLAYER })))).not.toContain('apply-effect');
    expect(allIds(tokenMenuItems(goblin, context({ actions: { ...actions(), applyEffect: undefined as never } })))).not.toContain('apply-effect');
  });
});

// Granted to the character's sheet on a character's token, and to the
// token's own hit points on a creature's (utils/temporaryHp decides who).
describe('Temporary hit points', () => {
  it("follows a character's rolls, for a player on their own character", () => {
    const pc = token({ characterId: 'char-1', type: TokenType.PLAYER });
    expect(labels(tokenMenuItems(pc, context({ role: CampaignRole.PLAYER, mayViewSheet: true, mayRoll: true, mayGrantTemporaryHp: true }))))
      .toEqual(['View Character Sheet', 'Roll', 'Temporary hit points', '---', TURNS]);
  });

  it("follows a creature's Roll for the DM", () => {
    expect(labels(tokenMenuItems(token(), context({ mayGrantTemporaryHp: true }))))
      .toEqual(['Roll', 'Apply effect', 'Temporary hit points', ...GM_REST]);
  });

  it("is never a player's on a creature, whatever the context says", () => {
    expect(labels(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER, mayGrantTemporaryHp: true, mayRotate: false })))).toEqual([]);
  });

  it('grants them to the token the menu is open on', () => {
    const ctx = context({ mayGrantTemporaryHp: true });
    const wolf = token();
    press(tokenMenuItems(wolf, ctx), 'temporary-hp');
    expect(ctx.actions.grantTemporaryHp).toHaveBeenCalledWith(wolf);
  });
});

describe('Stat block and Apply effect', () => {
  const block = { ac: 13, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 } };
  const withBoth = (extra: Partial<TokenMenuContext> = {}) => context({ actions: { ...actions(), statBlock: spy(), applyEffect: spy() }, ...extra });

  it('are the DM’s, on a creature with a block; its sheet stands in the block’s place', () => {
    const wolf = token({ statBlock: block });
    const ctx = withBoth();
    const items = tokenMenuItems(wolf, ctx);
    expect(labels(items)).toEqual(expect.arrayContaining(['Stat block', 'Apply effect']));
    commandOf(items, 'stat-block').run?.();
    expect(ctx.actions.statBlock).toHaveBeenCalledWith(wolf);
    commandOf(items, 'apply-effect').run?.();
    expect(ctx.actions.applyEffect).toHaveBeenCalledWith(wolf);

    expect(labels(tokenMenuItems(token(), withBoth()))).not.toContain('Stat block');
    const lich = token({ statBlock: block, characterId: 'npc' });
    expect(labels(tokenMenuItems(lich, withBoth({ mayViewSheet: true })))).not.toContain('Stat block');
    // Its sheet left the campaign: a press opens the block then, and so does the menu.
    expect(labels(tokenMenuItems(lich, withBoth()))).toContain('Stat block');
  });

  it('are nobody else’s', () => {
    for (const role of [CampaignRole.PLAYER, CampaignRole.SPECTATOR]) {
      expect(labels(tokenMenuItems(token({ statBlock: block }), withBoth({ role })))).toEqual([TURNS]);
    }
  });
});

describe('how the items look', () => {
  const everything = (items: MenuItem[]) => items.flatMap((i) => (i.kind === 'command' ? [i, ...(i.children ? rowsOf(items, i.id) : [])] : []))
    .filter((i) => i.kind === 'command');

  it('gives each a symbol, and a colour to Remove from Map alone', () => {
    const items = tokenMenuItems(token({ characterId: 'char-1' }), context({ mayViewSheet: true, mayRoll: true, mayTeleport: true, mayPush: true }));
    for (const row of everything(items)) {
      if (row.id.startsWith('size:') || row.id.startsWith('height:') || row.id.startsWith('map:')) continue;
      expect(row.icon, row.label).toBeDefined();
    }
    expect(everything(items).filter((i) => i.tone).map((i) => [i.label, i.tone])).toEqual([['Remove from Map', 'danger']]);
  });

  it('gives Rotate its tooltips', () => {
    const items = tokenMenuItems(token(), context());
    expect(rowsOf(items, 'rotate').map((i) => i.kind === 'command' && i.title))
      .toEqual(['Turn 45 degrees anticlockwise', 'Turn 45 degrees clockwise']);
  });

  it('keeps the menu open for the turns, the sizes and the heights alone', () => {
    const items = tokenMenuItems(token({ characterId: 'char-1' }), context({ mayViewSheet: true, mayRoll: true }));
    expect(everything(items).filter((i) => i.kind === 'command' && i.keepsOpen).map((i) => i.id))
      .toEqual(['rotate-left', 'rotate-right', 'size:0.5', 'size:1', 'size:2', 'size:3', 'size:4', ...HEIGHT_IDS]);
  });
});

describe('the waits', () => {
  const plane = (items: MenuItem[]) => rowsOf(items, 'more').find((i) => i.id === 'plane');

  it('offers no way to the spirit layer while its tools are off, but the way back', () => {
    const ids = (t: Parameters<typeof tokenMenuItems>[0]) => JSON.stringify(tokenMenuItems(t, context({ spiritOffered: false })));
    expect(ids(token())).not.toContain('Spirit layer');
    expect(ids(token({ layer: TokenLayer.SPIRIT }))).toContain('Spirit layer');
  });

  it('says Moving on the crossing while one is on its way, and only then', () => {
    expect(plane(tokenMenuItems(token(), context()))).toMatchObject({ busy: { active: false, label: 'Moving' } });
    expect(plane(tokenMenuItems(token(), context({ busy: { crossing: true, moving: false } }))))
      .toMatchObject({ busy: { active: true, label: 'Moving' } });
  });

  it('says Moving in place of the maps while a move is on its way', () => {
    expect(commandOf(tokenMenuItems(token(), context()), 'move-to-map').busy).toEqual({ active: false, label: 'Moving' });
    expect(commandOf(tokenMenuItems(token(), context({ busy: { crossing: false, moving: true } })), 'move-to-map').busy)
      .toEqual({ active: true, label: 'Moving' });
  });
});

describe('Size', () => {
  const sizes = (items: MenuItem[]) => rowsOf(items, 'size') as MenuCommand[];

  it('offers the DM 0.5 × 0.5 (Tiny) to 4 × 4, the token’s size checked and on the row, and resizes on a change', () => {
    const ctx = context();
    const items = tokenMenuItems(token({ size: { width: 2, height: 2 } }), ctx);
    expect(sizes(items).map((o) => o.label)).toEqual(['0.5 × 0.5', '1 × 1', '2 × 2', '3 × 3', '4 × 4']);
    expect(sizes(items).filter((o) => o.checked).map((o) => o.id)).toEqual(['size:2']);
    expect(commandOf(items, 'size').value).toBe('2 × 2');
    press(items, 'size:2');
    expect(ctx.actions.resize).not.toHaveBeenCalled();
    press(items, 'size:3');
    expect(ctx.actions.resize).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-1' }), 3);
  });

  it('shows a size it does not offer as it is, first', () => {
    const items = tokenMenuItems(token({ size: { width: 5, height: 5 } }), context());
    expect(sizes(items).map((o) => o.label)).toEqual(['5 × 5', '0.5 × 0.5', '1 × 1', '2 × 2', '3 × 3', '4 × 4']);
    expect(sizes(items)[0].checked).toBe(true);
    expect(commandOf(items, 'size').value).toBe('5 × 5');
  });

  it('is never a player’s', () => {
    expect(ids(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER })))).not.toContain('size');
  });
});

describe('Move to scene', () => {
  it('holds the other maps in the campaign’s order, each moving the token there', () => {
    const ctx = context();
    const move = commandOf(tokenMenuItems(token(), ctx), 'move-to-map');
    expect(move.run).toBeUndefined();
    expect(move.children?.map((c) => [c.id, c.label])).toEqual([['map:map-b', 'Map B'], ['map:map-c', 'Map C']]);

    move.children?.[1].run?.();
    expect(ctx.actions.moveToMap).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-1' }), 'map-c');
  });

  it('offers no scene template as a destination', () => {
    const maps = [{ id: 'map-a', name: 'Map A' }, { id: 'tpl', name: 'Ambush', isTemplate: true }, { id: 'map-c', name: 'Map C' }];
    const move = commandOf(tokenMenuItems(token(), context({ maps })), 'move-to-map');
    expect(move.children?.map((c) => c.label)).toEqual(['Map C']);
    expect(ids(tokenMenuItems(token(), context({ maps: maps.slice(0, 2) })))).not.toContain('move-to-map');
  });

  it('holds every map while no map is shown', () => {
    const move = commandOf(tokenMenuItems(token(), context({ mapId: null })), 'move-to-map');
    expect(move.children?.map((c) => c.label)).toEqual(['Map A', 'Map B', 'Map C']);
  });
});

describe('what each item does', () => {
  const goblin = token({ characterId: 'char-1', visible: true, obscured: false });

  it.each([
    ['view-sheet', 'viewSheet', []],
    ['roll', 'rollCharacter', []],
    ['rotate-left', 'rotate', [-45]],
    ['rotate-right', 'rotate', [45]],
    ['edit', 'edit', []],
    ['add-to-initiative', 'addToInitiative', ['map-a']],
    ['duplicate', 'duplicate', []],
    ['save-as-template', 'saveAsTemplate', []],
    ['visibility', 'setVisible', [false]],
    ['identity', 'setObscured', [true]],
    ['name', 'setNameHidden', [true]],
    ['plane', 'setLayer', [TokenLayer.SPIRIT]],
    ['remove', 'remove', []],
  ] as const)('%s calls %s with the token and nothing else', (id, action, args) => {
    const ctx = context({ mayViewSheet: true, mayRoll: true });
    press(tokenMenuItems(goblin, ctx), id);

    expect(ctx.actions[action]).toHaveBeenCalledTimes(1);
    expect(ctx.actions[action]).toHaveBeenCalledWith(goblin, ...args);
    const others = Object.entries(ctx.actions).filter(([name]) => name !== action);
    for (const [, fn] of others) expect(fn).not.toHaveBeenCalled();
  });

  it("rolls a creature's dice from a creature's Roll", () => {
    const ctx = context();
    press(tokenMenuItems(token(), ctx), 'roll-creature');
    expect(ctx.actions.rollCreature).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-1' }));
  });

  it('turns each switch back', () => {
    const ctx = context();
    const items = tokenMenuItems(token({ visible: false, obscured: true, nameHidden: true, layer: TokenLayer.SPIRIT }), ctx);
    for (const id of ['visibility', 'identity', 'name', 'plane']) press(items, id);
    expect(ctx.actions.setNameHidden).toHaveBeenCalledWith(expect.anything(), false);
    expect(ctx.actions.setVisible).toHaveBeenCalledWith(expect.anything(), true);
    expect(ctx.actions.setObscured).toHaveBeenCalledWith(expect.anything(), false);
    expect(ctx.actions.setLayer).toHaveBeenCalledWith(expect.anything(), TokenLayer.TOKEN);
  });

  it('does nothing while the list is built', () => {
    const ctx = context({ mayViewSheet: true, mayRoll: true });
    tokenMenuItems(token({ characterId: 'char-1' }), ctx);
    for (const fn of Object.values(ctx.actions)) expect(fn).not.toHaveBeenCalled();
  });
});

describe('whether there is a menu', () => {
  it('is whether the list has anything in it, for every viewer and token', () => {
    const tokens = [
      token(), token({ characterId: 'char-1' }), token({ type: TokenType.OBJECT }), token({ type: TokenType.PLAYER, characterId: 'char-1' }),
    ];
    for (const role of [CampaignRole.GM, CampaignRole.PLAYER, CampaignRole.SPECTATOR, null]) {
      for (const mayViewSheet of [false, true]) {
        for (const mayRoll of [false, true]) {
          for (const mayRotate of [false, true]) {
            for (const mayGrantTemporaryHp of [false, true]) {
              for (const t of tokens) {
                const { actions: _actions, ...view } = context({ role, mayViewSheet, mayRoll, mayRotate, mayGrantTemporaryHp });
                expect(tokenMenuHasItems(t, view)).toBe(tokenMenuItems(t, context({ role, mayViewSheet, mayRoll, mayRotate, mayGrantTemporaryHp })).length > 0);
              }
            }
          }
        }
      }
    }
  });

  it("is none for a player's creature or a paused player's own token with no character", () => {
    const { actions: _actions, ...view } = context({ role: CampaignRole.PLAYER, mayRotate: false });
    expect(tokenMenuHasItems(token(), view)).toBe(false);
    expect(tokenMenuHasItems(token({ characterId: 'char-1' }), { ...view, mayViewSheet: true })).toBe(true);
  });
});

describe('riding', () => {
  it('offers a player Mount on with the mounts they may use, and runs the one picked', () => {
    const ctx = context({ role: CampaignRole.PLAYER, mounts: [{ id: 'pony', name: 'Pony' }] });
    const items = tokenMenuItems(token(), ctx);
    expect(labels(items)).toEqual([TURNS, 'Mount on [Pony]']);
    const mountOn = commandOf(items, 'mount-on');
    expect(mountOn.children?.map((c) => c.label)).toEqual(['Pony']);
    mountOn.children?.[0].run();
    expect(ctx.actions.mountOn).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-1' }), 'pony');
  });

  it('offers Dismount instead on a rider the viewer may take off', () => {
    const ctx = context({ role: CampaignRole.PLAYER, mayDismount: true, mounts: [{ id: 'pony', name: 'Pony' }] });
    const items = tokenMenuItems(token({ mountedOn: 'horse' }), ctx);
    expect(ids(items)).toContain('dismount');
    expect(ids(items)).not.toContain('mount-on');
    press(items, 'dismount');
    expect(ctx.actions.dismount).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-1' }));
  });

  it('says how the mount acts, and lets the DM bring the rider down by hand', () => {
    const rider = token({ mountedOn: 'horse', mountActs: 'alone' });
    const player = context({ role: CampaignRole.PLAYER, mayDismount: true, ridesInFight: true, mountAlone: true });
    const own = tokenMenuItems(rider, player);
    expect(commandOf(own, 'mount-acts').checked).toBe(true);
    press(own, 'mount-acts');
    expect(player.actions.setMountActs).toHaveBeenCalledWith(rider, 'withRider');
    expect(allIds(own).some((id) => id.startsWith('unseat:'))).toBe(false);
    // Only riding it, they do not say how it acts.
    expect(allIds(tokenMenuItems(rider, context({ role: CampaignRole.PLAYER, mayDismount: true, ridesInFight: true })))).not.toContain('mount-acts');
    const gm = context({ mayDismount: true, ridesInFight: true, mountAlone: false });
    expect(commandOf(tokenMenuItems(rider, gm), 'mount-acts').checked).toBe(false);
    const all = tokenMenuItems(rider, gm);
    expect(allIds(all).filter((id) => id.startsWith('unseat:'))).toEqual(['unseat:save', 'unseat:prone', 'unseat:feet']);
    expect(allIds(tokenMenuItems(rider, context({ mayDismount: true }))).filter((id) => /^unseat|mount-acts/.test(id))).toEqual([]);
  });

  it('takes the getting on or off of this turn back', () => {
    const ctx = context({ role: CampaignRole.PLAYER, rodeNow: true });
    const items = tokenMenuItems(token(), ctx);
    expect(commandOf(items, 'take-back-ride').label).toBe('Take back dismounting');
    press(items, 'take-back-ride');
    expect(ctx.actions.takeBackRide).toHaveBeenCalled();
  });

  it('offers neither with nothing to mount', () => {
    expect(labels(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER })))).toEqual([TURNS]);
  });
});

describe('the rare actions on a creature', () => {
  const all = { groupIds: ['tok-1', 'tok-2'], inLair: false, mayRunOutOfBreath: true, weaknesses: ['sunlight', 'runningWater', 'stake'] as const, mayAfflict: true };
  const creature = { ...all, weaknesses: [...all.weaknesses] };

  it('stand with their groups, the seldom ones in More, each asking for its own', () => {
    const goblin = token();
    const ctx = context({ creature });
    const items = tokenMenuItems(goblin, ctx);
    expect(labels(items).slice(0, 6)).toEqual([
      'Roll', 'Apply effect', 'Weakness [Sunlight, Running water, Stake to the heart]', '---', 'Add to Initiative', 'Roll initiative as group',
    ]);
    expect(commandOf(items, 'more').children?.map((c) => [c.label, !!c.rule])).toEqual([
      ['Affliction', true], ['Out of breath', false], ['Sense traps', false], ['Mark as in Lair', true], ['Spirit layer', true], ['Duplicate', true], ['Save to Library', false],
    ]);
    for (const id of ['roll-group', 'lair', 'breath', 'affliction']) press(items, id);
    expect(ctx.actions.rollGroup).toHaveBeenCalledWith(['tok-1', 'tok-2']);
    expect(ctx.actions.setInLair).toHaveBeenCalledWith(goblin, true);
    expect(ctx.actions.outOfBreath).toHaveBeenCalledWith(goblin);
    expect(ctx.actions.afflict).toHaveBeenCalledWith(goblin);
    press(items, 'weakness:runningWater');
    expect(ctx.actions.weakness).toHaveBeenCalledWith(goblin, 'runningWater');
  });

  it('hide the group with Stealth, and stop it', () => {
    const ctx = context({ creature: { hide: { tokenIds: ['tok-1', 'tok-2'], hiding: false } } });
    press(tokenMenuItems(token(), ctx), 'hide');
    expect(ctx.actions.hide).toHaveBeenCalledWith(['tok-1', 'tok-2']);
    const stop = tokenMenuItems(token(), { ...ctx, creature: { hide: { tokenIds: ['tok-1'], hiding: true } } });
    expect(labels(stop)).toContain('Stop hiding');
    press(stop, 'hide');
    expect(ctx.actions.stopHiding).toHaveBeenCalledWith(['tok-1']);
  });

  it('wake a sleeper, for a player beside them too', () => {
    const ctx = context({ role: CampaignRole.PLAYER, mayWake: true });
    press(tokenMenuItems(token(), ctx), 'wake');
    expect(ctx.actions.wake).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-1' }));
    expect(labels(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER })))).not.toContain('Wake');
  });

  it('say whether a creature attacks recklessly', () => {
    const reckless = { trait: 'Reckless', effectId: 'e1' };
    const ctx = context({ creature: { reckless } });
    const items = tokenMenuItems(token(), ctx);
    expect(rowsOf(items, 'more').find((i) => i.id === 'reckless')).toMatchObject({ label: 'Attack recklessly', checked: true });
    press(items, 'reckless');
    expect(ctx.actions.setReckless).toHaveBeenCalledWith(expect.anything(), reckless);
  });

  it('take the mark of a lair off again', () => {
    const ctx = context({ creature: { inLair: true } });
    const items = tokenMenuItems(token(), ctx);
    expect(rowsOf(items, 'more').find((i) => i.id === 'lair')).toMatchObject({ label: 'Mark as in Lair', checked: true });
    press(items, 'lair');
    expect(ctx.actions.setInLair).toHaveBeenCalledWith(expect.anything(), false);
  });

  it.each([CampaignRole.PLAYER, CampaignRole.SPECTATOR, null])('are never there for %s, whatever the view says', (role) => {
    expect(tokenMenuItems(token(), context({ role, mayRotate: false, creature }))).toEqual([]);
  });

  it('leave the menu as it was where none applies', () => {
    expect(labels(tokenMenuItems(token(), context({ creature: { weaknesses: [], mayRunOutOfBreath: false } })))).toEqual(labels(tokenMenuItems(token(), context())));
  });
});

describe('Height', () => {
  it('offers the heights, with one set elsewhere in its place, and asks only for another', () => {
    const own = token({ elevation: 35 });
    const ctx = context({ role: CampaignRole.PLAYER, mayRotate: false, mayRaise: true });
    const items = tokenMenuItems(own, ctx);
    const rows = rowsOf(items, 'height') as MenuCommand[];
    expect(commandOf(items, 'height').value).toBe('35 ft');
    expect(rows.filter((r) => r.checked).map((r) => r.label)).toEqual(['35 ft']);
    expect(rows.map((o) => o.label).slice(0, 9)).toEqual(['On the ground', '5 ft', '10 ft', '15 ft', '20 ft', '25 ft', '30 ft', '35 ft', '40 ft']);
    press(items, 'height:35');
    expect(ctx.actions.setHeight).not.toHaveBeenCalled();
    press(items, 'height:0');
    expect(ctx.actions.setHeight).toHaveBeenCalledWith(own, 0);
  });

  it("is not there on another's token, nor for a spectator", () => {
    expect(ids(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER })))).not.toContain('height');
    expect(ids(tokenMenuItems(token(), context({ role: CampaignRole.SPECTATOR, mayRaise: true })))).not.toContain('height');
  });

  // It was "Flying" in Edit Token alone.
  it('is the DM’s on any creature, and on no object', () => {
    const ctx = context();
    const goblin = token();
    press(tokenMenuItems(goblin, ctx), 'height:30');
    expect(ctx.actions.setHeight).toHaveBeenCalledWith(goblin, 30);
    expect(ids(tokenMenuItems(token({ type: TokenType.OBJECT }), context()))).not.toContain('height');
  });
});

describe('Sense traps', () => {
  it('asks for the creature the DM opened the menu on', () => {
    const ctx = context();
    const goblin = token();
    press(tokenMenuItems(goblin, ctx), 'sense-traps');
    expect(ctx.actions.senseTraps).toHaveBeenCalledWith(goblin);
  });

  it('is offered to nobody but the DM, and on no object', () => {
    for (const role of [CampaignRole.PLAYER, CampaignRole.SPECTATOR, null]) {
      expect(allIds(tokenMenuItems(token({ characterId: 'c', type: TokenType.PLAYER }), context({ role, mayViewSheet: true })))).not.toContain('sense-traps');
    }
    expect(allIds(tokenMenuItems(token({ type: TokenType.OBJECT }), context()))).not.toContain('sense-traps');
  });
});

describe('Take along', () => {
  it('is a check on a token that grapples a creature, keeps the menu open and asks for the other way', () => {
    for (const on of [true, false]) {
      const ctx = context({ role: CampaignRole.PLAYER, mayRotate: false, takesAlong: on });
      const item = commandOf(tokenMenuItems(token(), ctx), 'take-along');
      expect(item).toMatchObject({ checked: on, keepsOpen: true });
      item.run?.();
      expect(ctx.actions.setTakeAlong).toHaveBeenCalledWith(expect.anything(), !on);
    }
  });

  it('is not there on one that holds nobody', () => {
    expect(allIds(tokenMenuItems(token(), context()))).not.toContain('take-along');
  });
});
