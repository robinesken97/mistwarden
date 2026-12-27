/**
 * A feature held back as "See X in the class library." shows the library's
 * text under its row, for a class or subclass and for a species or feat; an
 * origin's header link opens the origin's own description; with no right to
 * the text it says so. SRD names only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OriginLink, PointerText } from '../components/FeaturePointer';
import { parseFeaturePointer } from '@/utils/levelUp';

vi.mock('@/services/api', () => ({
  default: { listCampaignClasses: vi.fn(), getCampaignClass: vi.fn(), listCampaignCharacterOptions: vi.fn() },
}));
import api from '@/services/api';

const show = (props: Partial<React.ComponentProps<typeof PointerText>> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <p><PointerText campaignId="c1" owner="School of Evocation" library="class library" feature="Sculpt Spells" sentence="See School of Evocation in the class library." {...props} /></p>
    </QueryClientProvider>
  );

beforeEach(() => {
  vi.mocked(api.listCampaignClasses).mockReset().mockResolvedValue({
    classes: [{ id: 'w', name: 'Wizard' }] as never, subclasses: [{ id: 's', name: 'School of Evocation', className: 'Wizard' }] as never,
  });
  vi.mocked(api.getCampaignClass).mockReset().mockResolvedValue({
    featureTexts: { 'Arcane Recovery': 'You regain slots.' },
    subclasses: [{ name: 'School of Evocation', featureTexts: { 'Sculpt Spells': 'Allies succeed on their saves.' } }],
  } as never);
  vi.mocked(api.listCampaignCharacterOptions).mockReset().mockResolvedValue({
    species: [{ name: 'Elf', featureTexts: { 'Keen Senses': 'Perception proficiency.' } }],
    backgrounds: [], feats: [{ name: 'Grappler', description: 'Advantage against a grappled creature.' }],
  } as never);
});

describe('parseFeaturePointer', () => {
  it('reads the sentences the level-up and the builder write, and nothing else', () => {
    expect(parseFeaturePointer('See School of Evocation in the class library.')).toEqual({ owner: 'School of Evocation', library: 'class library' });
    expect(parseFeaturePointer('See Elf in the character options.')).toEqual({ owner: 'Elf', library: 'character options' });
    expect(parseFeaturePointer('You see in the dark.')).toBeNull();
    expect(parseFeaturePointer(undefined)).toBeNull();
  });
});

describe('PointerText', () => {
  it('reads a subclass feature text', async () => {
    show();
    expect(await screen.findByText('Allies succeed on their saves.')).toBeInTheDocument();
    expect(api.getCampaignClass).toHaveBeenCalledWith('c1', 'w');
  });
  it('reads a class feature from the class itself', async () => {
    show({ owner: 'Wizard', feature: 'Arcane Recovery', sentence: 'See Wizard in the class library.' });
    expect(await screen.findByText('You regain slots.')).toBeInTheDocument();
  });
  it('reads a species trait and a feat from the character options', async () => {
    show({ owner: 'Elf', library: 'character options', feature: 'Keen Senses' });
    expect(await screen.findByText('Perception proficiency.')).toBeInTheDocument();
  });
  it('prefers an imported book\'s row to an SRD row of the same name', async () => {
    vi.mocked(api.listCampaignClasses).mockResolvedValue({
      classes: [{ id: 'srd-w', name: 'Wizard', source: 'srd' }, { id: 'book-w', name: 'Wizard', source: 'custom:book' }] as never, subclasses: [],
    });
    vi.mocked(api.getCampaignClass).mockImplementation((async (_c: string | null, id: string) => ({ featureTexts: { 'Arcane Recovery': id === 'book-w' ? 'The book text.' : 'The SRD text.' }, subclasses: [] })) as never);
    show({ owner: 'Wizard', feature: 'Arcane Recovery', sentence: 'See Wizard in the class library.' });
    expect(await screen.findByText('The book text.')).toBeInTheDocument();
    expect(api.listCampaignClasses).toHaveBeenCalledWith('c1', true);
  });
  it('finds the trait in whichever of several books\' rows of one species holds it', async () => {
    vi.mocked(api.listCampaignCharacterOptions).mockResolvedValue({
      species: [
        { name: 'Halfling', source: 'custom:erlw', featureTexts: { 'Medical Intuition': 'A die on Medicine.' } },
        { name: 'Halfling', source: 'custom:phb', featureTexts: { Brave: 'Advantage against fear.' } },
      ], backgrounds: [], feats: [],
    } as never);
    show({ library: 'character options', owner: 'Halfling', feature: 'Brave', sentence: 'See Halfling in the character options.' });
    expect(await screen.findByText('Advantage against fear.')).toBeInTheDocument();
  });

  it('reads the origin\'s own description without a feature', async () => {
    vi.mocked(api.getCampaignClass).mockResolvedValue({ description: 'A scholar of magic.', featureTexts: {}, subclasses: [] } as never);
    show({ owner: 'Wizard', feature: undefined });
    expect(await screen.findByText('A scholar of magic.')).toBeInTheDocument();
    vi.mocked(api.listCampaignCharacterOptions).mockResolvedValue({ species: [{ name: 'Elf', description: 'Graceful and long-lived.' }], backgrounds: [], feats: [] } as never);
    show({ owner: 'Elf', library: 'character options', feature: undefined });
    expect(await screen.findByText('Graceful and long-lived.')).toBeInTheDocument();
  });
  it('keeps a book\'s text held back where the SRD row of the name has one', async () => {
    vi.mocked(api.listCampaignCharacterOptions).mockResolvedValue({ species: [
      { name: 'Elf', source: 'srd', description: 'Open.', featureTexts: { Darkvision: 'You see in the dark.' } },
      { name: 'Elf', source: 'custom:phb', description: null, featureTexts: null },
    ], backgrounds: [], feats: [] } as never);
    show({ library: 'character options', owner: 'Elf', feature: 'Darkvision', sentence: 'See Elf in the character options.' });
    expect(await screen.findByText('The DM has not shared this text.')).toBeInTheDocument();
  });
  it('says so where the library holds the text back, and keeps the sentence in no campaign', async () => {
    vi.mocked(api.getCampaignClass).mockResolvedValue({ featureTexts: null, subclasses: [{ name: 'School of Evocation', featureTexts: null }] } as never);
    const { unmount } = show();
    expect(await screen.findByText('The DM has not shared this text.')).toBeInTheDocument();
    unmount();
    show({ campaignId: null });
    expect(screen.getByText('See School of Evocation in the class library.')).toBeInTheDocument();
  });
});

describe('OriginLink', () => {
  const link = (campaignId: string | null) => render(<OriginLink campaignId={campaignId} library="class library" owner="Wizard" kind="Class" open={false} onToggle={vi.fn()} panelId="p" />);
  it('is a chip that says what it opens, and the kind in plain words where the library cannot be read', () => {
    const { unmount } = link('c1');
    expect(screen.getByRole('button', { name: 'Wizard: description in the class library' })).toHaveTextContent('Class');
    unmount();
    link(null);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Class')).toBeInTheDocument();
  });
});
