// Added for Mistwarden on 2027-01-01.
/**
 * Every value typed over in the sheet editor has a way back: "Back to ..." with the value, only while it differs, and
 * the save holds what it brought. The library is the one a sheet reads: classes, species, backgrounds, items, spells.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Character, CharacterData } from '@/types';
import { chooseOption } from '@/test/select';
import { InstanceLibraryContext } from '../components/LibraryLink';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { FIFTH_EDITION_SHEET, fifthEditionCharacter } from './fifthEditionFixture';
import { goTo, openRow } from './editorNav';

const api = vi.hoisted(() => ({
  listCampaignClasses: vi.fn(), listCampaignCharacterOptions: vi.fn(), listFeatureMappings: vi.fn(), getCampaign: vi.fn(),
  listCampaignItems: vi.fn(), getCampaignItem: vi.fn(), listCampaignSpells: vi.fn(), getCampaignSpell: vi.fn(), getFeatureOrigins: vi.fn(), getServerConfig: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

const levels = (over: object = {}) => Array.from({ length: 20 }, () => ({ features: [], ...over }));
const cls = (name: string, hitDie: number, casterKind: string, over: object = {}) => ({
  id: name, name, source: 'srd', gameSystem: null, campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z',
  progression: { hitDie, casterKind, savingThrows: [], subclassLevel: 3, levels: levels(), ...over },
});
const LONGSWORD = {
  id: 'sword', baseItemId: null, name: 'Longsword', kind: 'weapon', subtype: null, rarity: null, source: 'srd', weightLb: 3, costCp: 1500, damage: '1d8 slashing',
  properties: ['Versatile (1d10)'], armorClass: null, strengthReq: null, stealthDisadvantage: false, requiresAttunement: false, attunementNote: null, charges: null, effects: [], updatedAt: '2026-01-01T00:00:00.000Z',
};
const BLESS = { id: 'bless', name: 'Bless', level: 1, ritual: false, concentration: true, school: 'enchantment', classes: ['Cleric'], updatedAt: '2026-01-01T00:00:00.000Z' };
const SYNCED = '2026-06-01T00:00:00.000Z';

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignClasses.mockResolvedValue({ classes: [cls('Fighter', 10, 'none', { savingThrows: ['strength', 'constitution'] }), cls('Wizard', 6, 'full', { spellcastingAbility: 'intelligence' })], subclasses: [] });
  api.listCampaignCharacterOptions.mockResolvedValue({
    species: [{ id: 'dwarf', name: 'Dwarf', source: 'srd', data: { speed: 25, darkvision: 60, abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [], subspecies: [] } }],
    backgrounds: [{ id: 'acolyte', name: 'Acolyte', source: 'srd', data: { skills: ['Insight', 'Religion'] } }], feats: [],
  });
  api.listFeatureMappings.mockResolvedValue([]);
  api.listCampaignItems.mockResolvedValue([LONGSWORD]);
  api.listCampaignSpells.mockResolvedValue([BLESS]);
  api.getFeatureOrigins.mockResolvedValue({});
  api.getServerConfig.mockResolvedValue({});
});

/** The editor on a level 5 dwarf of `over`, without a campaign, the instance's library read. */
async function open(over: Record<string, unknown> = {}, extra: Partial<Character> = {}, library: string | null = null) {
  const onSave = vi.fn<(data: CharacterData, toast?: boolean, picture?: string | null) => Promise<void>>().mockResolvedValue(undefined);
  const onCancel = vi.fn();
  const character = { ...fifthEditionCharacter({
    race: 'Dwarf', level: 5, classes: [{ name: 'Fighter', level: 5 }], proficiencyBonus: 3, hp: { maximum: 34, current: 34, temporary: 0 }, baseSpeed: 25, darkvisionFeet: 60,
    hitDice: [{ class: 'Fighter', die: 'd10', maximum: 5, remaining: 5 }], ...over,
  }), ...extra };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InstanceLibraryContext.Provider value><FifthEditionCharacterEditor character={character} onSave={onSave} onCancel={onCancel} /></InstanceLibraryContext.Provider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(api.listCampaignClasses).toHaveBeenCalledWith(library));
  // The library's answers are in the form before anything is looked for.
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
  const save = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    return { data: onSave.mock.calls[0][0] as unknown as Record<string, never>, picture: onSave.mock.calls[0][2] };
  };
  return Object.assign(save, { onSave, onCancel, character });
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const back = (name: string | RegExp) => screen.getByRole('button', { name });
const noWayBack = () => expect(screen.queryAllByRole('button', { name: /^Back to/ }).map((b) => b.textContent)).toEqual([]);

