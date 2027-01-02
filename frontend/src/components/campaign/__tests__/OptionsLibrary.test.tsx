// Added for Mistwarden on 2026-12-11.
/**
 * Library › Options: the segments in their order, a row's grey second line
 * (a feat's prerequisite, a class's hit die, abilities and caster kind), its
 * source pill (none for the campaign's own), a row's text read only when it opens,
 * and the Type and Source filters, for a player as for the GM.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { chooseOption, nativeSelect } from '@/test/select';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import OptionsLibrary, { optionEntries } from '../OptionsLibrary';
import { CONDITION_TEXTS } from '@/constants/conditionTexts';
import { FIFTH_EDITION_CONDITIONS } from '@/utils/conditions';
import type { CharacterOptions } from '@/types/characterOptions';

const campaign = vi.hoisted(() => ({ role: 'PLAYER' }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'campaign-1', gameSystem: 'FIFTH_EDITION' }, userRole: campaign.role }),
}));

const auth = vi.hoisted(() => ({ role: 'USER' }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', platformRole: auth.role } }) }));

const api = vi.hoisted(() => ({
  listCampaignCharacterOptions: vi.fn(),
  listCampaignClasses: vi.fn(),
  getCampaignClass: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

const row = (over: Record<string, unknown>) => ({
  id: 'x', name: 'X', source: 'srd', gameSystem: null, campaignId: null, data: {}, description: 'Text.', featureTexts: {}, ...over,
});

const OPTIONS = {
  species: [
    row({ id: 's1', name: 'Dwarf', data: { size: 'Medium', speed: 25, abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [], subspecies: [] }, description: 'Stout and hardy.' }),
    row({ id: 's2', name: 'Moss Folk', source: 'custom:xyz', data: { size: 'Small', speed: 30, subspecies: [] }, description: null }),
  ],
  backgrounds: [row({ id: 'b1', name: 'Acolyte', data: { skills: ['Insight', 'Religion'], tools: [], languages: [], equipment: [] }, description: 'You served a temple.' })],
  feats: [
    row({ id: 'f1', name: 'Grappler', data: { prerequisite: 'Strength 13 or higher' }, description: 'You can hold a foe.' }),
    row({ id: 'f2', name: 'Homebrew Feat', source: 'custom:abc', data: { abilityBonus: { value: 1, from: ['int'] } }, description: 'Your recall sharpens.' }),
    row({ id: 'f3', name: 'Lantern Lore', source: 'custom', campaignId: 'campaign-1', data: {}, description: 'Our own feat.' }),
  ],
} as unknown as CharacterOptions;

const CLASSES = {
  classes: [{ id: 'k1', name: 'Fighter', source: 'srd', gameSystem: null, campaignId: null, updatedAt: '', progression: { hitDie: 10, savingThrows: ['str', 'con'], casterKind: 'none', subclassLevel: 3, levels: [] } }],
  subclasses: [],
};

function renderLibrary() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OptionsLibrary isOpen onClose={() => {}} />
    </QueryClientProvider>,
  );
}

const entries = (select: HTMLElement) => Array.from(nativeSelect(select).options).map((o) => (o.parentElement?.tagName === 'OPTGROUP' ? `${(o.parentElement as HTMLOptGroupElement).label}/` : '') + o.textContent);
const category = () => screen.getByRole('combobox', { name: 'Category' });
const go = (name: string) => chooseOption(category(), name.toLowerCase());
/** A row as a whole: its title is the button, its parts stand beside it. */
const rowOf = (title: HTMLElement) => title.closest<HTMLElement>('[data-row-item]')!;
const parts = (title: HTMLElement) => [...rowOf(title).querySelectorAll('.library-row-parts > span')].map((c) => c.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  campaign.role = 'PLAYER';
  auth.role = 'USER';
  api.listCampaignCharacterOptions.mockResolvedValue(OPTIONS);
  api.listCampaignClasses.mockResolvedValue(CLASSES);
  api.getCampaignClass.mockResolvedValue({ ...CLASSES.classes[0], description: 'A master of arms.', featureTexts: { 'Second Wind': 'You regain hit points.' }, subclasses: [{ name: 'Champion' }] });
});

