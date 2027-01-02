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
import { WHERE_UNDO_IS } from '../changeOrigin/undoChange';
import { chooseOption } from '@/test/select';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { buildCharacter, emptyBuilderState } from '@/utils/characterBuilder';
import type { OriginChange } from '@/utils/originChange';
import ToastContainer from '@/components/common/ToastContainer';
import { ToastProvider, useToastStack } from '@/contexts/ToastContext';
import { useSheetActions } from '../useSheetActions';

type Sheet = FifthEditionCharacterData;
/** `kept`: the species, background or subclass the DM keeps from players, which the sheet's own player is sent with the sheet alone. */
const mocks = vi.hoisted(() => ({ showToast: vi.fn(), getCharacter: vi.fn(), updateCharacter: vi.fn(), held: vi.fn(), kept: '', spells: [] as unknown[] }));
// The real toasts, every one shown noted.
vi.mock('@/contexts/ToastContext', async (original) => {
  const real = await original<typeof import('@/contexts/ToastContext')>();
  return { ...real, useToast: () => { const { showToast, ...rest } = real.useToast(); return { ...rest, showToast: (...told: Parameters<typeof showToast>) => { mocks.showToast(...told); showToast(...told); } }; } };
});
vi.mock('@/services/api', async () => {
  const { SRD_BACKGROUNDS, SRD_CLASSES, SRD_SPECIES, SRD_SUBCLASSES } = await import('@/test/srdOrigins');
  const api = new Proxy({
    getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter,
    listCampaignSpells: async () => mocks.spells,
    listCampaignClasses: async () => ({ classes: SRD_CLASSES, subclasses: SRD_SUBCLASSES.filter((s) => s.name !== mocks.kept) }),
    getCampaignClass: async (_c: unknown, id: string) => { const c = SRD_CLASSES.find((x) => (x as { id?: string }).id === id)!; return { ...c, subclasses: SRD_SUBCLASSES.filter((s) => s.className === c.name) }; },
    listCampaignCharacterOptions: async () => ({ species: SRD_SPECIES.filter((s) => s.name !== mocks.kept), backgrounds: SRD_BACKGROUNDS.filter((s) => s.name !== mocks.kept), feats: [] }),
    getHeldEntries: async () => (await mocks.held()) ?? ({ classes: [], subclasses: SRD_SUBCLASSES.filter((s) => s.name === mocks.kept), species: SRD_SPECIES.filter((s) => s.name === mocks.kept), backgrounds: SRD_BACKGROUNDS.filter((s) => s.name === mocks.kept), feats: [], mappings: [] }),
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
    ...emptyBuilderState(), base: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 }, name: 'Mira', species: { name: 'Elf', id: 'elf', subspecies: 'High Elf' }, background: { name: 'Acolyte', id: 'acolyte' },
    cls: { name: className, level, hitDie: cls.progression.hitDie, ...(subclass && { subclass: subclass.name }) }, languages: ['Draconic', 'Dwarvish', 'Giant'], classSkills: ['Athletics', 'History'],
  }, { species: SRD_SPECIES.find((s) => s.name === 'Elf'), background: SRD_BACKGROUNDS.find((b) => b.name === 'Acolyte'), cls, subclass, library: SRD_CLASSES, feats: [], mappings: [], spellLibrary: [] });
}

