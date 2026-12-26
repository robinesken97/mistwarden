// Added for Mistwarden on 2026-12-26.
/**
 * The builder's class step and the level-up's features step list the subclass's features, and a library's Markdown is
 * shown as formatted text. Every name beyond the SRD's is invented.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { emptyBuilderState } from '@/utils/characterBuilder';
import LevelUpWizard from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import blank from '@/utils/__tests__/fixtures/blankSheet.json';
import type { Character } from '@/types';
import type { ClassDetail, ClassListRow } from '@/types/classes';
import { ClassStep } from '../originSteps';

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
  ...CLERIC, description: '**Hit Dice:** 1d8\n\n| Level | Spells |\n|---|---|\n| 1st | bless |', featureTexts: {},
  subclasses: [{ ...LIFE, description: null, featureTexts: { 'Disciple of Life': 'Your healing is stronger.', 'Channel Divinity: Preserve Life': 'You heal many.' } }],
} as unknown as ClassDetail;

describe("the builder's class step", () => {
  const show = () => render(<ClassStep state={{ ...emptyBuilderState(), cls: { name: 'Cleric', id: 'c', level: 1, hitDie: 8, subclass: 'Life Domain' } }} set={() => {}} classes={[CLERIC]} subclasses={[LIFE as never]} detail={DETAIL} />);

  it("lists the chosen subclass's features up to the level", () => {
    show();
    expect(screen.getByText('Disciple of Life')).toBeInTheDocument();
    expect(screen.queryByText('Channel Divinity: Preserve Life')).toBeNull();
  });

  it("shows the class's description formatted, its table too", () => {
    const { container } = show();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\*\*|\|---/);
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