describe('Stats', () => {
  it('offers nothing while every value is the worked-out one', async () => {
    await open({ acMode: 'computed', speedMode: 'computed', speed: 25, savingThrows: { ...(FIFTH_EDITION_SHEET.savingThrows as object), strength: { proficient: true, bonus: 3 }, constitution: { proficient: true, bonus: 3 } } });
    goTo('Stats');
    await waitFor(noWayBack);
  });

  it('says that a typed Armor Class and Speed no longer follow, and lets them follow again', async () => {
    const save = await open({ acMode: 'computed', speedMode: 'computed', speed: 25 });
    goTo('Stats');
    type(screen.getByLabelText('Armor Class'), '19');
    type(screen.getByLabelText('Speed (ft)'), '40');
    expect(screen.getByText('Armor Class and Speed are typed by hand and no longer follow what you wear.')).toBeInTheDocument();
    fireEvent.click(back('Back to Armor Class 10'));
    expect(screen.getByText('Speed is typed by hand and no longer follows what you wear.')).toBeInTheDocument();
    fireEvent.click(back('Back to Speed 25 ft'));
    expect((await save()).data).toMatchObject({ armorClass: 10, acMode: 'computed', speed: 25, speedMode: 'computed' });
  });

  it('brings back what the species gives and what the classes give', async () => {
    const save = await open({ baseSpeed: 30, darkvisionFeet: 0, hp: { maximum: 50, current: 34, temporary: 0 }, hitDice: [{ class: 'Fighter', die: 'd8', maximum: 3, remaining: 3 }] });
    goTo('Stats');
    fireEvent.click(await screen.findByRole('button', { name: 'Back to 25, Base walking speed' }));
    fireEvent.click(back('Back to 60, Darkvision'));
    // 10, then four times the d10's 6.
    fireEvent.click(back('Back to 34, Hit point maximum'));
    openRow(/^Fighter/);
    fireEvent.click(back('Back to 5d10, Hit Dice of Fighter'));
    expect((await save()).data).toMatchObject({
      baseSpeed: 25, darkvisionFeet: 60, hp: { maximum: 34 }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 5, remaining: 3 }],
    });
  });

  it('goes back to the numbers of the book the character was made with, and to none where that is not known', async () => {
    const row = (source: string, speed: number, darkvision: number, skills: string[]) => ({
      id: source, name: 'Dwarf', source, data: { speed, darkvision, abilityBonuses: [], skills, languages: [], proficiencies: [], traits: ['Stonecraft'], subspecies: [] },
    });
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [row('custom:one', 35, 120, ['Arcana']), { ...row('custom:two', 20, 30, ['Nature']), unlisted: true }], backgrounds: [], feats: [] });
    const made = (source?: string) => ({ featuresAndTraits: [{ name: 'Stonecraft', origin: { kind: 'species', owner: 'Dwarf', ...(source && { source }) } }] });
    await open(made('custom:two'));
    goTo('Stats');
    expect(await screen.findByRole('button', { name: 'Back to 20, Base walking speed' })).toBeInTheDocument();
    expect(back('Back to 30, Darkvision')).toBeInTheDocument();
    expect(api.listCampaignCharacterOptions).toHaveBeenCalledWith(null, 'numbers');
    goTo('Skills');
    expect(back('Back to proficient, Nature')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Back to .*Arcana/ })).toBeNull();
    cleanup();
    await open(made());
    goTo('Stats');
    await screen.findByRole('button', { name: 'Back to proficient, Strength save' });
    expect(screen.queryByRole('button', { name: /^Back to .*(Base walking speed|Darkvision)/ })).toBeNull();
  });

  it('takes every other bonus back to 0', async () => {
    const save = await open({ initiativeBonus: 5, passivePerceptionBonus: 5, savingThrows: { ...(FIFTH_EDITION_SHEET.savingThrows as object), wisdom: { proficient: false, bonus: 2, otherBonus: 2 } } });
    goTo('Stats');
    fireEvent.click(back('Back to 0, Initiative, other bonus'));
    fireEvent.click(back('Back to 0, other bonus to passive Perception'));
    fireEvent.click(back('Back to no other bonus, Wisdom save'));
    expect((await save()).data).toMatchObject({ initiativeBonus: 0, passivePerceptionBonus: 0, savingThrows: { wisdom: { otherBonus: 0, bonus: 0 } } });
  });

  it('knows the saves the class gives, and else the ones there on opening', async () => {
    await open();
    goTo('Stats');
    fireEvent.click(await screen.findByRole('button', { name: 'Back to proficient, Strength save' }));
    expect(back('Strength save proficiency')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(back('Wisdom save proficiency'));
    fireEvent.click(back('Back to not proficient, Wisdom save'));
    expect(back('Wisdom save proficiency')).toHaveAttribute('aria-pressed', 'false');
  });

  it('explains the two speeds and whose Inspiration it is', async () => {
    await open();
    goTo('Stats');
    expect(screen.getByLabelText('Base walking speed (ft)')).toBeInTheDocument();
    expect(screen.getByText('What your race gives. Speed above is this number after armor and whatever else changes it.')).toBeInTheDocument();
    expect(screen.getByText('Your DM gives it. Switch it on when you get it and off when you have used it.')).toBeInTheDocument();
  });
});

