// Added for Mistwarden on 2026-12-12.
/**
 * Library › Options › Species: one row per name across the books the Source
 * filter lets through, size and speed from the main book, the subraces of every
 * book as rows of their own, and a tapped subrace's own texts.
 */

import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { chooseOption } from '@/test/select';
import OptionsLibrary, { speciesEntries } from '../OptionsLibrary';
import type { CharacterOptions } from '@/types/characterOptions';

vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: { id: 'campaign-1' }, userRole: 'PLAYER' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', platformRole: 'USER' } }) }));
const api = vi.hoisted(() => ({ listCampaignCharacterOptions: vi.fn(), listCampaignClasses: vi.fn(), getCampaignClass: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

const row = (over: Record<string, unknown>) => ({
  id: 'x', name: 'X', source: 'srd', gameSystem: null, campaignId: null, description: 'Text.', featureTexts: {}, ...over,
});
const sub = (name: string, over: Record<string, unknown> = {}) => ({ name, abilityBonuses: [], traits: [], skills: [], languages: [], proficiencies: [], ...over });

// The SRD's Gnome (size, speed, two subraces), a book's Gnome that only adds a subrace (no size), and a book's Elf that is the only Elf.
const SRD_GNOME = row({
  id: 'g1', name: 'Gnome', data: { size: 'Small', speed: 25, traits: ['Gnome Cunning'], subspecies: [
    sub('Forest Gnome', { abilityBonuses: [{ ability: 'dexterity', value: 1 }], traits: ['Natural Illusionist'] }),
    sub('Rock Gnome', { abilityBonuses: [{ ability: 'constitution', value: 1 }], traits: ['Ability Score Increase', 'Tinker'] }),
  ] },
  description: 'Small and curious.',
  featureTexts: { 'Gnome Cunning': 'Advantage on saves.', 'Forest Gnome': 'Forest folk.', 'Natural Illusionist': 'You know minor illusion.', Tinker: 'You build gadgets.' },
});
const BOOK_GNOME = row({
  id: 'g2', name: ' gnome', source: 'custom:tome', data: { subspecies: [
    sub('Deep Gnome', { abilityBonuses: [{ ability: 'dexterity', value: 1 }], traits: ['Superior Darkvision'] }),
    sub('Forest Gnome', { traits: ['Ignored Duplicate'] }),
  ] },
  description: 'Book gnome.', featureTexts: { 'Superior Darkvision': 'Darkvision 120 ft.', 'Ignored Duplicate': 'No.' },
});
const OPTIONS = {
  species: [SRD_GNOME, BOOK_GNOME, row({ id: 'e1', name: 'Elf', source: 'custom:tome', data: { size: 'Medium', speed: 30, subspecies: [] }, description: 'Elf text.' })],
  backgrounds: [], feats: [],
} as unknown as CharacterOptions;

const line = (e: { line: { value: ReactNode; facts: ReactNode[] } }) => [e.line.value, ...e.line.facts];

const rowOf = (title: HTMLElement) => title.closest<HTMLElement>('[data-row-item]')!;
/** The parts of the row of this title. */
const parts = (title: string) => [...rowOf(screen.getByRole('button', { name: title })).querySelectorAll('.library-row-parts > span')].map((c) => c.textContent);

describe('speciesEntries', () => {
  it('merges rows of one name (trimmed, any case) into one entry', () => {
    const entries = speciesEntries(OPTIONS, []);
    expect(entries.map((e) => e.name)).toEqual(['Gnome', 'Elf']);
  });

  it('takes the fullest book before the SRD as the main one, and size and speed from it', () => {
    const sized = row({ id: 'g3', name: 'Gnome', source: 'custom:other', data: { size: 'Tiny', speed: 20, traits: ['Small Step'], subspecies: [] } });
    const [gnome] = speciesEntries({ ...OPTIONS, species: [SRD_GNOME, BOOK_GNOME, sized] } as unknown as CharacterOptions, []);
    expect(gnome.id).toBe('g3');
    expect(line(gnome).slice(0, 2)).toEqual(['Tiny', '20 ft']);
    // Where the reader may not read that book it stays the main one, as in the builder, with the SRD's text in its place.
    const [fallback] = speciesEntries({ ...OPTIONS, species: [SRD_GNOME, { ...sized, description: null, featureTexts: null }] } as unknown as CharacterOptions, []);
    expect([fallback.id, fallback.readable, fallback.srdTexts]).toEqual(['g3', true, true]);
  });

  it('does not make a size up for a subrace-only book: it takes the size of the species of its name', () => {
    const [alone] = speciesEntries(OPTIONS, ['custom:tome']).filter((e) => e.id === 'g2');
    expect(alone.id).toBe('g2');
    expect(line(alone).slice(0, 2)).toEqual(['Small', '25 ft']);
  });

  it('counts the subraces of every book once by name, and shows the special where there are none', () => {
    const [gnome, elf] = speciesEntries(OPTIONS, []);
    expect(line(gnome)).toEqual(['Small', '25 ft', '3 subraces']);
    expect(gnome.subraces?.map((s) => [s.sub.name, s.row.id])).toEqual([['Forest Gnome', 'g1'], ['Rock Gnome', 'g1'], ['Deep Gnome', 'g2']]);
    expect(line(elf)).toEqual(['Medium', '30 ft', '']);
    expect(elf.subraces).toEqual([]);
  });

  it('leaves out the subraces of a book the Source filter hides', () => {
    const [srd] = speciesEntries(OPTIONS, ['srd']);
    expect(line(srd)).toEqual(['Small', '25 ft', '2 subraces']);
    const [book] = speciesEntries(OPTIONS, ['custom:tome']);
    expect(line(book)).toEqual(['Small', '25 ft', '2 subraces']);
    expect(book.subraces?.map((s) => s.sub.name)).toEqual(['Deep Gnome', 'Forest Gnome']);
  });
});

describe('Library › Options › Species', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listCampaignCharacterOptions.mockResolvedValue(OPTIONS);
  });
  const renderLibrary = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OptionsLibrary isOpen onClose={() => {}} />
    </QueryClientProvider>,
  );

  it('opens the main book’s own text without the subraces’, then one row per subrace, its source for a screen reader', async () => {
    renderLibrary();
    const gnome = await screen.findByRole('button', { name: /^Gnome/ });
    expect(rowOf(gnome)).toHaveTextContent('3 subraces');
    expect(screen.getAllByRole('button', { name: /^Gnome/ })).toHaveLength(1);
    await userEvent.click(gnome);
    expect(screen.getByText('Small and curious.')).toBeInTheDocument();
    expect(screen.getByText(/on saves/)).toBeInTheDocument();
    expect(screen.queryByText('Book gnome.')).toBeNull();
    expect(screen.queryByText(/Forest folk/)).toBeNull();
    expect(screen.queryByText(/You build gadgets/)).toBeNull();
    expect(screen.getByText('Subraces')).toBeInTheDocument();
    expect(['Forest Gnome', 'Rock Gnome', 'Deep Gnome'].map((name) => parts(name))).toEqual([['+1 DEX', 'Natural Illusionist'], ['+1 CON', 'Tinker'], ['+1 DEX', 'Superior Darkvision']]);
  });

  it('shows the species’ own bonuses for a subrace that changes nothing', async () => {
    const plain = row({ id: 't2', name: 'Tiefling', source: 'custom:tome', data: { subspecies: [sub('Plain Line'), sub('Other Line', { abilityBonuses: [{ ability: 'charisma', value: 2 }], traits: ['Other Legacy'], replacesAbilityBonuses: true })] } });
    const base = row({ id: 't1', name: 'Tiefling', data: { size: 'Medium', speed: 30, abilityBonuses: [{ ability: 'intelligence', value: 1 }, { ability: 'charisma', value: 2 }], traits: ['Darkvision'], subspecies: [] } });
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [base, plain], backgrounds: [], feats: [] });
    renderLibrary();
    await userEvent.click(await screen.findByRole('button', { name: /^Tiefling/ }));
    expect(parts('Plain Line')).toEqual(['+2 CHA, +1 INT', 'As the race']);
    expect(parts('Other Line')).toEqual(['+2 CHA', 'Other Legacy']);
  });

  it('shows what a subrace gives in all: the species’ bonuses plus its own', async () => {
    const elf = row({ id: 'e9', name: 'Elf', data: { size: 'Medium', speed: 30, abilityBonuses: [{ ability: 'dexterity', value: 2 }], traits: [], subspecies: [sub('High Elf', { abilityBonuses: [{ ability: 'intelligence', value: 1 }], traits: ['Cantrip'] })] } });
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [elf], backgrounds: [], feats: [] });
    renderLibrary();
    await userEvent.click(await screen.findByRole('button', { name: /^Elf/ }));
    expect(parts('High Elf')).toEqual(['+2 DEX, +1 INT', 'Cantrip']);
  });

  it('takes those bonuses from the species of its name in any book, also under a Source filter that shows only the subrace book', () => {
    const plain = row({ id: 't2', name: 'Tiefling', source: 'custom:tome', data: { subspecies: [sub('Plain Line')] } });
    const base = row({ id: 't1', name: 'Tiefling', data: { size: 'Medium', speed: 30, abilityBonuses: [{ ability: 'charisma', value: 2 }], traits: [], subspecies: [] } });
    const [entry] = speciesEntries({ species: [base, plain], backgrounds: [], feats: [] } as unknown as CharacterOptions, ['custom:tome']);
    expect(entry.id).toBe('t2');
    expect(entry.speciesBase?.id).toBe('t1');
  });

  it('opens only the tapped subrace’s own texts, one at a time', async () => {
    renderLibrary();
    await userEvent.click(await screen.findByRole('button', { name: /^Gnome/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Forest Gnome/ }));
    expect(screen.getByText(/Forest folk/)).toBeInTheDocument();
    expect(screen.getByText(/You know minor illusion/)).toBeInTheDocument();
    expect(screen.queryByText(/You build gadgets/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Rock Gnome/ }));
    expect(screen.queryByText(/Forest folk/)).toBeNull();
    expect(screen.getByText(/You build gadgets/)).toBeInTheDocument();
  });

  it('names the source of the species and, under its text, of the opened subrace', async () => {
    renderLibrary();
    await userEvent.click(await screen.findByRole('button', { name: /^Gnome/ }));
    const hints = () => screen.getAllByText('Source:').map((e) => e.parentElement!.textContent);
    expect(hints()).toEqual(['Source: SRD 5.1']);
    await userEvent.click(screen.getByRole('button', { name: /^Deep Gnome/ }));
    // The subrace's own source stands inside its species' opened row, above the species'.
    expect(hints()).toEqual(['Source: TOME', 'Source: SRD 5.1']);
  });

  it('says a book’s subrace is for the DM where this reader may not read that book, and still reads the other', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ ...OPTIONS, species: [SRD_GNOME, { ...BOOK_GNOME, description: null, featureTexts: null }] });
    renderLibrary();
    await userEvent.click(await screen.findByRole('button', { name: /^Gnome/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Deep Gnome/ }));
    expect(screen.getByText('Description available to the DM')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Rock Gnome/ }));
    expect(screen.queryByText('Description available to the DM')).toBeNull();
    expect(screen.getByText(/You build gadgets/)).toBeInTheDocument();
  });

  it('shows the fullest book, and lets players choose the book inside the opened entry where an administrator leaves it to them', async () => {
    const other = row({ id: 'e2', name: 'Elf', source: 'custom:other', data: { size: 'Medium', speed: 35, traits: ['Swift'], subspecies: [] }, description: 'Another elf.' });
    const tome = row({ id: 'e1', name: 'Elf', source: 'custom:tome', data: { size: 'Medium', speed: 30, traits: ['Trance', 'Keen Senses'], subspecies: [] }, description: 'Elf text.' });
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [other, tome], backgrounds: [], feats: [] });
    const { unmount } = renderLibrary();
    await userEvent.click(await screen.findByRole('button', { name: /^Elf/ }));
    expect(screen.getByText('Elf text.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Version')).toBeNull();
    unmount();

    api.listCampaignCharacterOptions.mockResolvedValue({ species: [other, tome].map((s) => ({ ...s, playersChoose: true })), backgrounds: [], feats: [] });
    renderLibrary();
    await userEvent.click(await screen.findByRole('button', { name: /^Elf/ }));
    expect(screen.getByText('Elf text.')).toBeInTheDocument();
    chooseOption(screen.getByLabelText('Version'), 'e2');
    expect(screen.getByText('Another elf.')).toBeInTheDocument();
    expect(screen.queryByText('Elf text.')).toBeNull();
  });

  it('hides a book’s subraces when the Source filter leaves the book out', async () => {
    renderLibrary();
    await screen.findByRole('button', { name: /^Gnome/ });
    chooseOption(screen.getByRole('combobox', { name: 'Source' }), 'srd');
    const gnome = screen.getByRole('button', { name: /^Gnome/ });
    expect(rowOf(gnome)).toHaveTextContent('2 subraces');
    await userEvent.click(gnome);
    expect(screen.queryByRole('button', { name: /^Deep Gnome/ })).toBeNull();
  });
});
