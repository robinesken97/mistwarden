/**
 * The door menu as data: its heading, what each viewer may make of the door,
 * and the line a player reads at a locked one. Pure; MapCanvasMenus.test.tsx
 * checks the menu MapCanvas draws from it.
 */

import { describe, it, expect, vi } from 'vitest';
import { CampaignRole } from '@/types';
import type { WallSegment, WallType } from '@/types/walls';
import type { MenuItem } from '@/components/ui/menu';
import { doorMenuItems } from '../doorMenuItems';

const door = (type: WallType): WallSegment => ({ id: 'd1', x1: 0, y1: 0, x2: 50, y2: 0, type });

/** Each row as `kind: label`, a command with its tone. */
const rows = (items: MenuItem[]) => items.map((i) => {
  if (i.kind === 'separator') return '---';
  if (i.kind === 'command') return `command: ${i.label}${i.tone ? ` (${i.tone})` : ''}`;
  return `${i.kind}: ${i.label}`;
});

describe("the DM's door menu", () => {
  it.each([
    ['door-closed', ['heading: Closed Door', 'command: Open Door', 'command: Lock Door']],
    ['door-open', ['heading: Open Door', 'command: Close Door', 'command: Lock Door']],
    ['door-locked', ['heading: Locked Door', 'command: Unlock Door', 'command: Knock']],
  ] as const)('on a door that is %s', (type, expected) => {
    expect(rows(doorMenuItems(door(type), { role: CampaignRole.GM, actions: { setType: vi.fn(), knock: vi.fn() } }))).toEqual(expected);
  });
});

describe('Lock and secret', () => {
  const offered = (role: CampaignRole, type: WallType, lockSettings?: () => void) =>
    doorMenuItems(door(type), { role, actions: { setType: vi.fn(), knock: vi.fn(), lockSettings } }).find((i) => i.id === 'lock-settings');

  it.each(['door-closed', 'door-open', 'door-locked'] as const)('leads the DM from a door that is %s to its settings', (type) => {
    const lockSettings = vi.fn();
    const item = offered(CampaignRole.GM, type, lockSettings);
    if (item?.kind !== 'command') throw new Error('no command');
    item.run?.();
    expect(item.label).toBe('Lock and secret');
    expect(lockSettings).toHaveBeenCalledWith(door(type));
  });

  // That there is anything to set would tell a player of the lock.
  it('is the DM’s alone', () => {
    expect(offered(CampaignRole.PLAYER, 'door-closed', vi.fn())).toBeUndefined();
    expect(offered(CampaignRole.SPECTATOR, 'door-closed', vi.fn())).toBeUndefined();
  });
});

describe("anyone else's door menu", () => {
  it.each([CampaignRole.PLAYER, CampaignRole.SPECTATOR, null])('as %s: opening and closing, and a line at a locked door', (role) => {
    const ctx = { role, actions: { setType: vi.fn(), knock: vi.fn() } };
    const attempts = role === CampaignRole.PLAYER ? ['command: Force it', 'command: Pick the lock'] : [];
    expect(rows(doorMenuItems(door('door-closed'), ctx))).toEqual(['heading: Closed Door', 'command: Open Door', ...attempts]);
    expect(rows(doorMenuItems(door('door-open'), ctx))).toEqual(['heading: Open Door', 'command: Close Door']);
    expect(rows(doorMenuItems(door('door-locked'), ctx))).toEqual(['heading: Locked Door', ...attempts, 'text: This door is locked.']);
  });
});

