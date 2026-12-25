/**
 * The token menu as data: which items a viewer is offered on a token, in
 * what order, how each looks and what each does. Pure, so each rule is
 * checked here alone; MapCanvasMenus.test.tsx checks the menu MapCanvas
 * draws from it.
 */

import { describe, it, expect, vi, type Mock } from 'vitest';
import { CampaignRole, TokenLayer, TokenType, type Token } from '@/types';
import type { MenuCommand, MenuItem } from '@/components/ui/menu';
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

function actions(): Record<keyof TokenMenuActions, Mock<(...args: unknown[]) => void>> {
  return {
    viewSheet: spy(), rollCharacter: spy(), grantTemporaryHp: spy(), rotate: spy(), resize: spy(), rollCreature: spy(), edit: spy(),
    addToInitiative: spy(), duplicate: spy(), saveAsTemplate: spy(), setVisible: spy(), setObscured: spy(), setNameHidden: spy(),
    setLayer: spy(), moveToMap: spy(), mountOn: spy(), dismount: spy(), remove: spy(), teleport: spy(), push: spy(),
    rollGroup: spy(), setInLair: spy(), outOfBreath: spy(), weakness: spy(), afflict: spy(), setHeight: spy(), senseTraps: spy(), setTakeAlong: spy(),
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
    actions: actions(),
    ...extra,
  };
}

/** Each row as its label, a rule as ---. */
const labels = (items: MenuItem[]) => items.map((i) => (i.kind === 'separator' ? '---' : i.label));
const ids = (items: MenuItem[]) => items.map((i) => i.id);
function commandOf(items: MenuItem[], id: string): MenuCommand {
  const item = items.find((i) => i.id === id);
  if (!item || item.kind !== 'command') throw new Error(`no command ${id}`);
  return item;
}

/** The DM's items on an object; a creature or a character has Sense traps before them. */
const OBJECT_ITEMS = [
  'Edit Token', 'Add to Initiative', 'Duplicate Token', 'Save as Template', 'Hide from Players', 'Obscure Identity', 'Hide Name from Players',
  'Send to Spirit Realm', '---', 'Move to Map…', '---', 'Remove from Map',
];
const GM_ITEMS = ['Sense traps', ...OBJECT_ITEMS];

describe('Sense traps', () => {
  it('asks for the creature the DM opened the menu on', () => {
    const ctx = context();
    const goblin = token();
    commandOf(tokenMenuItems(goblin, ctx), 'sense-traps').run?.();
    expect(ctx.actions.senseTraps).toHaveBeenCalledWith(goblin);
  });

  it('is offered to nobody but the DM, and on no object', () => {
    for (const role of [CampaignRole.PLAYER, CampaignRole.SPECTATOR, null]) {
      expect(ids(tokenMenuItems(token({ characterId: 'c', type: TokenType.PLAYER }), context({ role, mayViewSheet: true })))).not.toContain('sense-traps');
    }
    expect(ids(tokenMenuItems(token({ type: TokenType.OBJECT }), context()))).not.toContain('sense-traps');
  });
});