let stored: Character;
/** The sheet as the table's socket brings it. */
let socket: (character: Character) => void;
/** What signing out does to the toasts (AuthContext). */
let signOut: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.kept = '';
  mocks.spells = [];
  mocks.held.mockReset();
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
    socket = setCharacter;
    signOut = useToastStack().dropActions;
    const { sheetProps, dialogs } = useSheetActions({ character, setCharacter, canEdit: true, isGm, ownsCharacter: !isGm, campaign: { id: 'camp' } as never });
    return <><button onClick={() => sheetProps.onChangeOrigin?.(what, of)}>open</button>{dialogs}</>;
  }
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><Host /><ToastContainer /></ToastProvider></QueryClientProvider>);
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
const toasts = () => screen.queryAllByRole('alert').filter((el) => within(el).queryByRole('button', { name: 'Undo' }));
/** Presses the Undo of the last toast, or of `toast`, and waits for what it is answered with. */
const undo = async (toast = toasts().slice(-1)[0]) => {
  const told = mocks.showToast.mock.calls.length + 1;
  await act(async () => { fireEvent.click(within(toast).getByRole('button', { name: 'Undo' })); });
  await waitFor(() => expect(mocks.showToast).toHaveBeenCalledTimes(told));
};
const question = () => screen.queryByRole('dialog', { name: 'Go back to before the change?' });
const answer = (name: string) => act(async () => { fireEvent.click(within(question()!).getByRole('button', { name })); });
/** Somebody saves the sheet, here or on another device. */
const save = (change: (sheet: Sheet) => Partial<Sheet>) => { stored = { ...stored, updatedAt: `${stored.updatedAt}'`, data: { ...now(), ...change(now()) } as never }; };

// The first to render loads every step of the creator.
vi.setConfig({ testTimeout: 20_000 });

it('shows the scores as the new species has them, a placed bonus counted at once', async () => {
  const before = made('Fighter', 5);
  open('species', before);
  await pick(/^Half-Elf/);
  fireEvent.click(button(/^Abilities/));
  const strength = before.stats!.strength!.score!;
  expect(await within(dialog()).findByRole('img', { name: new RegExp(`^Strength ${strength},`) })).toBeInTheDocument();
  chooseOption(within(dialog()).getByRole('combobox', { name: 'Free +1, number 1' }), 'Strength');
  expect(await within(dialog()).findByRole('img', { name: new RegExp(`^Strength ${strength + 1},`) })).toBeInTheDocument();
});

it('names the cantrip that goes, and an open row does not say its features twice', async () => {
  const before = made('Fighter', 5);
  open('species', {
    ...before, originPicks: [...before.originPicks ?? [], { id: 'lesson:high elf:cantrip', names: ['Fire Bolt'] }],
    spellcasting: { ...before.spellcasting, spells: [...before.spellcasting?.spells ?? [], { name: 'Fire Bolt', level: 0, ability: 'int' }] } as never,
    featuresAndTraits: before.featuresAndTraits!.map((f) => ((typeof f === 'string' ? f : f.name) === 'Cantrip' ? { ...(typeof f === 'string' ? { name: f } : f), description: 'You know one cantrip.' } : f)),
  });
  expect(within(dialog()).queryByText(/Nothing is saved yet/)).toBeInTheDocument();
  await pick(/^Half-Orc/);
  await toLastPage();
  expect(within(dialog()).getByText('Cantrip (Fire Bolt)', { exact: false }).tagName).toBe('SPAN');
  fireEvent.click(within(dialog()).getAllByRole('button', { name: /^Features/ })[0]);
  expect(within(dialog()).getAllByText(/Fire Bolt/)).toHaveLength(1);
  // Its card has no hairline of the list under it.
  expect(within(dialog()).getAllByRole('button', { name: /^Features/ })[0].closest('li')).toHaveClass('[&+li>*]:border-t-0!');
  const said = within(dialog()).getAllByText('Cantrip (Fire Bolt)', { exact: false });
  expect(said).toHaveLength(1);
  expect(said[0].tagName).toBe('B');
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
    expect(mocks.showToast.mock.calls[0].slice(0, 2)).toEqual(['Mira is now a Wizard.', 'success']);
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
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(mocks.updateCharacter).not.toHaveBeenCalled();
});

it('names the subclass where the class still wants one', async () => {
  const sheet = made('Fighter', 5);
  open('class', { ...sheet, classes: sheet.classes?.map(({ subclass: _none, ...c }) => c) });
  await waitFor(() => expect(dialog()).toHaveTextContent('Choose a subclass or another class to go on.'));
});

