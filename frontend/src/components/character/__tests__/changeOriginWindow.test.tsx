// Added for Mistwarden on 2027-01-02.
/**
 * Another class, subclass, species or background for a finished character, through useSheetActions and the window: nothing is
 * written before the last page's button, the sheet sent is the rules' own, and the toast's Undo brings the old one back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SRD_BACKGROUNDS, SRD_CLASSES, SRD_SPECIES, SRD_SUBCLASSES } from '@/test/srdOrigins';
import { chooseOption } from '@/test/select';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { buildCharacter, emptyBuilderState } from '@/utils/characterBuilder';
import type { OriginChange } from '@/utils/originChange';
import { useSheetActions } from '../useSheetActions';

type Sheet = FifthEditionCharacterData;
const mocks = vi.hoisted(() => ({ showToast: vi.fn(), getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: mocks.showToast }) }));
vi.mock('@/services/api', async () => {
  const { SRD_BACKGROUNDS, SRD_CLASSES, SRD_SPECIES, SRD_SUBCLASSES } = await import('@/test/srdOrigins');
  const api = new Proxy({
    getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter,
    listCampaignClasses: async () => ({ classes: SRD_CLASSES, subclasses: SRD_SUBCLASSES }),
    getCampaignClass: async (_c: unknown, id: string) => { const c = SRD_CLASSES.find((x) => (x as { id?: string }).id === id)!; return { ...c, subclasses: SRD_SUBCLASSES.filter((s) => s.className === c.name) }; },
    listCampaignCharacterOptions: async () => ({ species: SRD_SPECIES, backgrounds: SRD_BACKGROUNDS, feats: [] }),
    getHeldEntries: async () => ({ classes: [], subclasses: [], species: [], backgrounds: [], feats: [], mappings: [] }),
  } as Record<string, unknown>, { get: (known, name: string) => known[name] ?? (name === 'then' ? undefined : async () => []) });
  return { api, default: api };
});

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
const STARTER = {
  characterName: 'New Character', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2,
  stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: 10, modifier: 0 }])), hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [],
  currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [], spellcasting: { class: '', ability: '', cantrips: [], spells: [] },
} as unknown as Sheet;
const row = (name: string) => SRD_CLASSES.find((c) => c.name === name)!;
/** A character as the creator makes it. */
function made(className: string, level: number): Sheet {
  const cls = row(className), subclass = level >= cls.progression.subclassLevel ? SRD_SUBCLASSES.find((s) => s.className === className) : undefined;
  return buildCharacter(STARTER, {
    ...emptyBuilderState(), name: 'Mira', species: { name: 'Elf', id: 'elf', subspecies: 'High Elf' }, background: { name: 'Acolyte', id: 'acolyte' },
    cls: { name: className, level, hitDie: cls.progression.hitDie, ...(subclass && { subclass: subclass.name }) }, languages: ['Draconic', 'Dwarvish', 'Giant'], classSkills: ['Athletics', 'History'],
  }, { species: SRD_SPECIES.find((s) => s.name === 'Elf'), background: SRD_BACKGROUNDS.find((b) => b.name === 'Acolyte'), cls, subclass, library: SRD_CLASSES, feats: [], mappings: [], spellLibrary: [] });
}

let stored: Character;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCharacter.mockImplementation(async () => ({ character: stored }));
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: Sheet; updatedAt: string }) => {
    if (body.updatedAt !== stored.updatedAt) throw Object.assign(new Error('stale'), { response: { status: 409 } });
    stored = { ...stored, data: body.data as never, updatedAt: `${stored.updatedAt}+` };
    return { character: stored };
  });
});

function open(what: OriginChange['what'], sheet: Sheet, { isGm = false, of }: { isGm?: boolean; of?: string } = {}) {
  stored = { id: 'c1', userId: 'u', name: 'Mira', campaignId: 'camp', gameSystem: 'FIFTH_EDITION', updatedAt: 'v1', data: sheet } as unknown as Character;
  function Host() {
    const [character, setCharacter] = useState(stored);
    const { sheetProps, dialogs } = useSheetActions({ character, setCharacter, canEdit: true, isGm, ownsCharacter: !isGm, campaign: { id: 'camp' } as never });
    return <><button onClick={() => sheetProps.onChangeOrigin?.(what, of)}>open</button>{dialogs}</>;
  }
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Host /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'open' }));
}
const dialog = () => screen.getByRole('dialog', { name: /^Change / });
const button = (name: string | RegExp) => within(dialog()).getByRole('button', { name });
/** A row of the step's list, there once the library is read. */
const pick = async (name: RegExp) => { const found = await within(dialog()).findByRole('button', { name }); await act(async () => { fireEvent.click(found); }); };
const toLastPage = async () => { await waitFor(() => expect(button(/^What changes/)).toBeEnabled()); fireEvent.click(button(/^What changes/)); };
const features = (sheet: Sheet) => (sheet.featuresAndTraits ?? []).map((f) => (typeof f === 'string' ? f : f.name));
const now = () => stored.data as unknown as Sheet;
const apply = async (name: string) => {
  fireEvent.click(button(`Change to ${name}`));
  await waitFor(() => expect(mocks.showToast).toHaveBeenCalled());
};
const undo = async () => {
  const { onClick } = mocks.showToast.mock.calls[0][3] as { onClick: () => void };
  await act(async () => { onClick(); });
  await waitFor(() => expect(mocks.showToast).toHaveBeenCalledTimes(2));
};