describe('what a viewer who is not the DM is offered', () => {
  it.each([CampaignRole.PLAYER, CampaignRole.SPECTATOR, null])('as %s: the sheet, its rolls and the turns, as allowed', (role) => {
    const pc = token({ characterId: 'char-1', type: TokenType.PLAYER });
    expect(labels(tokenMenuItems(pc, context({ role, mayViewSheet: true, mayRoll: true, mayRotate: true }))))
      .toEqual(['View Character Sheet', 'Roll...', 'Rotate Left', 'Rotate Right']);
    expect(labels(tokenMenuItems(pc, context({ role, mayViewSheet: true, mayRoll: false, mayRotate: false }))))
      .toEqual(['View Character Sheet']);
    expect(tokenMenuItems(token(), context({ role, mayRotate: false }))).toEqual([]);
  });

  it('offers Teleport on a token they may move, and only then (p08)', () => {
    const pc = token({ characterId: 'char-1', type: TokenType.PLAYER });
    const ctx = context({ role: CampaignRole.PLAYER, mayRotate: false, mayTeleport: true });
    const items = tokenMenuItems(pc, ctx);
    expect(labels(items)).toEqual(['Teleport']);
    commandOf(items, 'teleport').run?.();
    expect(ctx.actions.teleport).toHaveBeenCalledWith(pc);
    expect(tokenMenuItems(pc, context({ role: CampaignRole.PLAYER, mayRotate: false }))).toEqual([]);
  });

  it('offers Push or pull where the viewer may push the token, after Teleport (D2)', () => {
    const goblin = token();
    const ctx = context({ role: CampaignRole.PLAYER, mayRotate: false, mayTeleport: true, mayPush: true });
    const items = tokenMenuItems(goblin, ctx);
    expect(labels(items)).toEqual(['Teleport', 'Push or pull...']);
    commandOf(items, 'push').run?.();
    expect(ctx.actions.push).toHaveBeenCalledWith(goblin);
    expect(labels(tokenMenuItems(goblin, context({ role: CampaignRole.PLAYER, mayRotate: false })))).toEqual([]);
  });

  it('offers no sheet or roll for a token with no character, whatever the context says', () => {
    expect(labels(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER, mayViewSheet: true, mayRoll: true, mayRotate: false }))))
      .toEqual([]);
  });
});

describe("the DM's items", () => {
  it('on a creature: the turns, its Roll..., then every DM item with the rules between', () => {
    const items = tokenMenuItems(token(), context());
    expect(labels(items)).toEqual(['Rotate Left', 'Rotate Right', 'Size', 'Roll...', ...GM_ITEMS]);
    expect(ids(items)).toEqual([
      'rotate-left', 'rotate-right', 'size', 'roll-creature', 'sense-traps', 'edit', 'add-to-initiative', 'duplicate', 'save-as-template',
      'visibility', 'identity', 'name', 'plane', 'separator-moves', 'move-to-map', 'separator-remove', 'remove',
    ]);
  });

  it("on a character: its sheet and Roll... first, and no creature's Roll..., whatever the token's type", () => {
    for (const type of [TokenType.PLAYER, TokenType.NPC, undefined]) {
      const items = tokenMenuItems(token({ characterId: 'char-1', type }), context({ mayViewSheet: true, mayRoll: true }));
      expect(labels(items)).toEqual(['View Character Sheet', 'Roll...', 'Rotate Left', 'Rotate Right', 'Size', ...GM_ITEMS]);
      expect(ids(items).slice(0, 2)).toEqual(['view-sheet', 'roll']);
    }
  });

  it('takes a token with no type for a creature, and for a player with a character', () => {
    expect(labels(tokenMenuItems(token({ type: undefined }), context()))).toContain('Roll...');
    expect(labels(tokenMenuItems(token({ type: undefined, characterId: 'gone' }), context()))).not.toContain('Roll...');
  });

  it('offers no Roll... for a player token or an object without a character', () => {
    for (const type of [TokenType.PLAYER, TokenType.OBJECT]) {
      expect(labels(tokenMenuItems(token({ type }), context()))).not.toContain('Roll...');
    }
  });

  it('keeps an object on its plane', () => {
    expect(labels(tokenMenuItems(token({ type: TokenType.OBJECT }), context())))
      .toEqual(['Rotate Left', 'Rotate Right', 'Size', ...OBJECT_ITEMS.filter((l) => l !== 'Send to Spirit Realm')]);
  });

  it('offers Add to Initiative only on a map', () => {
    expect(labels(tokenMenuItems(token(), context({ mapId: null })))).not.toContain('Add to Initiative');
  });

  it('names each switch by what it would do', () => {
    const items = tokenMenuItems(token({ visible: false, obscured: true, layer: TokenLayer.SPIRIT }), context());
    expect(labels(items)).toEqual(expect.arrayContaining(['Reveal to Players', 'Reveal Identity', 'Return to Material Plane']));
  });

  it('draws one rule above Remove from Map when there is no other map to move to', () => {
    expect(labels(tokenMenuItems(token(), context({ maps: [{ id: 'map-a', name: 'Map A' }] }))).slice(-3))
      .toEqual(['Send to Spirit Realm', '---', 'Remove from Map']);
  });

  it('leaves the DM items out for anyone else, even with every permission', () => {
    expect(labels(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER })))).toEqual(['Rotate Left', 'Rotate Right']);
  });
});

