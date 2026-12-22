// Added for Mistwarden on 2026-12-22.
// Card, panel, prompt and dialog titles are 20 px, the body face, bold, full ink (ui-design-rules §2); no heading face and no lilac.
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Swords } from 'lucide-react';
import Modal from '../Modal';
import { PanelHeader } from '../PanelHeader';
import PromptCard from '../PromptCard';
import { RailCard } from '@/components/campaign/map/cardParts';

const BAD = /font-heading|text-brand-ink/;

const bodyTitle = (name: string) => {
  const heading = screen.getByRole('heading', { name });
  expect(heading.className).toContain('font-body');
  expect(heading.className).not.toMatch(BAD);
  return heading;
};

it('keeps every dialog, panel, prompt and card title in the body face and in ink', () => {
  render(
    <>
      <Modal open onClose={() => {}} title="Plain dialog" icon={Swords}>x</Modal>
      <Modal open onClose={() => {}} title="Dialog with a line" icon={Swords} subtitle="Level 3">x</Modal>
      <PanelHeader title="Panel" />
      <PanelHeader title="Tall panel" icon={Swords} subtitle="Roll log" />
      <PanelHeader title="Floating card" size="card" />
      <PromptCard title="Saving throw" icon={Swords} lead="Maren casts" note="x" primary={{ label: 'Roll', onClick: () => {} }} secondary={{ label: 'Skip', onClick: () => {} }} />
      <RailCard title="Rail card" onClose={() => {}}>x</RailCard>
    </>
  );
  for (const name of ['Plain dialog', 'Dialog with a line', 'Panel', 'Tall panel', 'Saving throw', 'Rail card']) expect(bodyTitle(name).className).toContain('text-xl');
  expect(bodyTitle('Floating card').className).toContain('text-base');
});

it('stands the X of a one-line head on the tile, of a head with a second line 2 px over it', () => {
  render(
    <>
      <Modal open onClose={() => {}} title="One line" icon={Swords}>x</Modal>
      <Modal open onClose={() => {}} title="Two lines" icon={Swords} subtitle="Level 3">x</Modal>
    </>
  );
  const [one, two] = screen.getAllByRole('button', { name: 'Close dialog', hidden: true });
  expect(one.className).toContain('-my-0.5');
  expect(two.className).toContain('-mt-1');
});

/** An `<h2>`-`<h6>` opening tag, also over several lines: its braces (three deep) may hold `>`. */
const HEADING = /<h[2-6](?=[\s>])(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|[^{}>])*>/g;
/** The body face, by name or through the shared title classes (the builder's CARD_TITLE is built from them). */
const FACE = /font-body|CARD_TITLE(_CLASS)?\b|TITLE_FACE/;
/** A heading without a face takes the serif from index.css, so each one says it. A hidden heading has no look. */
const wrong = (source: string) => (source.match(HEADING) ?? []).filter((tag) => !/\bsr-only\b/.test(tag) && (!FACE.test(tag) || BAD.test(tag)));

/** Headings left as they are: a part of the path (`file<h4` skips that level only), with the block that rebuilds it or why it is none. */
const SKIPPED: Record<string, string> = {
  '/pages/AdminPage.tsx': '5h',
  '/admin/AdminLibraryTab.tsx': '5h',
  '/pages/SetupWizardPage.tsx': '5h',
  '/pages/CharacterEditorPage.tsx': '5h',
  '/character/DeleteCharacterModal.tsx': '5h',
  '/character/ImportCharacterModal.tsx<h4': '5h',
  '/character/CharacterTemplateEditorModal.tsx': '5h',
  '/character/builder/gearSteps.tsx': '5h',
  '/character/CharacterSheetViewerModal.tsx': "5d: the character's name",
  '/fifth-edition/FifthEditionCharacterView.tsx': "5d: the character's name",
  '/fifth-edition/FifthEditionCharacterEditor.tsx': "5d: the old sheet's section heads",
  '/fifth-edition/print/': 'printing, no card titles',
  '/character-sheets/fantasy-d20/': "another game system's sheet",
  '/character-sheets/horror-d100/': "another game system's sheet",
  '/character-sheets/flexible/': "another game system's sheet",
  '/character-sheets/ErrorBoundary.tsx': 'an error message, no card title',
  '/npc-stat-blocks/': '5e',
  '/campaign/NpcQuickEditor.tsx': "5e: a part's head inside the editor",
  '/campaign/CreatureLibrary.tsx': "5f: an editor's head inside the library",
  '/campaign/TokenTemplateLibrary.tsx': "5f: an editor's head inside the library",
  '/campaign/DisplaySettings.tsx': "5b: a part's head in the table's display popover",
  '/ui/SlideOver.tsx': "passes the caller's class on",
};

it('has every heading in the body face and in ink, but for the skipped ones', () => {
  // The scan itself: a class split over lines, with a `>` inside its braces.
  expect(wrong("<h2\n  className={cn(a > 1 && 'x',\n    'y')}\n>")).toHaveLength(1);
  const sources = import.meta.glob<string>('/src/{components,pages}/**/*.tsx', { query: '?raw', import: 'default', eager: true });
  const found = Object.entries(sources)
    .filter(([file]) => !file.includes('__tests__') && !file.includes('/pages/dev/'))
    .flatMap(([file, source]) => wrong(source).map((tag) => `${file}${tag.replace(/\s+/g, ' ')}`))
    .filter((heading) => !Object.keys(SKIPPED).some((skip) => heading.includes(skip)));
  expect(found).toEqual([]);
});
