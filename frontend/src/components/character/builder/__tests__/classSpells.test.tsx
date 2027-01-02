// Added for Mistwarden on 2027-01-02.
/** The Spells step of a class with a list: a row reads, its ring chooses and takes back, nothing is a hard stop. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { buildCharacter, emptyBuilderState, lessonSpells, previewBuild, spellRulesOf, type BuilderState } from '@/utils/characterBuilder';
import { openSpells } from '@/utils/rules/classSpells';
import { spellTask } from '@/utils/spellTask';
import type { LibraryClass } from '@/utils/levelUp';
import type { SpellSummary } from '@/types/spells';
import type { SpeciesRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import srd from '@/utils/__tests__/fixtures/srdLibrary.json';
import ClassSpells from '../ClassSpells';
import ClassSpellList from '../../ClassSpellList';

const api = vi.hoisted(() => ({ listCampaignSpells: vi.fn(), getCampaignSpell: vi.fn(), getServerConfig: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

const LIBRARY = [...Array.from({ length: 5 }, (_, i) => [`Spark ${i}`, 0] as const), ...Array.from({ length: 8 }, (_, i) => [`Rune ${i}`, 1] as const)]
  .map(([name, level]) => ({ id: name, name, source: 'srd', level, school: 'evocation', castingTime: '1 action', range: '60 feet', classes: ['Cleric', 'Wizard'], updatedAt: '1' })) as unknown as SpellSummary[];
const FOREIGN = { ...LIBRARY[5], id: 'Odd', name: 'Odd Hymn', classes: ['Bard'] } as SpellSummary;
const THAUMATURGY = { ...LIBRARY[0], id: 'Thaumaturgy', name: 'Thaumaturgy', classes: ['Cleric'] } as SpellSummary;
const TIEFLING = { id: 'tiefling', name: 'Tiefling', source: 'srd', description: '', featureTexts: {}, data: { size: 'Medium', speed: 30, abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: ['Infernal Legacy'], subspecies: [] } } as unknown as SpeciesRow;

const classOf = (name: string) => ({ source: 'srd', updatedAt: '1', ...srd.classes.find((c) => c.name === name) }) as unknown as LibraryClass;

let now: BuilderState;
function Step({ name, start, species }: { name: string; start?: Partial<BuilderState>; species?: SpeciesRow }) {
  const [state, setState] = useState<BuilderState>(() => ({ ...emptyBuilderState(), cls: { name, level: 1, hitDie: 8 }, base: { strength: 10, dexterity: 10, constitution: 10, intelligence: 16, wisdom: 16, charisma: 10 }, ...start }));
  now = state;
  const ctx = { cls: classOf(name), species };
  const { sheet, lessons } = previewBuild(state, ctx);
  const { classes, others } = openSpells(sheet!, [...LIBRARY, FOREIGN, THAUMATURGY], spellRulesOf(ctx));
  const names = new Set(lessons.flatMap((l) => lessonSpells(l, state).map((s) => s.name.toLowerCase())));
  const taught = { all: names, beside: names };
  return (
    <QueryClientProvider client={new QueryClient()}>
      <ClassSpells state={state} set={(patch) => setState((s) => ({ ...s, ...patch }))} campaignId={null} cls={classes[0]} others={others} task={spellTask(classes[0], taught)} taught={taught} lessons={lessons} sheet={sheet!} />
    </QueryClientProvider>
  );
}
const ring = (name: string) => screen.getByRole('checkbox', { name });
const picked = () => now.spells.map((s) => s.name);
const starter = { characterName: '', classes: [], skills: {}, savingThrows: {}, stats: {}, hp: {}, spellcasting: { spells: [], slots: {}, cantrips: [] }, inventory: [], featuresAndTraits: [] } as unknown as FifthEditionCharacterData;

beforeEach(() => {
  api.listCampaignSpells.mockResolvedValue([...LIBRARY, FOREIGN]);
  api.getCampaignSpell.mockResolvedValue({ ...LIBRARY[5], description: 'A rune of light.' });
  api.getServerConfig.mockResolvedValue({});
});

describe("the builder's spell list", () => {
  it('the lock of an always prepared spell says that it does not count', async () => {
    const ctx = { cls: classOf('Cleric') };
    const { sheet } = previewBuild({ ...emptyBuilderState(), cls: { name: 'Cleric', level: 1, hitDie: 8 } }, ctx);
    const cls = openSpells(sheet!, LIBRARY, spellRulesOf(ctx)).classes[0];
    const spell = cls.levels[0].spells[0];
    Object.assign(spell, { state: 'always', sources: [{ kind: 'always', text: 'Test Domain' }] });
    render(<QueryClientProvider client={new QueryClient()}><ClassSpellList cls={cls} campaignId={null} sheet={sheet!} chosen={{ count: 0 }} onToggle={() => {}} task={null} /></QueryClientProvider>);
    fireEvent.mouseEnter(screen.getByRole('img', { name: 'Always prepared' }).parentElement!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Always prepared\. It does not count toward your number\.$/);
  });

  it('chooses by the ring and takes back by it', () => {
    render(<Step name="Cleric" />);
    fireEvent.click(ring('Prepare Rune 0'));
    expect(picked()).toEqual(['Rune 0']);
    expect(ring('Prepare Rune 0')).toBeChecked();
    fireEvent.click(ring('Prepare Rune 0'));
    expect(picked()).toEqual([]);
  });

  it('takes one too many, warns at once, and Undo takes the last press back', () => {
    render(<Step name="Cleric" />);
    for (let i = 0; i < 4; i += 1) fireEvent.click(ring(`Prepare Rune ${i}`));
    expect(screen.queryByText(/prepares 4/)).toBeNull();
    fireEvent.click(ring('Prepare Rune 4'));
    expect(screen.getByRole('status')).toHaveTextContent('5 of 4 prepared. A Cleric of level 1 with Wisdom 16 prepares 4. Take one back, or keep it if your DM allows it.');
    expect(picked()).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(picked()).toHaveLength(4);
  });

  it('a press on a row reads the spell and chooses nothing', async () => {
    render(<Step name="Cleric" />);
    fireEvent.click(screen.getByText('Rune 0'));
    expect(await screen.findByText('1st level spell')).toBeTruthy();
    expect(picked()).toEqual([]);
  });

  it('the read spell has a button that says what it does, and the slots say what they are', async () => {
    render(<Step name="Cleric" />);
    expect(screen.getByText(/^“2 slots” beside a level is how many you have\./)).toBeTruthy();
    fireEvent.click(screen.getByText('Rune 0'));
    fireEvent.click(await screen.findByRole('button', { name: 'Prepare' }));
    expect(picked()).toEqual(['Rune 0']);
    fireEvent.click(screen.getByRole('button', { name: 'Take back' }));
    expect(picked()).toEqual([]);
    expect(screen.getByRole('button', { name: '2 slots' })).toBeTruthy();
  });

  it('suggests what is open and takes the suggestion back', () => {
    render(<Step name="Cleric" />);
    fireEvent.click(ring('Prepare Rune 7'));
    fireEvent.click(screen.getByRole('button', { name: 'Suggest for a Cleric' }));
    expect(now.spells.filter((s) => s.level === 0)).toHaveLength(3);
    expect(now.spells.filter((s) => s.level === 1)).toHaveLength(4);
    expect(picked()[0]).toBe('Rune 7');
    fireEvent.click(screen.getByRole('button', { name: 'Undo suggestion' }));
    expect(picked()).toEqual(['Rune 7']);
  });

  it("writes a wizard's book first, then prepares from it, and the sheet keeps both", () => {
    render(<Step name="Wizard" />);
    expect(screen.queryByRole('checkbox', { name: 'Prepare Rune 0' })).toBeNull();
    fireEvent.click(ring('Rune 0: in the book'));
    fireEvent.click(ring('Rune 1: in the book'));
    fireEvent.click(ring('Prepare Rune 1'));
    expect(now.spells.map((s) => [s.name, s.prepared])).toEqual([['Rune 0', false], ['Rune 1', true]]);
    const rows = buildCharacter(starter, now, { cls: classOf('Wizard') }).spellcasting!.spells;
    expect(rows!.map((s) => [s.name, s.prepared])).toEqual([['Rune 0', false], ['Rune 1', true]]);
    fireEvent.click(ring('Rune 1: in the book'));
    expect(picked()).toEqual(['Rune 0']);
  });

  it('takes a spell off the list from the library, with a warning, and back in the same picker', async () => {
    render(<Step name="Cleric" />);
    fireEvent.click(screen.getByRole('button', { name: 'From the Spell Library' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add Odd Hymn' }));
    expect(picked()).toEqual(['Odd Hymn']);
    expect(screen.getByText(/Odd Hymn is not on the Cleric spell list/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take back Odd Hymn' }));
    expect(picked()).toEqual([]);
  });

  it("keeps what an older draft's book shows prepared, whatever is added or taken out", () => {
    render(<Step name="Wizard" start={{ spells: [0, 1, 2].map((i) => ({ name: `Rune ${i}`, level: 1 })) }} />);
    expect(ring('Prepare Rune 2')).toBeChecked();
    fireEvent.click(ring('Rune 3: in the book'));
    expect(now.spells.map((s) => [s.name, s.prepared])).toEqual([['Rune 0', true], ['Rune 1', true], ['Rune 2', true], ['Rune 3', false]]);
    fireEvent.click(ring('Rune 0: in the book'));
    expect(now.spells.map((s) => [s.name, s.prepared])).toEqual([['Rune 1', true], ['Rune 2', true], ['Rune 3', false]]);
  });

  it('takes a name written with other punctuation for the same spell', () => {
    render(<Step name="Cleric" start={{ spells: [{ name: 'Rune-0', level: 1 }] }} />);
    fireEvent.click(ring('Prepare Rune 0'));
    expect(picked()).toEqual([]);
  });

  it("shows a cantrip the species gives as given, and suggests others", () => {
    render(<Step name="Cleric" species={TIEFLING} start={{ species: { name: 'Tiefling', id: 'tiefling' } }} />);
    expect(screen.queryByRole('checkbox', { name: 'Choose Thaumaturgy' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Suggest for a Cleric' }));
    expect(now.spells.filter((s) => s.level === 0).map((s) => s.name)).toEqual(['Spark 0', 'Spark 1', 'Spark 2']);
  });
});
