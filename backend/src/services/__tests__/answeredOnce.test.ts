// Added for Mistwarden on 2027-01-02.
/** A request acted on once by its id: which answers are kept, and which are asked anew. */
import { acted, answeredOnce } from '../answeredOnce';

type Answer = { ok: boolean; n: number };
const by = { campaignId: 'c', userId: 'u' };

describe('answeredOnce', () => {
  it('answers a repeat as the first, and asks a refused one anew', async () => {
    const once = answeredOnce<Answer>(null);
    const run: jest.Mock<Promise<Answer>> = jest.fn(async () => ({ ok: run.mock.calls.length > 1, n: run.mock.calls.length }));
    expect(await once(by, 'a', run)).toEqual({ ok: false, n: 1 });
    expect(await once(by, 'a', run)).toEqual({ ok: true, n: 2 });
    expect(await once(by, 'a', run)).toEqual({ ok: true, n: 2, repeated: true });
  });

  it('runs one anew that failed with nothing done, and never one that failed after it', async () => {
    const once = answeredOnce<Answer>(null);
    const early = jest.fn(async (): Promise<Answer> => { throw new Error('early'); });
    const late = jest.fn(async (): Promise<Answer> => { await Promise.resolve(); acted(); await Promise.resolve(); throw new Error('late'); });
    for (let i = 0; i < 2; i++) {
      await expect(once(by, 'early', early)).rejects.toThrow('early');
      await expect(once(by, 'late', late)).rejects.toThrow('late');
    }
    expect([early.mock.calls.length, late.mock.calls.length]).toEqual([2, 1]);
  });

  it('counts what was done inside another request of its own for both, and nothing of a request beside it', async () => {
    const [outer, inner] = [answeredOnce<Answer>(null), answeredOnce<Answer>(null)];
    const run = jest.fn(async (): Promise<Answer> => { await inner(by, String(run.mock.calls.length), async () => { acted(); return { ok: true, n: 1 }; }); throw new Error('late'); });
    const beside = jest.fn(async (): Promise<Answer> => { throw new Error('beside'); });
    for (let i = 0; i < 2; i++) await Promise.allSettled([outer(by, 'a', run), outer(by, 'b', beside)]);
    expect([run.mock.calls.length, beside.mock.calls.length]).toEqual([1, 2]);
  });
});