it('keeps a choice the library writes as a sentence in one piece', async () => {
  const choice = "Artisan's tools of your choice: smith's tools, brewer's supplies, or mason's tools";
  const dwarf = SRD_SPECIES.findIndex((s) => s.name === 'Dwarf'), was = SRD_SPECIES[dwarf];
  SRD_SPECIES[dwarf] = { ...was, data: { ...was.data, proficiencies: [choice] } } as never;
  try {
    open('species', made('Fighter', 5));
    await pick(/^Dwarf/);
    await toLastPage();
    expect(dialog()).toHaveTextContent(choice);
  } finally { SRD_SPECIES[dwarf] = was; }
});

it('asks before the choices made are thrown away: Cancel, the X and Escape', async () => {
  open('class', made('Fighter', 5));
  await pick(/^Wizard/);
  const ask = () => screen.queryByRole('dialog', { name: 'Discard changes?' });
  for (const leave of [() => fireEvent.click(button('Cancel')), () => fireEvent.click(button('Close')), () => fireEvent.keyDown(document, { key: 'Escape' })]) {
    leave();
    expect(ask()).toHaveTextContent('Mira stays a Fighter. Your choices here are lost.');
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(ask()).toBeNull());
    expect(dialog()).toBeInTheDocument();
  }
});

const asked = () => within(question()!).getAllByRole('listitem').map((li) => li.textContent);
it('asks before what was changed since goes too: Keep it changes nothing, Go back brings the old sheet', async () => {
  const before = made('Fighter', 5);
  open('class', before);
  await pick(/^Wizard/);
  await toLastPage();
  await apply('Wizard');
  save((sheet) => ({ featuresAndTraits: [...sheet.featuresAndTraits!, 'Blessing of the Well'], hp: { ...sheet.hp!, current: sheet.hp!.current - 3 } }));
  await undo();
  expect(asked()).toEqual(['FeaturesBlessing of the Well added']);
  await answer('Keep it');
  await waitFor(() => expect(question()).toBeNull());
  expect(now()).toMatchObject({ class: 'Wizard' });
  expect(toasts()).toHaveLength(1);
  await undo();
  // Something more is changed while the question is open: it is asked again, with that.
  save(() => ({ backstory: 'Born at sea.' }));
  await answer('Go back');
  await waitFor(() => expect(asked()).toEqual(expect.arrayContaining(['FeaturesBlessing of the Well added', 'Backstory'])));
  // And so for a part that was asked about already.
  save((sheet) => ({ featuresAndTraits: [...sheet.featuresAndTraits!, 'Mark of the Tide'] }));
  const told = mocks.showToast.mock.calls.length;
  await answer('Go back');
  await waitFor(() => expect(mocks.showToast).toHaveBeenCalledTimes(told + 1));
  expect(now().class).toBe('Wizard');
  // What happens in play meanwhile asks nothing again.
  save((sheet) => ({ hp: { ...sheet.hp!, temporary: 4 } }));
  await answer('Go back');
  await waitFor(() => expect(mocks.showToast).toHaveBeenLastCalledWith('Fighter is back.', 'success'));
  await waitFor(() => expect(question()).toBeNull());
  expect(now()).toEqual({ ...before, hp: { ...before.hp!, current: before.hp!.current - 3, temporary: 4 } });
  await waitFor(() => expect(toasts()).toHaveLength(0));
});

it.each<[string, OriginChange['what'], RegExp, string, string, boolean]>([
  ['a class with its gear is asked first', 'class', /^Wizard/, 'Wizard', 'Fighter', true],
  ['a species, which traded none, is only told', 'species', /^Half-Orc/, 'Half-Orc', 'High Elf', false],
])('an inventory changed since stays as it is: %s', async (_what, what, other, name, was, asks) => {
  open(what, made('Fighter', 5));
  await pick(other);
  await toLastPage();
  await apply(name);
  save((sheet) => ({ inventory: [...sheet.inventory!, { name: 'Crown of the well', quantity: 1 }], currency: { ...sheet.currency!, gp: 99 } }));
  const { inventory, currency } = now();
  await undo();
  if (asks) {
    expect(question()).toHaveTextContent('Your inventory was changed since and stays as it is now. The gear from before does not come back.');
    expect(question()).not.toHaveTextContent('What was changed since goes too');
    expect(within(question()!).queryAllByRole('listitem')).toHaveLength(0);
    expect(now().class).toBe('Wizard');
    await answer('Go back');
  }
  await waitFor(() => expect(mocks.showToast).toHaveBeenLastCalledWith(`${was} is back. Your inventory stays as it is now.`, 'success'));
  await waitFor(() => expect(question()).toBeNull());
  expect(now()).toMatchObject({ class: 'Fighter', race: 'High Elf', inventory, currency });
});

