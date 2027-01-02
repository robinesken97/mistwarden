import { expect, it, vi } from 'vitest';
import { hideWithStealth } from '../sneaking';
import { useTableCards } from '@/stores/tableCardsStore';

const roll = async (n: number, failed: Array<{ tokenId: string; error: string }> = []) => {
  const say = vi.fn();
  let during = 0;
  const rollStealthGroup = async (ids: string[]) => {
    await null; // The server answers later.
    during = useTableCards.getState().ownRolls;
    return { ok: true as const, rolls: ids.map((tokenId, i) => ({ tokenId, total: 10 + i, rollId: tokenId })), failed };
  };
  await hideWithStealth({ rollStealthGroup }, Array.from({ length: n }, (_, i) => `t${i}`), say);
  return { said: say.mock.calls, during };
};

it('says the totals itself, so no window opens for each secret roll', async () => {
  const { said, during } = await roll(2, [{ tokenId: 'x', error: 'This creature has no Stealth' }]);
  expect(during).toBe(1);
  expect(useTableCards.getState().ownRolls).toBe(0);
  expect(said).toEqual([['A creature: Stealth 10. A creature: Stealth 11.', 'success'], ['A creature: This creature has no Stealth.', 'error']]);
});

it('counts a large group instead of listing it', async () => {
  expect((await roll(6)).said).toEqual([['6 creatures rolled Stealth. The Initiative tab shows their totals.', 'success']]);
});