// The first to render loads every step of the creator.
vi.setConfig({ testTimeout: 20_000 });

it('shows the scores as the new species has them, a placed bonus counted at once', async () => {
  const before = made('Fighter', 5);
  open('species', before);
  await pick(/^Half-Elf/);
  fireEvent.click(button(/^Abilities/));
  const strength = before.stats!.strength!.score!;
  expect(await within(dialog()).findByRole('img', { name: new RegExp(`^Strength ${strength},`) })).toBeInTheDocument();
  chooseOption(within(dialog()).getByRole('combobox', { name: 'Free +1, number 1' }), '+1 STR');
  expect(await within(dialog()).findByRole('img', { name: new RegExp(`^Strength ${strength + 1},`) })).toBeInTheDocument();
});

describe.each([['a player', false], ['the DM', true]])('%s', (_who, isGm) => {
  it('gives another class, told before it is saved, and Undo brings the sheet back whole', async () => {
    const before = made('Fighter', 5);
    open('class', before, { isGm });
    await pick(/^Wizard/);
    await toLastPage();
    expect(within(dialog()).getByText('Second Wind', { exact: false })).toBeInTheDocument();
    expect(within(dialog()).getByText('Arcane Recovery', { exact: false })).toBeInTheDocument();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    await apply('Wizard');
    expect(mocks.updateCharacter.mock.calls[0][1]).toEqual({ data: expect.anything(), updatedAt: 'v1' });
    expect(now()).toMatchObject({ class: 'Wizard', level: 5, hitDice: [{ class: 'Wizard', die: 'd6' }] });
    expect(features(now())).not.toContain('Second Wind');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.showToast.mock.calls[0].slice(0, 2)).toEqual(['Fighter is now Wizard.', 'success']);
    await undo();
    expect(mocks.showToast).toHaveBeenLastCalledWith('Fighter is back.', 'success');
    expect(now()).toEqual(before);
  });

  it('gives another species', async () => {
    open('species', made('Fighter', 5), { isGm });
    await pick(/^Half-Orc/);
    await toLastPage();
    await apply('Half-Orc');
    expect(now()).toMatchObject({ race: 'Half-Orc', class: 'Fighter' });
    expect(features(now())).not.toContain('Trance');
  });

  it('gives another background', async () => {
    open('background', made('Fighter', 5), { isGm });
    await pick(/^Scout/);
    await toLastPage();
    await apply('Scout');
    expect(now().background).toBe('Scout');
    expect(features(now())).toContain('Known Paths');
    expect(features(now())).not.toContain('Shelter of the Faithful');
  });

  it('gives another subclass and leaves the class', async () => {
    const other = { ...SRD_SUBCLASSES.find((s) => s.className === 'Fighter')!, id: 'banner', name: 'Banner Knight', progression: { features: [{ level: 3, name: 'Raise the Banner' }] } };
    SRD_SUBCLASSES.push(other as never);
    try {
      open('class', made('Fighter', 5), { isGm });
      const select = await within(dialog()).findByRole('combobox');
      chooseOption(select, 'Banner Knight');
      await toLastPage();
      await apply('Banner Knight');
      expect(now().classes).toEqual([expect.objectContaining({ name: 'Fighter', level: 5, subclass: 'Banner Knight' })]);
      expect(features(now())).not.toContain('Improved Critical');
      expect(features(now())).toContain('Second Wind');
    } finally { SRD_SUBCLASSES.splice(SRD_SUBCLASSES.indexOf(other as never), 1); }
  });
});

it('cancel writes nothing, and what the sheet has is no change', async () => {
  open('class', made('Fighter', 5));
  await pick(/^Wizard/);
  await waitFor(() => expect(button(/^Next/)).toBeEnabled());
  await pick(/^Fighter/);
  await waitFor(() => expect(button(/^Next/)).toBeDisabled());
  await pick(/^Wizard/);
  fireEvent.click(button('Cancel'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(mocks.updateCharacter).not.toHaveBeenCalled();
});

it('undoes on the sheet as it is by then, what came since stays', async () => {
  open('class', made('Fighter', 5));
  await pick(/^Wizard/);
  await toLastPage();
  await apply('Wizard');
  stored = { ...stored, updatedAt: 'later', data: { ...now(), featuresAndTraits: [...now().featuresAndTraits!, 'Blessing of the Well'] } as never };
  await undo();
  expect(now()).toMatchObject({ class: 'Fighter' });
  expect(features(now())).toEqual(expect.arrayContaining(['Second Wind', 'Blessing of the Well']));
});

it('says so when the character was changed meanwhile, and keeps the choices', async () => {
  open('class', made('Fighter', 5));
  await pick(/^Wizard/);
  await toLastPage();
  mocks.updateCharacter.mockRejectedValueOnce(Object.assign(new Error('stale'), { response: { status: 409 } }));
  fireEvent.click(button('Change to Wizard'));
  expect(await within(dialog()).findByText(/was changed while you saved/)).toBeInTheDocument();
  await apply('Wizard');
  expect(now().class).toBe('Wizard');
});

it('opens and closes a sheet without records unchanged', async () => {
  const { originPicks: _picks, ...old } = made('Fighter', 5);
  open('species', old as Sheet);
  await within(dialog()).findByRole('button', { name: /^Half-Orc/ });
  expect(button(/^Next/)).toBeDisabled();
  fireEvent.click(button('Cancel'));
  expect(mocks.updateCharacter).not.toHaveBeenCalled();
});
