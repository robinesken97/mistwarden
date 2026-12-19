// Added for Mistwarden on 2026-12-19.
/**
 * The requests the client's builders (frontend utils/combatRequests.ts) make, sent through the server's schema. The file
 * is written by the frontend's test of the builders (UPDATE_COMBAT_FIXTURES=1 npx vitest run combatRequests), which
 * fails when the builders and the file differ; so what is parsed here is what the client builds.
 */

import fixtures from '../../__tests__/fixtures/combatRequests.json';
import { CombatRequestSchema } from '../combatEvent';

const requests = Object.entries(fixtures as Record<string, unknown>).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).map((request, i) => [`${name}[${i}]`, request] as const));

describe('combat requests built by the client', () => {
  it('has requests to check', () => {
    expect(requests.length).toBeGreaterThanOrEqual(6);
  });

  it.each(requests)('%s is a request the server\'s schema takes whole', (_name, request) => {
    const parsed = CombatRequestSchema.safeParse(request);
    expect(parsed.error?.issues ?? []).toEqual([]);
    // Nothing dropped or added: the strict schema has no field the builder invented, and none was defaulted.
    expect(parsed.data).toEqual(request);
  });

  it('keeps `secret` out of a request the table\'s roll path does not send it with', () => {
    const all = requests.map(([, request]) => request as { secret?: boolean });
    expect(all.filter((r) => 'secret' in r).map((r) => r.secret)).toEqual([true]);
  });
});
