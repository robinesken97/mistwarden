/**
 * The print view of a 5E character (/characters/:id/print): the sheet and the
 * spellbook as paper, its page breaks, and spell text only as the server gives
 * it to this reader. The spells are SRD 5.1 ones plus one invented "imported"
 * spell whose text the server keeps from a player.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { SpellSummary, SpellTemplate } from '@/types/spells';
import type { Character } from '@/types';
import { fifthEditionCharacter } from './fifthEditionFixture';
import WideSheet from '@/test/wideSheet';
import { renderToStaticMarkup } from 'react-dom/server';
import { isValidElement, type ReactNode } from 'react';
import { actionRows } from '../print/PrintActions';
import { PrintSheet } from '../print/PrintSheet';
import { BlankEquipment, equipmentSection } from '../print/PrintEquipment';
import { balanced, collectPrintSpells, columnLists, deckRows, levelCut, defaultPaper, packPages, shareRoom, wordStart } from '@/utils/printSpells';
import { PrintPages, section } from '../print/PrintPages';
import { PageNumber } from '../print/PrintArt';
import { chunks } from '../print/PrintFlow';
import { evenSymbols } from '../print/PrintSymbol';
import { contrastRatio } from '@/utils/color';
import printCss from '@/styles/print.css?raw';
import type { FifthEditionCharacterData } from '@/types/game-systems';

const api = vi.hoisted(() => ({
  listCampaignSpells: vi.fn(),
  getCampaignSpell: vi.fn(),
  getServerConfig: vi.fn(),
  getSheetForm: vi.fn(),
  listCampaignClasses: vi.fn(),
  getCampaignClass: vi.fn(),
  getCampaign: vi.fn(),
  listCampaignItems: vi.fn(),
  getCampaignItem: vi.fn(),
  listItemSecrets: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));
const characterService = vi.hoisted(() => ({ getCharacter: vi.fn() }));
vi.mock('@/services/character.service', () => ({ default: characterService }));

import CharacterPrintPage from '@/pages/CharacterPrintPage';

const summary = (over: Partial<SpellSummary>): SpellSummary => ({
  id: 'mm', name: 'Magic Missile', source: 'srd', gameSystem: null, campaignId: null, level: 1, school: 'Evocation',
  castingTime: '1 action', range: '120 feet', components: 'V, S', duration: 'Instantaneous', concentration: false,
  ritual: false, area: null, element: 'none', updatedAt: '2026-12-01T10:00:00.000Z', ...over,
});
const LIBRARY = [
  summary({}),
  summary({ id: 'shield', name: 'Shield', castingTime: '1 reaction', range: 'Self', components: 'V, S', duration: '1 round', school: 'Abjuration', classes: ['Sorcerer', 'Wizard'] }),
  summary({ id: 'glimmer', name: 'Glimmerweave', source: 'custom:test', level: 2, school: 'Illusion', concentration: true }),
];
const TEXT: Record<string, string | null> = {
  mm: 'You create three glowing darts of magical force.',
  shield: 'An invisible barrier of magical force appears and protects you.',
  glimmer: null, // an imported text, kept from this reader
};

function wizard() {
  return fifthEditionCharacter({
    characterName: 'Ilsa',
    class: 'Wizard',
    customSkills: [{ name: 'Cartography', ability: 'intelligence', proficient: true }],
    featuresAndTraits: [{ name: 'Arcane Recovery', description: 'Recover spell slots on a short rest.' }, { name: 'Lucky charm (from a tavern bet)' }],
    spellcasting: {
      class: 'Wizard',
      ability: 'Intelligence',
      cantrips: ['Fire Bolt', 'Light'],
      slots: { 1: { total: 2, expended: 0 } },
      spells: [
        { name: 'Light', level: 0, prepared: false, ritual: false, concentration: false },
        { name: 'Magic Missile', level: 1, prepared: true, ritual: false, concentration: false, librarySpellId: 'mm' },
        { name: 'Shield', level: 1, prepared: false, ritual: false, concentration: false, librarySpellId: 'shield' },
        { name: 'Glimmerweave', level: 2, prepared: true, ritual: false, concentration: true, librarySpellId: 'glimmer' },
        { name: 'Homebrew Ward', level: 1, prepared: true, ritual: true, concentration: false },
      ],
    },
  });
}

function renderPage(search: string, character: Character = { ...wizard(), campaignId: 'c1' }) {
  characterService.getCharacter.mockResolvedValue(character);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/characters/char-1/print${search}`]}>
        <Routes><Route path="/characters/:id/print" element={<CharacterPrintPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getServerConfig.mockResolvedValue({ uploadLimits: {}, maxUploadBytes: 0 });
  api.listCampaignSpells.mockResolvedValue(LIBRARY);
  api.getCampaignSpell.mockImplementation(async (_c: string, id: string): Promise<SpellTemplate> => ({
    ...LIBRARY.find((s) => s.id === id)!, description: TEXT[id], createdById: null, createdAt: '2026-12-01T10:00:00.000Z',
  }));
});

describe('Actions in combat', () => {
  const data = { level: 5, proficiencyBonus: 3, stats: { strength: { score: 16, modifier: 3 }, dexterity: { score: 14, modifier: 2 } }, skills: { athletics: { proficient: true } } } as unknown as FifthEditionCharacterData;
  const said = (options: Parameters<typeof actionRows>[1]) => new Map(actionRows(data, options).map((row) => [row.name, `${renderToStaticMarkup(<>{row.field}</>).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}|${row.line}`]));

  const facts = { extraAttack: false, casts: false, speed: undefined, twoWeapon: false, grappleSave: false };

  it('says the sheet\'s own numbers', () => {
    const rows = said({ ...facts, casts: true, speed: 25 });
    expect(rows.get('Grapple')).toMatch(/^\+6\|.*If you win/);
    expect(rows.get('Hide')).toMatch(/^\+2\|/);
    expect(rows.get('Stand Up')).toMatch(/^12 ft\|/);
    expect(rows.get('Jump')).toBe('16 ft 6 ft|Long or high, after a 10 ft run. Without it 8 ft and 3 ft.');
  });

  it('offers no spell to one who casts none, and no number the sheet lacks', () => {
    const rows = said(facts);
    expect(rows.has('Cast a Spell')).toBe(false);
    expect(rows.get('Dash')).toMatch(/^\|/);
  });

  it('says a saving throw where the campaign grapples with one, and the style\'s modifier', () => {
    const rows = said({ ...facts, grappleSave: true, twoWeapon: true });
    expect(rows.get('Shove')).toMatch(/^\|.*DC 14.*On a failure/);
    expect(rows.get('Two-Weapon Fighting')).toContain('with your modifier');
    expect(said(facts).get('Two-Weapon Fighting')).toContain('without a positive modifier');
  });

  it('adds the feet of a champion\'s and a thief\'s feature to the running jump alone', () => {
    const feat = (name: string) => new Map(actionRows({ ...data, features: [{ name }] } as never, facts).map((row) => [row.name, `${renderToStaticMarkup(<>{row.field}</>).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}|${row.line}`])).get('Jump');
    expect(feat('Remarkable Athlete')).toMatch(/^19 ft 6 ft\|.*Without it 8 ft/);
    expect(feat('Second-Story Work')).toMatch(/^18 ft 8 ft\|.*Without it 8 ft/);
  });

  it('goes by the campaign\'s grapple rule on the print page, and by the 2014 one where it cannot be read', async () => {
    const shove = () => screen.getByText('Shove').closest('li')!.textContent;
    api.getCampaign.mockResolvedValue({ campaign: { id: 'c1', rules: { grapple: '2024-save' } } });
    renderPage('?show=sheet');
    await waitFor(() => expect(shove()).toMatch(/save \(DC \d+\)/));
    cleanup();
    api.getCampaign.mockRejectedValue(new Error('refused'));
    renderPage('?show=sheet');
    await waitFor(() => expect(shove()).toContain('If you win'));
    expect(api.getCampaign).toHaveBeenCalledTimes(2);
  });

  it('stands on the printed sheet with its speed', () => {
    const { container } = render(<PrintSheet character={fifthEditionCharacter({ class: 'Fighter', level: 5, speed: 30 } as never)} derived={[]} linked={[]} />);
    const dash = [...container.querySelectorAll('.pp-feats li')].find((li) => li.textContent!.startsWith('Dash'));
    expect(dash!.textContent).toContain('+30 ft');
  });
});

describe('a cut into two columns', () => {
  it('takes a term\'s symbol along with its word', () => {
    const p = document.createElement('p');
    p.innerHTML = 'It takes <span data-rule-term="damage"><svg></svg>fire</span> damage.';
    const term = p.querySelector('span')!;
    expect(wordStart(term.lastChild!, 0, p)).toEqual([p, 1]);
    expect(wordStart(p.firstChild!, 3, p)).toEqual([p.firstChild, 3]);
    p.innerHTML = '<span><b><i></i>(</b><svg></svg>WIS</span>';
    // The bracket stands before it on the line above: nothing of it goes along.
    const wis = p.firstChild!.lastChild!;
    expect(wordStart(wis, 0, p)).toEqual([wis, 0]);
  });
});

describe('the number of a page', () => {
  it('is the d20 of the log among the artwork\'s symbols, else the figure alone', () => {
    const numbers = (art: boolean) => [...render(<PrintPages groups={[[<p key="a">One</p>], [<p key="b">Two</p>]]} art={art} paper="a4" />).container.querySelectorAll('.pp-folio')];
    expect(numbers(true).map((n) => n.querySelector('[data-die-drawing]')?.getAttribute('data-die-drawing'))).toEqual(['d20-1', 'd20-2']);
    expect(numbers(false).map((n) => n.textContent)).toEqual(['1', '2']);
    // A page past the die's own numbers stands on the same die.
    const past = render(<PageNumber page={23} art />).container;
    expect(past.querySelector('[data-die-drawing]')).toBeInTheDocument();
    expect(past.querySelector('svg > g text')).toHaveTextContent('23');
  });
});

describe('a level that would leave a page half empty', () => {
  it('moves a card up into the room, every card once; else the order stays', () => {
    const high = (h: number) => ({ 2: h, 3: h, 4: h, 6: h });
    const place = { used: 0, room: 1000, head: 0, again: 0, gap: 0 };
    const order = (heights: number[]) => deckRows(heights.map(high), place).flatMap((row) => row.cards);
    expect(order([300, 300, 300, 200, 200, 200])).toEqual([0, 1, 2, 3, 4, 5]);
    // Two rows of 700 leave 300 free on the first page: one of the low cards fills it.
    const moved = order([700, 700, 700, 700, 700, 700, 300, 300, 300]);
    expect(moved.slice(0, 4).sort((a, b) => a - b)).toEqual([0, 1, 2, 6]);
    expect([...moved].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('the spells a spellbook prints', () => {
  it('takes typed cantrips once, then sorts by level and keeps the sheet order within one', () => {
    const rows = collectPrintSpells(wizard().data as FifthEditionCharacterData);
    expect(rows.map((r) => r.name)).toEqual(['Light', 'Fire Bolt', 'Magic Missile', 'Shield', 'Homebrew Ward', 'Glimmerweave']);
  });

  /** A card's height at each width it can take. */
  const sized = (third: number, half = third, two = half, whole = two) => ({ 2: third, 3: half, 4: two, 6: whole });
  const laid = (heights: ReturnType<typeof sized>[], page = { used: 0, room: 0 }) => {
    const rows = deckRows(heights, { ...page, head: 0, again: 0, gap: 12 });
    // Every row fills the width, and the cards keep their order.
    expect(rows.map((r) => r.widths.reduce<number>((a, b) => a + b, 0))).toEqual(rows.map(() => 6));
    expect(rows.flatMap((r) => r.cards)).toEqual(heights.map((_, i) => i));
    return rows;
  };

  it('fills every row with thirds, halves, two thirds and a third or one card, the long text in the wide place', () => {
    const short = sized(100);
    expect(laid([short, short, short, short]).map((r) => r.widths)).toEqual([[2, 2, 2], [6]]);
    expect(laid([short]).map((r) => r.widths)).toEqual([[6]]);
    expect(laid([sized(300, 200, 150, 100), sized(150, 100)]).map((r) => r.widths)).toEqual([[4, 2]]);
    expect(laid([sized(150, 100), sized(300, 200, 150, 100)])[0]).toMatchObject({ widths: [2, 4], height: 150 });
    // Two cards share a row, however unlike.
    expect(laid([sized(900, 600, 450, 300), short])).toHaveLength(1);
  });

  it('cuts two columns of a text so that they end level', () => {
    const cut = (left: number, right: number) => ({ left, right });
    // Level before lower, and the first column the longer one on a tie.
    expect(levelCut([cut(20, 80), cut(40, 60), cut(50, 50), cut(60, 40)], 10)).toBe(2);
    expect(levelCut([cut(45, 55), cut(55, 45)], 10)).toBe(1);
    // Nothing comes level: the nearest.
    expect(levelCut([cut(10, 90), cut(70, 30)], 10)).toBe(1);
    expect(levelCut([], 10)).toBe(-1);
  });

  it('never cuts a row at a page, and keeps no empty foot over 40 mm where a split avoids it', () => {
    const long = sized(350, 250, 200, 140);
    // 300 px left: three thirds would leave them empty, so a card over the whole width goes first.
    expect(laid([long, long, long], { used: 700, room: 1000 })[0]!.height + 12).toBeLessThanOrEqual(300);
    // Higher than a page beside each other: one under another, over the whole width.
    const huge = sized(2000, 1500, 1200, 700);
    expect(laid([huge, huge, huge], { used: 0, room: 1000 }).map((r) => r.widths)).toEqual([[6], [6], [6]]);
    expect(laid([huge, huge], { used: 0, room: 1000 }).map((r) => r.widths)).toEqual([[6], [6]]);
  });
});