// Granted to the character's sheet on a character's token, and to the
// token's own hit points on a creature's (utils/temporaryHp decides who).
describe('Temporary HP...', () => {
  it("follows a character's rolls, for a player on their own character", () => {
    const pc = token({ characterId: 'char-1', type: TokenType.PLAYER });
    expect(labels(tokenMenuItems(pc, context({ role: CampaignRole.PLAYER, mayViewSheet: true, mayRoll: true, mayGrantTemporaryHp: true }))))
      .toEqual(['View Character Sheet', 'Roll...', 'Temporary HP...', 'Rotate Left', 'Rotate Right']);
  });

  it("follows a creature's Roll... for the DM", () => {
    expect(labels(tokenMenuItems(token(), context({ mayGrantTemporaryHp: true }))))
      .toEqual(['Rotate Left', 'Rotate Right', 'Size', 'Roll...', 'Temporary HP...', ...GM_ITEMS]);
  });

  it("is never a player's on a creature, whatever the context says", () => {
    expect(labels(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER, mayGrantTemporaryHp: true, mayRotate: false })))).toEqual([]);
  });

  it('grants them to the token the menu is open on', () => {
    const ctx = context({ mayGrantTemporaryHp: true });
    const wolf = token();
    commandOf(tokenMenuItems(wolf, ctx), 'temporary-hp').run?.();
    expect(ctx.actions.grantTemporaryHp).toHaveBeenCalledWith(wolf);
  });
});

describe('how the items look', () => {
  it('gives each its tone, Edit Token its weight and Rotate its tooltips, the rest plain', () => {
    const items = tokenMenuItems(token({ characterId: 'char-1' }), context({ mayViewSheet: true, mayRoll: true }));
    const looks = items.filter((i) => i.kind === 'command').map((i) => [i.label, i.tone ?? 'plain', i.strong ?? false, i.title ?? null]);
    expect(looks).toEqual([
      ['View Character Sheet', 'plain', false, null],
      ['Roll...', 'plain', false, null],
      ['Rotate Left', 'plain', false, 'Turn 45 degrees anticlockwise'],
      ['Rotate Right', 'plain', false, 'Turn 45 degrees clockwise'],
      ['Sense traps', 'plain', false, null],
      ['Edit Token', 'brand', true, null],
      ['Add to Initiative', 'accent', false, null],
      ['Duplicate Token', 'plain', false, null],
      ['Save as Template', 'plain', false, null],
      ['Hide from Players', 'plain', false, null],
      ['Obscure Identity', 'plain', false, null],
      ['Hide Name from Players', 'plain', false, null],
      ['Send to Spirit Realm', 'spirit', false, null],
      ['Move to Map…', 'accent', false, null],
      ['Remove from Map', 'danger', false, null],
    ]);
  });

  it('gives the way back from the spirit realm the brand tone', () => {
    expect(commandOf(tokenMenuItems(token({ layer: TokenLayer.SPIRIT }), context()), 'plane').tone).toBe('brand');
  });

  it('keeps the menu open for the turns alone', () => {
    const items = tokenMenuItems(token({ characterId: 'char-1' }), context({ mayViewSheet: true, mayRoll: true }));
    expect(items.filter((i) => i.kind === 'command' && i.keepsOpen).map((i) => i.id)).toEqual(['rotate-left', 'rotate-right']);
  });
});

