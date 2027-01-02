// Added for Mistwarden on 2026-12-26.
/**
 * The builder's class step and the level-up's features step list the subclass's features, and a library's Markdown is
 * shown as formatted text. Every name beyond the SRD's is invented.
 */
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { chooseOption, optionLabels } from '@/test/select';
import { emptyBuilderState, previewBuild } from '@/utils/characterBuilder';
import { levelUp, subclassFeaturesGained } from '@/utils/levelUp';
import { classPickerIds } from '@/utils/spells';
import LevelUpWizard from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import blank from '@/utils/__tests__/fixtures/blankSheet.json';
import type { Character } from '@/types';
import type { ClassDetail, ClassListRow } from '@/types/classes';
import { ClassDetails, ClassStep } from '../originSteps';

const api = vi.hoisted(() => ({
  listCampaignClasses: vi.fn(), getCampaignClass: vi.fn(), listFeatureMappings: vi.fn(), listCampaignSpells: vi.fn(), listCampaignCharacterOptions: vi.fn(),
}));
vi.mock('@/services/api', () => ({ default: api, api }));

const levels = (features: Record<number, string[]>) => Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] }));
const CLERIC: ClassListRow = {
  id: 'c', name: 'Cleric', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1',
  progression: { hitDie: 8, savingThrows: ['wisdom'], casterKind: 'full', subclassLevel: 1, levels: levels({ 1: ['Spellcasting'] }) },
};
const LIFE = {
  id: 'l', className: 'Cleric', name: 'Life Domain', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1',
  progression: { features: [{ level: 1, name: 'Disciple of Life' }, { level: 2, name: 'Channel Divinity: Preserve Life' }] },
};
const DETAIL = {
  ...CLERIC, description: 'A **warden** of light.\n\n| Level | Spells |\n|---|---|\n| 1st | bless |', featureTexts: {},
  subclasses: [{ ...LIFE, description: null, featureTexts: { 'Disciple of Life': 'Your healing is stronger.', 'Channel Divinity: Preserve Life': 'You heal many.' } }],
} as unknown as ClassDetail;

describe("the builder's class step", () => {
  const show = () => render(<ClassStep state={{ ...emptyBuilderState(), cls: { name: 'Cleric', id: 'c', level: 1, hitDie: 8, subclass: 'Life Domain' } }} set={() => {}} classes={[CLERIC]} subclasses={[LIFE as never]} detail={DETAIL} />);

  it("lists the chosen subclass's features up to the level", () => {
    show();
    expect(screen.getByText('Disciple of Life')).toBeInTheDocument();
    expect(screen.queryByText('Channel Divinity: Preserve Life')).toBeNull();
  });

  it('tells two editions of a subclass apart, which both stand in the list without a campaign', () => {
    const late = { ...LIFE, id: 'l24', source: 'custom:late', edition: '2024' };
    const set = vi.fn();
    const cls = { name: 'Cleric', id: 'c', level: 1, hitDie: 8, subclass: 'Life Domain', subclassSource: 'custom:late' };
    render(<ClassStep state={{ ...emptyBuilderState(), cls }} set={set} classes={[CLERIC]} subclasses={[LIFE, late] as never} detail={DETAIL} />);
    const select = screen.getByLabelText('Subclass');
    expect(select).toHaveValue('l24');
    expect(optionLabels(select)).toEqual(['Choose later', 'Life Domain (SRD 5.1)', 'Life Domain (LATE)']);
    chooseOption(select, 'l');
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ cls: expect.objectContaining({ subclass: 'Life Domain', subclassSource: 'srd' }) }));
  });

  it("holds the version of a subclass the player chose, and lists that book's features", () => {
    const other = { ...LIFE, id: 'l-other', source: 'custom:other', progression: { features: [{ level: 1, name: 'Lantern Oath' }] }, description: null, featureTexts: {} };
    const shown = { ...LIFE, playersChoose: true, versions: [{ ...other, playersChoose: true }] };
    const detail = { ...DETAIL, subclasses: [{ ...DETAIL.subclasses[0], versions: [other] }] } as unknown as ClassDetail;
    function Step() {
      const [state, setState] = useState({ ...emptyBuilderState(), cls: { name: 'Cleric', id: 'c', level: 1, hitDie: 8, subclass: 'Life Domain' } });
      return <ClassStep state={state} set={(patch) => setState((s) => ({ ...s, ...patch }) as typeof s)} classes={[CLERIC]} subclasses={[shown] as never} detail={detail} />;
    }
    render(<Step />);
    expect(screen.getByText('Disciple of Life')).toBeInTheDocument();
    chooseOption(screen.getByLabelText('Version'), 'l-other');
    expect(screen.getByLabelText('Version')).toHaveValue('l-other');
    expect(screen.getByLabelText('Subclass')).toHaveValue('l');
    expect(screen.getByText('Lantern Oath')).toBeInTheDocument();
    expect(screen.queryByText('Disciple of Life')).toBeNull();
    expect(screen.getByText('Source:').parentElement).toHaveTextContent('Source: SRD 5.1, OTHER');
  });

  it("shows the class's description formatted, its table too", () => {
    const { container } = show();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\*\*|\|---/);
  });
});