describe('the print view’s column', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('folds the settings away on a narrow screen and opens them on a press', async () => {
    renderPage('?show=sheet&paper=a4');
    const settings = await screen.findByRole('button', { name: /^Settings/ });
    expect(settings).toHaveAttribute('aria-expanded', 'false');
    expect(settings).toHaveTextContent('Sheet, A4, Artwork, Room to write, 1 notes page');
    fireEvent.click(settings);
    expect(settings).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('print-settings')).not.toHaveClass('hidden');
  });

  it('says how to save the PDF on the device at hand', async () => {
    renderPage('?show=sheet');
    expect(await screen.findByText('Choose “Save as PDF” as the printer.')).toBeInTheDocument();
    cleanup();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X)');
    renderPage('?show=sheet');
    expect(await screen.findByText('Share, then Print. In the print preview, Share again to save the PDF.')).toBeInTheDocument();
    expect(screen.queryByText(/as the printer/)).toBeNull();
  });
});

describe('the artwork of the printed sheet', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('packs blocks onto pages without splitting one, and takes the frame off a block taller than a page', () => {
    expect(packPages([50, 40, 40], [true, false, false], 100)).toEqual([{ blocks: [0, 1], framed: true }, { blocks: [2], framed: true }]);
    expect(packPages([10, 10], [true, true], 100)).toHaveLength(2);
    expect(packPages([10, 150, 10], [true, false, false], 100)).toEqual([{ blocks: [0], framed: true }, { blocks: [1], framed: false }, { blocks: [2], framed: true }]);
    // A block the next page takes brings its head there, which counts against that page's room.
    expect(packPages([60, 50, 45], [true, false, false], 100, [0, 10, 10])).toHaveLength(3);
    // Not measured (no layout): one page to a group.
    expect(packPages([0, 0], [true, false], 0)).toEqual([{ blocks: [0, 1], framed: true }]);
    // The spells' part never stands on the first page, though it would fit; unmeasured there is one page.
    expect(packPages([10, 10, 10], [true, false, false], 100, [], [false, true, false])).toEqual([{ blocks: [0], framed: true }, { blocks: [1, 2], framed: true }]);
    expect(packPages([0, 0], [true, false], 0, [], [false, true])).toHaveLength(1);
  });

  it('stands behind every sheet page, hidden from readers, the night scene only on the first', async () => {
    // With nothing measured a page is one flow, and the spellbook alone is no sheet page: two groups come from a tall block.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('pp-room') ? 100 : this.dataset.measure?.startsWith('block-') ? 60 : 0; });
    renderPage('?show=sheet');
    await waitFor(() => expect(document.querySelectorAll('section.print-page').length).toBeGreaterThan(1));
    const pages = [...document.querySelectorAll('section.print-page')];
    const art = pages.map((page) => page.querySelector('svg.pp-art'));
    expect(pages.length).toBeGreaterThan(1);
    expect(art.every((svg) => svg?.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(art.map((svg) => svg!.getAttribute('data-art-scene'))).toEqual(pages.map((_, i) => (i === 0 ? 'night' : 'hills')));
  });

  it('is on until switched off, and off leaves the same pages without it', async () => {
    renderPage('?show=sheet&room=off');
    const toggle = await screen.findByRole('switch', { name: 'Artwork' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    await waitFor(() => expect(document.querySelector('.pp-art')).toBeNull());
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(document.querySelector('.print-root')).not.toHaveAttribute('data-art');
    expect(document.querySelectorAll('section.print-page')).toHaveLength(1);
  });

  it('sets the paper and the frame from the address, Letter by default where it is the office paper', async () => {
    expect(['en-US', 'en-CA', 'es-MX', 'de-DE', 'en-GB', 'en', ''].map(defaultPaper)).toEqual(['letter', 'letter', 'letter', 'a4', 'a4', 'a4', 'a4']);
    renderPage('?show=sheet&paper=letter');
    await screen.findByText('Ilsa');
    const root = () => document.querySelector<HTMLElement>('.print-root')!;
    expect(document.body.textContent).toContain('size: letter;');
    expect(root().style.getPropertyValue('--pp-height')).toBe('258mm');
    fireEvent.click(screen.getByRole('radio', { name: 'A4' }));
    await waitFor(() => expect(root().style.getPropertyValue('--pp-height')).toBe('279mm'));
    expect(document.body.textContent).toContain('size: A4;');
  });

  it('draws every coloured mark at 3 to 1 or more on white', () => {
    const colours = [...printCss.matchAll(/(?:--pp-head: |\[aria-label='\w+'\]\) svg \{ color: )(#[0-9a-f]{6})/g)].map((m) => m[1]!);
    expect(colours).toHaveLength(14); // the heads and the thirteen damage types
    for (const colour of colours) {
      const rgb = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)) as [number, number, number];
      expect(contrastRatio(rgb, [255, 255, 255]), colour).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('a feature the sheet holds as a pointer to the library', () => {
  it('prints the library’s text and short line, says where there is none for this reader, and keeps the sentence where the library cannot be read', async () => {
    const owners = ['Lamplighter', 'Snuffer', 'Ghost'];
    api.listCampaignClasses.mockResolvedValue({ classes: owners.map((name) => ({ id: name, name, source: 'custom:test' })), subclasses: [] });
    api.getCampaignClass.mockImplementation(async (_c: string, id: string) => {
      if (id === 'Ghost') throw new Error('offline');
      if (id === 'Snuffer') return { featureTexts: null, shorts: null, subclasses: [] };
      return { featureTexts: { 'Lamp Trick': 'You light a lamp with a word. It burns for an hour.' }, shorts: { 'Lamp Trick': 'Light a lamp by word.' }, subclasses: [] };
    });
    const pointer = (name: string, owner: string) => ({ name, description: `See ${owner} in the class library.` });
    const data = { featuresAndTraits: [pointer('Lamp Trick', 'Lamplighter'), pointer('Wick Trick', 'Lamplighter'), pointer('Dim Trick', 'Snuffer'), pointer('Lost Trick', 'Ghost')] };
    const { container } = renderPage('?show=sheet', { ...fifthEditionCharacter(data), campaignId: 'c1' });
    await screen.findByText('Light a lamp by word.');
    const text = [...container.querySelectorAll('.pp-text')].map((p) => p.textContent).join('|');
    expect(text).toContain('You light a lamp with a word. It burns for an hour.');
    expect(text).toContain('Wick Trick. The library has no text for this.');
    expect(text).toContain('Dim Trick. The DM has not shared this text.');
    expect(text).toContain('Lost Trick. See Ghost in the class library.');
  });

  it('reads the instance’s library for a sheet in no campaign', async () => {
    api.listCampaignClasses.mockResolvedValue({ classes: [{ id: 'l', name: 'Lamplighter', source: 'custom:test' }], subclasses: [] });
    api.getCampaignClass.mockResolvedValue({ featureTexts: { 'Lamp Trick': 'You light a lamp with a word.' }, shorts: null, subclasses: [] });
    const data = { featuresAndTraits: [{ name: 'Lamp Trick', description: 'See Lamplighter in the class library.' }] };
    const { container } = renderPage('?show=sheet', { ...fifthEditionCharacter(data), campaignId: null });
    await waitFor(() => expect([...container.querySelectorAll('.pp-text')].map((p) => p.textContent).join('|')).toContain('Lamp Trick. You light a lamp with a word.'));
    expect(api.getCampaignClass).toHaveBeenCalledWith(null, 'l');
  });
});

describe('a long backstory', () => {
  it('stands as one box to a block, so that two tall ones never need one page', async () => {
    const story = [1, 2].map((part) => `Part ${part}. ${'So it went on for a long while. '.repeat(70)}`).join('\n\n');
    const base = wizard();
    renderPage('', { ...base, data: { ...(base.data as object), backstory: story } } as unknown as Character);
    await screen.findByText('Backstory');
    const boxes = [...document.querySelectorAll('.pp-box.pp-md')];
    expect(boxes).toHaveLength(2);
    expect(boxes[0]!.closest('.pp-block')).not.toBe(boxes[1]!.closest('.pp-block'));
  });
});

describe('Room to write', () => {
  it('is not offered where only the spellbook is printed', async () => {
    renderPage('?show=spells');
    await screen.findByRole('radio', { name: 'Spellbook' });
    expect(screen.queryByRole('switch', { name: 'Room to write' })).toBeNull();
  });
});

describe('the pages for notes', () => {
  const heads = () => [...document.querySelectorAll('.print-page h2')].filter((head) => head.textContent === 'Notes').length;
  it('are as many as chosen, one with the room to write and none without it', async () => {
    renderPage('?show=sheet');
    await waitFor(() => expect(heads()).toBe(1));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Notes pages' })).getByRole('radio', { name: '3' }));
    await waitFor(() => expect(heads()).toBe(3));
    cleanup();
    renderPage('?show=sheet&room=off');
    await screen.findByText('Ilsa');
    await waitFor(() => expect(document.querySelector('.print-page')).toBeInTheDocument());
    expect(heads()).toBe(0);
    cleanup();
    renderPage('?show=blank&notes=2');
    await waitFor(() => expect(heads()).toBe(2));
  });

  it('are not offered with the spellbook alone', async () => {
    renderPage('?show=spells');
    await screen.findByRole('radio', { name: 'Spellbook' });
    expect(screen.queryByRole('radiogroup', { name: 'Notes pages' })).toBeNull();
  });
});

it('cuts a paragraph that would fill a page at its sentence ends, losing nothing', () => {
  const story = 'She walked on. "Who is there?" she asked! '.repeat(200).trim();
  const pieces = chunks(story);
  expect(pieces.length).toBeGreaterThan(3);
  for (const piece of pieces) expect(piece.length).toBeLessThanOrEqual(2500);
  expect(pieces.join(' ')).toBe(story);
  // A short last piece stays its own: joined, it would read as a new paragraph.
  for (let more = 0; more < 60; more += 1) expect(chunks(story + ' She slept.'.repeat(more)).join(' ')).not.toContain('\n');
  expect(chunks(`The list:\n| a |\n${'| x. y |\n'.repeat(900)}`)).toHaveLength(1);
});

it('leaves the white round the pages to the paper: Safari moves a page margin by the window\'s page zoom', async () => {
  renderPage('?show=sheet&paper=a4');
  await screen.findByText('Ilsa');
  expect([...document.querySelectorAll('style')].map((style) => style.textContent).join()).toContain('@page { size: A4; margin: 0; }');
});

describe('the blank sheet', () => {
  it('opens by its option: six pages, nothing of the character on them', async () => {
    renderPage('?show=sheet&paper=a4');
    await screen.findByText('Ilsa');
    fireEvent.click(screen.getByRole('radio', { name: 'Blank' }));
    await waitFor(() => expect(document.querySelectorAll('section.print-page')).toHaveLength(6));
    const pages = document.querySelector<HTMLElement>('.pp-pages')!;
    expect(pages.textContent).not.toMatch(/Ilsa|Wizard|Cartography|Arcane Recovery|Magic Missile|None recorded/);
    // The only figures are the rules' own: distances, the attunement limit, slot and coin labels.
    const text = pages.textContent!.replace(/[1-9](st|nd|rd|th)|Up to 3 attuned|\d+ (feet|foot|ft)|speed (is|drops to) 0|1 extra|casting time of 1 action/g, '');
    expect(text).not.toMatch(/\d/);
    fireEvent.click(screen.getByRole('radio', { name: 'Letter' }));
    await waitFor(() => expect(document.querySelector<HTMLElement>('.print-root')!.style.getPropertyValue('--pp-height')).toBe('258mm'));
    expect(document.querySelectorAll('section.print-page')).toHaveLength(6);
    expect(screen.queryByRole('switch', { name: 'Room to write' })).toBeNull();
  });
});

describe('the print view', () => {
  it('prints the sheet with what the player typed by hand, one part right under another', async () => {
    const { container } = renderPage('?show=sheet&room=off');
    expect(await screen.findByText('Ilsa')).toBeInTheDocument();
    expect(screen.getByText('Cartography')).toBeInTheDocument();
    expect(screen.getByText('Lucky charm (from a tavern bet)')).toBeInTheDocument();
    expect(screen.getByText('Arcane Recovery.')).toBeInTheDocument();
    expect(screen.getByText('Rope')).toBeInTheDocument();
    const pages = container.querySelectorAll('section.print-page');
    expect(pages.length).toBe(1); // nothing starts a page of its own (jsdom has no heights to fill one)
    pages.forEach((page) => expect(page.getAttribute('data-print-part')).toBe('sheet'));
    expect(container.querySelectorAll('.print-heading').length).toBeGreaterThan(4);
    expect(container.querySelector('[data-print-hide]')).not.toBeNull();
  });

  it('says nothing of Spellcasting twice and repeats no bare name under Features & Traits', async () => {
    api.listCampaignClasses.mockResolvedValue({ classes: [{ id: 'c-wizard', name: 'Wizard', source: 'srd' }], subclasses: [] });
    api.getCampaignClass.mockResolvedValue({ id: 'c-wizard', name: 'Wizard', source: 'srd', subclasses: [], featureTexts: { Spellcasting: 'A long rules\ntext on casting.' } });
    const base = wizard();
    renderPage('?show=sheet', { ...base, campaignId: 'c1', data: { ...(base.data as object), featuresAndTraits: [{ name: 'Spellcasting', description: 'A long rules text on casting.', origin: { kind: 'class', owner: 'Wizard' } }, { name: 'Bare thing' }] } });
    await ready();
    expect(await screen.findByText('Bare thing')).toBeInTheDocument();
    expect(screen.queryByText('Bare thing.')).toBeNull();
    expect(screen.queryByText('Spellcasting.')).toBeNull();
    expect(document.body.textContent).not.toContain('A long rules text on casting.');
    expect(screen.queryByText('Features & Traits')).toBeNull();
  });

  it('keeps a Spellcasting text the player wrote over the one the level-up put there', async () => {
    api.listCampaignClasses.mockResolvedValue({ classes: [{ id: 'c-wizard', name: 'Wizard', source: 'srd' }], subclasses: [] });
    api.getCampaignClass.mockResolvedValue({ id: 'c-wizard', name: 'Wizard', source: 'srd', subclasses: [], featureTexts: { Spellcasting: 'A long rules text on casting.' } });
    const base = wizard();
    renderPage('?show=sheet', { ...base, campaignId: 'c1', data: { ...(base.data as object), featuresAndTraits: [{ name: 'Spellcasting', description: 'My own way with the weave.', origin: { kind: 'class', owner: 'Wizard' } }] } });
    await ready();
    expect(document.body.textContent).toContain('My own way with the weave.');
  });

  // The sheet keeps the copy of the text it was given; the library has added to it since. Nothing marks an edit.
  const OLD = 'As a student of arcane magic, you have a spellbook containing spells. Intelligence is your spellcasting ability for your spells, since you learn your spells through study. You have studied arcane magic.';
  const NOW = 'As a student of arcane magic, you have a spellbook containing spells of 1st level and higher. Intelligence is your spellcasting ability for your wizard spells, since you learn your spells through dedicated study. You do not need to prepare a cantrip.\n\nYou have studied arcane magic.';
  it.each([
    ['an older wording of the library’s, with its origin', `${OLD} You do not need to prepare a cantrip.`, { kind: 'class', owner: 'Wizard' }, false],
    ['an older wording of the library’s, known by name and class', `${OLD} You do not need to prepare a cantrip.`, undefined, false],
    ['the library’s with a sentence added', `${NOW} Mine smells of smoke.`, { kind: 'class', owner: 'Wizard' }, true],
    ['the library’s with a number changed', NOW.replace('1st', '3rd'), { kind: 'class', owner: 'Wizard' }, true],
    ['the library’s with another ability', NOW.replace('Intelligence', 'Wisdom'), { kind: 'class', owner: 'Wizard' }, true],
    ['the library’s with a "not" added', NOW.replace('since you learn', 'since you do not learn'), { kind: 'class', owner: 'Wizard' }, true],
    ['the library’s with a "not" taken out', NOW.replace('do not need', 'do need'), { kind: 'class', owner: 'Wizard' }, true],
    ['the library’s with half a sentence added in its own words', NOW.replace('and higher.', 'and higher, since you have studied dedicated cantrip magic.'), { kind: 'class', owner: 'Wizard' }, true],
  ])('leaves %s to the Spellcasting block or prints it as the player’s own', async (_what, description, origin, printed) => {
    api.listCampaignClasses.mockResolvedValue({ classes: [{ id: 'c-wizard', name: 'Wizard', source: 'srd' }], subclasses: [] });
    api.getCampaignClass.mockResolvedValue({ id: 'c-wizard', name: 'Wizard', source: 'srd', subclasses: [], featureTexts: { Spellcasting: NOW } });
    const base = wizard();
    renderPage('?show=sheet', { ...base, campaignId: 'c1', data: { ...(base.data as object), classes: [{ name: 'Wizard', level: 5 }], featuresAndTraits: [{ name: 'Spellcasting', description, ...(origin && { origin }) }] } });
    await ready();
    expect(!!screen.queryByText('Spellcasting.')).toBe(printed);
  });

  const ready = () => waitFor(() => expect(screen.getByRole('button', { name: 'Print' })).toBeEnabled());
  const card = (name: string) => [...document.querySelectorAll<HTMLElement>('[data-spell-card]')].find((c) => c.querySelector('.pp-card-name > :last-child')!.textContent === name)!;

  it('prints Spellcasting directly over the spells, a head a level and their cards, in the sheet’s own pages', async () => {
    const { container } = renderPage('?show=both&room=off');
    await ready();
    expect(container.querySelector('section[data-print-part="spells"]')).toBeNull();
    const heads = [...container.querySelectorAll('h2.pp-h')].map((h) => h.textContent!.trim());
    expect(heads.slice(heads.indexOf('Spellcasting'))).toEqual(['Spellcasting', 'Cantrips', '1st level', '2nd level']);
    expect(heads.filter((h) => h === 'Spellcasting')).toHaveLength(1);
    expect(container.querySelectorAll('section.print-page [data-spell-card]')).toHaveLength(6);
    const missile = card('Magic Missile');
    expect(within(missile).getByText('120 feet')).toBeInTheDocument();
    expect(within(missile).getByText(TEXT.mm!)).toBeInTheDocument();
    // The school alone under the level's head.
    expect(missile.querySelector('.pp-card-line')!.textContent).toBe('evocation');
    // Typed by hand: name and marks, no text and no hint.
    expect(within(card('Homebrew Ward')).getByRole('img', { name: 'Ritual' })).toBeInTheDocument();
    expect(card('Homebrew Ward').querySelector('.pp-card-text')!.textContent).toBe('');
    // Slots stand in the level heads, never in the Spellcasting block.
    expect(screen.getByRole('heading', { name: /1st level/ }).querySelector('[aria-label="2 1st level slots"]')).not.toBeNull();
    expect(container.querySelector('.pp-slots')).toBeNull();
    expect(document.body.textContent).toMatch(/Prepare\s?\d/);
  });

  it('prints nothing as prepared: a circle to tick where the class prepares, "Always" for a spell always prepared', async () => {
    const c = wizard();
    const data = c.data as unknown as FifthEditionCharacterData;
    data.spellcasting!.spells!.push({ name: 'Detect Magic', level: 1, prepared: false, alwaysPrepared: true, ritual: true, concentration: true });
    renderPage('?show=spells', { ...c, campaignId: 'c1' });
    await ready();
    const tick = (name: string) => card(name).querySelector('.pp-tick')?.querySelector('i') ? 'circle' : card(name).querySelector('.pp-tick')?.textContent ?? null;
    // Magic Missile is prepared in the app, Shield is not: the same empty circle. Cantrips have none.
    expect(['Magic Missile', 'Shield', 'Detect Magic', 'Fire Bolt', 'Light'].map(tick)).toEqual(['circle', 'circle', 'Always', null, null]);
    expect(document.querySelector('.pp-circles i[data-on]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Prepared \d|\d \/ \d/);
    expect(screen.getByText('Prepared', { exact: false, selector: '.pp-marks span' })).toBeInTheDocument();
  });

  it('gives a class that knows its spells no circle, and a level with slots but no spell its head, pact slots apart', async () => {
    const warlock = fifthEditionCharacter({
      characterName: 'Vex', class: 'Warlock', level: 5, classes: [{ name: 'Warlock', level: 5 }],
      spellcasting: {
        class: 'Warlock', ability: 'Charisma', slots: { 1: { total: 2, expended: 2 } }, pactSlots: { level: 3, total: 2, expended: 0 },
        spells: [{ name: 'Hex Ward', level: 1, prepared: true, ritual: false, concentration: false }],
      },
    });
    const { container } = renderPage('?show=spells', { ...warlock, campaignId: null });
    await ready();
    expect(container.querySelector('.pp-tick')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Prepare/);
    const third = screen.getByRole('heading', { name: /3rd level/ });
    expect(third.querySelector('.pp-pact [aria-label="2 pact slots"]')).not.toBeNull();
    // The head alone, side by side with the other levels that hold nothing: no sentence under it.
    expect(third.parentElement).toHaveClass('pp-bare');
    expect(document.body.textContent).not.toContain('Slots for spells');
    expect(screen.getByRole('heading', { name: /1st level/ }).querySelector('.pp-pact')).toBeNull();
    const levels = screen.getAllByRole('heading').map((h) => /^\d\w\w level/.exec(h.textContent!)?.[0]).filter(Boolean);
    expect(levels).toEqual(['1st level', '3rd level']);
    // The ability with its modifier, as the Spells tab has it.
    expect(screen.getByRole('heading', { name: 'Spellcasting' }).parentElement!.textContent).toMatch(/CHA\s?[+−-]\d/);
  });

  it('says on every card what it is cast with, once the spells have more than one source', async () => {
    const two = fifthEditionCharacter({
      characterName: 'Teck', class: 'Cleric', level: 8, classes: [{ name: 'Cleric', level: 5 }, { name: 'Wizard', level: 3 }],
      spellcasting: {
        class: 'Cleric', ability: 'Wisdom', slots: { 1: { total: 4, expended: 0 } },
        spells: [
          { name: 'Zeal', level: 1, class: 'Cleric', prepared: false, ritual: false, concentration: false },
          { name: 'Aura Sight', level: 1, class: 'Wizard', prepared: false, ritual: false, concentration: false },
        ],
      },
    });
    const data = two.data as unknown as FifthEditionCharacterData;
    data.stats = { ...data.stats, wisdom: { score: 16, modifier: 3 }, intelligence: { score: 14, modifier: 2 } };
    renderPage('?show=spells', { ...two, campaignId: null });
    await ready();
    const line = (name: string) => card(name).querySelector('.pp-card-cast')!.textContent;
    expect(line('Zeal')).toContain('Cleric');
    expect(line('Zeal')).toContain('WIS');
    expect(line('Aura Sight')).toContain('INT');
    // One list a level, by name.
    expect([...document.querySelectorAll('.pp-card-name')].map((n) => n.textContent)).toEqual(['Aura Sight', 'Zeal']);
  });

  it('gives a feat’s spell its own ability, DC and source, and leaves the line off a single source', async () => {
    const c = wizard();
    const data = c.data as unknown as FifthEditionCharacterData;
    data.stats = { ...data.stats, charisma: { score: 18, modifier: 4 } };
    data.spellcasting!.spells!.push({ name: 'Feather Fall', level: 1, prepared: true, ritual: false, concentration: false, ability: 'cha', fromChoice: { feature: 'feat:magic initiate:magic initiate', option: '' } });
    renderPage('?show=spells', { ...c, campaignId: 'c1' });
    await ready();
    const feat = card('Feather Fall');
    expect(feat.querySelector('.pp-card-cast')!.textContent).toContain('Magic Initiate');
    expect(feat.querySelector('.pp-card-cast')!.textContent).toContain('CHA');
    expect(feat.querySelector('.pp-tick')).toBeNull();
    expect(card('Shield').querySelector('.pp-card-cast')!.textContent).toContain('INT');
  });

  it('names the feat of a feat’s spell, though one of two classes has it on its list', async () => {
    const c = wizard();
    const data = c.data as unknown as FifthEditionCharacterData;
    data.classes = [{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 3 }];
    data.spellcasting!.spells = [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false, librarySpellId: 'shield', ability: 'cha', fromChoice: { feature: 'feat:magic initiate:magic initiate', option: '' } }];
    renderPage('?show=spells', { ...c, campaignId: 'c1' });
    await ready();
    expect(card('Shield').querySelector('.pp-card-cast')!.textContent).toContain('Magic Initiate');
    expect(card('Shield').querySelector('.pp-card-cast')!.textContent).not.toContain('Wizard');
    expect(card('Shield').querySelector('.pp-tick')).toBeNull();
  });

  it('leaves the casting line off where one class casts everything', async () => {
    renderPage('?show=spells', { ...wizard(), campaignId: null });
    await ready();
    expect(document.querySelector('.pp-card-cast')).toBeNull();
  });

  it('prints a spell a feature gives without a slot, with its source and uses', async () => {
    const c = fifthEditionCharacter({
      characterName: 'Mira', class: 'Wizard', level: 5, classes: [{ name: 'Wizard', level: 5 }], race: 'Tiefling',
      featuresAndTraits: [{ name: 'Infernal Legacy', source: 'Tiefling', level: 1, description: '', origin: { kind: 'species', owner: 'Tiefling' } }],
      spellcasting: { class: 'Wizard', ability: 'Intelligence', slots: {}, spells: [] },
    });
    renderPage('?show=spells', { ...c, campaignId: null });
    await ready();
    expect(card('Hellish Rebuke').querySelector('.pp-card-cast')!.textContent).toContain('Infernal Legacy');
    expect(card('Hellish Rebuke').querySelector('[aria-label="1 uses"]')).not.toBeNull();
    expect(card('Hellish Rebuke').querySelector('.pp-tick')).toBeNull();
    expect(card('Hellish Rebuke').querySelector('.pp-card-cast')!.textContent).toContain('long');
  });

  it('heads a feature’s spell mapped without a level by the library’s, and one nothing knows as other, never as a cantrip', async () => {
    const old = (spell: string) => ({ name: spell, source: { kind: 'feature', name: spell }, modifiers: [{ kind: 'spell', spell, noSlot: true }] });
    const c = fifthEditionCharacter({
      characterName: 'Mira', featuresAndTraits: [{ name: 'Old Legacy', effects: [old('Magic Missile'), old('Old Rite')] }],
      spellcasting: { slots: {}, spells: [] },
    });
    renderPage('?show=spells', { ...c, campaignId: 'c1' });
    await ready();
    await waitFor(() => expect(screen.getAllByRole('heading', { name: '1st level' }).length).toBeGreaterThan(0));
    expect(screen.getAllByRole('heading', { name: 'Other spells' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: 'Cantrips' })).toBeNull();
  });

  it('prints the library\'s price and weight for a thing kept by its plain name, never a magic item\'s', async () => {
    const item = (over: object) => ({ id: 'staff', name: 'Quarterstaff', source: 'srd', gameSystem: null, campaignId: null, baseItemId: null, kind: 'weapon', rarity: null, requiresAttunement: false, costCp: 20, weightLb: 4, properties: [], updatedAt: '2026-12-26', ...over });
    api.listCampaignItems.mockResolvedValue([item({}), item({ id: 'ring', name: 'Odd Ring', kind: 'ring', rarity: 'rare', costCp: 900000 })]);
    renderPage('?show=sheet', { ...wizard(), campaignId: 'c1', data: { ...wizard().data, inventory: [{ name: 'Quarterstaff', equipped: true }, { name: 'Odd Ring' }] } } as never);
    await waitFor(() => expect(document.querySelector('.print-page .pp-inv-value')).toHaveTextContent('2 sp'));
    expect(document.querySelector('.print-root')).not.toHaveTextContent('9000 gp');
  });

  it('finds the text of a cantrip kept as a bare name by its name', async () => {
    api.listCampaignSpells.mockResolvedValue([...LIBRARY, summary({ id: 'bolt', name: 'Fire Bolt', level: 0 })]);
    TEXT.bolt = 'You hurl a mote of fire.';
    renderPage('?show=spells');
    expect(await screen.findAllByText(/You hurl a mote of fire/)).not.toHaveLength(0);
  });

  it('says the sheet’s numbers in a spell’s text, as the Spells tab does', async () => {
    TEXT.shield = 'It regains 1d4 plus your spellcasting ability modifier.';
    renderPage('?show=spells');
    await ready();
    const figure = card('Shield').querySelector('[data-rule-figure]')!;
    expect(figure.textContent!.replace(/\s/g, ' ').trim()).toMatch(/^\(INT \+\d\)$/);
    expect(card('Shield').querySelector('[data-dice-term]')).toHaveTextContent('1d4');
  });

  it('prints a text the server keeps from this reader as a hint, with name and stats, and marks in bold', async () => {
    TEXT.shield = 'A barrier. **At Higher Levels.** It holds longer.';
    renderPage('?show=spells');
    await ready();
    expect(within(card('Glimmerweave')).getByText('Text available to the DM')).toBeInTheDocument();
    expect(card('Glimmerweave').querySelector('.pp-card-line')!.textContent).toBe('illusion');
    expect(within(card('Glimmerweave')).getByRole('img', { name: 'Concentration' })).toBeInTheDocument();
    expect(within(card('Shield')).getByText('At Higher Levels.').tagName).toBe('STRONG');
    expect(document.body.textContent).not.toContain('**');
    // Read through the campaign's spell endpoints, once per linked spell.
    expect(api.getCampaignSpell.mock.calls.map((c) => c[1]).sort()).toEqual(['glimmer', 'mm', 'shield']);
    expect(api.getCampaignSpell.mock.calls.every((c) => c[0] === 'c1')).toBe(true);
    expect(document.querySelector('section[data-print-part="spells"] .pp-title')).toHaveTextContent('Spellbook of Ilsa');
  });

  it('prints the worked-out attacks after the stored ones, with the numbers the sheet shows', async () => {
    const hero = fifthEditionCharacter({
      characterName: 'Brann',
      stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: a === 'strength' ? 16 : 10 }])),
      attacks: [{ name: 'Fist', attackBonus: 5, damageRoll: '1d1+3', damageType: 'bludgeoning' }],
      inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }],
    });
    renderPage('?show=sheet', { ...hero, campaignId: null });
    expect(await screen.findByText('Brann')).toBeInTheDocument();
    const rows = screen.getByRole('heading', { name: 'Attacks' }).nextElementSibling!.querySelectorAll('tbody tr');
    expect([...rows].map((row) => [...row.querySelectorAll('td')].map((td) => td.textContent))).toEqual([
      ['Fist', '+5', '1d1 + 3', '—'],
      ['Shortsword ', '+5', '1d6 + 3', '5 ft'],
      ['Dagger ', '+5', '1d4 + 3', '20/60 ft'],
      ['Off-hand ', '+5', '1d4', '20/60 ft'],
      ['Unarmed Strike', '+5', '4', '5 ft'],
    ]);
    expect([...rows].map((row) => row.querySelector('.pp-facts')?.getAttribute('aria-label'))).toEqual([undefined, 'Finesse, Light', 'Finesse, Light, Thrown', 'Bonus action', undefined]);
  });

  it('keeps a damage typed as words as it stands, and leaves the conditions of the moment off paper', async () => {
    const hero = fifthEditionCharacter({
      characterName: 'Brann', conditions: ['Blinded', 'Charmed'], inventory: [],
      attacks: [{ name: 'Oar', attackBonus: 2, damageRoll: '1d8 (1d10 two-handed)', damageType: 'bludgeoning' }],
    });
    renderPage('?show=sheet', { ...hero, campaignId: null });
    expect(await screen.findByText('1d8 (1d10 two-handed) bludgeoning')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Blinded|Charmed|Conditions/);
  });

  it('prints a caster\'s spells with the sheet unless the sheet alone is asked for', async () => {
    const { unmount } = renderPage('', wizard());
    expect(await screen.findByText('Magic Missile')).toBeInTheDocument();
    unmount();
    renderPage('?show=sheet', wizard());
    await screen.findAllByRole('heading', { name: 'Spellcasting' });
    expect(screen.queryByText('Magic Missile')).toBeNull();
  });

  it('prints a character outside any campaign with the instance’s library', async () => {
    renderPage('?show=spells', { ...wizard(), campaignId: null });
    expect(await screen.findByText('Magic Missile')).toBeInTheDocument();
    expect(api.listCampaignSpells).toHaveBeenCalledWith(null);
  });
});

describe('the sheet’s Print / PDF', () => {
  it('opens the print view in a new tab where the sheet offers it', () => {
    render(<WideSheet character={wizard()} printable />);
    fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
    const link = screen.getByRole('menuitem', { name: 'Print' });
    expect(link).toHaveAttribute('href', '/characters/char-1/print');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('is not there unless offered (a template)', () => {
    render(<WideSheet character={wizard()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sheet menu' }));
    expect(screen.getAllByRole('menuitem').length).toBeGreaterThan(0);
    expect(screen.queryByRole('menuitem', { name: 'Print' })).toBeNull();
  });
});

describe('the print view’s Form PDF', () => {
  it('is offered only when the server has a sheet form', async () => {
    renderPage('?show=sheet');
    expect(await screen.findByText('Ilsa')).toBeInTheDocument();
    await waitFor(() => expect(api.getServerConfig).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  it('fills the server’s form and opens it in the tab opened at the tap', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    doc.getForm().createTextField('CharacterName').addToPage(doc.addPage([300, 300]), { x: 10, y: 10, width: 200, height: 20 });
    const formBytes = await doc.save();
    api.getServerConfig.mockResolvedValue({ uploadLimits: {}, maxUploadBytes: 0, sheetForm: { available: true } });
    api.getSheetForm.mockResolvedValue(formBytes.buffer);
    const tab = { location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    let filled: Blob | null = null;
    URL.createObjectURL = vi.fn((blob: Blob) => { filled = blob; return 'blob:filled'; });
    URL.revokeObjectURL = vi.fn();

    renderPage('?show=sheet');
    fireEvent.click(await screen.findByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /form pdf/i }));
    expect(open).toHaveBeenCalledWith('', '_blank');
    await waitFor(() => expect(tab.location.href).toBe('blob:filled'));
    await screen.findByRole('link', { name: 'Download' });
    const back = await PDFDocument.load(await filled!.arrayBuffer());
    expect(back.getForm().getTextField('CharacterName').getText()).toBe('Ilsa');
    expect(screen.getByRole('link', { name: 'Open the filled form' })).toHaveAttribute('href', 'blob:filled');
    open.mockRestore();
  });

  it('prints a line of ability, save DC and attack for each casting class', () => {
    const c = wizard();
    const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
    const data = c.data as Record<string, unknown>;
    const stats = { ...(data.stats as object), intelligence: stat(18), wisdom: stat(16) };
    const { container, rerender } = render(<PrintSheet character={{ ...c, data: { ...data, stats, level: 6, proficiencyBonus: 3, classes: [{ name: 'Wizard', level: 3 }, { name: 'Cleric', level: 3 }] } as never }} />);
    // With no spells printed the slots stand here, once over both classes.
    expect(container).toHaveTextContent(/Slots 1st/);
    const tiles = [...container.querySelectorAll('.pp-cast-tiles')].map((row) => [...row.children].map((tile) => [...tile.children].map((part) => part.textContent).join(' ')));
    expect(tiles).toEqual([
      ['Class Wizard', 'INT +4', 'Spell Save DC 15', 'Spell Attack +7', 'Prepare 7'],
      ['Class Cleric', 'WIS +3', 'Spell Save DC 14', 'Spell Attack +6', 'Prepare 6'],
    ]);
    rerender(<PrintSheet character={{ ...c, data: { ...data, stats, level: 6, proficiencyBonus: 3, classes: [{ name: 'Wizard', level: 6 }] } as never }} />);
    expect(container.textContent!.match(/Save DC/g)).toHaveLength(1);
  });

  it('prints weapon properties as symbols named under the table, a thrown distance as the range', () => {
    const c = wizard();
    const row = (name: string, properties: string[], more = {}) => ({ name, attackBonus: 5, damageRoll: '1d6', damageType: 'piercing', range: 5, properties, ...more });
    const { container } = render(<PrintSheet character={c} derived={[row('Javelin', ['thrown 30/120']), row('Hooked spear', ['versatile', 'barbed'], { notes: 'Light, finesse.' }), row('Old axe', [], { notes: 'Light, chipped.' })] as never} />);
    const cells = [...container.querySelectorAll('.pp-values tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent!.trim()));
    const named = (name: string) => [...container.querySelectorAll('.pp-values tbody tr')].find((tr) => tr.textContent!.includes(name))!.querySelector('.pp-facts')?.getAttribute('aria-label');
    expect([named('Javelin'), named('Hooked spear'), named('Old axe')]).toEqual(['Thrown', 'Versatile, Light, Finesse', undefined]);
    expect(cells.find((r) => r[0] === 'Javelin')![3]).toBe('30/120 ft');
    expect(cells.some((r) => r[0]!.includes('Barbed'))).toBe(true);
    expect(cells.some((r) => r[0]!.includes('Light, chipped.'))).toBe(true);
    expect([...container.querySelectorAll('.pp-values ~ .pp-marks > span')].map((s) => s.textContent)).toEqual(['Piercing', 'Thrown', 'Versatile', 'Light', 'Finesse']);
  });

  it('marks a proficient skill with a dot and an expert one with a square, each row bold', () => {
    const c = wizard();
    const { container } = render(<PrintSheet character={{ ...c, data: { ...c.data, skills: { arcana: { proficient: true, expertise: true }, history: { proficient: true } } } as never }} />);
    const row = (name: string) => [...container.querySelectorAll('.pp-checklist li')].find((li) => li.textContent!.startsWith(name))!;
    expect(['Arcana', 'History', 'Stealth'].map((name) => [row(name).querySelector('.pp-mark i')!.getAttribute('data-on'), row(name).hasAttribute('data-trained')])).toEqual([['expert', true], ['on', true], [null, false]]);
  });
});

describe('page one of the printed sheet', () => {
  const printed = (over: Partial<FifthEditionCharacterData>) =>
    render(<PrintSheet character={fifthEditionCharacter({ class: 'Fighter', level: 5, conditions: ['Blinded'], ...over })} derived={[]} linked={[]} art={false} paper="a4" />).container;
  const rows = (container: HTMLElement) => Object.fromEntries([...container.querySelectorAll('.pp-feats li')].map((li) => [li.querySelector('.pp-feat-name')!.textContent, li.querySelector('.pp-field')!]));

  it('gives every feature a row, with its field where there is something to fill in', () => {
    const container = printed({
      featuresAndTraits: [
        { name: 'Ember Breath', description: '', uses: { max: 3, used: 2, recharge: 'short' } },
        { name: 'Mending Well', description: '', pool: { max: 25, used: 5, recharge: 'long' } },
        { name: 'Foreseen Rolls', description: '', foretold: { count: 2 } },
        { name: 'Grand Foresight', description: '', foretold: { count: 3 } },
        { name: 'Night Manners', description: 'You have advantage on saves against coughs. The longer rule stands on the later page.' },
      ],
    });
    const field = rows(container);
    // Empty on paper, whatever is spent today.
    expect(field['Ember Breath']!.querySelectorAll('.pp-circles i')).toHaveLength(3);
    expect(field['Ember Breath']).toHaveTextContent('short');
    expect(field['Mending Well']).toHaveTextContent('of 25');
    expect(field['Mending Well']!.querySelector('.pp-write')).not.toBeNull();
    expect(field['Foreseen Rolls']!.querySelectorAll('.pp-write')).toHaveLength(2);
    expect(field['Grand Foresight']!.querySelectorAll('.pp-write')).toHaveLength(3);
    expect(field['Night Manners']).toBeEmptyDOMElement();
    expect(field['Night Manners']!.nextElementSibling).toHaveTextContent('You have advantage on saves against coughs.');
    // What page one says whole is not said again; what has a text is.
    const later = [...container.querySelectorAll('.pp-text')].map((p) => p.textContent).filter(Boolean);
    expect(later).toEqual([expect.stringContaining('Night Manners')]);
  });

  it('gives the uses the app counts nowhere their circle, Mystic Arcanum its levels and Ki its save DC', () => {
    const field = rows(printed({
      class: 'Warlock',
      level: 13,
      classes: [{ name: 'Warlock', level: 13 }],
      proficiencyBonus: 5,
      stats: { wisdom: { score: 16, modifier: 3 } } as FifthEditionCharacterData['stats'],
      featuresAndTraits: ['Stroke of Luck', 'Divine Intervention', 'Mystic Arcanum', 'Ki'].map((name) => ({ name, description: '' })),
    }));
    expect(field['Stroke of Luck']!.querySelectorAll('.pp-circles i')).toHaveLength(1);
    expect(field['Stroke of Luck']).toHaveTextContent('short');
    expect(field['Divine Intervention']).toHaveTextContent('7 days');
    expect(field['Mystic Arcanum']!.textContent).toMatch(/^6th .*7th /);
    expect(field['Mystic Arcanum']).not.toHaveTextContent('8th');
    expect(field['Ki']).toHaveTextContent('DC 16');
  });

  it('says short for uses a class level gives back in a short rest', () => {
    const bard = (level: number) => rows(printed({
      class: 'Bard',
      level,
      classes: [{ name: 'Bard', level }],
      featuresAndTraits: [{ name: 'Bardic Inspiration', description: '', uses: { max: 4, used: 0, recharge: 'long' } }],
    }))['Bardic Inspiration']!.textContent;
    // Font of Inspiration, from level 5.
    expect(bard(4)).toContain('long');
    expect(bard(5)).toContain('short');
  });

  it('gives each class its own hit die and as many circles as it has levels', () => {
    const container = printed({
      class: 'Paladin',
      level: 12,
      classes: [{ name: 'Paladin', level: 7 }, { name: 'Sorcerer', level: 5 }],
      hitDice: [{ die: 'd10', maximum: 7, remaining: 7, class: 'Paladin' }, { die: 'd6', maximum: 5, remaining: 5, class: 'Sorcerer' }],
    });
    expect(container.querySelector('[aria-label="7 hit dice"]')!.parentElement).toHaveTextContent(/d10.*Paladin/);
    expect(container.querySelector('[aria-label="5 hit dice"]')!.parentElement).toHaveTextContent(/d6.*Sorcerer/);
    // The head line: each class a part of its own, with its symbol; a class without one gets the general one.
    const parts = [...container.querySelectorAll('.pp-subtitle .pp-parts > span')].filter((part) => /Paladin|Sorcerer/.test(part.textContent!));
    expect(parts.map((part) => part.textContent!.trim())).toEqual(['Paladin 7', 'Sorcerer 5']);
    expect(parts.map((part) => part.querySelectorAll('img, svg').length)).toEqual([1, 1]);
  });

  it('sets the fight’s lines as the Skills: a row each, its symbol first, then the name', () => {
    const container = printed({
      classes: [{ name: 'Paladin', level: 7 }, { name: 'Sorcerer', level: 5 }],
      hitDice: [{ die: 'd10', maximum: 7, remaining: 7, class: 'Paladin' }, { die: 'd6', maximum: 5, remaining: 5, class: 'Sorcerer' }],
    });
    const rows = [...container.querySelector('.pp-crow')!.parentElement!.children];
    expect(rows.slice(0, 5).map((row) => row.children[1]!.textContent)).toEqual(['Hit dice d10', 'Hit dice d6', 'Death saves', 'Exhaustion', 'Inspiration']);
    expect(rows.every((row) => row.children[0]!.matches('img, svg, :has(img, svg)'))).toBe(true);
    // Whose dice they are, with the class's symbol.
    expect(rows.slice(0, 2).map((row) => [row.lastElementChild!.textContent, row.lastElementChild!.querySelectorAll('img, svg').length])).toEqual([['Paladin', 1], ['Sorcerer', 1]]);
  });

  it('sets several traits of a tile as a list, a single one from the left once it is long', () => {
    const container = printed({ personality: { traits: '- I hum.\n\n• I count steps.', ideals: 'Charity.', bonds: 'x '.repeat(80), flaws: '' } });
    const [traits, ideals, bonds] = [...container.querySelectorAll('.pp-quad .pp-text')];
    expect([...traits!.children].map((entry) => [entry.tagName, entry.textContent])).toEqual([['LI', 'I hum.'], ['LI', 'I count steps.']]);
    expect(ideals!.querySelector('li')).toBeNull();
    expect(ideals).not.toHaveAttribute('data-long');
    expect(bonds).toHaveAttribute('data-long');
  });

  it('keeps a text in another script, though its short line says no more of it in Latin letters', () => {
    const container = printed({ featuresAndTraits: [{ name: 'Old Oath', description: 'Первое слово. Второе предложение длиннее.' }] });
    expect([...container.querySelectorAll('.pp-text')].map((p) => p.textContent).join()).toContain('Второе предложение');
  });

  it('lists a species’ spells under Feats and traits where no spellbook prints, with the rest that gives the use back', () => {
    const container = printed({ race: 'Tiefling', featuresAndTraits: [{ name: 'Infernal Legacy', description: '', origin: { kind: 'species', owner: 'Tiefling' } }] });
    const field = rows(container);
    expect(field['Hellish Rebuke']!.querySelectorAll('.pp-circles i')).toHaveLength(1);
    expect(field['Hellish Rebuke']).toHaveTextContent('long');
    expect(field['Thaumaturgy']).toBeEmptyDOMElement();
  });

  it('keeps a Spellcasting text the player typed', () => {
    const container = printed({ class: 'Wizard', classes: [{ name: 'Wizard', level: 5 }], featuresAndTraits: [{ name: 'Spellcasting', description: 'My own way with the weave.' }], spellcasting: { class: 'Wizard', ability: 'intelligence', spells: [] } as unknown as FifthEditionCharacterData['spellcasting'] });
    expect(container.textContent).toContain('My own way with the weave.');
  });

  it('prints the speed without the conditions and exhaustion of the day, which paper leaves blank', () => {
    const container = printed({ speed: 30, baseSpeed: 30, speedMode: 'computed', race: 'Human', conditions: ['Grappled', 'Restrained', 'Prone'], exhaustionLevel: 5 });
    const speed = [...container.querySelectorAll('.pp-tile')].find((tile) => tile.querySelector('.pp-label')!.textContent === 'Speed')!;
    expect(speed.querySelector('.pp-tile-value')!.textContent).toBe('30 ft');
  });

  // The app counts a row's charges once, whatever its quantity (rules/itemUse.ts chargesOf): paper shows what it allows.
  it('gives a row of several wands one set of circles', () => {
    const container = printed({ inventory: [{ name: 'Wand of Sparks', quantity: 3, charges: { max: 7, used: 0, recharge: 'dawn' } }] as FifthEditionCharacterData['inventory'] });
    expect(container.querySelectorAll('[aria-label="7 charges"]')).toHaveLength(1);
  });

  it('gives an item with charges its circles and leaves out what is used up', () => {
    const container = printed({
      inventory: [
        { name: 'Wand of Sparks', quantity: 1, charges: { max: 7, used: 3, recharge: 'dawn' } },
        { name: 'Staff of Many', quantity: 1, charges: { max: 50, used: 0, recharge: 'dawn' } },
        { name: 'Empty Flask', quantity: 0 },
      ] as FifthEditionCharacterData['inventory'],
    });
    expect(container.querySelector('[aria-label="7 charges"]')!.children).toHaveLength(7);
    expect(container.textContent).toContain('of 50');
    expect(container.textContent).not.toContain('Empty Flask');
    expect(container.textContent).not.toContain('x 0');
  });

  it('puts race, class and the rest on one line and leaves fields to write into', () => {
    const container = printed({ race: 'Human', background: 'Acolyte', alignment: 'Neutral', playerName: 'Sam', experiencePoints: 6500, hp: { current: 12, maximum: 44, temporary: 5 }, hitDice: [{ die: 'd10', maximum: 5, remaining: 1, class: 'Fighter' }] });
    expect([...container.querySelectorAll('.pp-subtitle .pp-parts > span')].map((part) => part.textContent!.trim())).toEqual(['Level 5', 'Human', 'Fighter', 'Acolyte', 'Neutral', 'XP 6500']);
    expect(container.querySelector('.pp-title .pp-player')).toHaveTextContent(/^Sam$/);
    expect([...container.querySelectorAll('.pp-subtitle .pp-parts > span')].slice(1, 4).map((part) => part.querySelectorAll('img, svg').length)).toEqual([1, 1, 1]);
    const tiles = [...container.querySelectorAll('.pp-tile')];
    expect(tiles.find((t) => t.textContent!.startsWith('Hit Points'))).toHaveTextContent(/^Hit Pointsof 44Temp$/);
    expect(container.querySelector('[aria-label="5 hit dice"]')!.children).toHaveLength(5);
    expect(container.querySelector('[aria-label="6 levels of exhaustion"]')!.children).toHaveLength(6);
    expect(container.querySelector('[aria-label="1 inspiration"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Blinded');
  });
});

describe('the printed equipment', () => {
  const carrying = (inventory: unknown[], more: object = {}) => ({ ...wizard(), data: { inventory, ...more } }) as unknown as Character;

  /** The pages of the equipment alone; `write`: with room to write by hand. */
  const pagesOf = (character: Character, write = false, linked?: unknown[], texts?: string[]) =>
    render(<PrintPages groups={[equipmentSection(character, linked as never, texts, write).blocks]} art={false} paper="a4" />).container;
  const things = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('.pp-inv-item:not(.pp-blank, .pp-treasure), [data-item-card]:not(:has(.pp-name-space)), .pp-gear-item:has(.pp-inv-name)')];
  /** The name alone, without the second line a row has under it. */
  const nameIn = (thing: Element) => {
    const name = thing.querySelector('.pp-inv-name, .pp-card-name')!.cloneNode(true) as Element;
    name.querySelectorAll('.pp-inv-n, .pp-inv-about').forEach((under) => under.remove());
    return name.textContent!.trim();
  };
  const thing = (container: HTMLElement, name: string) => things(container).find((found) => nameIn(found) === name)!;
  const details = (container: HTMLElement, name: string) =>
    thing(container, name).querySelector('.pp-card-facts, .pp-gear-about') ?? thing(container, name);
  const groups = (container: HTMLElement) => [...container.querySelectorAll('h3.pp-sub')].map((head) => head.textContent);

  it('lists every item in one place: its group, a circle to tick where one belongs, never a filled one', () => {
    const container = pagesOf(carrying([
      { name: 'Rope' },
      { name: 'Gold bar', kind: 'trade' },
      { name: 'Potion of Healing', kind: 'potion', quantity: 4 },
      { name: 'Oil', kind: 'potion', quantity: 6 },
      { name: 'Ring of Jumping', kind: 'ring', attuned: true, rarity: 'rare' },
      { name: 'Ioun Stone', kind: 'wondrous', requiresAttunement: true },
      { name: 'Longsword', kind: 'weapon', equipped: true },
      { name: 'Dagger', equippable: true, weight: 1, quantity: 2 },
    ], { treasure: 'A silver locket.' }));
    expect(groups(container)).toEqual(['Weapons and Armor', 'Potions and Scrolls', 'Magic Items', 'Gear', 'Treasure']);
    expect(things(container).map(nameIn)).toEqual(['Longsword', 'Dagger x 2', 'Potion of Healing', 'Oil x 6', 'Ring of Jumping', 'Ioun Stone', 'Rope', 'Gold bar']);
    const ticked = (label: string) => things(container).filter((found) => found.querySelector(`[aria-label="1 ${label}"]`)).map(nameIn);
    expect(ticked('equipped')).toEqual(['Longsword', 'Dagger x 2', 'Ring of Jumping']);
    expect(ticked('attuned')).toEqual(['Ring of Jumping', 'Ioun Stone']);
    // Up to four pieces are circles in the first column, more a box for the number left.
    expect(thing(container, 'Potion of Healing').querySelector('.pp-inv-tick [aria-label="4 left"]')).not.toBeNull();
    expect(thing(container, 'Oil x 6').querySelector('.pp-inv-tick .pp-write')).not.toBeNull();
    expect([...container.querySelectorAll('.pp-inv-head > span')].map((cell) => cell.textContent!.trim())).toEqual([
      'Equipped', 'Item', 'One-handed', 'Two-handed', 'Properties', 'AC', 'Value', 'Weight', 'Used', 'Item', 'Effect', 'Value', 'Weight',
      'Item', 'Value', 'Weight', 'Item', 'Value', 'Weight',
    ]);
    expect(container).toHaveTextContent('Up to 3 attuned');
    expect(container).toHaveTextContent('2 lb');
    const text = container.textContent!;
    expect(text.indexOf('Treasure')).toBeLessThan(text.indexOf('A silver locket.'));
  });

  it('gives each value of a row a column of its own, a die in the column of the hands that swing it', () => {
    const container = pagesOf(carrying([
      { name: 'Longsword', kind: 'weapon', equipped: true },
      { name: 'Greatsword', kind: 'weapon' },
      { name: 'Dagger', kind: 'weapon' },
      { name: 'Hooked chain', kind: 'weapon', damage: '1d4 sonic' },
      { name: 'Antitoxin', kind: 'potion', value: 50 },
    ]));
    const slot = (name: string, column: string) => thing(container, name).querySelector(`.pp-inv-${column}`)!;
    const types = (name: string, column: string) => [...slot(name, column).querySelectorAll('[data-damage]')].map((mark) => mark.getAttribute('aria-label'));
    expect(slot('Longsword', 'one')).toHaveTextContent('1d8');
    expect(slot('Longsword', 'two')).toHaveTextContent('1d10');
    expect(types('Longsword', 'two')).toEqual(['Slashing']);
    expect(slot('Greatsword', 'one')).toBeEmptyDOMElement();
    expect(slot('Greatsword', 'two')).toHaveTextContent('2d6');
    expect(slot('Dagger', 'two')).toBeEmptyDOMElement();
    expect(slot('Hooked chain', 'one').querySelector('.pp-inv-typed')).toHaveTextContent('1d4 sonic');
    expect(types('Hooked chain', 'one')).toEqual([]);
    expect(slot('Antitoxin', 'value')).toHaveTextContent('50 gp');
    expect(slot('Antitoxin', 'effect')).toBeEmptyDOMElement();
    // The columns say the hands: their two words are no symbols in the table.
    expect(container.querySelector('.pp-inv-props [aria-label*="Versatile"], .pp-inv-props [aria-label*="Two-handed"]')).toBeNull();
  });

  it('keeps a worded property and a note under the name, and leaves the weight column out without weights', () => {
    const inventory = [{ name: 'Sling', kind: 'weapon', weight: 1, notes: 'A gift.', damage: '1d4 bludgeoning', properties: ['ammunition 30/120'] }];
    const under = pagesOf(carrying(inventory)).querySelector('.pp-inv-item .pp-inv-n');
    expect(under).toHaveTextContent(/ammunition 30\/120.*A gift\./i);
    cleanup();
    const bare = pagesOf({ ...carrying(inventory), campaign: { trackEncumbrance: false } } as unknown as Character);
    expect(bare.querySelector('.pp-inv-weight')).toBeNull();
    expect([...bare.querySelectorAll('.pp-inv-head > span')].map((cell) => cell.textContent)).not.toContain('Weight');
  });

  it('gives a blank sheet the column heads and no legend', () => {
    const { container } = render(<BlankEquipment />);
    expect([...container.querySelectorAll('.pp-inv-head[data-table="weapons"] > span')].map((cell) => cell.textContent!.trim()))
      .toEqual(['Equipped', 'Item', 'One-handed', 'Two-handed', 'Properties', 'AC', 'Value', 'Weight']);
    expect(container.querySelector('.pp-inv-legend')).toBeNull();
  });

  const scroll = { id: 'scroll', name: 'Spell Scroll', kind: 'scroll', rarity: 'common', requiresAttunement: false };
  it('never prints a mundane thing\'s long text, not its later paragraphs either', () => {
    const flask = { id: 'flask', name: 'Flask', kind: 'gear', rarity: null, requiresAttunement: false };
    const text = `First. ${'Long. '.repeat(100)}\n\nSecond paragraph.`;
    const container = pagesOf(carrying([{ name: 'Flask', consumable: true, libraryItemId: 'flask' }]), false, [flask], [text]);
    expect(things(container)).toHaveLength(1);
    expect(container.textContent).not.toContain('Second paragraph.');
  });

  it('goes on with a long text in rows of its own, the name and the values once', () => {
    const text = `${'Long. '.repeat(90)}\n\n${'More. '.repeat(90)}`;
    const container = pagesOf(carrying([{ name: 'Spell Scroll', kind: 'scroll', value: 75 }]), false, [scroll], [text]);
    expect(container.querySelectorAll('[data-went-on]')).toHaveLength(1);
    expect(container.querySelectorAll('.pp-inv-tick .pp-circles')).toHaveLength(1);
    expect(container.textContent!.match(/75 gp/g)).toHaveLength(1);
    expect(container.textContent!.match(/More\./g)).toHaveLength(90);
  });

  it('leaves what follows a long first scroll to the next page instead of taking it all there', () => {
    const things = carrying([{ name: 'Rope' }, { name: 'Spell Scroll', kind: 'scroll' }, { name: 'Potion A', kind: 'potion' }]);
    const parts = (text: string) => equipmentSection(things, [null, scroll as never, null], [null, text, null], true).blocks.filter((block) => isValidElement(block) && /Spell Scroll|Potion A/.test(renderToStaticMarkup(<>{block as ReactNode}</>)));
    expect(parts('Short.')).toHaveLength(1);
    expect(parts('Long. '.repeat(120))).toHaveLength(2);
  });

  it('names the spell picked onto a scroll where its name does not', () => {
    const scroll = { name: 'Spell Scroll', kind: 'scroll', scroll: { spell: 'Fireball', level: 3 } };
    expect(nameIn(things(pagesOf(carrying([scroll])))[0]!)).toBe('Spell Scroll');
    expect(things(pagesOf(carrying([scroll])))[0]!.textContent).toContain('Fireball');
  });

  it('is headed Inventory, as the app\'s tab is, on a next page too', () => {
    const { blocks, heads } = equipmentSection(carrying([{ name: 'Rope' }]), undefined, undefined, true);
    const title = (node: unknown) => render(<>{node as ReactNode}</>).container.querySelector('h2')!.textContent;
    expect(title(blocks[0])).toBe('Inventory');
    expect(title(heads.get(blocks[1]!))).toBe('Inventory continued');
  });

  it('keeps the pieces to tick of ammunition that stands with the weapons', () => {
    const container = pagesOf(carrying([{ name: 'Arrows', quantity: 8, equipped: true }]));
    expect(thing(container, 'Arrows').querySelector('.pp-inv-tick [aria-label="1 equipped"]')).not.toBeNull();
    expect(details(container, 'Arrows').querySelector('[aria-label="8 left"]')).not.toBeNull();
  });

  it('sets Gear two to a row under its own column heads', () => {
    const gear = ['Rope', 'Torch', 'Bedroll', 'Mess kit', 'Tinderbox', 'Rations', 'Waterskin'].map((name) => ({ name, weight: 1 }));
    const container = pagesOf(carrying([...gear, { name: 'Lantern', notes: 'Dented.' }]));
    const rows = [...container.querySelectorAll('.pp-gear:not(.pp-gear-head)')].map((row) => [...row.querySelectorAll('.pp-gear-item')].map(nameIn));
    expect(rows).toEqual([['Rope', 'Torch'], ['Bedroll', 'Mess kit'], ['Tinderbox', 'Rations'], ['Waterskin', 'Lantern']]);
    expect(details(container, 'Lantern')).toHaveTextContent('Dented.');
    expect(container.querySelectorAll('.pp-gear-head .pp-inv-head')).toHaveLength(2);
  });

  it('takes a thing with a very long note out of the two columns, in pieces a page can part', () => {
    const notes = [1, 2, 3].map((n) => `Part ${n}. ${'A line of the notes. '.repeat(30)}`).join('\n\n');
    const container = pagesOf(carrying([{ name: 'Rope' }, { name: 'Field notes', notes, weight: 1 }, { name: 'Torch' }]));
    expect([...container.querySelectorAll('.pp-gear-item .pp-inv-name')].map((name) => name.textContent!.trim())).toEqual(['Rope', 'Torch']);
    const pieces = [...container.querySelectorAll('.pp-gear-long')];
    expect(pieces).toHaveLength(3);
    expect(pieces.every((piece) => piece.classList.contains('print-keep'))).toBe(true);
    expect(pieces.map((piece) => piece.querySelector('.pp-inv-name')?.textContent!.trim())).toEqual(['Field notes', undefined, undefined]);
    expect(pieces.map((piece) => piece.textContent!.match(/Part \d/)![0])).toEqual(['Part 1', 'Part 2', 'Part 3']);
  });

  it('says what the Inventory tab says of a thing, and its price', () => {
    const container = pagesOf(carrying([
      { name: 'Longsword', equipped: true, value: 15 },
      { name: 'Chain Mail', equipped: true },
      { name: 'Plate', kind: 'armor', subtype: 'heavy', armor: { kind: 'heavy', base: 18 } },
      { name: 'Warhammer', kind: 'weapon', subtype: 'Martial Melee Weapons' },
      { name: 'Cloak of Protection', kind: 'wondrous', acBonus: 1, requiresAttunement: true, attuned: true },
      { name: 'Wand of Magic Missiles', kind: 'wand', charges: { max: 7, used: 2, recharge: 'dawn', rechargeRoll: '1d6+1' } },
      { name: 'Silver mirror', value: 5 },
      { name: 'Potion of Healing', useRoll: '2d4+2', heals: true },
    ], { attacks: [{ name: 'Longsword', damageRoll: '1d8+4', damageType: 'slashing' }] }));
    const of = (name: string) => details(container, name);
    // The type and the property are their symbols alone, named under the group.
    expect(of('Longsword')).toHaveTextContent('+ 4');
    expect(of('Longsword')).not.toHaveTextContent(/slashing|Versatile/i);
    expect(of('Longsword').querySelector('.pp-inv-value')).toHaveTextContent('15 gp');
    expect(of('Chain Mail').querySelector('.pp-inv-ac')).toHaveTextContent('16');
    expect(of('Plate')).toHaveTextContent('Heavy');
    expect(of('Plate').querySelector('.pp-inv-ac')).toHaveTextContent('18');
    expect(of('Warhammer')).toHaveTextContent('Martial');
    expect(of('Cloak of Protection')).toHaveTextContent('AC +1');
    expect(of('Cloak of Protection')).not.toHaveTextContent('lb');
    expect(of('Wand of Magic Missiles').querySelector('[aria-label="7 charges"]')).not.toBeNull();
    expect(of('Wand of Magic Missiles')).toHaveTextContent(/Recharge .* at dawn/);
    expect(of('Silver mirror')).toHaveTextContent('5 gp');
    expect(of('Potion of Healing').querySelector('[aria-label="healing"]')).not.toBeNull();
  });

  it('names under the weapons every damage type and property their rows and cards show, each once', () => {
    const legend = (inventory: unknown[], attacks: unknown[] = []) =>
      [...pagesOf(carrying(inventory, { attacks }), true).querySelectorAll('p.pp-marks > span')].map((mark) => mark.textContent);
    expect(legend([{ name: 'Longsword', kind: 'weapon' }, { name: 'Shortsword', kind: 'weapon' }, { name: 'Dagger', kind: 'weapon' }, { name: '+1 Longsword', kind: 'weapon', rarity: 'uncommon' }], [
      { name: 'Longsword', damageRoll: '1d8+3', damageType: 'slashing' },
      { name: 'Shortsword', damageRoll: '1d6+3', damageType: 'piercing' },
      { name: 'Dagger', damageRoll: '1d4+3', damageType: 'piercing' },
      { name: '+1 Longsword', damageRoll: '1d8+4', damageType: 'slashing' },
    ])).toEqual(['Slashing', 'Piercing', 'Finesse', 'Light', 'Thrown', 'Versatile']);
    expect(legend([{ name: 'Rope' }, { name: 'Shield', kind: 'shield' }])).toEqual([]);
  });

  it('drops of a common potion\'s text the sentence that only repeats its dice', () => {
    const potion = { name: 'Potion of Healing', kind: 'potion', libraryItemId: 'p', useRoll: '2d4+2', heals: true };
    const linked = { id: 'p', name: 'Potion of Healing', kind: 'potion', rarity: 'common', requiresAttunement: false };
    const container = pagesOf(carrying([potion]), false, [linked], ['You regain 2d4 + 2 hit points. Drinking it takes an action.']);
    expect(container).toHaveTextContent('Drinking it takes an action.');
    expect(container).not.toHaveTextContent('You regain');
  });

  it('keeps a text in the item\'s own cell, and says a used-up weapon\'s hands where no column does', () => {
    const linked = [{ id: 'p', name: 'Odd Brew', kind: 'potion', rarity: 'uncommon', requiresAttunement: false }, null, null];
    const container = pagesOf(carrying([
      { name: 'Odd Brew', kind: 'potion', libraryItemId: 'p' },
      { name: 'Fire lance', kind: 'weapon', damage: '1d10 fire', properties: ['two-handed'], consumable: true },
      { name: 'Healing charm', equipped: true, useRoll: '1d4', heals: true },
    ]), false, linked, ['It tastes of iron.']);
    expect(thing(container, 'Odd Brew').querySelector('.pp-inv-name')).toHaveTextContent('It tastes of iron.');
    expect(thing(container, 'Fire lance').querySelector('[aria-label*="Two-handed"]')).not.toBeNull();
    // Dice of a thing that is no weapon stand under its name, in no hand's column.
    expect(thing(container, 'Healing charm').querySelector('.pp-inv-one')).toBeEmptyDOMElement();
    expect(thing(container, 'Healing charm').querySelector('.pp-inv-n')).toHaveTextContent('1d4');
  });

  it('gives every thing its price, the library\'s where the sheet has none', () => {
    const linked = [{ id: 'p', name: 'Odd Brew', kind: 'potion', rarity: 'uncommon', requiresAttunement: false }, null];
    const container = pagesOf(carrying([
      { name: 'Odd Brew', kind: 'potion', libraryItemId: 'p', value: 50 },
      { name: 'Lucky Charm', kind: 'wondrous', value: 25 },
      { name: 'Lantern', libraryItemId: 'l', weight: 2 },
    ]), false, [...linked, { id: 'l', name: 'Lantern', kind: 'gear', rarity: null, requiresAttunement: false, costCp: 500 }], ['It tastes of iron.']);
    expect(thing(container, 'Lantern')).toHaveTextContent('5 gp');
    expect(thing(container, 'Odd Brew')).toHaveTextContent('50 gp');
    expect(thing(container, 'Odd Brew')).toHaveTextContent('It tastes of iron.');
    expect(thing(container, 'Lucky Charm')).toHaveTextContent('25 gp');
  });

  it('prints the text of a library potion, wand or ring without a rarity, and none of a plain thing', () => {
    const rows = [['Odd Brew', 'potion'], ['Odd Stick', 'wand'], ['Odd Band', 'ring'], ['Rope', 'gear']] as const;
    const linked = rows.map(([name, kind]) => ({ id: name, name, kind, rarity: null, requiresAttunement: false }));
    const container = pagesOf(carrying(rows.map(([name, kind]) => ({ name, kind, libraryItemId: name }))), false, linked, rows.map(([name]) => `${name} hums.`));
    for (const name of ['Odd Brew', 'Odd Stick', 'Odd Band']) expect(thing(container, name)).toHaveTextContent(`${name} hums.`);
    expect(thing(container, 'Rope')).not.toHaveTextContent('hums');
  });

  it('keeps a sentence of a common potion that says more than the hit points it gives', () => {
    const potion = { name: 'Bad Brew', kind: 'potion', libraryItemId: 'p', useRoll: '1d4', heals: true };
    const linked = { id: 'p', name: 'Bad Brew', kind: 'potion', rarity: 'common', requiresAttunement: false };
    const container = pagesOf(carrying([potion]), false, [linked], ['You regain 1d4 hit points but are poisoned for 1 hour.']);
    expect(container).toHaveTextContent('but are poisoned for 1 hour.');
  });

  it('never stands the column heads twice over a group that a next page takes', () => {
    const potion = (name: string) => ({ name, kind: 'potion' });
    const { blocks, heads } = equipmentSection(carrying([{ name: 'Charm', kind: 'wondrous' }, potion('Potion A'), potion('Potion B')]), undefined, undefined, false);
    const heading = (node: unknown) => (isValidElement(node) ? render(<>{node}</>).container.querySelectorAll('.pp-inv-head').length : 0);
    const own = blocks.filter((block) => heading(block) > 0);
    expect(own.length).toBeGreaterThan(0);
    for (const block of own) expect(heading(block) + heading(heads.get(block))).toBe(1);
  });

  it('moves a Treasure that no longer fits to the next page as one block', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('pp-room')) return 200;
      const of: Record<string, number> = { 'block-0': 60, 'head-1': 20, 'row-1-0': 30, 'row-1-1': 30, 'fill-1': 100, 'line-1': 100 };
      return of[this.dataset.measure ?? ''] ?? 0;
    });
    const share = { fill: <i className="more" />, head: <h3>Treasure</h3>, rows: [<p key="a">locket</p>, <p key="b">map</p>], line: <hr />, min: 6 };
    const { container } = render(<PrintPages groups={[[<div key="x">gear</div>, share]]} art={false} paper="a4" />);
    const pages = [...container.querySelectorAll('section.print-page')];
    expect(pages).toHaveLength(2);
    expect(pages[0]!.textContent).not.toMatch(/Treasure|locket|map/);
    expect(pages[1]!.textContent).toMatch(/Treasure.*locket.*map/);
    expect(pages[1]!.querySelectorAll('hr').length).toBeGreaterThanOrEqual(6);
    vi.restoreAllMocks();
  });

  it('leaves at least two empty magic item cards, and four cards in all', () => {
    const wondrous = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `Charm ${i + 1}`, kind: 'wondrous' }));
    const cards = (count: number) => {
      const found = [...pagesOf(carrying(wondrous(count)), true).querySelectorAll('[data-item-card]')];
      return [found.filter((card) => !card.querySelector('.pp-name-space')).length, found.filter((card) => card.querySelector('.pp-name-space')).length];
    };
    expect([0, 1, 5, 12].map(cards)).toEqual([[0, 4], [1, 4], [5, 2], [12, 2]]);
  });

  it('gives Weapons and Armor five rows at least, and always two empty ones', () => {
    const weapons = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `Blade ${i + 1}`, kind: 'weapon' }));
    const empty = (count: number) => pagesOf(carrying(weapons(count)), true).querySelectorAll('.pp-inv-item.pp-blank:has([aria-label="1 equipped"])').length;
    expect([0, 1, 3, 4, 9].map(empty)).toEqual([5, 4, 2, 2, 2]);
  });

  it('gives a sheet with nothing on it every group to write in, the Treasure six lines at least, and none of it without the room', () => {
    const bare = carrying([]);
    const written = pagesOf(bare, true);
    expect(groups(written)).toEqual(['Weapons and Armor', 'Potions and Scrolls', 'Magic Items', 'Gear', 'Treasure']);
    expect(written.querySelectorAll('.pp-treasure:not(.pp-inv-head)')).toHaveLength(6);
    expect(written.querySelectorAll('.pp-gear.pp-blank').length).toBeGreaterThanOrEqual(3);
    expect(written.querySelector('p.pp-marks')).toBeNull();
    cleanup();
    const plain = pagesOf(bare);
    expect(plain).toHaveTextContent('None recorded');
    expect(plain.querySelector('.pp-blank, .pp-name-space, .pp-treasure')).toBeNull();
  });

  it('stands a thing that is not identified where its look puts it, with nothing that tells it is magic', () => {
    const container = pagesOf(carrying([{ name: 'Carved stick', kind: 'wand', libraryItemId: 'plain' }]));
    expect(groups(container)).toEqual(['Gear']);
    expect(container.querySelector('[data-item-card]')).toBeNull();
  });

  it('never stands a group head over less than two rows in the block that carries it', () => {
    const { blocks } = equipmentSection(carrying([{ name: 'Longsword', equipped: true }, { name: 'Rope' }]), undefined, undefined, true);
    const heads = blocks.filter(isValidElement).map((block) => render(<>{block}</>).container).filter((block) => block.querySelector('h3.pp-sub'));
    expect(heads.length).toBeGreaterThan(2);
    for (const block of heads) expect(block.querySelectorAll('.pp-inv-item, .pp-gear, [data-item-card]').length).toBeGreaterThanOrEqual(2);
  });

  it('lists forty things each once', () => {
    const names = Array.from({ length: 40 }, (_, i) => `Trinket ${i + 1}`);
    const container = pagesOf(carrying(names.map((name) => ({ name }))), true);
    expect(things(container).map(nameIn)).toEqual(names);
  });

  it('prints a magic item\'s text only as the server gives it to this reader, and a mundane one\'s never', async () => {
    const summaryOf = (id: string, name: string, rarity: string | null, kind = 'wondrous') => ({ id, name, source: 'srd', campaignId: null, baseItemId: null, kind, rarity, requiresAttunement: false, updatedAt: '2026-12-26T00:00:00.000Z' });
    const library = [summaryOf('cloak', 'Cloak of Protection', 'uncommon'), summaryOf('lamp', 'Glimmer Lamp', 'rare'), summaryOf('rope', 'Rope', null, 'gear')];
    const texts: Record<string, string | null> = { cloak: 'You gain a bonus to saving throws.', lamp: null, rope: `A rope has two hit points. ${'Long. '.repeat(100)}\n\nIt holds two hit points more.` };
    api.listCampaignItems.mockResolvedValue(library);
    api.getCampaignItem.mockImplementation(async (_c: string, id: string) => ({ ...library.find((item) => item.id === id)!, description: texts[id] }));
    renderPage('', { ...carrying([
      ...library.map((item) => ({ name: item.name, kind: item.kind, libraryItemId: item.id })),
      { name: 'Black Blade', equipped: true, curse: { text: 'It will not let go.' }, notes: 'Found in the well.' },
    ]), campaignId: 'c1' });
    await waitFor(() => expect(document.body.textContent).toContain('You gain a bonus to saving throws.'));
    expect(document.body.textContent).toContain('Cursed. It will not let go.');
    expect(document.body.textContent).toContain('Found in the well.');
    expect(document.body.textContent).not.toContain('two hit points');
    expect(document.body.textContent).not.toContain('Description available');
    expect(api.listItemSecrets).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /print/i })).toBeEnabled());
  });

  it('gives a circle to a thing the sheet has an attack of, as the app lets it be held', () => {
    const container = pagesOf(carrying([{ name: 'Moonblade' }, { name: 'Rope' }], { attacks: [{ name: 'Moonblade', damageRoll: '1d8+4' }] }));
    expect(['Moonblade', 'Rope'].map((name) => thing(container, name).querySelectorAll('[aria-label="1 equipped"]').length)).toEqual([1, 0]);
  });

  it('prints of an item hidden from this reader what their own row says, and nothing of the library', async () => {
    api.listCampaignItems.mockResolvedValue([]);
    api.getCampaignItem.mockRejectedValue(Object.assign(new Error('Not found'), { response: { status: 404 }, isAxiosError: true }));
    renderPage('', { ...carrying([{ name: 'Strange ring', kind: 'ring', libraryItemId: 'secret', notes: 'It hums.' }]), campaignId: 'c1' });
    await waitFor(() => expect(document.body.textContent).toContain('It hums.'));
    expect(document.body.textContent).toContain('Strange ring');
    await waitFor(() => expect(screen.getByRole('button', { name: /print/i })).toBeEnabled());
    expect(api.getCampaignItem).toHaveBeenCalledWith('c1', 'secret');
  });

  it('sets the Treasure as the other tables: item at the left, value at the right', () => {
    const container = pagesOf({ ...wizard(), data: { treasure: 'A locket.' } } as unknown as Character, true);
    const head = container.querySelector('.pp-inv-head[data-table="treasure"]')!;
    expect([...head.children].map((cell) => cell.textContent)).toEqual(['Item', 'Value']);
    expect(head.lastElementChild!.querySelector('svg')).toBeInTheDocument();
  });

  it('keeps a thing\'s symbol beside its name and small print, the long text under them', () => {
    const container = pagesOf(carrying([{ name: 'Spell Scroll', kind: 'scroll' }]), false, [scroll], ['It bears a single spell.']);
    const cell = container.querySelector('.pp-inv-item .pp-inv-name')!;
    expect(cell.children[1]).toHaveTextContent('Common, scroll');
    expect(cell.children[1]).not.toHaveTextContent('single spell');
    expect(cell.children[2]).toHaveTextContent('It bears a single spell.');
  });

  it('without the room to write, centres a treasure of one line and frames a longer one', () => {
    const printed = (treasure: string) => pagesOf({ ...wizard(), data: { treasure } } as unknown as Character);
    expect(printed('A silver locket.').querySelector('p.pp-center')).toHaveTextContent('A silver locket.');
    expect(printed(`A locket.\n\nA map.`).querySelectorAll('.pp-box')).toHaveLength(2);
  });

  it('with it, writes the treasure on the lines, six empty ones under it', () => {
    const container = pagesOf({ ...wizard(), data: { treasure: 'A locket.\nA map.' } } as unknown as Character, true);
    const lines = [...container.querySelectorAll('.pp-treasure:not(.pp-inv-head)')].map((line) => line.textContent);
    expect(lines).toEqual(['A locket.', 'A map.', '', '', '', '', '', '']);
  });
});