it.each<[string, { isGm?: boolean }, object, string]>([
  ['to a player with who can', {}, { status: 403, data: { message: 'Wizard needs Intelligence 13.' } }, 'Fighter could not be brought back. Wizard needs Intelligence 13. Ask your DM.'],
  ['to the DM as it is', { isGm: true }, { status: 403, data: { message: 'Wizard needs Intelligence 13.' } }, 'Fighter could not be brought back. Wizard needs Intelligence 13.'],
  ['of a broken server with what to do', {}, { status: 500 }, 'Fighter could not be brought back. Try again.'],
])('a refusal is told %s, and the Undo stays', async (_to, who, response, said) => {
  open('class', made('Fighter', 5), who);
  await pick(/^Wizard/);
  await toLastPage();
  await apply('Wizard');
  mocks.updateCharacter.mockRejectedValueOnce(Object.assign(new Error('Request failed'), { response }));
  await undo();
  expect(mocks.showToast.mock.calls.slice(-1)[0].slice(0, 2)).toEqual([said, 'error']);
  expect(toasts()).toHaveLength(1);
});

describe('two changes', () => {
  const both = async () => {
    const before = made('Fighter', 5);
    open('class', before);
    await pick(/^Wizard/);
    await toLastPage();
    await apply('Wizard');
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    await pick(/^Cleric/);
    await toLastPage();
    fireEvent.click(button('Change to Cleric'));
    await waitFor(() => expect(toasts()).toHaveLength(2));
    return before;
  };
  it('undone from the newer one: each at once', async () => {
    const before = await both();
    await undo();
    expect(mocks.showToast).toHaveBeenLastCalledWith('Wizard is back.', 'success');
    await waitFor(() => expect(toasts()).toHaveLength(1));
    await undo();
    expect(question()).toBeNull();
    expect(now()).toEqual(before);
  });
  it('the older one pressed first asks, leads to before both with the gear of now, and takes the newer toast with it', async () => {
    const before = await both(), { inventory } = now();
    await undo(toasts()[0]);
    expect(within(question()!).getByText('Class')).toBeInTheDocument();
    expect(question()).toHaveTextContent('Your inventory was changed since and stays as it is now.');
    expect(asked()).not.toContain('Inventory');
    await answer('Go back');
    await waitFor(() => expect(toasts()).toHaveLength(0));
    expect(now()).toEqual({ ...before, inventory, armorClass: now().armorClass, originPicks: before.originPicks!.filter((p) => p.id !== 'class:fighter:gear') });
  });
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

it.each([['', 1], [' and chose a subclass too', 5]])('saves nothing and gives no Undo where somebody made the same change meanwhile%s', async (_what, level) => {
  open('class', made('Fighter', level));
  await pick(/^Wizard/);
  await toLastPage();
  stored = { ...stored, updatedAt: 'theirs', data: made('Wizard', level) as never };
  await apply('Wizard');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(mocks.updateCharacter).not.toHaveBeenCalled();
  expect(mocks.showToast.mock.calls.map((told) => told[0])).toEqual(['Mira is already a Wizard.']);
  expect(toasts()).toHaveLength(0);
});

it('opens and closes a sheet without records unchanged', async () => {
  const { originPicks: _picks, ...old } = made('Fighter', 5);
  open('species', old as Sheet);
  await within(dialog()).findByRole('button', { name: /^Half-Orc/ });
  expect(button(/^Next/)).toBeDisabled();
  fireEvent.click(button('Cancel'));
  expect(mocks.updateCharacter).not.toHaveBeenCalled();
});

describe('a try whose answer was lost is settled before anything else', () => {
  const FAILED = 'No answer from the server, so it is not known whether the change was saved. Try again, or reload the page to see.';
  /** `got`: the server stored it all the same. */
  const lost = async (got = true) => {
    const before = made('Fighter', 5);
    open('class', before);
    await pick(/^Wizard/);
    await toLastPage();
    mocks.updateCharacter.mockImplementationOnce(async (_id: string, sent: { data: unknown }) => { if (got) stored = { ...stored, updatedAt: 'got', data: sent.data as never }; throw new Error('Network Error'); });
    fireEvent.click(button('Change to Wizard'));
    expect(await within(dialog()).findByText(FAILED)).toBeInTheDocument();
    return before;
  };
  const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  /** Told as done, saved once, and its Undo brings the old class back. */
  const done = async (before: Sheet) => {
    await closed();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
    expect(mocks.showToast.mock.calls.map((told) => told.slice(0, 2))).toEqual([['Mira is now a Wizard.', 'success']]);
    await undo();
    expect(question()).toBeNull();
    expect(now()).toEqual(before);
  };
  const LEAVE: [string, () => void][] = [['Cancel', () => fireEvent.click(button('Cancel'))], ['the X', () => fireEvent.click(button('Close'))], ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })]];

  it.each([['', false], [' and the socket brought it', true]])('stored, second press%s: done, and hit points lost meanwhile stay lost', async (_when, brought) => {
    const before = await lost();
    save((sheet) => ({ hp: { ...sheet.hp!, current: sheet.hp!.current - 2 } }));
    if (brought) act(() => socket(stored));
    await apply('Wizard');
    await done({ ...before, hp: { ...before.hp!, current: before.hp!.current - 2 } });
  });
  it.each(LEAVE)('stored, %s: done, nothing is asked', async (_what, leave) => {
    const before = await lost();
    await act(async () => leave());
    await done(before);
  });
  it('stored, other choices made since: the first is done, nothing is worked out on top of it, and what the DM added is there', async () => {
    await lost();
    save((sheet) => ({ featuresAndTraits: [...sheet.featuresAndTraits!, 'Blessing of the Well'] }));
    fireEvent.click(button(/^Class/));
    await pick(/^Cleric/);
    await toLastPage();
    await apply('Cleric');
    await closed();
    expect(mocks.showToast.mock.calls[0].slice(0, 2)).toEqual(['Mira is now a Wizard.', 'success']);
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
    expect(now().class).toBe('Wizard');
    expect(features(now())).toContain('Blessing of the Well');
  });
  it.each([['the third press', () => fireEvent.click(button('Change to Wizard'))], ...LEAVE.slice(0, 1)])('stored, the second press and Cancel without a connection: the window stays, and %s is done', async (_what, then) => {
    const before = await lost();
    for (const press of [() => fireEvent.click(button('Change to Wizard')), LEAVE[0][1]]) {
      mocks.getCharacter.mockRejectedValueOnce(new Error('Network Error'));
      await act(async () => press());
      expect(await within(dialog()).findByText(FAILED)).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();
    }
    await act(async () => then());
    await done(before);
  });
  it('stored, and a level added meanwhile: done all the same, and the Undo asks about the level', async () => {
    await lost();
    save((sheet) => ({ level: 6, classes: [{ ...sheet.classes![0], level: 6 }] }));
    await apply('Wizard');
    await closed();
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(1);
    expect(now().level).toBe(6);
    await undo();
    expect(question()).toHaveTextContent('Level');
  });
  it('the read is refused, as for a deleted character: the try is over and the window can be closed', async () => {
    await lost();
    mocks.getCharacter.mockRejectedValue(Object.assign(new Error('gone'), { response: { status: 404, data: { message: 'Character not found' } } }));
    await act(async () => LEAVE[0][1]());
    expect(await within(dialog()).findByText('Character not found')).toBeInTheDocument();
    await act(async () => LEAVE[0][1]());
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await closed();
    expect(mocks.showToast).not.toHaveBeenCalled();
  });
  it('a 409 because the try itself had arrived late: the next press finds it done', async () => {
    const before = made('Fighter', 5);
    open('class', before);
    await pick(/^Wizard/);
    await toLastPage();
    mocks.updateCharacter.mockImplementationOnce(async (_id: string, sent: { data: unknown }) => { stored = { ...stored, updatedAt: 'got', data: sent.data as never }; throw Object.assign(new Error('stale'), { response: { status: 409 } }); });
    fireEvent.click(button('Change to Wizard'));
    expect(await within(dialog()).findByText(/was changed while you saved/)).toBeInTheDocument();
    await apply('Wizard');
    await done(before);
  });
  it('not stored: a press goes on as a first one on the sheet as it is now, and Cancel asks as ever', async () => {
    await lost(false);
    save((sheet) => ({ featuresAndTraits: [...sheet.featuresAndTraits!, 'Blessing of the Well'] }));
    await act(async () => LEAVE[0][1]());
    expect(await screen.findByRole('dialog', { name: 'Discard changes?' })).toHaveTextContent('Mira stays a Fighter. Your choices here are lost.');
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await apply('Wizard');
    expect(now().class).toBe('Wizard');
    expect(features(now())).toContain('Blessing of the Well');
  });
});