describe("a class's details", () => {
  const ROGUE = {
    ...CLERIC, id: 'r', name: 'Rogue', featureTexts: { 'Sneak Attack': 'You know how to strike subtly. Once per turn, you deal 1d6 more.' }, subclasses: [],
    progression: { hitDie: 8, savingThrows: ['dexterity', 'intelligence'], casterKind: 'none', subclassLevel: 3, levels: levels({ 1: ['Sneak Attack'] }),
      proficiencies: { armor: 'Light armor', weapons: 'simple weapons' }, skillChoices: { count: 2, from: ['stealth', 'acrobatics', 'perception'] } },
  } as unknown as ClassDetail;
  const show = (second?: [], skills?: string[]) => render(<ClassDetails name="Rogue" hitDie={8} row={ROGUE} detail={ROGUE} level={1} picks={null} second={second} skills={skills} />);
  const plain = () => document.body.textContent!.replace(/\u00a0/g, ' ');

  it('a first class gives its starting list and its saving throws', () => {
    show();
    expect(plain()).toContain('Light armor, simple weapons. Choose 2 of 3 skills.');
    expect(screen.getByText('Saving Throws').closest('div')).toHaveTextContent(/DEX.*INT/);
  });

  it('a later class gives what multiclassing gives, and no saving throws', () => {
    show([]);
    expect(plain()).toContain("Light armor, thieves' tools. Choose 1 of 3 skills.");
    expect(plain()).not.toContain('simple weapons');
    expect(screen.getByText('Saving Throws').closest('div')).toHaveTextContent('None');
  });

  it('skills chosen already stand by name in place of the choice', () => {
    show([], ['Stealth']);
    expect(plain()).toContain("Light armor, thieves' tools, Stealth.");
    expect(plain()).not.toContain('Choose');
  });

  it("a feature's closed row says what it does and opens to its whole text", () => {
    show();
    expect(plain()).toContain('Once a turn, +1d6 on a finesse or ranged hit');
    expect(plain()).not.toContain('strike subtly');
    expect(plain()).not.toContain('Once per turn');
    fireEvent.click(screen.getByRole('button', { name: /Sneak Attack/ }));
    expect(plain()).toContain('You know how to strike subtly. Once per turn, you deal 1d6 more.');
  });
});

describe("the level-up's features step", () => {
  beforeEach(() => {
    api.listFeatureMappings.mockResolvedValue([]);
    api.listCampaignSpells.mockResolvedValue([]);
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [CLERIC], subclasses: [LIFE] });
    api.getCampaignClass.mockResolvedValue(DETAIL);
  });

  it('lists what a subclass the sheet has already brings at this level', async () => {
    const data = { ...blank, class: 'Cleric', level: 1, classes: [{ name: 'Cleric', level: 1, subclass: 'Life Domain' }], featuresAndTraits: [] };
    const character = { id: 'x', name: 'Tess', gameSystem: 'FIFTH_EDITION', campaignId: 'k', data } as unknown as Character;
    render(<QueryClientProvider client={new QueryClient()}><LevelUpWizard character={character} onClose={() => {}} onApplied={() => {}} /></QueryClientProvider>);
    const title = () => screen.queryByRole('heading', { level: 2 })?.textContent;
    await screen.findByRole('heading', { name: 'Class' });
    for (let i = 0; i < 4 && title() !== 'New features'; i++) {
      const next = screen.getByRole('button', { name: /^Next/ });
      await waitFor(() => expect(next).toBeEnabled());
      fireEvent.click(next);
    }
    expect(await screen.findByText('Channel Divinity: Preserve Life')).toBeInTheDocument();
  });
});

