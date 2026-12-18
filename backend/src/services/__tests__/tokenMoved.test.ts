import { afterTokenMoved, changedPositions, onTokenMoved, type TokenMovedEvent } from '../tokenMoved';
import type { Token } from '../../websocket/shared';

const event: TokenMovedEvent = {
  campaignId: 'c', mapId: 'm', tokenId: 't', from: { x: 1, y: 1 }, to: { x: 2, y: 1 }, kind: 'move',
};

describe('token moved registry', () => {
  it('calls every listener with the event', async () => {
    const a = jest.fn();
    const b = jest.fn();
    const offA = onTokenMoved(a);
    const offB = onTokenMoved(b);
    await afterTokenMoved(event);
    expect(a).toHaveBeenCalledWith(event);
    expect(b).toHaveBeenCalledWith(event);
    offA();
    offB();
  });

  it('stops calling a listener after it unsubscribes', async () => {
    const a = jest.fn();
    const off = onTokenMoved(a);
    off();
    await afterTokenMoved(event);
    expect(a).not.toHaveBeenCalled();
  });

  it('lets a throwing or rejecting listener fail alone', async () => {
    const after = jest.fn();
    const offs = [
      onTokenMoved(() => { throw new Error('sync'); }),
      onTokenMoved(async () => { throw new Error('async'); }),
      onTokenMoved(after),
    ];
    await expect(afterTokenMoved(event)).resolves.toBeUndefined();
    expect(after).toHaveBeenCalledTimes(1);
    offs.forEach((off) => off());
  });

  it('is a no-op with no listener', async () => {
    await expect(afterTokenMoved(event)).resolves.toBeUndefined();
  });
});

describe('changedPositions', () => {
  const tok = (id: string, x: number, y: number) => ({ id, position: { x, y } }) as Token;

  it('names only tokens standing elsewhere, with where they were', () => {
    const before = [tok('a', 1, 1), tok('b', 2, 2), tok('gone', 0, 0)];
    const after = [tok('a', 3, 1), tok('b', 2, 2), tok('new', 5, 5)];
    expect(changedPositions(before, after)).toEqual([{ token: after[0], from: { x: 1, y: 1 } }]);
  });
});