it('Skills: back to what was there on opening, and with nothing changed to what the background gives and no other bonus', async () => {
  const save = await open({ skills: { ...(FIFTH_EDITION_SHEET.skills as object), arcana: { proficient: false, expertise: false, bonus: 1, otherBonus: 1 } } });
  goTo('Skills');
  fireEvent.click(await screen.findByRole('button', { name: 'Back to proficient, Religion' }));
  fireEvent.click(back('Stealth: not proficient'));
  fireEvent.click(back('Back to not proficient, Stealth'));
  fireEvent.click(back('Arcana: not proficient'));
  // The bonus stored is not what was changed: it stays.
  fireEvent.click(back('Back to not proficient, Arcana'));
  expect(back('Back to no other bonus, Arcana')).toBeInTheDocument();
  expect((await save()).data.skills).toMatchObject({ religion: { proficient: true }, stealth: { proficient: false, expertise: false }, arcana: { proficient: false, otherBonus: 1 } });
});

it('Skills: the arrow takes back exactly what it says, one part or both', async () => {
  const row = (otherBonus: number) => ({ proficient: false, expertise: false, bonus: otherBonus, otherBonus });
  const save = await open({ skills: { ...(FIFTH_EDITION_SHEET.skills as object), nature: row(2), stealth: row(2), insight: row(2) } });
  goTo('Skills');
  // A stored +2 and a tap by mistake.
  fireEvent.click(back('Nature: not proficient'));
  fireEvent.click(back('Back to not proficient, Nature'));
  // Both parts changed here.
  fireEvent.click(back('Stealth: not proficient'));
  type(screen.getByLabelText('Other bonus to Stealth'), '5');
  fireEvent.click(back('Back to not proficient and other bonus +2, Stealth'));
  // Nothing changed here, both parts other than the book's.
  fireEvent.click(await screen.findByRole('button', { name: 'Back to proficient and no other bonus, Insight' }));
  expect(screen.queryByRole('button', { name: /^Back to .*Insight/ })).toBeNull();
  expect((await save()).data.skills).toMatchObject({ nature: { proficient: false, otherBonus: 2 }, stealth: { proficient: false, otherBonus: 2 }, insight: { proficient: true, otherBonus: 0 } });
});

