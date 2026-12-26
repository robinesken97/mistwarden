// Added for Mistwarden on 2026-12-14.
/**
 * Blindsight, truesight, `seesInvisible` and `ignoresMagicalDarkness`, with
 * and without magical darkness (utils/visibilityRule.ts, applied by
 * spirit-layer.ts playerSightOnLitMap). The shared scenarios in
 * __fixtures__/vision-scenarios.json cover the senses without darkness, on
 * both sides of the wire.
 */
import type { Side } from '../rules/effects/aura';
import { NO_COVER, filterTokensByLighting, filterTokensByRole, playerSightOnLitMap, tokensSentTo } from '../spirit-layer';
import { darknessOutlines, type AreaFrame } from '../areaGeometry';

const FRAME: AreaFrame = {
  width: 20, height: 20, gridSize: 100, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance',
};
// A 20 ft sphere around the centre of square (10, 10): darkness over squares 6..14 across, row y=9 is its centre row.
const DARK = darknessOutlines([{ shape: 'sphere', anchorX: 1050, anchorY: 1050, angle: 0, sizeFt: 20, widthFt: null, exact: true, effect: 'magicalDarkness', audience: 'ALL' }], FRAME);
// A wall between squares 4 and 5 of every row.
const WALL = [{ id: 'w', x1: 500, y1: 0, x2: 500, y2: 2000, type: 'wall' }];

type T = {
  id: string; name: string; imageUrl: string; position: { x: number; y: number }; size: { width: number; height: number }; layer: 'token'; visible: boolean;
  controlledBy: string | null; rotation: number; conditions: string[]; metadata: Record<string, unknown>;
  sightRadius?: number; blindsightRadius?: number; truesightRadius?: number; seesInvisible?: boolean; ignoresMagicalDarkness?: boolean;
  hiddenConditions?: string[]; obscured?: boolean; disposition?: 'friendly' | 'neutral' | 'hostile' | null; type?: string; light?: { enabled: boolean; brightRadius: number; dimRadius: number; color: string };
};
const token = (id: string, x: number, y: number, more: Partial<T> = {}): T => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...more,
});
const mine = (x: number, more: Partial<T> = {}) => token('mine', x, 9, { controlledBy: 'p1', ...more });
const ghost = (x: number, more: Partial<T> = {}) => token('ghost', x, 9, { conditions: ['Invisible'], ...more });

// What a player is sent: the role filter first, as every caller does, then sight.
const seen = (tokens: T[], over: { dark?: boolean; gi?: boolean; walls?: unknown[]; sides?: ReadonlyMap<string, Side> } = {}) =>
  filterTokensByLighting(
    filterTokensByRole(NO_COVER, tokens, 'PLAYER', false, 'p1', undefined, over.sides), 'p1', over.walls ?? [], over.dark === false ? FRAME : { ...FRAME, magicalDarkness: DARK }, true, [], over.gi ?? false
  ).map((t) => t.id);

describe('darkvision that ignores magical darkness', () => {
  it('sees a creature inside it, and beyond it, within its radius', () => {
    const viewer = mine(2, { sightRadius: 14, ignoresMagicalDarkness: true });
    expect(seen([viewer, token('inside', 8, 9)])).toContain('inside');
    expect(seen([viewer, token('beyond', 15, 9)])).toContain('beyond');
  });

  it('still stops at its radius', () => {
    expect(seen([mine(2, { sightRadius: 5, ignoresMagicalDarkness: true }), token('inside', 8, 9)])).not.toContain('inside');
  });

  it('standing inside the darkness, sees by darkvision', () => {
    expect(seen([mine(9, { sightRadius: 14, ignoresMagicalDarkness: true }), token('near', 10, 9)])).toContain('near');
  });

  it('is darkvision as before without the darkness, and a wall still stops it', () => {
    const viewer = mine(2, { sightRadius: 14, ignoresMagicalDarkness: true });
    expect(seen([viewer, token('near', 4, 9)], { dark: false })).toContain('near');
    expect(seen([viewer, token('behind', 8, 9)], { walls: WALL })).not.toContain('behind');
  });

  it('is not given by the flag alone: with no darkvision it sees nothing in the dark', () => {
    expect(seen([mine(2, { ignoresMagicalDarkness: true }), token('inside', 8, 9)])).not.toContain('inside');
  });

  it('does not light global illumination in the darkness', () => {
    expect(seen([mine(2, { ignoresMagicalDarkness: true }), token('inside', 8, 9)], { gi: true })).not.toContain('inside');
  });
});

