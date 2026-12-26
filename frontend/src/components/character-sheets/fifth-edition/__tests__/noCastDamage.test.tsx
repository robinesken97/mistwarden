// Added for Mistwarden on 2026-12-26.
/** Every SRD spell whose damage is no part of casting it rolls none with the cast, at a target and without one. */
import { describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellsSheet, openSpells } from './spellsSheet';
import { spellPress } from '@/components/sheet/target/request';
import { spellBar } from '@/utils/combatRequests';
import { NO_DAMAGE_ON_CAST, ROLLS_LATER } from '@/utils/spellDice';
import type { AreaSpec } from '@/utils/areaGeometry';
import type { SpellSummary } from '@/types/spells';
import type { SheetLive } from '../sheetLive';

type Row = Pick<SpellSummary, 'name' | 'level' | 'damage'> & Partial<SpellSummary>;
/** Name, level, the row's damage, and what its cast asks of a target beside it (none: no request names one). */
const ROWS: Row[] = [
  { name: 'Bestow Curse', level: 3, damage: '1d8 necrotic', saveAbility: 'wisdom' },
  { name: 'Branding Smite', level: 2, damage: '2d6 radiant' },
  { name: 'Contact Other Plane', level: 5, damage: '6d6 psychic', saveAbility: 'intelligence' },
  { name: 'Delayed Blast Fireball', level: 7, damage: '12d6 fire', saveAbility: 'dexterity', area: { shape: 'sphere', sizeFt: 20 } },
  { name: 'Dimension Door', level: 4, damage: '4d6 force' },
  { name: 'Divine Favor', level: 1, damage: '1d4 radiant' },
  { name: 'Dream', level: 5, damage: '3d6 psychic', saveAbility: 'wisdom' },
  { name: 'Earthquake', level: 8, damage: '5d6 bludgeoning', saveAbility: 'dexterity' },
  { name: 'Faithful Hound', level: 4, damage: '4d8 piercing' },
  { name: 'Fire Shield', level: 4, damage: '2d8 fire' },
  { name: 'Flame Blade', level: 2, damage: '3d6 fire', attackType: 'melee', higherLevel: '1d6/2' },
  { name: 'Geas', level: 5, damage: '5d10 psychic', saveAbility: 'wisdom' },
  { name: 'Meld into Stone', level: 3, damage: '6d6 bludgeoning' },
  { name: 'Phantasmal Killer', level: 4, damage: '4d10 psychic', saveAbility: 'wisdom' },
  { name: 'Teleport', level: 7, damage: '3d10 force' },
  { name: 'Web', level: 2, damage: '2d4 fire', saveAbility: 'dexterity', area: { shape: 'cube', sizeFt: 20 } },
  { name: 'Wish', level: 9, damage: '1d10 necrotic' },
];
// Several rays, on an invented row whose own flag says it.
const RAYS: Row = { name: 'Twin Rays', level: 2, damage: '2d6 fire', attackType: 'ranged', projectiles: 3, noCastDamage: true };