const toastAction = () => mocks.showToast.mock.calls[0][3];
const BACK = 'Only your DM can bring High Elf back. This change has no Undo.';
const UNDOABLE = new RegExp(WHERE_UNDO_IS);

it('a player who could not bring the old species back is told so before, and gets no Undo', async () => {
  mocks.kept = 'Elf';
  open('species', made('Fighter', 5));
  await pick(/^Half-Orc/);
  await toLastPage();
  expect(within(dialog()).getByText(BACK)).toHaveClass('text-ink');
  expect(within(dialog()).queryByText(UNDOABLE)).toBeNull();
  await apply('Half-Orc');
  expect(mocks.showToast.mock.calls[0][0]).toBe('Mira is now a Half-Orc.');
  expect(toastAction()).toBeUndefined();
});

it.each<[string, OriginChange['what'], string, RegExp, string, (sheet: Sheet) => Sheet]>([
  ['a background', 'background', 'Acolyte', /^Scout/, 'Acolyte', (s) => s],
  ['a spell', 'class', '', /^Fighter/, 'Wizard', (s) => ({ ...s, spellcasting: { ...s.spellcasting!, spells: [{ name: 'Shield', level: 1, class: 'Wizard', prepared: true, ritual: false, concentration: false, librarySpellId: 'kept-back' }] } })],
])('the same for %s only the DM can give', async (_what, what, kept, other, was, sheet) => {
  mocks.kept = kept;
  open(what, sheet(made('Wizard', 5)));
  await pick(other);
  await toLastPage();
  expect(within(dialog()).getByText(`Only your DM can bring ${was} back. This change has no Undo.`)).toBeInTheDocument();
  await apply(other.source.slice(1));
  expect(toastAction()).toBeUndefined();
});