describe('truesight', () => {
  const eyes = (r: number) => mine(2, { truesightRadius: r });

  it.each([true, false])('sees in the dark within its radius, magical darkness on or off (%s)', (dark) => {
    expect(seen([eyes(14), token('inside', 8, 9)], { dark })).toContain('inside');
    expect(seen([eyes(14), token('beyond', 15, 9)], { dark })).toContain('beyond');
  });

  it('does not reach past its radius', () => {
    expect(seen([eyes(5), token('inside', 8, 9)])).not.toContain('inside');
    expect(seen([eyes(5), token('inside', 8, 9)], { dark: false })).not.toContain('inside');
  });

  it('is sight: a wall hides what is behind it', () => {
    expect(seen([eyes(14), token('behind', 8, 9)], { walls: WALL })).not.toContain('behind');
  });

  it('sees from inside the darkness', () => {
    expect(seen([mine(9, { truesightRadius: 6 }), token('near', 11, 9)])).toContain('near');
  });
});

describe('blindsight', () => {
  const feel = (r: number) => mine(2, { blindsightRadius: r });

  it.each([true, false])('perceives a creature within its radius through a wall, magical darkness on or off (%s)', (dark) => {
    expect(seen([feel(7), token('behind', 6, 9)], { dark, walls: WALL })).toContain('behind');
  });

  it('perceives one inside magical darkness, which darkvision cannot', () => {
    expect(seen([feel(7), token('inside', 8, 9)])).toContain('inside');
    expect(seen([mine(2, { sightRadius: 14 }), token('inside', 8, 9)])).not.toContain('inside');
  });

  it('does not reach past its radius', () => {
    expect(seen([feel(5), token('far', 8, 9)], { walls: WALL })).not.toContain('far');
    expect(seen([feel(5), token('far', 8, 9)])).not.toContain('far');
  });

  it('perceives a creature the viewer controls nothing of, in a lit map, only within its radius', () => {
    expect(seen([feel(5), token('near', 5, 9), token('far', 12, 9)], { gi: true })).toEqual(['mine', 'near', 'far'].filter((id) => id !== 'far'));
  });
});

describe('invisible creatures', () => {
  it('are not seen by someone who sees them lit', () => {
    expect(seen([mine(2), token('plain', 4, 9), ghost(5)], { dark: false, gi: true })).toEqual(['mine', 'plain']);
  });

  it('are seen by one who sees invisible, where they could see them', () => {
    expect(seen([mine(2, { seesInvisible: true }), ghost(5)], { dark: false, gi: true })).toContain('ghost');
    expect(seen([mine(2, { seesInvisible: true }), ghost(8)], { gi: true, walls: WALL })).not.toContain('ghost');
  });

  it('are not seen by one who sees invisible, where they stand in magical darkness or in the dark', () => {
    expect(seen([mine(2, { seesInvisible: true }), ghost(8)], { gi: true })).not.toContain('ghost');
    expect(seen([mine(2, { seesInvisible: true }), ghost(5)], { dark: false })).not.toContain('ghost');
  });

  it('are seen by truesight within its radius, in magical darkness too, and not beyond', () => {
    expect(seen([mine(2, { truesightRadius: 8 }), ghost(8)])).toContain('ghost');
    expect(seen([mine(2, { truesightRadius: 4 }), ghost(8)])).not.toContain('ghost');
  });

  it('are perceived by blindsight within its radius, through a wall, in magical darkness', () => {
    expect(seen([mine(2, { blindsightRadius: 7 }), ghost(8)], { walls: WALL })).toContain('ghost');
    expect(seen([mine(2, { blindsightRadius: 5 }), ghost(8)], { walls: WALL })).not.toContain('ghost');
  });

  it('are not seen by plain darkvision, even ignoring magical darkness', () => {
    expect(seen([mine(2, { sightRadius: 14, ignoresMagicalDarkness: true }), ghost(8)])).not.toContain('ghost');
    expect(seen([mine(2, { sightRadius: 14 }), ghost(5)], { dark: false })).not.toContain('ghost');
  });

  it('are seen by the player who controls them', () => {
    expect(seen([token('mine', 2, 9, { controlledBy: 'p1', conditions: ['Invisible'] })])).toEqual(['mine']);
  });

  it('stay unseen when the condition is DM only or the token is obscured, though the copy a player holds shows none', () => {
    const hidden = ghost(5, { hiddenConditions: ['Invisible'] });
    const veiled = ghost(5, { obscured: true });
    for (const g of [hidden, veiled]) {
      expect(seen([mine(2), g], { dark: false, gi: true })).not.toContain('ghost');
      expect(seen([mine(2, { seesInvisible: true }), g], { dark: false, gi: true })).toContain('ghost');
    }
  });

  it('are not given away by a torch they carry', () => {
    const torch = { enabled: true, brightRadius: 4, dimRadius: 8, color: '#fff' };
    expect(seen([mine(2), token('bearer', 5, 9, { light: torch })], { dark: false })).toContain('bearer');
    expect(seen([mine(2), ghost(5, { light: torch })], { dark: false })).not.toContain('ghost');
    expect(seen([mine(2, { seesInvisible: true }), ghost(5, { light: torch })], { dark: false })).toContain('ghost');
  });

  it('a creature that carries the condition is invisible whatever the case of its name', () => {
    expect(seen([mine(2), ghost(5, { conditions: [' INVISIBLE'] })], { dark: false, gi: true })).not.toContain('ghost');
    expect(seen([mine(2), ghost(5, { conditions: ['Invisible Stalker'] })], { dark: false, gi: true })).toContain('ghost');
  });
});

