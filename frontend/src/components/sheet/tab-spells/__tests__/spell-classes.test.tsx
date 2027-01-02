// Added for Mistwarden on 2026-12-25.
/** The Spells tab with two or more casting classes, on the dev page's casters (pages/dev/sheet/spells). */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { queryKeys } from '@/hooks/queries';
import { queryClient } from '@/lib/queryClient';
import part from '@/pages/dev/sheet/spells';
import api from '@/services/api';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';
import Sheet from '../../Sheet';
import { classCasts, rowClassOf, type SpellsRow } from '../model';

const live = () => ({
  markSlot: vi.fn(), cast: vi.fn(), slotsOnCast: 'auto', concentrationMode: 'suggest', concentrate: vi.fn(), pendingHeal: null, concentrationCheck: null,
  setPrepared: vi.fn(), setInnateUsed: vi.fn(),
} as unknown as SheetLive);

async function open(id: string, l: SheetLive | undefined = live()) {
  const { character } = part.cases!.find((c) => c.id === id)!;
  render(<QueryClientProvider client={queryClient}><Sheet character={character!} live={l} /></QueryClientProvider>);
  await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
  return l!;
}
const head = (cls: string) => within(document.querySelector<HTMLElement>(`[data-class-row="${cls}"]`)!);
const row = (name: string) => within(screen.getByRole('button', { name }).closest<HTMLElement>('[data-row-item]')!);
const hint = () => document.querySelector('[data-class-room]')?.textContent;
const added = (l: SheetLive, character: Character) => {
  const change = vi.mocked(l.changeSpells!).mock.calls[0][0];
  return change(character.data as FifthEditionCharacterData).spellcasting!.spells!.slice(-1)[0];
};

beforeEach(() => localStorage.clear());

