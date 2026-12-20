// Added for Mistwarden on 2026-12-19. The new log forms draw nothing a player is not sent, and every number with the one who rolled it.
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fight } from '../data';
import Fight, { FORMS } from '../forms';
import { logItems, toActs } from '../model';
import { cardDraft } from '../cardDraft';
import StateCard from '../../targetPick/StateCard';
import { buildEvent } from '../../targetPick/data';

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

  it('form N: every attack is a line of its own with its own roll, against the AC the viewer is sent; the target\'s row carries none of it', () => {
    const { container } = render(<Fight {...fight('gm')} viewer="gm" form="N" dice="closed" />);
    const turn = container.querySelector('[data-entry~="event:ev-hit"]');
    expect(turn?.textContent).toContain('22 vs AC 15');
    expect(turn?.textContent).toContain('11 vs AC 15');
    expect(turn?.textContent).not.toMatch(/22 and 11/);
    expect(turn?.querySelectorAll('[data-dice-mode=advantage]')).toHaveLength(1);
    const targets = [...(turn?.querySelectorAll('[data-target]') ?? [])].map((t) => t.textContent);
    expect(targets).toHaveLength(2);
    expect(targets[0]).toContain('Hit');
    expect(targets[1]).toContain('Miss');
    expect(targets.join(' ')).not.toMatch(/22|11|AC/);
    const player = render(<Fight {...fight('player')} viewer="player" form="N" dice="closed" />).container;
    expect(player.querySelector('[data-entry~="event:ev-hit"]')?.textContent).toContain('22 to hit');
  });

  it('form N opened: the attacker\'s dice stand under the attack\'s own line, never inside a target\'s row', () => {
    const { container } = render(<Fight {...fight('gm')} viewer="gm" form="N" dice="open" />);
    const turn = container.querySelector('[data-entry~="event:ev-hit"]');
    expect(turn?.querySelectorAll('[data-dice-proof]').length).toBeGreaterThan(1);
    expect(turn?.querySelectorAll('[data-target] [data-dice-proof]')).toHaveLength(0);
  });

  it('form N: a cast says its DC and every save total without a tap, a player the totals it is sent', () => {
    const gm = render(<Fight {...fight('gm')} viewer="gm" form="N" dice="closed" />).container.querySelector('[data-entry~="event:ev-fire"]')?.textContent ?? '';
    expect(gm).toMatch(/DC\s?15/);
    expect(gm).toContain('10 vs DC 15');
    expect(gm).toContain('16 vs DC 15');
    const player = render(<Fight {...fight('player')} viewer="player" form="N" dice="closed" />).container.querySelector('[data-entry~="event:ev-fire"]')?.textContent ?? '';
    expect(player).not.toMatch(/DC\s?\d/);
    expect(player).toContain('17 save');
  });

  it.each(['B', 'N'] as const)('form %s: the damage says what it is in words (its damage types) in the first row of an act only, and "Down" stands after the amount', (form) => {
    const { container } = render(<Fight {...fight('gm')} viewer="gm" form={form} dice="closed" />);
    const text = (key: string) => container.querySelector(`[data-entry~="${key}"]`)?.textContent ?? '';
    expect(text('event:ev-hit')).toMatch(/17\s*slashing \+ radiant/);
    expect(text('event:ev-crit')).toMatch(/10\s*slashing\s*Down/);
    expect(text('event:ev-crit')).not.toMatch(/Down.*10/);
    expect(text('r-bow')).toMatch(/8\s*piercing/);
    // The Fireball: one word for its six creatures, on the first.
    expect([...(container.querySelector('[data-entry~="event:ev-fire"]')?.querySelectorAll('[data-figure-word]') ?? [])].map((e) => e.textContent)).toEqual(['fire']);
  });

  it('form B names who is hit after "to"; a cast\'s creatures stand plain under it', () => {
    const { container } = render(<Fight {...fight('gm')} viewer="gm" form="B" dice="closed" />);
    expect(container.querySelector('[data-entry~="event:ev-hit"] [data-target]')?.textContent).toContain('to Skarn');
    expect(container.querySelector('[data-entry~="event:ev-cure"] [data-target]')?.textContent).toContain('to Odo');
    expect(container.querySelector('[data-entry~="event:ev-hold"]')?.textContent).not.toContain('to Scout');
  });

  it.each(['B', 'N'] as const)('form %s: a hidden name is the eye with its words for screen readers, never "(hidden)", and a bow is a bow', (form) => {
    const { container } = render(<Fight {...fight('gm')} viewer="gm" form={form} dice="closed" />);
    expect(container.textContent).not.toContain('(hidden)');
    expect(container.querySelectorAll('[aria-label="Name hidden from the players"]').length).toBeGreaterThan(2);
    expect(container.querySelector('[data-entry~="r-bow"] .lucide-bow-arrow')).not.toBeNull();
    expect(container.querySelector('[data-entry~="event:ev-hit"] .lucide-sword')).not.toBeNull();
  });

  it('form N: opening a Fireball keeps its creatures in their places, the dice come under them', () => {
    const keys = (dice: 'closed' | 'open') => [...render(<Fight {...fight('gm')} viewer="gm" form="N" dice={dice} />).container.querySelectorAll('[data-entry~="event:ev-fire"] [data-target]')].map((t) => (t as HTMLElement).dataset.target);
    expect(keys('open')).toEqual(keys('closed'));
    expect(keys('open')).toHaveLength(6);
  });

  it('form N2: one row per creature with its save total, outcome and amount; the attacker\'s number stays on the attacker\'s line', () => {
    const { container } = render(<Fight {...fight('gm')} viewer="gm" form="N2" dice="closed" />);
    const rows = (key: string) => [...container.querySelectorAll(`[data-act="${key}"] [data-target]`)].map((t) => t.textContent);
    expect(rows('event:ev-fire')).toEqual([expect.stringMatching(/^Bandit10Fail28/), expect.stringMatching(/^Cult Fanatic16Success14/), expect.stringMatching(/^Imp8Fail0/), expect.stringMatching(/^Brann17Success7/), 'OdoWaiting', expect.stringMatching(/^Skarn.*DM\u2019s call$/)]);
    expect(rows('event:ev-hit').join()).not.toMatch(/22|AC/);
    expect(container.querySelector('[data-act="event:ev-hit"] [data-deed-head]')?.textContent).toContain('22 vs AC 15');
    expect(container.querySelector('[data-act="event:ev-fire"] [data-deed-head]')?.textContent).toMatch(/DC\s?15.*DEX save.*half on a success/);
    // One type, all of it taken: the number stands once, in the creature's row.
    expect(container.querySelector('[data-act="event:ev-crit"]')?.textContent?.match(/10/g)).toHaveLength(1);
  });

  it('form N2 opened by a tap: the dice come under that row alone, every row stays as it is', () => {
    const { container, getByRole } = render(<Fight {...fight('gm')} viewer="gm" form="N2" dice="closed" />);
    const rows = () => [...container.querySelectorAll('[data-target], [data-deed-head]')].map((t) => t.outerHTML);
    const before = rows();
    fireEvent.click(getByRole('button', { name: 'Imp, show the dice' }));
    expect(rows()).toEqual(before);
    expect([...container.querySelectorAll('[data-row-dice]')].map((d) => d.textContent)).toEqual([expect.stringMatching(/5.*1d20 \+ 3.*Immune/)]);
  });

  it('the DM\'s cards in the form N2: the spell is named once, by the title, and a waiting save keeps its button', () => {
    const { container, getByRole } = render(<StateCard step={4} spell="fireball" event={buildEvent('fireball', 'rolled', ['odo'])} card={null} draft={cardDraft} />);
    expect(container.textContent?.match(/Fireball/g)).toHaveLength(1);
    expect(container.textContent).toContain('4 of 5 saves are in.');
    expect(container.querySelectorAll('[data-target]')).toHaveLength(5);
    expect(getByRole('button', { name: 'Roll the save for Odo' })).toBeInTheDocument();
  });
});