describe('the waits', () => {
  it('says Moving… on the crossing while one is on its way, and only then', () => {
    expect(commandOf(tokenMenuItems(token(), context()), 'plane').busy).toEqual({ active: false, label: 'Moving…' });
    expect(commandOf(tokenMenuItems(token(), context({ busy: { crossing: true, moving: false } })), 'plane').busy)
      .toEqual({ active: true, label: 'Moving…' });
  });

  it('says Moving… in place of the maps while a move is on its way', () => {
    expect(commandOf(tokenMenuItems(token(), context()), 'move-to-map').busy).toEqual({ active: false, label: 'Moving…' });
    expect(commandOf(tokenMenuItems(token(), context({ busy: { crossing: false, moving: true } })), 'move-to-map').busy)
      .toEqual({ active: true, label: 'Moving…' });
  });

  it('leaves every other item without a wait', () => {
    const items = tokenMenuItems(token({ characterId: 'char-1' }), context({ mayViewSheet: true, mayRoll: true }));
    expect(items.filter((i) => i.kind === 'command' && i.busy).map((i) => i.id)).toEqual(['plane', 'move-to-map']);
  });
});

describe('Size', () => {
  const sizeOf = (items: MenuItem[]) => {
    const item = items.find((i) => i.id === 'size');
    if (!item || item.kind !== 'select') throw new Error('no Size select');
    return item;
  };

  it('offers the DM 0.5 × 0.5 (Tiny) to 4 × 4 at the token’s size, and resizes on a change', () => {
    const ctx = context();
    const size = sizeOf(tokenMenuItems(token({ size: { width: 2, height: 2 } }), ctx));
    expect(size.options.map((o) => o.label)).toEqual(['0.5 × 0.5', '1 × 1', '2 × 2', '3 × 3', '4 × 4']);
    expect(size.value).toBe('2');
    size.onChange('2');
    expect(ctx.actions.resize).not.toHaveBeenCalled();
    size.onChange('3');
    expect(ctx.actions.resize).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-1' }), 3);
  });

  it('shows a size it does not offer as it is, first', () => {
    const size = sizeOf(tokenMenuItems(token({ size: { width: 5, height: 5 } }), context()));
    expect(size.options.map((o) => o.label)).toEqual(['5 × 5', '0.5 × 0.5', '1 × 1', '2 × 2', '3 × 3', '4 × 4']);
    expect(size.value).toBe('5 × 5');
  });

  it('is never a player’s', () => {
    expect(ids(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER })))).not.toContain('size');
  });
});

describe('Move to Map…', () => {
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
    commandOf(tokenMenuItems(goblin, ctx), id).run?.();

    expect(ctx.actions[action]).toHaveBeenCalledTimes(1);
    expect(ctx.actions[action]).toHaveBeenCalledWith(goblin, ...args);
    const others = Object.entries(ctx.actions).filter(([name]) => name !== action);
    for (const [, fn] of others) expect(fn).not.toHaveBeenCalled();
  });

  it("rolls a creature's dice from a creature's Roll...", () => {
    const ctx = context();
    commandOf(tokenMenuItems(token(), ctx), 'roll-creature').run?.();
    expect(ctx.actions.rollCreature).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-1' }));
  });

  it('turns each switch back', () => {
    const ctx = context();
    const items = tokenMenuItems(token({ visible: false, obscured: true, nameHidden: true, layer: TokenLayer.SPIRIT }), ctx);
    for (const id of ['visibility', 'identity', 'name', 'plane']) commandOf(items, id).run?.();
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
  it('offers a player Mount on… with the mounts they may use, and runs the one picked', () => {
    const ctx = context({ role: CampaignRole.PLAYER, mounts: [{ id: 'pony', name: 'Pony' }] });
    const items = tokenMenuItems(token(), ctx);
    expect(labels(items)).toEqual(['Rotate Left', 'Rotate Right', 'Mount on…']);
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
    commandOf(items, 'dismount').run?.();
    expect(ctx.actions.dismount).toHaveBeenCalledWith(expect.objectContaining({ id: 'tok-1' }));
  });

  it('offers neither with nothing to mount', () => {
    expect(labels(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER })))).toEqual(['Rotate Left', 'Rotate Right']);
  });
});