describe('what a page leaves, shared between Gear and the Treasure', () => {
  const at = (left: number) => shareRoom({ left, page: 1000, printed: 50, row: 20, line: 30, min: 6 });

  it('keeps six lines and halves the rest', () => {
    // 230 is the block at its least; of the 400 over it, half goes to rows, the rest to more lines.
    const share = at(630);
    expect([share.fits, share.rows, share.lines]).toEqual([true, 9, 13]);
  });

  it('moves the block whole to the next page where six lines do not fit, and fills this one with rows', () => {
    expect(at(230)).toEqual({ fits: false, rows: 11, lines: 31 });
  });
});

describe('a sheet of many classes', () => {
  it('groups the hit dice by die size and sets the casting classes in a table', async () => {
    const classes = [['Fighter', 10], ['Cleric', 8], ['Wizard', 6], ['Sorcerer', 6]] as const;
    const base = wizard();
    renderPage('', { ...base, data: { ...(base.data as object), class: 'Fighter / Cleric / Wizard / Sorcerer', classes: classes.map(([name]) => ({ name, level: 1 })),
      hitDice: classes.map(([name, die]) => ({ die: `d${die}`, maximum: 1, remaining: 1, class: name })), spellcasting: { ...(base.data as { spellcasting: object }).spellcasting, class: 'Cleric' } } });
    await waitFor(() => expect(document.querySelectorAll('.pp-casting tbody tr').length).toBeGreaterThan(0));
    const rows = [...document.querySelector('.pp-casting')!.querySelectorAll('tbody tr')].map((row) => row.firstElementChild!.textContent);
    expect([...new Set(rows)].sort()).toEqual(['Cleric', 'Sorcerer', 'Wizard']);
    // d10, d8 and the two d6 together.
    const circles = [...document.querySelectorAll('[aria-label$=" hit dice"]')].map((c) => c.childElementCount);
    expect([...new Set(circles)].sort()).toEqual([1, 2]);
  });
});