const linkedOf = (name?: string) => [...ROWS, RAYS].find((r) => r.name === name);
vi.mock('@/hooks/queries', async (original) => ({
  ...await original<object>(), useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('../components/LibraryLink', async (original) => ({
  ...await original<object>(),
  LibraryChangedNotice: () => null,
  useLibraryReadable: () => true,
  useLinkedSpells: (_campaign: unknown, rows: Array<{ librarySpellId?: string }>) => ({ linked: rows.map((r) => { const row = linkedOf(r.librarySpellId); return row ? { id: row.name, source: 'srd', school: 'Evocation', classes: ['Wizard'], ...row } : null; }) }),
}));

const ctx = { mapId: 'm', actorTokenId: 'pc', gm: false, secret: false };

/** The requests of a cast at targets; none where the cast is the sheet's own. */
function atTargets(row: Row, targets: string[], area?: AreaSpec) {
  const linked = { id: row.name, ...row } as SpellSummary;
  const pressed = spellPress(ctx, { spell: { name: row.name, level: row.level }, linked, slotLevel: Math.min(9, row.level + 1), characterLevel: 17, mods: [], attackBonus: 9 }, () => ({}));
  if ('plain' in pressed) return [];
  const built = pressed.build(targets, area);
  // Bestow Curse comes in several effects: no request names it.
  if (!built.ok && built.reason === spellBar(row.name, linked)) return [];
  if (!built.ok) throw new Error(built.reason);
  return built.requests;
}

describe.each(ROWS)('$name', (row) => {
  it('sends none of the row\'s damage at a target', () => {
    const requests = atTargets(row, ['orc']);
    expect(requests.map((r) => r.kind)).toEqual(spellBar(row.name, row as SpellSummary) || ROLLS_LATER.has(row.name) ? [] : row.attackType ? ['attack'] : row.saveAbility ? ['save'] : []);
    for (const request of requests) expect(request).not.toHaveProperty('damage');
  });

  it('rolls none of it without a target, also with a higher slot', () => {
    cleanup();
    const cast = vi.fn();
    const live = { cast, slotsOnCast: 'auto', concentrationMode: 'manual' } as unknown as SheetLive;
    const slot = Math.min(9, row.level + 1);
    const spells = [{ name: row.name, level: row.level, prepared: true, librarySpellId: row.name }];
    const data = { level: 17, proficiencyBonus: 6, class: 'Wizard', classes: [{ name: 'Wizard', level: 17 }], stats: {}, spellcasting: { ability: 'Intelligence', slots: { [slot]: { total: 1, expended: 0 } }, spells } };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SpellsSheet spellcasting={data.spellcasting as never} character={data as never} campaignId="c" live={live} />
      </QueryClientProvider>,
    );
    openSpells();
    fireEvent.click(screen.getByRole('button', { name: `Cast ${row.name}` }));
    if (!cast.mock.calls.length) fireEvent.click(document.querySelector(`[data-cast-row="${slot}"]`) as HTMLElement);
    expect(cast).toHaveBeenCalledTimes(1);
    expect(cast.mock.calls[0][0].damage).toBeUndefined();
  });
});

it('the table is the whole list', () => {
  expect(ROWS.map((r) => r.name).sort()).toEqual([...NO_DAMAGE_ON_CAST].sort());
});

it.each(['Delayed Blast Fireball', 'Dream', 'Flame Blade', 'Web'])('%s asks for no save and makes no attack at its cast', (name) => {
  const row = ROWS.find((r) => r.name === name)!;
  expect(atTargets(row, ['orc'])).toEqual([]);
  // A library row that says the cast does roll keeps its request.
  expect(atTargets({ ...row, noCastDamage: false }, ['orc'])).toHaveLength(1);
});

it('an area and several rays carry none either', () => {
  const area = atTargets({ ...ROWS.find((r) => r.name === 'Earthquake')!, area: { shape: 'sphere', sizeFt: 20 } }, [], { shape: 'sphere', anchorX: 300, anchorY: 300, angle: 0, sizeFt: 20, widthFt: null } as AreaSpec);
  const rays = atTargets(RAYS, ['a', 'b', 'c']);
  expect([area.length, rays.length]).toEqual([1, 3]);
  for (const request of [...area, ...rays]) expect(request).not.toHaveProperty('damage');
});

it('offers no Overchannel where the cast rolls no damage: at a target the server would refuse it', () => {
  cleanup();
  const cast = vi.fn();
  const live = { cast, slotsOnCast: 'auto', concentrationMode: 'manual' } as unknown as SheetLive;
  const spells = [{ name: 'Phantasmal Killer', level: 4, prepared: true, librarySpellId: 'Phantasmal Killer' }];
  const data = { level: 17, proficiencyBonus: 6, class: 'Wizard', classes: [{ name: 'Wizard', level: 17 }], stats: {}, featuresAndTraits: [{ name: 'Overchannel' }], spellcasting: { ability: 'Intelligence', slots: { 4: { total: 1, expended: 0 } }, spells } };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SpellsSheet spellcasting={data.spellcasting as never} character={data as never} campaignId="c" live={live} />
    </QueryClientProvider>,
  );
  openSpells();
  fireEvent.click(screen.getByRole('button', { name: 'Cast Phantasmal Killer' }));
  expect(document.querySelector('[data-cast-option="Overchannel"]')).toBeNull();
  expect(cast).toHaveBeenCalledTimes(1);
});