describe('a subclass feature offered late', () => {
  const HELD = { ...LIFE, progression: { features: [{ level: 1, name: 'Domain Spells' }] } };
  const data = (features: unknown[]) => ({ ...blank, class: 'Cleric', level: 1, classes: [{ name: 'Cleric', level: 1, subclass: 'Life Domain' }], featuresAndTraits: features }) as never;
  const cls = { ...CLERIC, source: 'srd' };
  const choices = { cls, hp: 'average' as const, subclasses: [HELD], mappings: [] };
  const names = (sheet: { featuresAndTraits?: unknown[] }) => (sheet.featuresAndTraits ?? []).map((f) => (typeof f === 'string' ? f : (f as { name: string }).name));

  it('comes unless the player leaves it out, and a line that begins with its name counts as there', () => {
    expect(names(levelUp(data([]), choices).sheet)).toContain('Domain Spells');
    expect(names(levelUp(data([]), { ...choices, declined: ['Domain Spells'] }).sheet)).not.toContain('Domain Spells');
    expect(names(levelUp(data(['Domain Spells: bless and cure wounds']), choices).sheet)).not.toContain('Domain Spells');
  });

  it('has a tick in the features step, on by default', async () => {
    api.listFeatureMappings.mockResolvedValue([]);
    api.listCampaignSpells.mockResolvedValue([]);
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [CLERIC], subclasses: [HELD] });
    api.getCampaignClass.mockResolvedValue({ ...DETAIL, subclasses: [{ ...HELD, description: null, featureTexts: {} }] });
    const character = { id: 'x', name: 'Tess', gameSystem: 'FIFTH_EDITION', campaignId: 'k', data: data([]) } as unknown as Character;
    render(<QueryClientProvider client={new QueryClient()}><LevelUpWizard character={character} onClose={() => {}} onApplied={() => {}} /></QueryClientProvider>);
    const title = () => screen.queryByRole('heading', { level: 2 })?.textContent;
    await screen.findByRole('heading', { name: 'Class' });
    for (let i = 0; i < 4 && title() !== 'New features'; i++) {
      const next = screen.getByRole('button', { name: /^Next/ });
      await waitFor(() => expect(next).toBeEnabled());
      fireEvent.click(next);
    }
    const tick = await screen.findByRole('checkbox', { name: 'Add Domain Spells to the sheet' });
    expect(tick).toBeChecked();
    fireEvent.click(tick);
    expect(tick).not.toBeChecked();
  });
});