describe('the symbols of the printed pages', () => {
  it('sets each view box round its ink, so that they look one size', () => {
    const host = document.createElement('div');
    host.innerHTML = '<span class="pp-ico"><svg viewBox="0 0 24 24"></svg></span>';
    const svg = host.querySelector('svg')!;
    Object.assign(svg, { getBBox: () => ({ x: 6, y: 8, width: 9, height: 4 }) });
    Object.defineProperty(svg, 'viewBox', { value: { baseVal: { width: 24 } } });
    evenSymbols(host);
    expect(svg.getAttribute('viewBox')).toBe('5.5 5 10 10');
  });
});

describe('the symbol before an item name', () => {
  it('ends its ink at the same place whatever the drawing’s width', () => {
    const host = document.createElement('div');
    host.innerHTML = '<span class="pp-inv-name"><span class="pp-ico"><svg></svg></span></span>'.repeat(2);
    const [wide, narrow] = [...host.querySelectorAll('svg')];
    for (const [svg, width] of [[wide!, 18], [narrow!, 4]] as const) {
      Object.assign(svg, { getBBox: () => ({ x: 3, y: 3, width, height: 18 }) });
      Object.defineProperty(svg, 'viewBox', { value: { baseVal: { width: 24 } } });
    }
    evenSymbols(host);
    // How much of the box stays free behind the ink.
    const after = (svg: SVGSVGElement, width: number) => { const [x, , side] = svg.getAttribute('viewBox')!.split(' ').map(Number); return +((x! + side! - 3 - width) / side!).toFixed(3); };
    expect([after(wide!, 18), after(narrow!, 4)]).toEqual([0.05, 0.05]);
  });
});