describe('Library › Options', () => {
  it('starts another category at the top of its list', async () => {
    renderLibrary();
    await screen.findByRole('button', { name: /^Dwarf/ });
    const list = document.querySelector<HTMLElement>('[data-library-scroll]')!;
    list.scrollTop = 500;
    go('Feats');
    await screen.findByRole('button', { name: /^Grappler/ });
    expect(list.scrollTop).toBe(0);
  });

  it('lists the categories in order and starts on Races, for a player', async () => {
    renderLibrary();
    expect(entries(category())).toEqual(['Races', 'Classes', 'Backgrounds', 'Feats', 'Conditions']);
    expect(category()).toHaveTextContent('Races');
    expect(await screen.findByRole('button', { name: /^Dwarf/ })).toBeInTheDocument();
    // Read-only: no New or Import.
    expect(screen.queryByRole('button', { name: /^(New|Import)/ })).toBeNull();
  });

  it('draws a feat with its prerequisite and the score it raises, each a part of its own', async () => {
    renderLibrary();
    go('Feats');
    expect(parts(await screen.findByRole('button', { name: /^Grappler/ }))).toEqual(['Requires STR 13']);
    expect(parts(screen.getByRole('button', { name: /^Homebrew Feat/ }))).toEqual(['No prerequisite', '+1 INT']);
    expect(parts(screen.getByRole('button', { name: /^Lantern Lore/ }))).toEqual(['No prerequisite']);
  });

  it('draws a species as size, speed and its special, "Medium" for one without a size', async () => {
    renderLibrary();
    expect(parts(await screen.findByRole('button', { name: /^Dwarf/ })).slice(0, 2)).toEqual(['Medium', '25 ft']);
    expect(screen.getAllByText('Small')).toHaveLength(1);
  });

  it('gives a book that only adds subraces the walking speed of the species of its name', () => {
    const options = { species: [
      row({ id: 'a', name: 'Dwarf', data: { size: 'Medium', speed: 25, subspecies: [] } }),
      row({ id: 'b', name: 'dwarf ', source: 'custom:tome', data: { size: 'Medium', subspecies: [] } }),
      row({ id: 'c', name: 'Moss Folk', source: 'custom:tome', data: { size: 'Small', subspecies: [] } }),
    ] } as unknown as CharacterOptions;
    const speeds = optionEntries('species', options, [], 'camp').map((e) => e.line?.facts?.[0]);
    expect(speeds).toEqual(['25 ft', '25 ft', '']);
  });

  it('mounts a row’s text only while it is open', async () => {
    renderLibrary();
    const dwarf = await screen.findByRole('button', { name: /^Dwarf/ });
    expect(dwarf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Stout and hardy.')).toBeNull();
    await userEvent.click(dwarf);
    expect(dwarf).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Stout and hardy.')).toBeInTheDocument();
    await userEvent.click(dwarf);
    expect(screen.queryByText('Stout and hardy.')).toBeNull();
  });

  it('tells a player an imported book’s text is the DM’s to share', async () => {
    renderLibrary();
    await userEvent.click(await screen.findByRole('button', { name: /^Moss Folk/ }));
    expect(screen.getByText('Description available to the DM')).toBeInTheDocument();
  });

  it('reads a class’s text when its row opens', async () => {
    renderLibrary();
    go('Classes');
    const fighter = await screen.findByRole('button', { name: /^Fighter/ });
    // Hit die | caster kind | the SRD's primary abilities, each a part of its own.
    expect(parts(fighter)).toEqual(['d10', 'No spells', 'STR', 'DEX']);
    expect(api.getCampaignClass).not.toHaveBeenCalled();
    await userEvent.click(fighter);
    expect(await screen.findByText('A master of arms.')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && /You regain hit points/.test(el.textContent ?? ''))).toBeInTheDocument();
    expect(screen.getByText('Subclasses: Champion')).toBeInTheDocument();
  });

  it('shows only the book’s row of a name an SRD row shares, until the Source filter says SRD', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({
      ...OPTIONS,
      species: [row({ id: 'a', name: 'Dwarf', data: { subspecies: [] } }), row({ id: 'b', name: 'Dwarf', source: 'custom:xyz', data: { subspecies: [] } }), row({ id: 'c', name: 'Elf', data: { subspecies: [] } })],
    });
    renderLibrary();
    expect(await screen.findAllByRole('button', { name: /^Dwarf/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: /^Dwarf/ }));
    expect(rowOf(screen.getByRole('button', { name: /^Dwarf/ }))).toHaveTextContent('Source: XYZ');
    chooseOption(screen.getByRole('combobox', { name: 'Source' }), 'srd');
    expect(screen.getAllByRole('button', { name: /^(Dwarf|Elf)/ })).toHaveLength(2);
    expect(api.listCampaignCharacterOptions).toHaveBeenCalledWith('campaign-1', true);
  });

  it('keeps one row for a name the SRD shares with a book, whichever of the two are picked', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ ...OPTIONS, backgrounds: [row({ id: 'a', name: 'Acolyte' }), row({ id: 'b', name: 'Acolyte', source: 'custom:xyz' })] });
    renderLibrary();
    go('Backgrounds');
    expect(await screen.findAllByRole('button', { name: /^Acolyte/ })).toHaveLength(1);
    const source = screen.getByRole('combobox', { name: 'Source' });
    chooseOption(source, 'custom:xyz');
    expect(screen.getAllByRole('button', { name: /^Acolyte/ })).toHaveLength(1);
    chooseOption(source, 'srd');
    expect(screen.getAllByRole('button', { name: /^Acolyte/ })).toHaveLength(1);
  });

  it('clears the picked sources with the segment they were picked on', async () => {
    renderLibrary();
    await screen.findByRole('button', { name: /^Dwarf/ });
    chooseOption(screen.getByRole('combobox', { name: 'Source' }), 'srd');
    expect(screen.getByRole('combobox', { name: 'Source' })).toHaveTextContent('SRD');
    go('Feats');
    expect(await screen.findByRole('combobox', { name: 'Source' })).toHaveTextContent(/^Source$/);
  });

  it('lists every 5E condition with its rules text, without asking the server', async () => {
    renderLibrary();
    go('Conditions');
    for (const name of FIFTH_EDITION_CONDITIONS) expect(screen.getByRole('button', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
    expect(api.listCampaignClasses).not.toHaveBeenCalled();
    // A core rule: no source on the row and no Source filter (Robin 14.12.); the SRD credit stays.
    await userEvent.click(screen.getByRole('button', { name: /^Blinded/ }));
    expect(rowOf(screen.getByRole('button', { name: /^Blinded/ })).textContent).not.toMatch(/SRD|Source:/);
    expect(screen.queryByRole('combobox', { name: 'Source' })).toBeNull();
    expect(screen.getByText(/System Reference Document 5\.1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Prone/ }));
    expect(screen.getByText(/only movement option is to crawl/)).toBeInTheDocument();
  });

  it('filters feats by type, and every segment by source, by name on search', async () => {
    renderLibrary();
    go('Feats');
    await screen.findByRole('button', { name: /^Grappler/ });
    chooseOption(screen.getByRole('combobox', { name: 'Type' }), 'half');
    expect(screen.queryByRole('button', { name: /^Grappler/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Homebrew Feat/ })).toBeInTheDocument();
    chooseOption(screen.getByRole('combobox', { name: 'Type' }), '');

    const source = screen.getByRole('combobox', { name: 'Source' });
    expect(entries(source)).toEqual(['All sources', 'Origin', 'Campaign', 'SRD 5.1', 'Books', 'ABC']);
    chooseOption(source, 'srd');
    expect(screen.getByRole('button', { name: /^Grappler/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Homebrew Feat/ })).toBeNull();
    // Several: the SRD's and the book's, not the campaign's own.
    chooseOption(source, 'custom:abc');
    expect(screen.getByRole('button', { name: /^Grappler/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Homebrew Feat/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Lantern Lore/ })).toBeNull();
    expect(source).toHaveTextContent('Source 2');
    chooseOption(source, '');
    expect(screen.getByRole('button', { name: /^Lantern Lore/ })).toBeInTheDocument();

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search feats' }), 'lantern');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Grappler/ })).toBeNull());
    expect(screen.getByRole('button', { name: /^Lantern Lore/ })).toBeInTheDocument();
  });

  it('shows no Type filter outside Feats, and an empty state for a segment with nothing', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
    renderLibrary();
    expect(await screen.findByText(/No races yet/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Type' })).toBeNull();
  });

  it('tells the DM where more come from, in every list but the conditions, and no player', async () => {
    const words = /An administrator imports books in the Library tab of the Admin Panel/;
    const { unmount } = renderLibrary();
    await screen.findByRole('button', { name: /^Dwarf/ });
    expect(screen.queryByText(words)).toBeNull();
    unmount();
    campaign.role = 'GM';
    try {
      renderLibrary();
      await screen.findByRole('button', { name: /^Dwarf/ });
      expect(screen.getByText(words)).toBeInTheDocument();
      chooseOption(screen.getByRole('combobox', { name: 'Category' }), 'conditions');
      expect(screen.queryByText(words)).toBeNull();
    } finally {
      campaign.role = 'PLAYER';
    }
  });
});

describe('the condition texts', () => {
  it('cover exactly the conditions the rules list', () => {
    expect(Object.keys(CONDITION_TEXTS).sort()).toEqual([...FIFTH_EDITION_CONDITIONS].sort());
    for (const { summary, text } of Object.values(CONDITION_TEXTS)) {
      expect(summary).not.toBe('');
      expect(text).not.toBe('');
    }
  });
});