describe('invisible allies (Robin 2026-12-14: allies see each other)', () => {
  const torch = { enabled: true, brightRadius: 4, dimRadius: 8, color: '#fff' };

  it('are seen when another player controls them, or they are friendly, or a player character', () => {
    const allies = [ghost(5, { controlledBy: 'p2' }), token('friend', 6, 9, { conditions: ['Invisible'], disposition: 'friendly' }), token('pc', 7, 9, { conditions: ['Invisible'], type: 'player' })];
    expect(seen([mine(2), ...allies], { dark: false, gi: true, sides: new Map([['pc', 'party']]) })).toEqual(['mine', 'ghost', 'friend', 'pc']);
    // The same token of a villain's sheet, or with nothing known of it.
    for (const sides of [new Map([['pc', 'hostile' as const]]), undefined]) expect(seen([mine(2), ...allies], { dark: false, gi: true, sides })).toEqual(['mine', 'ghost', 'friend']);
  });

  it('a hostile or neutral one, or a player character marked hostile, stays hidden', () => {
    for (const more of [{ disposition: 'hostile' as const }, { disposition: 'neutral' as const }, { type: 'player', disposition: 'hostile' as const }]) {
      expect(seen([mine(2), ghost(5, more)], { dark: false, gi: true })).toEqual(['mine']);
    }
  });

  it('are still hidden by a wall, by the dark, and by the GM hiding them', () => {
    expect(seen([mine(2), ghost(8, { controlledBy: 'p2' })], { dark: false, gi: true, walls: WALL })).toEqual(['mine']);
    expect(seen([mine(2), ghost(5, { controlledBy: 'p2' })], { dark: false })).toEqual(['mine']);
    expect(seen([mine(2), ghost(3, { controlledBy: 'p2', visible: false })], { dark: false, gi: true })).toEqual(['mine']);
  });

  it('carry a torch that lights the way for everyone', () => {
    expect(seen([mine(2), ghost(5, { controlledBy: 'p2', light: torch }), token('bystander', 7, 9)], { dark: false })).toEqual(['mine', 'ghost', 'bystander']);
    expect(seen([mine(2), ghost(5, { disposition: 'hostile', light: torch }), token('bystander', 7, 9)], { dark: false })).toEqual(['mine']);
  });

  it('an obscured invisible ally is seen as the masked shape it always was', () => {
    expect(seen([mine(2), ghost(5, { controlledBy: 'p2', obscured: true })], { dark: false, gi: true })).toEqual(['mine', 'ghost']);
  });
});

describe('privacy: a hostile invisible creature', () => {
  const map = (tokens: T[]) => ({
    ...FRAME, tokens, lightingEnabled: true, wallSegments: [], lights: [], globalIllumination: true,
  }) as unknown as Parameters<typeof tokensSentTo>[1];
  const torch = { enabled: true, brightRadius: 4, dimRadius: 8, color: '#fff' };
  const foes = [
    token('foe-plain', 4, 9, { name: 'Secret Stalker', conditions: ['Invisible'], disposition: 'hostile' }),
    token('foe-dmonly', 5, 9, { name: 'Secret Stalker', conditions: ['Invisible'], hiddenConditions: ['Invisible'] }),
    token('foe-veiled', 6, 9, { name: 'Secret Stalker', conditions: ['Invisible'], obscured: true, disposition: 'neutral' }),
    token('foe-torch', 7, 9, { name: 'Secret Stalker', conditions: ['Invisible'], disposition: 'hostile', light: torch }),
  ];

  it('never reaches a player without a sense: not its id, not its name, not by its torch', () => {
    const payload = JSON.stringify(tokensSentTo(NO_COVER, map([mine(1), ...foes]), 'PLAYER', false, 'p1'));
    expect(payload).toContain('"mine"');
    for (const leak of ['foe-plain', 'foe-dmonly', 'foe-veiled', 'foe-torch', 'Secret Stalker']) expect(payload).not.toContain(leak);
  });

  it('is not seen at any drag frame either (playerSightOnLitMap seesToken), asked of the token or the copy a player holds', () => {
    const sight = playerSightOnLitMap(filterTokensByRole(NO_COVER, [mine(1), ...foes], 'PLAYER', false, 'p1'), 'p1', [], FRAME, [], true);
    for (const foe of [...foes, ...filterTokensByRole(NO_COVER, foes, 'PLAYER', false, 'p1')]) expect([foe.id, sight.seesToken(foe)]).toEqual([foe.id, false]);
  });

  it('reaches a player whose token sees invisible, with an ally beside it', () => {
    const ids = tokensSentTo(NO_COVER, map([mine(1, { seesInvisible: true }), ...foes]), 'PLAYER', false, 'p1').map((t) => t.id);
    expect(ids).toEqual(['mine', 'foe-plain', 'foe-dmonly', 'foe-veiled', 'foe-torch']);
  });
});

