// Added for Mistwarden on 2027-01-02.
/** A request acted on once by its id: which answers are kept, and which are asked anew. */
import { answeredOnce, COUNTED_ALL_THE_SAME } from '../answeredOnce';

type Answer = { ok: true; n: number; warning?: string } | { ok: false; n: number };
const by = { campaignId: 'c', userId: 'u' };

describe('answeredOnce', () => {
  it('answers a repeat as the first, and asks a refused one anew', async () => {
    const once = answeredOnce<Answer>(null);
    const run: jest.Mock<Promise<Answer>> = jest.fn(async () => ({ ok: run.mock.calls.length > 1, n: run.mock.calls.length }));
    expect(await once(by, 'a', run)).toEqual({ ok: false, n: 1 });
    expect(await once(by, 'a', run)).toEqual({ ok: true, n: 2 });
    expect(await once(by, 'a', run)).toEqual({ ok: true, n: 2, repeated: true });
  });

  it('runs one anew that failed with nothing done, and answers one that failed after it as done', async () => {
    const once = answeredOnce<Answer>(null);
    const early = jest.fn(async (): Promise<Answer> => { throw new Error('early'); });
    const late = jest.fn(async (): Promise<Answer> => { await Promise.resolve(); once.acted({ ok: true, n: 1, warning: 'Out of reach.' }); await Promise.resolve(); throw new Error('late'); });
    const done = { ok: true, n: 1, warning: `Out of reach. ${COUNTED_ALL_THE_SAME}` };
    for (let i = 0; i < 2; i++) await expect(once(by, 'early', early)).rejects.toThrow('early');
    expect([await once(by, 'late', late), await once(by, 'late', late)]).toEqual([done, { ...done, repeated: true }]);
    expect([early.mock.calls.length, late.mock.calls.length]).toEqual([2, 1]);
    // One without an id is answered so too.
    expect(await once(by, undefined, late)).toEqual(done);
  });

  it('asks a refused one anew whatever stood for a while, and takes nothing of a request inside or beside it', async () => {
    const [once, other] = [answeredOnce<Answer>(null), answeredOnce<Answer>(null)];
    const refused = jest.fn(async (): Promise<Answer> => { once.acted({ ok: true, n: 1 }); return { ok: false, n: 0 }; });
    for (let i = 0; i < 2; i++) expect(await once(by, 'a', refused)).toEqual({ ok: false, n: 0 });
    expect(refused).toHaveBeenCalledTimes(2);
    const outer = async (): Promise<Answer> => { await other(by, 'x', async () => { other.acted({ ok: true, n: 2 }); return { ok: true, n: 2 }; }); throw new Error('outer'); };
    await expect(once(by, 'b', outer)).rejects.toThrow('outer');
  });
});
