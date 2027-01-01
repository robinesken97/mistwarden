// Added for Mistwarden on 2027-01-01.
/** The ability scores in the sheet editor: a player in a campaign types the base and reads the total, the DM and an owner outside a campaign change the bonuses too, and what nobody touched is saved as it was. */
import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { goTo } from './editorNav';

vi.mock('@/hooks/queries', async (original) => ({ ...(await original<object>()), useServerConfigQuery: () => ({ data: undefined }) }));

const ELF = { kind: 'race' as const, source: 'High Elf', what: 'Ability Score Increase', amount: 2 };
const data = fifthEditionCharacter().data as FifthEditionCharacterData;
const sheet = { stats: { ...data.stats, intelligence: { score: 17, modifier: 3 } }, scoreParts: { intelligence: { base: 15, bonuses: [ELF] } }, notOfThisPage: { kept: true } } as Partial<FifthEditionCharacterData>;

function open(as: { campaignId: string | null; isDm?: boolean }, over = sheet) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onDirtyChange = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
      <FifthEditionCharacterEditor character={{ ...fifthEditionCharacter(over), campaignId: as.campaignId }} isDm={as.isDm} onSave={onSave} onCancel={vi.fn()} onDirtyChange={onDirtyChange} />
    </QueryClientProvider>,
  );
  goTo('Stats');
  const saved = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    return onSave.mock.calls[0][0] as FifthEditionCharacterData;
  };
  return { saved, onSave, onDirtyChange };
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('a player in a campaign', () => {
  it('types the base, with the total beside it', async () => {
    const { saved } = open({ campaignId: 'c1' });
    const field = screen.getByLabelText('Intelligence base score');
    expect(field).toHaveValue(15);
    fireEvent.change(field, { target: { value: '16' } });
    expect(document.querySelector('[data-total=intelligence]')).toHaveTextContent('18');
    expect(await saved()).toMatchObject({ stats: { intelligence: { score: 18, modifier: 4 } }, scoreParts: { intelligence: { base: 16, bonuses: [ELF] } } });
  });

  it('sees what the score is made of and changes the base there, no bonus', async () => {
    const { saved } = open({ campaignId: 'c1' });
    press('What Intelligence is made of');
    expect(screen.getByText('High Elf')).toBeInTheDocument();
    for (const name of ['High Elf raise', 'Remove High Elf', 'Bonus with a custom source']) expect(screen.queryByRole('button', { name })).toBeNull();
    press('Base lower');
    expect(await saved()).toMatchObject({ stats: { intelligence: { score: 16 } }, scoreParts: { intelligence: { base: 14, bonuses: [ELF] } } });
  });

  it('a score without parts is all base, says so, and gets none', async () => {
    const { saved } = open({ campaignId: 'c1' }, { stats: sheet.stats });
    press('What Intelligence is made of');
    expect(screen.getByText('Made before bonuses were recorded: the base holds all of it.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Intelligence base score'), { target: { value: '12' } });
    const now = await saved();
    expect(now.stats.intelligence).toEqual({ score: 12, modifier: 1 });
    expect(now).not.toHaveProperty('scoreParts');
  });
});

describe.each([['the DM', { campaignId: 'c1', isDm: true }], ['an owner outside a campaign', { campaignId: null }]])('%s', (_who, as) => {
  it('types the total: what the bonuses do not explain is base', async () => {
    const { saved } = open(as);
    fireEvent.change(screen.getByLabelText('Intelligence score'), { target: { value: '19' } });
    expect(await saved()).toMatchObject({ stats: { intelligence: { score: 19 } }, scoreParts: { intelligence: { base: 17, bonuses: [ELF] } } });
  });

  it('corrects a bonus, takes it away and adds one', async () => {
    const { saved } = open(as);
    press('What Intelligence is made of');
    press('High Elf lower');
    press('Bonus with a custom source');
    expect(screen.getByRole('button', { name: 'Add bonus' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Where the bonus is from'), { target: { value: 'Blessing' } });
    fireEvent.change(screen.getByLabelText('Bonus'), { target: { value: '3' } });
    press('Add bonus');
    press('What Wisdom is made of');
    press('What Intelligence is made of');
    expect(await saved()).toMatchObject({ stats: { intelligence: { score: 19 } },
      scoreParts: { intelligence: { base: 15, bonuses: [{ ...ELF, amount: 1, standard: 2 }, { kind: 'own', source: 'Blessing', amount: 3 }] } } });
  });

  it('brings a removed bonus back as it was', async () => {
    const { saved } = open(as);
    press('What Intelligence is made of');
    press('Remove High Elf');
    expect(screen.getByLabelText('Intelligence score')).toHaveValue(15);
    press('High Elf back to +2');
    expect((await saved()).scoreParts).toEqual(sheet.scoreParts);
  });
});

it('a sheet opened, looked at and closed is no change; one saved for something else keeps its parts and a field this page does not know', async () => {
  const { saved, onSave, onDirtyChange } = open({ campaignId: 'c1' });
  press('What Intelligence is made of');
  press('What Intelligence is made of');
  expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  expect(onSave).not.toHaveBeenCalled();
  expect(await saved()).toMatchObject({ scoreParts: sheet.scoreParts, notOfThisPage: { kept: true } });
});
