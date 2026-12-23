/** The log's cap over a message not sent (Mistwarden, 2026-12-23); all else of held.ts is tested through hooks/useLogStream.ts. */

import { expect, it } from 'vitest';
import type { Message } from '@/types';
import { MAX_HELD, NOTHING_HELD, countOf, nextOf, withinCap } from '../held';

const at = (n: number) => new Date(Date.UTC(2026, 11, 22, 18, 0, n)).toISOString();
const message = (id: string, n: number) => ({ id, createdAt: at(n), type: 'PLAYER', content: '' }) as Message;

it('lets an old page go, but not the message in it that was not sent', () => {
  const messages = [message('temp-a', 1), ...Array.from({ length: MAX_HELD }, (_, i) => message(`m-${i + 2}`, i + 2))];
  const kept = withinCap({ ...NOTHING_HELD, messages, pages: [{ end: at(50), next: 'c50' }, { end: at(1), next: null }] }, true);
  expect(kept.messages[0].id).toBe('temp-a');
  expect(kept.messages[1].id).toBe('m-50');
  expect(nextOf(kept)).toBe('c50');
  expect(countOf(kept)).toBeLessThan(MAX_HELD);
});