describe("a level-up's spell picker", () => {
  it("lists the class's spells, not another class's, and reaches those on no list through the library", async () => {
    api.listFeatureMappings.mockResolvedValue([]);
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [CLERIC], subclasses: [] });
    api.getCampaignClass.mockResolvedValue({ ...DETAIL, subclasses: [] });
    api.listCampaignSpells.mockResolvedValue([['Hush Bell', ['cleric']], ['Sleet Lance', ['wizard']], ['Moth Choir', []]].map(([name, classes]) => ({ id: name, name, source: 'custom', level: 1, school: 'Evocation', castingTime: '1 action', range: '60 feet', classes, updatedAt: '1' })));
    const data = { ...blank, class: 'Cleric', level: 1, classes: [{ name: 'Cleric', level: 1 }], featuresAndTraits: [] };
    const character = { id: 'x', name: 'Tess', gameSystem: 'FIFTH_EDITION', campaignId: 'k', data } as unknown as Character;
    render(<QueryClientProvider client={new QueryClient()}><LevelUpWizard character={character} onClose={() => {}} onApplied={() => {}} /></QueryClientProvider>);
    const title = () => screen.queryByRole('heading', { level: 2 })?.textContent;
    await screen.findByRole('heading', { name: 'Class' });
    for (let i = 0; i < 8 && title() !== 'Spells'; i++) {
      const next = screen.queryByRole('button', { name: /^Next/ }) as HTMLButtonElement;
      if (next.disabled) fireEvent.click(screen.getByRole('button', { name: /^Skip/ }));
      else fireEvent.click(next);
    }
    expect(await screen.findByRole('checkbox', { name: 'Prepare Hush Bell' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Prepare Sleet Lance' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'From the Spell Library' }));
    expect(await screen.findByRole('button', { name: 'Add Moth Choir' })).toBeInTheDocument();
  });
});

describe("a class's tool choice in the builder", () => {
  it.each([
    ['Bard', 'Three musical instruments of your choice', ['Lute', 'Flute', 'Drum'], 3],
    ['Monk', "Choose one type of artisan's tools or one musical instrument", ["Smith's tools"], 1],
  ])('%s: is offered, and the sentence goes once chosen', (name, sentence, picks, count) => {
    const cls = { name, source: 'srd', progression: { hitDie: 8, savingThrows: [], casterKind: 'none' as const, subclassLevel: 3, levels: levels({}), proficiencies: { tools: sentence } } };
    const state = { ...emptyBuilderState(), cls: { name, level: 1, hitDie: 8 } };
    const open = previewBuild(state, { cls, mappings: [] });
    expect(open.offers).toEqual([expect.objectContaining({ what: 'tool', count })]);
    expect(JSON.stringify(open.sheet!.proficienciesAndLanguages)).toContain(sentence);
    const made = previewBuild({ ...state, grantPicks: { [open.offers[0].id]: picks } }, { cls, mappings: [] }).sheet!;
    const boxes = JSON.stringify([made.proficiencies, made.proficienciesAndLanguages]);
    expect(boxes).not.toContain(sentence);
    for (const pick of picks) expect(boxes).toContain(pick);
  });

  it("a class of the player's own that no spell names is offered everything, whatever a feature adds", () => {
    const spells = [{ id: 'a', name: 'Hush Bell', level: 1, classes: ['wizard'] }];
    expect(classPickerIds(spells, 'Lamplighter', { featuresAndTraits: [{ name: 'Extra', description: '', listSpells: ['Hush Bell'] }], classes: [{ name: 'Lamplighter', level: 1 }] })).toBeUndefined();
  });
});

describe('the follow-ups of the review', () => {
  it('a line counts as a feature only where its name ends at a word', () => {
    const sub = { name: 'Life Domain', progression: { features: [{ level: 1, name: 'Domain Spells' }] } };
    const gained = (line: string) => subclassFeaturesGained({ ...blank, featuresAndTraits: [line] } as never, sub, 2, true).length;
    expect(gained('Domain Spellsword training')).toBe(1);
    expect(gained('Domain Spells: bless')).toBe(0);
  });

  it("a class's tool sentence leaves whatever its capitals, and a class pick leaves a species' open sentence", () => {
    const dwarf = "Artisan's tools of your choice: smith's tools, brewer's supplies, or mason's tools";
    const sentence = "choose one type of artisan's tools or one musical instrument";
    const cls = { name: 'Monk', source: 'srd', progression: { hitDie: 8, savingThrows: [], casterKind: 'none' as const, subclassLevel: 3, levels: levels({}), proficiencies: { tools: sentence } } };
    const species = { id: 'd', name: 'Dwarf', source: 'srd', featureTexts: {}, data: { abilityBonuses: [], skills: [], languages: [], proficiencies: [dwarf], traits: ['Tool Proficiency'], subspecies: [] } } as never;
    const state = { ...emptyBuilderState(), species: { name: 'Dwarf', id: 'd' }, cls: { name: 'Monk', level: 1, hitDie: 8 } };
    const ctx = { cls, species, mappings: [] };
    const classOffer = previewBuild(state, ctx).offers.find((o) => o.id.startsWith('class:'))!;
    const made = previewBuild({ ...state, grantPicks: { [classOffer.id]: ["Smith's tools"] } }, ctx).sheet!;
    const boxes = JSON.stringify([made.proficiencies, made.proficienciesAndLanguages]).toLowerCase();
    expect(boxes).not.toContain(sentence);
    expect(boxes).toContain(dwarf.toLowerCase());
  });

  // No spell of this library names the Bard: the add picker offers everything, and so does the swap picker.
  it('the swap picker offers the same list as the add picker', async () => {
    const BARD = { ...CLERIC, id: 'b', name: 'Bard', progression: { hitDie: 8, savingThrows: ['charisma'], casterKind: 'full', spellcastingAbility: 'charisma', subclassLevel: 3, levels: levels({}) } } as unknown as ClassListRow;
    api.listFeatureMappings.mockResolvedValue([]);
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [BARD], subclasses: [] });
    api.getCampaignClass.mockResolvedValue({ ...BARD, description: null, featureTexts: {}, subclasses: [] });
    api.listCampaignSpells.mockResolvedValue([['Sleet Lance', ['wizard']], ['Moth Choir', []]].map(([name, classes]) => ({ id: name, name, source: 'custom', level: 1, school: 'Evocation', castingTime: '1 action', range: '60 feet', classes, updatedAt: '1' })));
    const data = { ...blank, class: 'Bard', level: 1, classes: [{ name: 'Bard', level: 1 }], featuresAndTraits: [], spellcasting: { class: 'Bard', ability: 'Charisma', cantrips: [], slots: {}, spells: [{ name: 'Old Song', level: 1, class: 'Bard', prepared: false }] } };
    const character = { id: 'x', name: 'Tess', gameSystem: 'FIFTH_EDITION', campaignId: 'k', data } as unknown as Character;
    render(<QueryClientProvider client={new QueryClient()}><LevelUpWizard character={character} onClose={() => {}} onApplied={() => {}} /></QueryClientProvider>);
    const title = () => screen.queryByRole('heading', { level: 2 })?.textContent;
    await screen.findByRole('heading', { name: 'Class' });
    for (let i = 0; i < 8 && title() !== 'Spells'; i++) {
      const next = screen.getByRole('button', { name: /^Next/ }) as HTMLButtonElement;
      fireEvent.click(next.disabled ? screen.getByRole('button', { name: /^Skip/ }) : next);
    }
    fireEvent.click(await screen.findByRole('button', { name: 'Choose the spell to give up' }));
    fireEvent.click(await screen.findByRole('button', { name: /Old Song/ }));
    expect(await screen.findByRole('button', { name: 'Add Sleet Lance' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Moth Choir' })).toBeInTheDocument();
  });
});