describe('Spells', () => {
  const casting = (over: object = {}) => ({ class: 'Wizard', ability: 'Intelligence', spellSaveDCOtherBonus: 0, spellAttackOtherBonus: 0, cantrips: [], spells: [], slots: { 1: { total: 4, expended: 1 }, 2: { total: 3, expended: 0 }, 3: { total: 2, expended: 0 } }, ...over });
  const wizard = (over: object = {}, sheet: object = {}) => ({ class: 'Wizard', classes: [{ name: 'Wizard', level: 5 }], spellcasting: casting(over), ...sheet });

  it('brings back the class, its ability and the other bonuses', async () => {
    const save = await open(wizard({ class: 'Wizzard', ability: 'Charisma', spellSaveDCOtherBonus: 2, spellAttackOtherBonus: 1 }));
    goTo('Spells');
    expect(back('Back to Wizard, Intelligence, Spellcasting')).toHaveAttribute('title', 'Back to Wizard, Intelligence.');
    fireEvent.click(back('Back to Wizard, Intelligence, Spellcasting'));
    fireEvent.click(back('Back to 0, Spell save DC other bonus'));
    fireEvent.click(back('Back to 0, Spell attack other bonus'));
    expect((await save()).data.spellcasting).toMatchObject({ class: 'Wizard', ability: 'Intelligence', spellSaveDCOtherBonus: 0, spellAttackOtherBonus: 0 });
  });

  it('sets typed slots to the classes\' at once, what is spent kept', async () => {
    const save = await open(wizard());
    goTo('Spells');
    type(screen.getByLabelText('Level 1 slots total'), '9');
    type(screen.getByLabelText('Level 4 slots total'), '2');
    fireEvent.click(back('Back to the slots of your classes'));
    const { data } = await save();
    expect(data).toMatchObject({ slotsMode: 'computed', spellcasting: { slots: { 1: { total: 4, expended: 1 }, 3: { total: 2 }, 4: { total: 0 } } } });
  });

  it('offers a linked spell the library\'s own facts, without a campaign and without a newer library', async () => {
    const save = await open(wizard({ spells: [{ name: 'Blessing', level: 3, prepared: true, ritual: true, concentration: false, librarySpellId: 'bless', libraryAppliedId: 'bless', librarySyncedAt: SYNCED }] }));
    goTo('Spells');
    openRow(/^Blessing/);
    fireEvent.click(await screen.findByRole('button', { name: "Back to the library's Bless" }));
    expect((await save()).data.spellcasting).toMatchObject({ spells: [{ name: 'Bless', level: 1, ritual: false, concentration: true, prepared: true }] });
  });
});

describe('Inventory', () => {
  const sword = (over: object = {}) => ({ name: 'Longsword', quantity: 2, weight: 3, value: 15, notes: 'from home', kind: 'weapon', equipped: false, requiresAttunement: false, attuned: false, libraryItemId: 'sword', libraryAppliedId: 'sword', librarySyncedAt: SYNCED, ...over });

  it('brings back the library\'s numbers; quantity, notes and the name stay', async () => {
    const save = await open({ inventory: [sword({ name: 'Old blade', weight: 7, value: 1, armor: { kind: 'shield', base: 2 }, requiresAttunement: true, attuned: true })] });
    goTo('Inventory');
    openRow(/^Old blade/);
    fireEvent.click(await screen.findByRole('button', { name: "Back to the library's Longsword" }));
    const [item] = (await save()).data.inventory as unknown as Array<Record<string, unknown>>;
    expect(item).toMatchObject({ name: 'Old blade', quantity: 2, notes: 'from home', weight: 3, value: 15, requiresAttunement: false, attuned: false });
    expect(item.armor).toBeUndefined();
  });

  it('offers nothing for an unchanged row, and the old name after renaming', async () => {
    await open({ inventory: [sword()] });
    goTo('Inventory');
    openRow(/^Longsword/);
    await screen.findByText('From the library');
    noWayBack();
    type(screen.getByLabelText('Name of item 1'), 'Blade');
    fireEvent.click(back('Back to Longsword, Name'));
    expect(screen.getByLabelText('Name of item 1')).toHaveValue('Longsword');
  });

  it('names a shield\'s and a suit\'s numbers as the armor table does', async () => {
    await open({ inventory: [{ name: 'Shield', quantity: 1, armor: { kind: 'shield', base: 2 } }, { name: 'Plate', quantity: 1, armor: { kind: 'heavy', base: 18, strengthReq: 15 } }] });
    goTo('Inventory');
    openRow(/^Shield/);
    expect(screen.getByLabelText('Armor Class')).toHaveValue('+2');
    openRow(/^Plate/);
    expect(screen.getByLabelText('Strength')).toHaveValue(15);
  });

  it('keeps each row\'s own old name after one before it is removed', async () => {
    await open({ inventory: [{ name: 'Rope', quantity: 1 }, { name: 'Torch', quantity: 1 }] });
    goTo('Inventory');
    openRow(/^Rope/);
    fireEvent.click(back('Remove Rope'));
    openRow(/^Torch/);
    noWayBack();
  });
});