it('waits for what the sheet has of the DM only entries, and promises no Undo where that cannot be read', async () => {
  mocks.kept = 'Acolyte';
  let fail!: (error: Error) => void;
  mocks.held.mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  open('background', made('Fighter', 5));
  await waitFor(() => expect(mocks.held).toHaveBeenCalled());
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 50); }); });
  expect(within(dialog()).getByText('Loading the library.')).toBeInTheDocument();
  await act(async () => { fail(new Error('Network Error')); });
  expect(await within(dialog()).findByText('The library could not be loaded.')).toBeInTheDocument();
  expect(within(dialog()).queryByRole('button', { name: /^Scout/ })).toBeNull();
});

it.each([['the DM', true, 'Elf'], ['a player who has it in their library', false, '']])('%s is not', async (_who, isGm, kept) => {
  mocks.kept = kept;
  open('species', made('Fighter', 5), { isGm });
  await pick(/^Half-Orc/);
  await toLastPage();
  expect(within(dialog()).queryByText(/Only your DM can bring/)).toBeNull();
  expect(within(dialog()).getByText(UNDOABLE)).toBeInTheDocument();
  await apply('Half-Orc');
  expect(toastAction()).toMatchObject({ label: 'Undo' });
});

it('an undo whose bonuses the server left as they were warns', async () => {
  open('species', made('Fighter', 5));
  await pick(/^Half-Orc/);
  await toLastPage();
  await apply('Half-Orc');
  mocks.updateCharacter.mockImplementationOnce(async () => ({ character: stored, scoreBonusesKept: ['dexterity'] }));
  await undo();
  expect(mocks.showToast).toHaveBeenLastCalledWith('High Elf is back. Saved, but the bonuses to Dexterity stay as they were. Only your DM changes them.', 'warning');
});