describe('a group on the printed pages', () => {
  it('keeps its head with two rows and says "continued" over the rows a next page takes', () => {
    const made = section('gear', 'Equipment', ['Rope', 'Torch', 'Flint', false]);
    expect(made.blocks).toHaveLength(2);
    const first = render(<>{made.blocks[0]}</>).container;
    expect(first.textContent).toBe('EquipmentRopeTorch');
    expect(made.heads.has(made.blocks[0])).toBe(false);
    expect(render(<>{made.heads.get(made.blocks[1])}</>).container.textContent).toBe('Equipment continued');
    expect(section('none', 'Equipment', []).blocks).toEqual([]);
  });

  it('sets page one’s class features and feats in two level columns, cut only where the page is full', () => {
    const list = (...heights: number[]) => ({ heights, head: 10, again: 10 });
    const room = { used: 0, room: 100, tail: 0, firstPage: true };
    expect(balanced([20, 20, 30, 10])).toEqual({ cut: 2, height: 40 });
    // The left column is the longer one.
    expect(balanced([10, 10, 10])).toEqual({ cut: 2, height: 20 });
    expect(balanced([])).toEqual({ cut: 0, height: 0 });
    // Both fit: one chunk each, class features first.
    expect(columnLists([list(20, 20), list(20, 20)], room).map((c) => [c.list, c.from, c.to, c.breaks])).toEqual([[0, 0, 2, false], [1, 0, 2, false]]);
    // The feats would leave page one behind the long class list: they come first.
    expect(columnLists([list(20, 20, 20, 20, 20, 20, 20, 20, 20, 20), list(20, 20)], room).map((c) => [c.list, c.from, c.to, c.breaks])).toEqual([[1, 0, 2, false], [0, 0, 6, false], [0, 6, 10, true]]);
    // Not two entries behind what stands on the page: the list starts the next one, never one entry alone behind a break.
    expect(columnLists([list(30, 30, 30, 30, 30)], { ...room, used: 80, firstPage: false }).map((c) => [c.from, c.to, c.breaks])).toEqual([[0, 5, true]]);
    expect(columnLists([list(40, 40, 40, 40, 40)], room).map((c) => [c.from, c.to])).toEqual([[0, 3], [3, 5]]);
  });
});
