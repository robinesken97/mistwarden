// Added for Mistwarden on 2026-12-20.
/** The creator's two library pickers: Done keeps what was added, Cancel takes back what was added since the dialog opened. Every name is invented. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { emptyBuilderState, startingItems, type BuilderState } from '@/utils/characterBuilder';
import type { LibraryClass } from '@/utils/levelUp';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { EquipmentStep, SpellsStep } from '../gearSteps';

const api = vi.hoisted(() => ({ listCampaignItems: vi.fn(), listCampaignSpells: vi.fn(), getCampaignItem: vi.fn(), getCampaignSpell: vi.fn(), getServerConfig: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));
beforeEach(() => {
  api.listCampaignItems.mockResolvedValue(['Moth Lamp', 'Ironwood Staff'].map((name) => ({ ...EMPTY_STRUCTURE, id: name, name, source: 'custom', kind: 'gear', rarity: null, costCp: 1, weightLb: 1, damage: null, properties: [], armorClass: null, updatedAt: '1' })));
  api.listCampaignSpells.mockResolvedValue(['Hush Bell', 'Sleet Lance'].map((name) => ({ id: name, name, source: 'custom', level: 0, school: 'Evocation', castingTime: '1 action', range: '60 feet', classes: [], updatedAt: '1' })));
  api.getServerConfig.mockResolvedValue({});
});

let now: BuilderState;
function Step({ what }: { what: 'items' | 'spells' }) {
  const [state, setState] = useState(emptyBuilderState);
  now = state;
  const props = { state, set: (patch: Partial<BuilderState>) => setState((s) => ({ ...s, ...patch })), campaignId: null, prog: undefined, className: '' };
  return <QueryClientProvider client={new QueryClient()}>{what === 'items' ? <EquipmentStep {...props} background={undefined} /> : <SpellsStep {...props} />}</QueryClientProvider>;
}

describe.each([['items', 'Add from the Item Library', 'Moth Lamp', 'Ironwood Staff'], ['spells', 'From the Spell Library', 'Hush Bell', 'Sleet Lance']] as const)('the %s picker', (what, opener, first, second) => {
  it('Done keeps, Cancel takes back', async () => {
    const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
    render(<Step what={what} />);
    await press(opener);
    await press(`Add ${first}`);
    await press('Done');
    expect(now[what].map((x) => x.name)).toEqual([first]);
    await press(opener);
    await press(`Add ${second}`);
    expect(now[what]).toHaveLength(2);
    await press('Cancel');
    expect(now[what].map((x) => x.name)).toEqual([first]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// Mistwarden (2026-12-26): the spell step offers the class's list, as the level-up's lessons do.
describe("a caster's spell picker", () => {
  it("offers the class's spells and those on no list, not another class's", async () => {
    api.listCampaignSpells.mockResolvedValue([['Hush Bell', ['wizard']], ['Sleet Lance', ['cleric']], ['Moth Choir', []]].map(([name, classes]) => ({ id: name, name, source: 'custom', level: 0, school: 'Evocation', castingTime: '1 action', range: '60 feet', classes, updatedAt: '1' })));
    const prog = { hitDie: 6, savingThrows: [], casterKind: 'full' as const, subclassLevel: 2, levels: [{ features: [], cantripsKnown: 3 }] };
    const state = { ...emptyBuilderState(), cls: { name: 'Wizard', level: 1, hitDie: 6 } };
    render(<QueryClientProvider client={new QueryClient()}><SpellsStep state={state} set={() => {}} campaignId={null} prog={prog} className="Wizard" /></QueryClientProvider>);
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(await screen.findByRole('button', { name: 'From the Spell Library' }));
    expect(await screen.findByRole('button', { name: 'Add Hush Bell' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add Moth Choir' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Sleet Lance' })).toBeNull();
  });
});

// Mistwarden (2027-01-01): a spell the character has says so in place of "Add".
describe('a spell the character has already', () => {
  it('is taken back by a second press where it was picked and reads Given where the subclass gives it', async () => {
    api.listCampaignSpells.mockResolvedValue(['Hush Bell', 'Sleet Lance', 'Moth Choir'].map((name) => ({ id: name, name, source: 'custom', level: 1, school: 'Evocation', castingTime: '1 action', range: '60 feet', classes: ['Cleric'], updatedAt: '1' })));
    const prog = { hitDie: 8, savingThrows: [], casterKind: 'full' as const, subclassLevel: 1, levels: [{ features: [], cantripsKnown: 3 }] };
    const sheet = {
      classes: [{ name: 'Cleric', level: 1, subclass: 'Life Domain' }], level: 1, stats: { wisdom: { score: 16, modifier: 3 } },
      spellcasting: { class: 'Cleric', ability: 'wisdom', cantrips: [], slots: {}, spells: [{ name: 'Sleet Lance', level: 1, prepared: true, alwaysPrepared: true }] },
    } as unknown as React.ComponentProps<typeof SpellsStep>['sheet'];
    const set = vi.fn();
    const state = { ...emptyBuilderState(), cls: { name: 'Cleric', level: 1, hitDie: 8, subclass: 'Life Domain' }, spells: [{ name: 'Hush Bell', level: 1, ritual: false, concentration: false }] };
    render(<QueryClientProvider client={new QueryClient()}><SpellsStep state={state} set={set} campaignId={null} prog={prog} className="Cleric" sheet={sheet} /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'From the Spell Library' }));
    expect(await screen.findByRole('button', { name: 'Add Moth Choir' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Take back Hush Bell' }));
    expect(set).toHaveBeenLastCalledWith({ spells: [] });
    expect(screen.getByRole('button', { name: 'Given Sleet Lance' })).toBeDisabled();
  });
});

describe("a caster's spells in two columns", () => {
  it('keeps the room of the first column\'s note under the second column\'s head', () => {
    const prog = { hitDie: 6, savingThrows: [], casterKind: 'full' as const, subclassLevel: 2, levels: [{ features: [], cantripsKnown: 3 }] };
    const spell = (name: string, level: number) => ({ name, level, ritual: false, concentration: false });
    const state = { ...emptyBuilderState(), cls: { name: 'Wizard', level: 1, hitDie: 6 }, spells: [spell('Hush Bell', 0), spell('Sleet Lance', 1)] };
    render(<QueryClientProvider client={new QueryClient()}><SpellsStep state={state} set={() => {}} campaignId={null} prog={prog} className="Wizard" /></QueryClientProvider>);
    const notes = [...document.querySelectorAll('.group-note')];
    expect(notes).toHaveLength(3);
    // The sentences stand under "Add spells", not over the picks.
    expect(notes[2].textContent).toMatch(/^Your spellbook holds 6 spells/);
    expect(notes[0].textContent).not.toMatch(/spellbook/);
    expect(notes[1].textContent).toBe(notes[0].textContent);
    expect(notes[1].querySelector('.invisible')).toHaveAttribute('aria-hidden', 'true');
  });
});

// Mistwarden (2026-12-26, smoke test 5, N2): a line that names a kind of weapon takes a pick out of the library.
describe('a line that names a kind of weapon', () => {
  it('offers the weapons of the kind and keeps the pick', async () => {
    api.listCampaignItems.mockResolvedValue([['Moth Blade', 'martial melee'], ['Sleet Bow', 'martial ranged'], ['Hush Club', 'simple melee']].map(([name, subtype]) => (
      { ...EMPTY_STRUCTURE, id: name, name, source: 'custom', kind: 'weapon', subtype, rarity: null, requiresAttunement: false, costCp: 1, weightLb: 1, damage: '1d6 slashing', properties: [], armorClass: null, updatedAt: '1' })));
    let state = emptyBuilderState();
    function Lines() {
      const [s, setS] = useState(state);
      state = s;
      const prog = { hitDie: 10, savingThrows: [], casterKind: 'none' as const, subclassLevel: 3, levels: [], startingEquipment: [['Any martial melee weapon', 'Mace']] };
      return <EquipmentStep state={s} set={(patch) => setS((x) => ({ ...x, ...patch }))} campaignId={null} prog={prog} className="Fighter" background={undefined} />;
    }
    render(<QueryClientProvider client={new QueryClient()}><Lines /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('combobox', { name: 'Martial melee weapon' }));
    expect(screen.queryByRole('option', { name: 'Sleet Bow' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Hush Club' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Moth Blade' }));
    expect(state.weaponPicks).toEqual({ '0:Any martial melee weapon': [expect.objectContaining({ name: 'Moth Blade', libraryItemId: 'Moth Blade', damage: '1d6 slashing' })] });
  });

  it('names two picks of one line short, so their labels stand on one line each', async () => {
    api.listCampaignItems.mockResolvedValue([{ ...EMPTY_STRUCTURE, id: 'Moth Blade', name: 'Moth Blade', source: 'custom', kind: 'weapon', subtype: 'martial melee', rarity: null, requiresAttunement: false, costCp: 1, weightLb: 1, damage: '1d6 slashing', properties: [], armorClass: null, updatedAt: '1' }]);
    const prog = { hitDie: 10, savingThrows: [], casterKind: 'none' as const, subclassLevel: 3, levels: [], startingEquipment: [['Two martial weapons', 'Mace']] };
    render(<QueryClientProvider client={new QueryClient()}><EquipmentStep state={emptyBuilderState()} set={() => {}} campaignId={null} prog={prog} className="Fighter" background={undefined} /></QueryClientProvider>);
    expect(await screen.findByRole('combobox', { name: 'First weapon' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Second weapon' })).toBeInTheDocument();
  });
});

describe('a line with "Any other musical instrument"', () => {
  it("offers the SRD's instruments and writes the picked one, with the library's item where it has it", async () => {
    api.listCampaignItems.mockResolvedValue([{ ...EMPTY_STRUCTURE, id: 'lib-flute', name: 'Flute', source: 'custom', kind: 'gear', rarity: null, requiresAttunement: false, costCp: 200, weightLb: 1, damage: null, properties: [], armorClass: null, updatedAt: '1' }]);
    const cls = { name: 'Bard', progression: { hitDie: 8, savingThrows: [], casterKind: 'full', subclassLevel: 3, levels: [], startingEquipment: [['Lute', 'Any other musical instrument']] } } as unknown as LibraryClass;
    let state = { ...emptyBuilderState(), equipmentChoices: [1] };
    function Lines() {
      const [s, setS] = useState(state);
      state = s;
      return <QueryClientProvider client={new QueryClient()}><EquipmentStep state={s} set={(patch) => setS((x) => ({ ...x, ...patch }))} campaignId={null} prog={cls.progression} className="Bard" background={undefined} /></QueryClientProvider>;
    }
    render(<Lines />);
    const choose = async (name: string) => {
      fireEvent.click(await screen.findByRole('combobox', { name: 'Musical instrument' }));
      fireEvent.click(await screen.findByRole('option', { name }));
    };
    await choose('Drum');
    expect(startingItems(state, cls, undefined)).toEqual([{ name: 'Drum', quantity: 1 }]);
    await choose('Flute');
    expect(startingItems(state, cls, undefined)).toEqual([expect.objectContaining({ name: 'Flute', quantity: 1, libraryItemId: 'lib-flute' })]);
  });
});

// Mistwarden (2027-01-01): what a newcomer asks on this step.
describe("a caster's note", () => {
  it('says how many are prepared and what comes without a pick', () => {
    const prog = { hitDie: 8, savingThrows: [], casterKind: 'full' as const, subclassLevel: 1, levels: [{ features: [], cantripsKnown: 3 }] };
    const sheet = {
      classes: [{ name: 'Cleric', level: 1, subclass: 'Life Domain' }], level: 1, stats: { wisdom: { score: 16, modifier: 3 } },
      spellcasting: { class: 'Cleric', ability: 'wisdom', cantrips: [], slots: {}, spells: [{ name: 'Bless', level: 1, prepared: true, alwaysPrepared: true }, { name: 'Sleet Lance', level: 1, prepared: false }] },
    } as unknown as React.ComponentProps<typeof SpellsStep>['sheet'];
    const state = { ...emptyBuilderState(), cls: { name: 'Cleric', level: 1, hitDie: 8, subclass: 'Life Domain' } };
    render(<QueryClientProvider client={new QueryClient()}><SpellsStep state={state} set={() => {}} campaignId={null} prog={prog} className="Cleric" sheet={sheet} /></QueryClientProvider>);
    expect(screen.getByText('You can prepare 4')).toBeInTheDocument();
    expect(screen.getByText('Given by Life Domain, without a pick: Bless.')).toBeInTheDocument();
    expect(screen.queryByText(/spellbook/)).toBeNull();
  });

  it("says how many a wizard's spellbook holds", () => {
    const prog = { hitDie: 6, savingThrows: [], casterKind: 'full' as const, subclassLevel: 2, levels: Array.from({ length: 4 }, () => ({ features: [], cantripsKnown: 3 })) };
    const state = { ...emptyBuilderState(), cls: { name: 'Wizard', level: 4, hitDie: 6 } };
    render(<QueryClientProvider client={new QueryClient()}><SpellsStep state={state} set={() => {}} campaignId={null} prog={prog} className="Wizard" /></QueryClientProvider>);
    expect(screen.getByText(/^Your spellbook holds 12 spells of 1st level and higher/)).toBeInTheDocument();
  });
});