it.each([['the connection', new Error('Network Error')], ['the server', Object.assign(new Error('down'), { response: { status: 500, data: {} } })]])('an undo lost to %s is offered again, and the old class comes back', async (_who, error) => {
  const before = made('Fighter', 5);
  open('class', before);
  await pick(/^Wizard/);
  await toLastPage();
  await apply('Wizard');
  mocks.updateCharacter.mockRejectedValueOnce(error);
  await undo();
  expect(mocks.showToast).toHaveBeenLastCalledWith(expect.any(String), 'error', 0, expect.objectContaining({ label: 'Undo', waits: true }));
  expect(now().class).toBe('Wizard');
  await undo();
  expect(now()).toEqual(before);
});

it('an undo that reached the server though its answer was lost changes nothing the second time', async () => {
  const before = made('Fighter', 5);
  open('class', before);
  await pick(/^Wizard/);
  await toLastPage();
  await apply('Wizard');
  mocks.updateCharacter.mockImplementationOnce(async (_id: string, sent: { data: unknown }) => { stored = { ...stored, updatedAt: 'got', data: sent.data as never }; throw new Error('Network Error'); });
  await undo();
  await undo();
  expect(mocks.showToast).toHaveBeenLastCalledWith('Fighter is back.', 'success');
  expect(question()).toBeNull();
  expect(now()).toEqual(before);
});

it.each<[string, 'undo' | 'change', boolean]>([['an undo that fails', 'undo', true], ['an undo that arrives', 'undo', false], ['a change', 'change', false]])('%s after its person signed out tells the next one nothing', async (_what, which, fails) => {
  open('class', made('Fighter', 5));
  await pick(/^Wizard/);
  await toLastPage();
  if (which === 'undo') await apply('Wizard');
  let answerIt!: () => void;
  mocks.updateCharacter.mockImplementationOnce((_id: string, sent: { data: unknown }) => new Promise((resolve, reject) => { answerIt = () => (fails ? reject(new Error('Network Error')) : resolve({ character: { ...stored, updatedAt: 'late', data: sent.data } })); }));
  await act(async () => { fireEvent.click(which === 'undo' ? within(toasts()[0]).getByRole('button', { name: 'Undo' }) : button('Change to Wizard')); });
  await waitFor(() => expect(answerIt).toBeDefined());
  const told = mocks.showToast.mock.calls.length;
  act(() => signOut());
  await act(async () => { answerIt(); await new Promise((resolve) => { setTimeout(resolve, 20); }); });
  expect(mocks.showToast).toHaveBeenCalledTimes(told);
  await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(0));
});