describe('Features', () => {
  const secondWind = { name: 'Second Wind', description: 'Heal.', origin: { kind: 'class', owner: 'Fighter', level: 1 }, uses: { max: 1, used: 1, recharge: 'short' }, blocksMode: { uses: 'computed' } };

  it('lets the library count typed uses again', async () => {
    const save = await open({ featuresAndTraits: [secondWind] });
    goTo('Features');
    openRow(/^Second Wind/);
    type(screen.getByLabelText('Feature 1 uses'), '4');
    chooseOption(screen.getByRole('combobox', { name: 'Feature 1 recharge' }), 'At dawn');
    fireEvent.click(back('Back to 1, short rest, Uses'));
    const [feature] = (await save()).data.featuresAndTraits as unknown as Array<Record<string, unknown>>;
    expect(feature).toMatchObject({ uses: { max: 1, used: 1, recharge: 'short' }, blocksMode: { uses: 'computed' } });
  });

  it('brings back the name, the text and the uses of a feature the library does not know', async () => {
    const save = await open({ featuresAndTraits: [{ name: 'Lucky coin', description: 'Flip it.', uses: { max: 2, used: 0, recharge: 'long' } }] });
    goTo('Features');
    openRow(/^Lucky coin/);
    type(screen.getByLabelText('Feature 1 name'), 'Coin');
    type(screen.getByLabelText('Feature 1 description'), '');
    type(screen.getByLabelText('Feature 1 uses'), '0');
    type(screen.getByLabelText('Feature 1 foretold rolls'), '2');
    fireEvent.click(back('Back to Lucky coin, Name'));
    fireEvent.click(back('Back to the text from before, Description'));
    fireEvent.click(back('Back to 2, long rest, Uses'));
    fireEvent.click(back('Back to 0, Foretold rolls'));
    noWayBack();
    const [feature] = (await save()).data.featuresAndTraits as unknown as Array<Record<string, unknown>>;
    expect(feature).toMatchObject({ name: 'Lucky coin', description: 'Flip it.', uses: { max: 2, used: 0, recharge: 'long' } });
    expect(feature.foretold).toBeUndefined();
  });
});

