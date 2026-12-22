// Added for Mistwarden on 2026-12-22.
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import LogStream from '../LogStream';
import { EVENING, LONG, STATES, openable } from '@/pages/dev/logRows/samples';

const row = (container: HTMLElement, key: string) => container.querySelector<HTMLElement>(`[data-log-row="${key}"]`)!;

describe('the log rows', () => {
  it('opens a row with details and closes it again', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    const button = row(container, 'brann-longsword').querySelector('button')!;
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(row(container, 'brann-longsword').querySelector('[data-ledger]')).toBeNull();
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const details = document.getElementById(button.getAttribute('aria-controls')!)!;
    expect([...details.querySelectorAll('[data-ledger]')].map((line) => line.getAttribute('data-ledger'))).toEqual(['hit', 'damage']);
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(row(container, 'brann-longsword').querySelector('[data-ledger]')).toBeNull();
  });

  it('names a row by its whole content', () => {
    render(<LogStream blocks={EVENING} />);
    expect(screen.getByRole('button', { name: /^Bandit,\s*Longsword,\s*d20, rolled 15,\s*22,\s*Advantage\s*to hit,\s*17\s*Slashing damage$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Down.*Longsword.*Critical,\s*24\s*Slashing damage/ })).toBeInTheDocument();
  });

  it('draws a row with nothing to open as no button', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    expect(row(container, 'misty').querySelector('button')).toBeNull();
    expect(row(container, 'misty')).toHaveTextContent('2nd level');
  });

  it('puts joined entries into one box', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    const box = row(container, 'brann-longsword').closest('[data-log-entry]');
    expect(box).toContainElement(row(container, 'brann-fumble'));
    expect(box!.parentElement!.querySelectorAll('[data-log-entry]')).toHaveLength(1);
  });

  it('keeps a hairline between closed rows and none beside an open one', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    const ruled = () => ['brann-longsword', 'brann-critical', 'brann-fumble'].map((key) => row(container, key).className.includes('before:bg-hairline'));
    expect(ruled()).toEqual([false, true, true]);
    fireEvent.click(row(container, 'brann-critical').querySelector('button')!);
    expect(ruled()).toEqual([false, false, false]);
  });

  it('shows no result figure where no amount was sent', () => {
    const { container } = render(<LogStream blocks={STATES} />);
    for (const key of ['waiting', 'dm-call', 'hit', 'no-effect', 'not-healed']) {
      expect(row(container, key).querySelector('[data-log-figure]')).toBeNull();
    }
    expect(row(container, 'waiting').querySelector('[data-log-result]')).toHaveTextContent('Waiting');
    expect(row(container, 'not-healed').querySelector('[data-log-result]')).toHaveTextContent('Not healed undead');
  });

  it('says the states the sketch lacks', () => {
    const { container } = render(<LogStream blocks={STATES} />);
    expect(container).toHaveTextContent('Not applied yet.');
    expect(container).toHaveTextContent('Cancelled by Kesh: Counterspell.');
    expect(row(container, 'not-set')).toHaveTextContent('Prone not set');
    expect(row(container, 'not-healed')).toHaveTextContent('(hidden)');
    expect(container.querySelector('[data-log-entry="no-effect"]')).toHaveAttribute('data-dm-only');
    expect(container.querySelector('[data-log-entry="no-effect"]')).toHaveTextContent('DM only');
  });

  it('says "DM only" once: in the head where the whole turn is, else in the row', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    const skarn = container.querySelector<HTMLElement>('[data-log-group="skarn"]')!;
    expect(skarn.querySelector('header')).toHaveTextContent('DM only');
    expect(row(container, 'scimitar')).not.toHaveTextContent('DM only');
    expect(row(container, 'stealth')).toHaveTextContent('DM only');
  });

  it('heads what happened outside a fight', () => {
    render(<LogStream blocks={EVENING} />);
    expect(screen.getAllByRole('heading', { name: 'Outside a fight' })).toHaveLength(2);
  });

  it("finds a spell's ring by the spell's name, not as a school", () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    const ring = (key: string) => row(container, key).querySelector('[aria-hidden="true"]')!.innerHTML;
    expect(ring('fireball-head')).not.toBe(ring('misty'));
  });

  it('says why something was decided without the dice', () => {
    const { container } = render(<LogStream blocks={[...EVENING, ...STATES]} defaultOpen={['paralyzed', 'auto-critical']} />);
    expect(row(container, 'paralyzed').querySelector('[data-log-notes]')).toHaveTextContent('A paralyzed creature automatically fails STR and DEX saves.');
    expect(row(container, 'auto-critical').querySelector('[data-log-notes]')).toHaveTextContent('A hit from within 5 feet of a paralyzed creature is automatically a critical hit.');
  });

  it('writes a single d20 as its face and bonus and shows more dice under their formula', () => {
    const { container } = render(<LogStream blocks={LONG} defaultOpen={openable(LONG)} />);
    expect(row(container, 'dragon').querySelector('[data-log-formula]')).toHaveTextContent('DEX save20 + 7=27');
    expect(row(container, 'twelve').querySelectorAll('[data-log-details] [role="img"][aria-label^="d6"]')).toHaveLength(12);
  });

  it("writes a skill check's formula under the skill's name", () => {
    const { container } = render(<LogStream blocks={EVENING} defaultOpen={['perception']} />);
    expect(row(container, 'perception').querySelector('[data-log-formula]')).toHaveTextContent('Perception12 + 5=17');
  });

  it('reads dice the row already shows as their faces, without showing them again', () => {
    const { container } = render(<LogStream blocks={EVENING} defaultOpen={openable(EVENING)} />);
    const plain = [...container.querySelectorAll('[data-log-formula]')].find((f) => f.textContent?.startsWith('Roll'))!;
    expect(plain).toHaveTextContent('Roll4 + 6 + 3=13');
    expect(plain.parentElement!.querySelector('[data-log-dice]')).toBeNull();
  });

  it("keeps a state with the name's last word, and a ledger's last die with what is added", () => {
    const { container } = render(<LogStream blocks={[...EVENING, ...LONG]} defaultOpen={openable(EVENING)} />);
    const name = row(container, 'warlord-fire').querySelector('[data-log-name]')!;
    expect(name).toHaveTextContent('Hobgoblin Warlord, Down');
    expect(name.querySelector('[data-state]')!.parentElement).toHaveTextContent(/^Warlord, Down/);
    for (const tail of container.querySelectorAll('[data-log-tail]')) expect(tail.querySelectorAll('[data-die], svg, [role="img"]').length).toBeGreaterThan(0);
    expect(container.querySelector('[data-ledger="damage"] [data-log-tail]')).toHaveTextContent(/[+-] \d/);
  });

  it('leaves the sentence under a ledger outside the part its line runs through', () => {
    const { container } = render(<LogStream blocks={STATES} defaultOpen={openable(STATES)} />);
    expect(container.querySelector('[data-log-ledger]')).toBeInTheDocument();
    expect(container.querySelector('[data-log-ledger] [data-log-notes]')).toBeNull();
  });

  it('sums a turn without a plus before healing', () => {
    const { container } = render(<LogStream blocks={EVENING} />);
    expect(container.querySelector('[data-log-group="tamsin"] [data-log-sum="heal"]')).toHaveTextContent(/^7 healing$/);
    expect(container.querySelector('[data-log-group="tamsin"] [data-log-sum="damage"]')).toHaveTextContent('11 Fire damage');
  });
});
