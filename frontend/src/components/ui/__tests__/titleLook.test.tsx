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

/** Files whose `<h2>`-`<h4>` lines are not card titles. */
const NOT_TITLES = [
  // Page headings and the pages' own section heads.
  '/pages/AdminPage.tsx', '/pages/SetupWizardPage.tsx', '/pages/CharacterEditorPage.tsx', '/components/ui/SettingsBlocks.tsx',
  // A character's or creature's name, and stat-block and sheet heads (their own slices).
  '/fifth-edition/FifthEditionCharacterView.tsx', '/character/CharacterSheetViewerModal.tsx', '/npc-stat-blocks/GenericStatBlock.tsx',
  '/flexible/FlexibleCharacterSheetEdit.tsx', '/flexible/FlexibleCharacterSheetView.tsx', '/flexible/components/SectionHeader.tsx',
  // Heads of a part inside a panel or dialog.
  '/campaign/CreatureLibrary.tsx', '/campaign/TokenTemplateLibrary.tsx', '/character/CharacterTemplateEditorModal.tsx', '/character/ImportCharacterModal.tsx',
];

it('has no heading in the heading face or in lilac outside the page headings', () => {
  const sources = import.meta.glob<string>('/src/{components,pages}/**/*.tsx', { query: '?raw', import: 'default', eager: true });
  const found = Object.entries(sources)
    .filter(([file]) => !file.includes('__tests__') && !file.includes('/pages/dev/') && !NOT_TITLES.some((skip) => file.endsWith(skip)))
    .flatMap(([file, source]) => source.split('\n').filter((line) => /<h[2-6][\s>]/.test(line) && BAD.test(line)).map((line) => `${file}: ${line.trim()}`));
  expect(found).toEqual([]);
});