describe('two casting classes', () => {
  it('has a head row per class with its own DC, attack and maximum', async () => {
    await open('sp-two');
    for (const text of ['Cleric', 'WIS', '14', '+6', '3/8']) expect(head('Cleric').getByText(text)).toBeInTheDocument();
    for (const text of ['Wizard', 'INT', '2/6']) expect(head('Wizard').getByText(text)).toBeInTheDocument();
    expect(document.querySelector('[data-figure="Save DC"]')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Spellcasting' })).toBeInTheDocument();
    const heads = document.querySelector('[data-class-head] .col-span-full')!;
    expect([...heads.children].map((c) => c.textContent)).toEqual(['Class', 'Ability', 'DC', 'Attack', 'Prepared']);
    // The ability stands without its modifier: the DC's and the attack's breakdown have it.
    expect(head('Cleric').queryByText('+3')).toBeNull();
  });

  it('says each row\'s class, and what it is cast with when opened', async () => {
    await open('sp-two');
    expect(row('Guiding Bolt').getByText('Cleric')).toBeInTheDocument();
    expect(row('Magic Missile').getByText('Wizard')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Guiding Bolt' }));
    const by = document.querySelector('[data-cast-with]')!;
    expect(by.textContent).toBe('WISDC 14+6');
  });

  it('marks the pact pool with the Warlock\'s symbol beside the shared one', async () => {
    await open('sp-pact');
    const pact = document.querySelector('[data-slots="pact"]')!;
    expect(pact.textContent).toBe('2 of 2pact');
    expect(pact.querySelector('.sr-only')?.textContent).toBe('pact');
  });

  it('counts and locks each class by itself while preparing', async () => {
    const l = await open('sp-two');
    await userEvent.click(screen.getByRole('button', { name: 'Prepared Cleric: 3 of 8' }));
    expect(hint()).toBe('Cleric 3 of 8Wizard 2 of 6');
    expect(screen.getByRole('button', { name: 'Save 5 of 14' })).toBeInTheDocument();
    // The circle says it: no "Not prepared" beside one that is off.
    expect(row('Guiding Bolt').queryByText('Not prepared')).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Prepare Guiding Bolt' }));
    expect(hint()).toBe('Cleric 4 of 8Wizard 2 of 6');
    // Nothing left to choose in either class.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Prepare Misty Step' }));
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(l.setPrepared).toHaveBeenCalledTimes(2);
  });
});

describe('an opened spell', () => {
  const figures = (name: string) => [...row(name).getByText(/./, { selector: 'p:has([data-rule-figure])' }).querySelectorAll('[data-rule-figure]')].map((f) => f.textContent!.replace(/[\u00a0\u200b]/g, (c) => (c === '\u200b' ? '' : ' ')).trim());

  it('has its healing as a roll, and what the number is made of in its description', async () => {
    await open('sp-heal');
    expect(row('Healing Word').getByText('+ 6')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Healing Word' }));
    expect(row('Healing Word').getByLabelText('Roll healing 1d4+3+3 for Healing Word')).toBeInTheDocument();
    expect(figures('Healing Word')).toEqual(['(WIS +3, Disciple of Life +3)']);
  });

  it('says the parts of its attack behind the words, once', async () => {
    await open('sp-heal');
    await userEvent.click(screen.getByRole('button', { name: 'Guiding Bolt' }));
    expect(figures('Guiding Bolt')).toEqual(['(Proficiency +3, WIS +3)']);
  });

  it('says its DC behind the saving throw', async () => {
    await open('sp-wizard');
    await userEvent.click(screen.getByRole('button', { name: 'Fireball' }));
    expect(figures('Fireball')).toEqual(['(DC 19)']);
  });
});

describe('a spell no class gave', () => {
  const data = part.cases!.find((c) => c.id === 'sp-two')!.character!.data as FifthEditionCharacterData;
  const of = (spell: object, more: object = {}, lists?: string[]) => rowClassOf(data, {
    spell: { name: 'Spark', level: 0, ...spell }, linked: lists ? { classes: lists } : null, index: -1, ...more,
  } as unknown as SpellsRow, classCasts(data));

  it('has no class: an innate one, and a species\' or feat\'s own', () => {
    expect(of({ ability: 'cha' }, { innate: { source: 'Infernal Legacy' } }, ['Wizard'])).toBeUndefined();
    expect(of({ ability: 'int', fromChoice: { feature: 'species:high elf:cantrip' } }, {}, ['Wizard'])).toBeUndefined();
    expect(of({ ability: 'cha' }, {}, ['Cleric'])).toBeUndefined();
  });

  it('keeps the class of a class\'s own choice, and of a row that names one', () => {
    expect(of({ ability: 'wis', fromChoice: { feature: 'class:cleric:bonus cantrip' } })).toBe('Cleric');
    expect(of({ ability: 'cha', class: 'Wizard' })).toBe('Wizard');
    // As an invocation's spell does, which is cast at will too.
    expect(of({ class: 'Cleric' }, { innate: { source: 'Class feature' } }, ['Wizard'])).toBe('Cleric');
  });
});

describe('preparing past one class\'s maximum', () => {
  it('counts no class\'s surplus towards another\'s room', async () => {
    const { character } = part.cases!.find((c) => c.id === 'sp-two')!;
    const data = character!.data as FifthEditionCharacterData;
    const some = (cls: string, count: number, prepared = true) => Array.from({ length: count }, (_, i) => ({ name: `${cls} ${prepared} ${i}`, level: 1, class: cls, prepared, ritual: false, concentration: false }));
    const over = { ...character!, data: { ...data, spellcasting: { ...data.spellcasting, spells: [...some('Cleric', 9), ...some('Wizard', 5), ...some('Wizard', 1, false)] } } } as Character;
    render(<QueryClientProvider client={queryClient}><Sheet character={over} live={live()} /></QueryClientProvider>);
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Prepared Cleric: 9 of 8' }));
    expect(screen.getByRole('button', { name: 'Save 13 of 14' })).toBeInTheDocument();
  });
});

describe('every class at once', () => {
  it('keeps one class\'s spells from the "...", and all of them again', async () => {
    await open('sp-everyone');
    await userEvent.click(screen.getByRole('combobox', { name: 'More spell filters' }));
    await userEvent.click(screen.getByRole('option', { name: 'Cleric' }));
    expect(screen.getByRole('button', { name: 'Guiding Bolt' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Magic Missile' })).toBeNull();
    expect(document.querySelector('[data-only-class]')).toHaveTextContent('Only Cleric');
    await userEvent.click(screen.getByRole('button', { name: 'Show all classes' }));
    expect(screen.getByRole('button', { name: 'Magic Missile' })).toBeInTheDocument();
  });

  it('offers the open picks of a feature with one class\'s spells kept too', async () => {
    const { character } = part.cases!.find((c) => c.id === 'sp-everyone')!;
    const data = character!.data as FifthEditionCharacterData;
    const gift = { name: 'Test Gift', effects: [{ name: 'Test Gift', source: { kind: 'feature', name: 'Test Gift' }, modifiers: [{ kind: 'spell', pick: { id: 'cantrip', level: 0 }, noSlot: true, level: 0 }] }] };
    const with_ = { ...character!, data: { ...data, featuresAndTraits: [...(data.featuresAndTraits ?? []), gift] } } as Character;
    render(<QueryClientProvider client={queryClient}><Sheet character={with_} live={{ ...live(), changeSpells: vi.fn() } as unknown as SheetLive} /></QueryClientProvider>);
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    expect(screen.getByText('Choose a cantrip')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'More spell filters' }));
    await userEvent.click(screen.getByRole('option', { name: 'Cleric' }));
    expect(screen.getByText('Choose a cantrip')).toBeInTheDocument();
  });

  it('closes the "..." after Concentration, as with one class', async () => {
    await open('sp-everyone');
    await userEvent.click(screen.getByRole('combobox', { name: 'More spell filters' }));
    await userEvent.click(screen.getByRole('option', { name: 'Concentration' }));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('keeps the class rows closed behind their head, and remembers that they were opened', async () => {
    await open('sp-everyone');
    const fold = screen.getByRole('button', { name: 'Spellcasting' });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelectorAll('[data-class-row]')).toHaveLength(0);
    await userEvent.click(fold);
    expect(document.querySelectorAll('[data-class-row]')).toHaveLength(11);
    expect(localStorage.getItem('mistwarden.sheet.spellClassesOpen')).toBe('1');
  });
});

describe('adding a spell', () => {
  it('lists the library by casting class, and stores the class it was added under', async () => {
    const { character } = part.cases!.find((c) => c.id === 'sp-two')!;
    const key = queryKeys.campaignSpells(character!.campaignId!);
    const stored = queryClient.getQueryData<SpellSummary[]>(key)!;
    const both = { id: 'lib-guidance', name: 'Guidance', level: 0, school: 'Divination', castingTime: '1 action', range: 'Touch', classes: ['Cleric', 'Wizard'] } as SpellSummary;
    const list = vi.spyOn(api, 'listCampaignSpells').mockResolvedValue([...stored, both]);
    queryClient.setQueryData(key, [...stored, both]);
    const l = await open('sp-two', { ...live(), changeSpells: vi.fn() });
    await userEvent.click(screen.getByRole('button', { name: 'Add spell' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add Guidance (Wizard)' }));
    expect(screen.getByText('Added Guidance for Wizard.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(added(l, character!)).toMatchObject({ name: 'Guidance', class: 'Wizard' });
    list.mockRestore();
    queryClient.setQueryData(key, stored);
  });

  it('offers a wizard spell to a third caster by subclass', async () => {
    const { character } = part.cases!.find((c) => c.id === 'sp-everyone')!;
    const key = queryKeys.campaignSpells(character!.campaignId!);
    const stored = queryClient.getQueryData<SpellSummary[]>(key)!;
    const spark = { id: 'lib-spark', name: 'Spark', level: 0, school: 'Evocation', castingTime: '1 action', range: 'Touch', classes: ['Wizard'] } as SpellSummary;
    const list = vi.spyOn(api, 'listCampaignSpells').mockResolvedValue([...stored, spark]);
    queryClient.setQueryData(key, [...stored, spark]);
    await open('sp-everyone', { ...live(), changeSpells: vi.fn() });
    await userEvent.click(screen.getByRole('button', { name: 'Add spell' }));
    for (const cls of ['Wizard', 'Fighter', 'Rogue']) expect(await screen.findByRole('button', { name: `Add Spark (${cls})` })).toBeInTheDocument();
    list.mockRestore();
    queryClient.setQueryData(key, stored);
  });

  it('asks for the class of a spell typed by hand', async () => {
    const { character } = part.cases!.find((c) => c.id === 'sp-two')!;
    const own = { ...character!, campaignId: null } as Character;
    const l = { ...live(), changeSpells: vi.fn() };
    render(<QueryClientProvider client={queryClient}><Sheet character={own} live={l} /></QueryClientProvider>);
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add spell' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Mage Armor');
    await userEvent.click(screen.getByRole('combobox', { name: 'Class' }));
    await userEvent.click(screen.getByRole('option', { name: 'Wizard' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(added(l, own)).toMatchObject({ name: 'Mage Armor', class: 'Wizard' });
  });
});

describe('one casting class', () => {
  it('says what its prepared maximum is made of on the figure', async () => {
    await open('sp-paladin');
    const parts = document.querySelector('[data-figure^="Prepared"]')?.getAttribute('data-roll-parts');
    expect(parts).toContain('class:paladin');
  });
  it('keeps the four figures and no class on a row', async () => {
    await open('sp-paladin');
    expect(document.querySelector('[data-class-head]')).toBeNull();
    expect(row('Bless').queryByText('Paladin')).toBeNull();
  });

  it('says a feat spell\'s ability where it is not the class\'s', async () => {
    await open('sp-feat');
    expect(row('Faerie Fire').getByTitle('Charisma')).toHaveTextContent('CHA');
    expect(row('Magic Missile').queryByTitle('Intelligence')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Faerie Fire' }));
    expect(document.querySelector('[data-cast-with]')!.textContent).toContain('CHA');
  });
});

describe('an opened damage spell', () => {
  it('names what a feature adds under its dice', async () => {
    const { character } = part.cases!.find((c) => c.id === 'sp-warlock')!;
    const data = character!.data as FifthEditionCharacterData;
    const blasting = { ...character!, data: { ...data, featuresAndTraits: [...(data.featuresAndTraits ?? []), { name: 'Agonizing Blast', description: '', ...srdFeatureBlocks('Agonizing Blast') }] } } as Character;
    render(<QueryClientProvider client={queryClient}><Sheet character={blasting} live={live()} /></QueryClientProvider>);
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Eldritch Blast' }));
    const die = screen.getByRole('button', { name: /^Roll Damage .* for Eldritch Blast$/ });
    expect(die.parentElement!.textContent).toMatch(/Force damage.*Agonizing Blast \+\d/);
  });
});