describe('Attacks', () => {
  const longsword = { name: 'Longsword', quantity: 1, equipped: true, equippable: true };
  const own = (over: object = {}) => ({ name: 'Grandfather\'s blade', attackBonus: 9, damageRoll: '3d8', damageType: 'fire', range: 30, properties: ['heavy', 'Singing'], notes: 'silvered', additionalDamage: [{ label: 'Against giants', damageRoll: '1d6', damageType: 'slashing' }], derivedFrom: { inventoryIndex: 0 }, mode: 'manual', ...over });

  it('puts the worked-out numbers back into the own row, which keeps its name, notes and what the player added', async () => {
    const save = await open({ inventory: [longsword], attacks: [own()] });
    goTo('Attacks');
    fireEvent.click(back(/^Back to \+\d+ to hit, 1d8.*, Grandfather's blade$/));
    noWayBack();
    const [attack] = (await save()).data.attacks as unknown as Array<Record<string, unknown>>;
    expect(attack).toMatchObject({ name: 'Grandfather\'s blade', notes: 'silvered', damageType: 'slashing', range: 5, derivedFrom: { inventoryIndex: 0 } });
    expect(attack.attackBonus).not.toBe(9);
    expect(attack.damageRoll).toMatch(/^1d8/);
    expect(attack.properties).toContain('Singing');
    expect(attack.properties).not.toContain('heavy');
    expect(attack.additionalDamage).toContainEqual({ label: 'Against giants', damageRoll: '1d6', damageType: 'slashing' });
  });

  it('offers nothing for a homemade attack of the same name, nor for one whose item is gone', async () => {
    await open({ inventory: [longsword], attacks: [own({ name: 'Longsword', derivedFrom: undefined }), own({ derivedFrom: { inventoryIndex: 4 } })] });
    goTo('Attacks');
    noWayBack();
  });

  it('is undone by Cancel, which saves nothing', async () => {
    const save = await open({ inventory: [longsword], attacks: [own()] });
    goTo('Attacks');
    fireEvent.click(back(/^Back to \+\d+ to hit/));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(save.onSave).not.toHaveBeenCalled();
    expect(save.onCancel).toHaveBeenCalledOnce();
    // The sheet the editor was opened on is as it was.
    expect((save.character.data as unknown as { attacks: unknown[] }).attacks).toEqual([own()]);
  });
});

it('takes what a save stored as what there was, for the values nothing works out', async () => {
  const save = await open({ experiencePoints: 100 });
  const xp = screen.getByLabelText('Experience Points');
  type(xp, '300');
  await save();
  await waitFor(() => expect(screen.queryByRole('button', { name: /Experience Points$/ })).toBeNull());
  type(xp, '900');
  fireEvent.click(back('Back to 300, Experience Points'));
  expect(xp).toHaveValue(300);
});

describe('Character', () => {
  it('brings back what was there on opening', async () => {
    const save = await open({ experiencePoints: 6500, themeColor: undefined });
    noWayBack();
    type(screen.getByLabelText('Level'), '9');
    type(screen.getByLabelText('Race'), 'Elf');
    type(screen.getByLabelText('Background'), '');
    type(screen.getByLabelText('Experience Points'), '1');
    fireEvent.click(back('Back to 5, Level'));
    fireEvent.click(back('Back to Dwarf, Race'));
    fireEvent.click(back('Back to Acolyte, Background'));
    fireEvent.click(back('Back to 6500, Experience Points'));
    expect((await save()).data).toMatchObject({ level: 5, proficiencyBonus: 3, race: 'Dwarf', background: 'Acolyte', experiencePoints: 6500 });
  });

  it('says Species under the 2024 rules of its campaign', async () => {
    api.getCampaign.mockResolvedValue({ campaign: { id: 'c1', edition: '2024' } });
    await open({ race: '' }, { campaignId: 'c1' }, 'c1');
    expect(await screen.findByLabelText('Species')).toBeInTheDocument();
    expect(screen.queryByLabelText('Race')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getAllByText('Species is required.')).not.toHaveLength(0);
  });

  it('takes the theme color back to the default and the token picture off', async () => {
    const save = await open({}, { tokenImageUrl: '/uploads/tokens/a.png' });
    fireEvent.click(back('Back to Default, Theme color'));
    expect(back('Theme color: Default')).toBeInTheDocument();
    fireEvent.click(back('Remove picture'));
    expect(screen.queryByRole('button', { name: 'Remove picture' })).toBeNull();
    const { data, picture } = await save();
    expect(data.themeColor).toBeUndefined();
    expect(picture).toBeNull();
  });

  it('sends no picture where none was touched', async () => {
    const save = await open({}, { tokenImageUrl: '/uploads/tokens/a.png' });
    expect((await save()).picture).toBeUndefined();
  });
});