describe('the rare actions on a creature', () => {
  const all = { groupIds: ['tok-1', 'tok-2'], inLair: false, mayRunOutOfBreath: true, weaknesses: ['sunlight', 'runningWater', 'stake'] as const, mayAfflict: true };
  const creature = { ...all, weaknesses: [...all.weaknesses] };

  it('stand after Add to Initiative, each asking for its own', () => {
    const goblin = token();
    const ctx = context({ creature });
    const items = tokenMenuItems(goblin, ctx);
    const at = labels(items).indexOf('Add to Initiative');
    expect(labels(items).slice(at, at + 7)).toEqual(['Add to Initiative', 'Roll initiative as group', 'Mark as in Lair', 'Out of breath', 'Weakness', 'Affliction', 'Duplicate Token']);
    for (const id of ['roll-group', 'lair', 'breath', 'affliction']) commandOf(items, id).run?.();
    expect(ctx.actions.rollGroup).toHaveBeenCalledWith(['tok-1', 'tok-2']);
    expect(ctx.actions.setInLair).toHaveBeenCalledWith(goblin, true);
    expect(ctx.actions.outOfBreath).toHaveBeenCalledWith(goblin);
    expect(ctx.actions.afflict).toHaveBeenCalledWith(goblin);
    const choices = commandOf(items, 'weakness').children!;
    expect(choices.map((c) => c.label)).toEqual(['Sunlight', 'Running water', 'Stake to the heart']);
    choices[1].run();
    expect(ctx.actions.weakness).toHaveBeenCalledWith(goblin, 'runningWater');
  });

  it('take the mark of a lair off again', () => {
    const ctx = context({ creature: { inLair: true } });
    const items = tokenMenuItems(token(), ctx);
    expect(commandOf(items, 'lair').label).toBe('Unmark as in Lair');
    commandOf(items, 'lair').run?.();
    expect(ctx.actions.setInLair).toHaveBeenCalledWith(expect.anything(), false);
  });

  it.each([CampaignRole.PLAYER, CampaignRole.SPECTATOR, null])('are never there for %s, whatever the view says', (role) => {
    expect(tokenMenuItems(token(), context({ role, mayRotate: false, creature }))).toEqual([]);
  });

  it('leave the menu as it was where none applies', () => {
    expect(labels(tokenMenuItems(token(), context({ creature: { weaknesses: [], mayRunOutOfBreath: false } })))).toEqual(labels(tokenMenuItems(token(), context())));
  });
});

describe("a player's Height", () => {
  const height = (items: MenuItem[]) => items.find((i) => i.id === 'height');

  it('offers the heights, with one set elsewhere in its place, and asks only for another', () => {
    const own = token({ elevation: 35 });
    const ctx = context({ role: CampaignRole.PLAYER, mayRotate: false, mayRaise: true });
    const item = height(tokenMenuItems(own, ctx));
    if (item?.kind !== 'select') throw new Error('no Height');
    expect(item.value).toBe('35');
    expect(item.options.map((o) => o.label).slice(0, 9)).toEqual(['On the ground', '5 ft', '10 ft', '15 ft', '20 ft', '25 ft', '30 ft', '35 ft', '40 ft']);
    item.onChange('35');
    expect(ctx.actions.setHeight).not.toHaveBeenCalled();
    item.onChange('0');
    expect(ctx.actions.setHeight).toHaveBeenCalledWith(own, 0);
  });

  it("is not there on another's token, nor for the DM or a spectator", () => {
    expect(height(tokenMenuItems(token(), context({ role: CampaignRole.PLAYER })))).toBeUndefined();
    for (const role of [CampaignRole.GM, CampaignRole.SPECTATOR]) expect(height(tokenMenuItems(token(), context({ role, mayRaise: true })))).toBeUndefined();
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
    expect(tokenMenuItems(token(), context()).some((i) => i.id === 'take-along')).toBe(false);
  });
});