describe('what each item does', () => {
  it.each([
    ['door-closed', 'open', 'door-open'],
    ['door-open', 'close', 'door-closed'],
    ['door-closed', 'lock', 'door-locked'],
    ['door-open', 'lock', 'door-locked'],
    ['door-locked', 'unlock', 'door-closed'],
  ] as const)('on a door that is %s, %s makes it %s', (type, id, next) => {
    const setType = vi.fn();
    const shut = door(type);
    const item = doorMenuItems(shut, { role: CampaignRole.GM, actions: { setType, knock: vi.fn() } }).find((i) => i.id === id);
    if (item?.kind !== 'command') throw new Error(`no command ${id}`);

    expect(setType).not.toHaveBeenCalled();
    item.run?.();
    expect(setType).toHaveBeenCalledWith(shut, next);
  });

  it('closes the menu after every item', () => {
    for (const type of ['door-closed', 'door-open', 'door-locked'] as const) {
      const items = doorMenuItems(door(type), { role: CampaignRole.GM, actions: { setType: vi.fn(), knock: vi.fn() } });
      expect(items.filter((i) => i.kind === 'command' && i.keepsOpen)).toEqual([]);
    }
  });
});

describe('Knock', () => {
  const held = { ...door('door-closed'), arcaneLock: true };
  const ctx = (role: CampaignRole, knock = vi.fn()) => ({ role, actions: { setType: vi.fn(), knock } });
  const offers = (wall: WallSegment, role = CampaignRole.GM) => doorMenuItems(wall, ctx(role)).some((i) => i.id === 'knock');

  it('is offered for a shut door an Arcane Lock holds, not one already suppressed or open', () => {
    expect(offers(held)).toBe(true);
    expect(offers({ ...held, lockSuppressedRounds: 100 })).toBe(false);
    expect(offers({ ...held, type: 'door-open' })).toBe(false);
  });

  it('is never a player\'s', () => {
    expect(offers(held, CampaignRole.PLAYER)).toBe(false);
    expect(offers(door('door-locked'), CampaignRole.PLAYER)).toBe(false);
  });

  it('knocks on that door', () => {
    const knock = vi.fn();
    const item = doorMenuItems(held, ctx(CampaignRole.GM, knock)).find((i) => i.id === 'knock');
    if (item?.kind !== 'command') throw new Error('no Knock');
    item.run?.();
    expect(knock).toHaveBeenCalledWith(held);
  });
});

describe('Who notices?', () => {
  const secret = (type: WallType): WallSegment => ({ ...door(type), secret: true });
  const has = (role: CampaignRole | null, wall: WallSegment) => doorMenuItems(wall, { role, actions: { setType: vi.fn(), knock: vi.fn(), notice: vi.fn() } }).some((i) => i.id === 'notice');

  it('asks of a shut secret door, for the DM alone', () => {
    const notice = vi.fn();
    const item = doorMenuItems(secret('door-closed'), { role: CampaignRole.GM, actions: { setType: vi.fn(), knock: vi.fn(), notice } }).find((i) => i.id === 'notice');
    if (item?.kind !== 'command') throw new Error('no Who notices?');
    item.run?.();
    expect(notice).toHaveBeenCalledWith(secret('door-closed'));
    expect(has(CampaignRole.GM, secret('door-locked'))).toBe(true);
    expect(has(CampaignRole.GM, secret('door-open'))).toBe(false);
    expect(has(CampaignRole.GM, door('door-closed'))).toBe(false);
    for (const role of [CampaignRole.PLAYER, CampaignRole.SPECTATOR, null]) expect(has(role, secret('door-closed'))).toBe(false);
  });
});

describe('a broken door', () => {
  const broken: WallSegment = { ...door('door-open'), broken: true };
  const of = (role: CampaignRole, setType = vi.fn()) => doorMenuItems(broken, { role, actions: { setType, knock: vi.fn(), lockSettings: vi.fn() } });

  it('is no open one: a player can do nothing with it, the DM mends it', () => {
    expect(rows(of(CampaignRole.PLAYER))).toEqual(['heading: Broken', 'text: It stands open until the DM mends it.']);
    const setType = vi.fn();
    const items = of(CampaignRole.GM, setType);
    expect(rows(items)).toEqual(['heading: Broken', 'command: Mend it']);
    (items[1] as { run: () => void }).run();
    expect(setType).toHaveBeenCalledWith(broken, 'door-closed');
  });
});
