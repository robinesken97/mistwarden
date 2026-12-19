// Added for Mistwarden on 2026-12-19. The new log forms draw nothing a player is not sent, and every number with the one who rolled it.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fight } from '../data';
import Fight, { FORMS } from '../forms';
import { logItems, toActs } from '../model';

describe('/dev/log-neu', () => {
  it.each(FORMS)('form %s: a player reads no hidden name, Armor Class, DC, secret roll, foe\'s save or amount', (form) => {
    const { container } = render(<Fight {...fight('player', { applied: true })} viewer="player" form={form} dice="open" />);
    const text = container.textContent ?? '';
    expect(text).toContain('Unknown creature');
    expect(text).not.toMatch(/Skarn|Imp\b|Stealth|AC \d|DC \d/);
    // The Cult Fanatic's 14 of the Fireball (half of the 28 on the table) and its save's bonus.
    expect(text).not.toMatch(/1d20 \+ 2/);
    expect(container.innerHTML).not.toContain('Skarn');
  });

  it('an attack\'s roll is the attacker\'s, its outcome and damage the target\'s, and a shot without a target is one act', () => {
    const { events, rolls } = fight('gm');
    const acts = toActs(logItems(events, rolls), 'gm');
    const hit = acts.find((a) => a.key === 'event:ev-hit');
    expect([hit?.who.name, hit?.what, hit?.total, hit?.rows[0].creature.realName, hit?.rows[0].outcome, hit?.rows[0].damage?.amount]).toEqual(['Brann', 'Longsword', 22, 'Skarn', 'hit', 17]);
    expect(acts.filter((a) => a.noTarget).map((a) => [a.what, a.total, a.rolled?.total])).toEqual([['Longbow', 20, 8]]);
    expect(acts.map((a) => a.what)).toEqual(['Perception', 'Longbow', 'Hold Person', 'Longsword', 'Longsword', 'Scimitar', 'Stealth', 'Cure Wounds', 'Fireball']);
  });
});
