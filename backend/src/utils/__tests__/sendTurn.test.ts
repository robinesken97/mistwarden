// Added for Mistwarden on 2026-12-26.
/** The line a map's sends wait in (utils/mapTokens.ts inSendTurn). */
import { inSendTurn, SEND_TURN, wholeMapSent, type SendTurn } from '../mapTokens';
import logger from '../logger';

describe('a map\'s line of sends', () => {
  beforeEach(() => { jest.useFakeTimers(); jest.spyOn(logger, 'warn').mockImplementation(() => logger); });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  it('goes one at a time, and on after one that fails', async () => {
    const out: string[] = [];
    const first = inSendTurn('m', async () => { await Promise.resolve(); out.push('first'); throw new Error('gone'); });
    const second = inSendTurn('m', async (turn) => { out.push(`second ${turn.lost}`); });
    await expect(first).rejects.toThrow('gone');
    await second;
    expect(out).toEqual(['first', 'second false']);
  });

  it('goes on without one that never comes back, which then knows that its turn is lost', async () => {
    let wake!: () => void;
    let lost: boolean | undefined;
    const stuck = inSendTurn('m', async (turn) => { await new Promise<void>((resolve) => { wake = resolve; }); lost = turn.lost; });
    const next = jest.fn(async (turn: SendTurn) => turn.owed);
    const waiting = inSendTurn('m', next);
    await jest.advanceTimersByTimeAsync(SEND_TURN.ms - 1);
    expect(next).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    // It owes the pages the whole map, as every one after it until that has gone out.
    expect(await waiting).toBe(true);
    expect(next).toHaveBeenCalledTimes(1);
    wake();
    await stuck;
    expect(lost).toBe(true);
    // The late one takes nobody else's turn away.
    const after = jest.fn(async () => undefined);
    await inSendTurn('m', after);
    expect(after).toHaveBeenCalled();
    expect(await inSendTurn('m', next)).toBe(true);
    wholeMapSent('m');
    expect(await inSendTurn('m', next)).toBe(false);
  });
});