describe('what a member is sent (tokensSentTo, which the map, the initiative order and seenBy ask)', () => {
  const map = (tokens: T[], magicalDarkness?: typeof DARK) => ({
    ...FRAME, tokens, lightingEnabled: true, wallSegments: WALL, lights: [], globalIllumination: true, magicalDarkness,
  }) as unknown as Parameters<typeof tokensSentTo>[1];
  const ids = (tokens: T[], role = 'PLAYER') => tokensSentTo(NO_COVER, map(tokens), role, false, 'p1').map((t) => t.id);

  it('sends an invisible creature to the GM, and to a player only with a sense for it', () => {
    expect(ids([mine(1), ghost(3)], 'GM')).toContain('ghost');
    expect(ids([mine(1), ghost(3)])).not.toContain('ghost');
    expect(ids([mine(1, { seesInvisible: true }), ghost(3)])).toContain('ghost');
  });

  it('never sends the senses of a creature to a player who does not control it', () => {
    const sent = tokensSentTo(NO_COVER, map([mine(1), token('stalker', 3, 9, { blindsightRadius: 6, truesightRadius: 12, seesInvisible: true, ignoresMagicalDarkness: true })]), 'PLAYER', false, 'p1');
    const stalker = sent.find((t) => t.id === 'stalker') as unknown as Record<string, unknown>;
    for (const field of ['blindsightRadius', 'truesightRadius', 'seesInvisible', 'ignoresMagicalDarkness']) expect(stalker).not.toHaveProperty(field);
  });

  it('sends the viewer its own senses', () => {
    const sent = tokensSentTo(NO_COVER, map([mine(1, { blindsightRadius: 6, truesightRadius: 12, seesInvisible: true, ignoresMagicalDarkness: true })]), 'PLAYER', false, 'p1');
    expect(sent[0]).toMatchObject({ blindsightRadius: 6, truesightRadius: 12, seesInvisible: true, ignoresMagicalDarkness: true });
  });
});

describe('a door, as the door sight asks it (playerSightOnLitMap seesPoint)', () => {
  const sight = (viewer: T, dark = true, walls: unknown = WALL) =>
    playerSightOnLitMap([viewer] as never, 'p1', walls, dark ? { ...FRAME, magicalDarkness: DARK } : FRAME, [], false);

  it('is seen by blindsight within its radius, through the wall, and not beyond', () => {
    // A door at the wall (500, 950), in the viewer's row.
    expect(sight(mine(2, { blindsightRadius: 5 })).seesPoint(500, 950)).toBe(true);
    expect(sight(mine(2, { blindsightRadius: 2 })).seesPoint(500, 950)).toBe(false);
    expect(sight(mine(2)).seesPoint(500, 950)).toBe(false);
  });

  it('is seen by truesight in the dark in line of sight, magical darkness or not', () => {
    // A door in the open at (850, 950), inside the darkness, on a map with no wall.
    expect(sight(mine(2, { truesightRadius: 8 }), true, []).seesPoint(850, 950)).toBe(true);
    expect(sight(mine(2, { truesightRadius: 8 }), true).seesPoint(850, 950)).toBe(false);
    expect(sight(mine(2, { sightRadius: 8 }), true, []).seesPoint(850, 950)).toBe(false);
    expect(sight(mine(2, { sightRadius: 8, ignoresMagicalDarkness: true }), true, []).seesPoint(850, 950)).toBe(true);
    // No darkness and no light: darkvision sees it.
    expect(sight(mine(2, { sightRadius: 8 }), false, []).seesPoint(850, 950)).toBe(true);
  });
});