it('says what is asked: the usual gear is chosen already, the spells are still to choose', async () => {
  open('class', made('Fighter', 5));
  await pick(/^Wizard/);
  await toLastPage();
  fireEvent.click(button(/^Equipment/));
  expect(within(dialog()).getAllByRole('heading', { name: 'Choose one' }).length).toBeGreaterThan(1);
  expect(within(dialog()).getAllByText('A usual set is already chosen. Change what you like.')).toHaveLength(1);
  fireEvent.click(button(/^Spells/));
  expect(dialog()).toHaveTextContent('Choose 4 cantrips');
  expect(dialog()).toHaveTextContent('Slots up to Level 3');
  expect(dialog()).not.toHaveTextContent('cantrips known');
});

/** Ten spells on both lists: two cantrips, the rest of 1st level. */
const RUNES = Array.from({ length: 10 }, (_, i) => ({ id: `rune-${i}`, name: `Rune ${i}`, level: i < 2 ? 0 : 1, school: 'evocation', source: 'srd', castingTime: '1 action', range: '60 feet', classes: ['Wizard', 'Paladin'], updatedAt: '1' }));

it("shows the new class's whole list: a wizard's circles choose, prepare and take back", async () => {
  mocks.spells = RUNES;
  open('class', made('Fighter', 5));
  await pick(/^Wizard/);
  await toLastPage();
  fireEvent.click(button(/^Spells/));
  const ring = (name: string) => within(dialog()).getByRole('checkbox', { name });
  const press = async (...names: string[]) => { for (const name of names) await act(async () => { fireEvent.click(ring(name)); }); };
  await press('Choose Rune 0', 'Rune 3: in the book', 'Rune 4: in the book', 'Rune 5: in the book');
  await press('Rune 5: in the book');
  expect(ring('Rune 5: in the book')).not.toBeChecked();
  if (ring('Prepare Rune 3').getAttribute('aria-checked') === 'true') await press('Prepare Rune 3');
  if (ring('Prepare Rune 4').getAttribute('aria-checked') !== 'true') await press('Prepare Rune 4');
  await toLastPage();
  await apply('Wizard');
  expect(now().spellcasting!.spells!.map((s) => [s.name, s.level > 0 && !!s.prepared])).toEqual([['Rune 0', false], ['Rune 3', false], ['Rune 4', true]]);
});

it('asks a new paladin to prepare from the whole list, which the class alone never asked for', async () => {
  mocks.spells = RUNES;
  open('class', made('Fighter', 5));
  await pick(/^Paladin/);
  await toLastPage();
  expect(within(dialog()).getByRole('status')).toHaveTextContent(/Still open: .*1 spell/);
  fireEvent.click(button(/^Spells/));
  await act(async () => { fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Prepare Rune 3' })); });
  expect(within(dialog()).getByRole('checkbox', { name: 'Prepare Rune 3' })).toBeChecked();
  await toLastPage();
  expect(within(dialog()).queryByText(/Still open: .*spell/)).toBeNull();
  await apply('Paladin');
  expect(now().spellcasting!.spells).toEqual([expect.objectContaining({ name: 'Rune 3', prepared: true, class: 'Paladin' })]);
});

it('cannot be saved before the ability scores are chosen, other choices may wait and are named', async () => {
  open('species', made('Fighter', 5));
  await pick(/^Half-Elf/);
  await toLastPage();
  expect(button('Change to Half-Elf')).toBeDisabled();
  // Said once, where the page begins.
  expect(within(dialog()).getByText(/First make the 2 choices/)).toHaveTextContent('Nothing is saved yet. First make the 2 choices under Abilities. Only your DM can set ability scores later.');
  expect(dialog()).not.toHaveTextContent('Press Change to Half-Elf');
  fireEvent.click(button(/^Abilities/));
  chooseOption(await within(dialog()).findByRole('combobox', { name: 'Free +1, number 1' }), 'Strength');
  chooseOption(within(dialog()).getByRole('combobox', { name: 'Free +1, number 2' }), 'Constitution');
  await toLastPage();
  expect(button('Change to Half-Elf')).toBeEnabled();
  expect(dialog()).toHaveTextContent('Press Change to Half-Elf');
  expect(within(dialog()).getByRole('status')).toHaveTextContent('Still open: 2 skills, 1 language. You can pick them later in Edit, under All fields.');
});
