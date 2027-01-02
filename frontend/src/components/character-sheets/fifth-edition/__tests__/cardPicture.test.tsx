// Added for Mistwarden on 2027-01-02.
/** "Picture in the card" in the sheet editor: only for a saved picture the viewer may change. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { api } from '@/services/api';
import CardPicture from '../editor/CardPicture';

const ID = '11111111-1111-4111-8111-111111111111';
const shown = async (src: string | null) => {
  await act(async () => { render(<CardPicture src={src} name="Aldric" />); });
  return screen.queryByRole('button', { name: /Picture in the card/ });
};
const answer = (canChange: boolean) => vi.spyOn(api, 'getAsset').mockResolvedValue({ asset: { id: ID, canChange } } as Awaited<ReturnType<typeof api.getAsset>>);

describe('CardPicture', () => {
  beforeEach(() => { vi.restoreAllMocks(); });

  it('is offered to who may change the picture, and to nobody else', async () => {
    answer(true);
    expect(await shown(`/api/assets/tokens/${ID}`)).toBeTruthy();
    expect(screen.queryByText('Adjust framing')).toBeNull();
  });
  it('is not offered where the picture is someone else\'s', async () => {
    answer(false);
    expect(await shown(`/api/assets/tokens/${ID}`)).toBeNull();
  });
  it('asks nothing for a picture not saved yet, or none', async () => {
    const asked = answer(true);
    expect([await shown('data:image/png;base64,AA'), await shown(null)]).toEqual([null, null]);
    expect(asked).not.toHaveBeenCalled();
  });
});
