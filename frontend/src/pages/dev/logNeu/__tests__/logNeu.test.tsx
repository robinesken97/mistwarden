// Added for Mistwarden on 2026-12-19. The new log forms draw nothing a player is not sent, and every number with the one who rolled it.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fight } from '../data';
import Fight, { FORMS, type FightProps } from '../forms';
import { logItems, toActs } from '../model';
import { cardDraft } from '../cardDraft';
import type { Look } from '../TargetLine';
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
    expect(acts.map((a) => a.what)).toEqual(['Perception', 'Longbow', 'Hold Person', 'Acid Splash', 'Longsword', 'Longsword', 'Flame Tongue', 'Scimitar', 'Stealth', 'Cure Wounds', 'Fireball']);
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

  describe('form L', () => {
    const list = (look?: Look, viewer: 'gm' | 'player' = 'gm') => render(<Fight {...fight(viewer)} viewer={viewer} form="L" dice="closed" look={look} />);
    const rowsOf = (container: HTMLElement, key: string) => [...container.querySelectorAll(`[data-act="${key}"] [data-target]`)].map((t) => t.textContent);

    it('has one row per creature with amount, save total and outcome; the attacker\'s number stays on the attacker\'s line', () => {
      const { container } = list();
      expect(rowsOf(container, 'event:ev-fire')).toEqual([expect.stringMatching(/^Bandit2810Fail$/), expect.stringMatching(/^Cult Fanatic1416Success$/), expect.stringMatching(/^Imp08Fail$/), expect.stringMatching(/^Brann717Success$/), 'OdoWaiting', expect.stringMatching(/^Skarn.*DM\u2019s call$/)]);
      expect(rowsOf(container, 'event:ev-hit').join()).not.toMatch(/22|AC/);
      expect(container.querySelector('[data-act="event:ev-hit"] [data-deed-head]')?.textContent).toContain('22 vs AC 15');
      expect(container.querySelector('[data-act="event:ev-fire"] [data-facts]')?.textContent).toMatch(/^DC\s?15\s?DEX28$/);
      // One type, all of it taken: the number stands once, in the creature's row.
      expect(container.querySelector('[data-act="event:ev-crit"]')?.textContent?.match(/10/g)).toHaveLength(1);
      expect(rowsOf(container, 'event:ev-crit')[0]).toBe('OdoDown10Critical hit');
    });

    it('marks every damage with its types, and a saved half beside the resistance', () => {
      const { container } = list();
      const of = (key: string, at = 0) => [...container.querySelectorAll(`[data-act="${key}"] [data-target]`)[at].querySelectorAll('[data-amount] [role=img]')].map((e) => e.getAttribute('aria-label'));
      expect(of('event:ev-hit')).toEqual(['Slashing', 'Radiant']);
      expect(of('event:ev-fire', 3)).toEqual(['Fire', 'Half damage, the save succeeded', 'Resisted']);
      expect(container.querySelectorAll('[data-amount] .text-ink-muted')).toHaveLength(0);
    });

    it('?damage=right puts the amount after the outcome', () => {
      expect(rowsOf(list({ damage: 'right', marks: 'under' }).container, 'event:ev-fire')[0]).toBe('Bandit10Fail28');
    });

    it('gives a player no empty roll cell: only the sheet they read has a save total', () => {
      const { container } = list(undefined, 'player');
      expect(container.querySelectorAll('[data-target] [data-total]')).toHaveLength(1);
      expect(rowsOf(container, 'event:ev-hold')).toEqual(['ScoutParalyzedFail', 'Cult FanaticSuccess']);
      expect(container.querySelector('[data-act="event:ev-hit"] [data-facts]')?.textContent).toBe('Damage rolled17');
    });

    it('opened by a tap: the dice come under that row alone, every row stays as it is', () => {
      const { container, getByRole } = list();
      const rows = () => [...container.querySelectorAll('[data-target], [data-deed-head]')].map((t) => t.outerHTML);
      const before = rows();
      fireEvent.click(getByRole('button', { name: 'Imp, show the dice' }));
      expect(rows()).toEqual(before);
      expect([...container.querySelectorAll('[data-row-dice]')].map((d) => d.textContent)).toEqual([expect.stringMatching(/5.*1d20 \+ 3.*Immune/)]);
      fireEvent.click(container.querySelector<HTMLElement>('[data-act="event:ev-hit"] button[aria-expanded]')!);
      expect(container.querySelector('[data-sums]')?.textContent).toBe('8 slashing9 radiant');
    });
  });

  describe('form F', () => {
    const list = (more: Partial<FightProps> = {}, given: Parameters<typeof fight>[1] = {}) => render(<Fight {...fight(more.viewer ?? 'gm', given)} viewer="gm" form="F" dice="closed" {...more} />);
    const act = (container: HTMLElement, key: string) => container.querySelector<HTMLElement>(`[data-act="${key}"]`)!;
    const head = (container: HTMLElement, key: string) => act(container, key).querySelector('[data-action-head]');
    const rowsOf = (container: HTMLElement, key: string) => [...act(container, key).querySelectorAll('[data-target]')].map((t) => t.textContent);

    it('a row reads name, save, outcome and at the far right what the creature took', () => {
      const { container } = list();
      expect(rowsOf(container, 'event:ev-fire')).toEqual(['Bandit10Fail28', 'Cult Fanatic16Success14', 'Imp8Fail0', 'Brann17Success7', 'OdoWaiting', expect.stringMatching(/^Skarn.*DM\u2019s call$/)]);
      expect(head(container, 'event:ev-fire')?.textContent).toMatch(/^Fireball3rd level\W*DC\s?15\s?DEX28fire$/);
    });

    describe('?outcome=', () => {
      const look = (query: string) => { window.history.pushState({}, '', `/dev/log-neu${query}`); };
      afterEach(() => look(''));
      const outcomes = (container: HTMLElement, key = 'event:ev-fire') => [...act(container, key).querySelectorAll('[data-target] [data-outcome]')].map((o) => o.textContent || o.getAttribute('aria-label'));

      it('K: short words, also for the pending states', () => {
        look('?outcome=K');
        const { container } = list({}, { applied: true });
        expect(outcomes(container)).toEqual(['Fail', 'Pass', 'Fail', 'Pass', 'Fail', 'Pass']);
        expect(outcomes(container, 'event:ev-hit')).toEqual(['Hit']);
        expect(outcomes(container, 'event:ev-crit')).toEqual(['Crit']);
        expect(outcomes(list().container)).toContain('Wait');
      });

      it('S: a symbol with the word as its name; saves take the shield, attacks the check; a critical hit is told apart', () => {
        look('?outcome=S');
        const { container } = list({}, { applied: true });
        expect(outcomes(container)).toEqual(['Fail', 'Success', 'Fail', 'Success', 'Fail', 'Success']);
        expect(act(container, 'event:ev-fire').querySelector('[data-outcome] .lucide-shield-check')).not.toBeNull();
        expect(act(container, 'event:ev-hit').querySelector('[data-outcome] .lucide-check')).not.toBeNull();
        expect(act(container, 'event:ev-miss').querySelector('[data-outcome] .lucide-x')).not.toBeNull();
        expect(act(container, 'event:ev-crit').querySelector('[data-outcome] .lucide-sparkle')).not.toBeNull();
        expect(act(container, 'event:ev-hit').querySelector('[data-outcome] .lucide-sparkle')).toBeNull();
        expect(outcomes(list().container)).toEqual(expect.arrayContaining(['Waiting', 'DM\u2019s call']));
        expect(container.querySelector('[data-outcome-cell]')?.textContent).toBe('');
      });

      it('the damage column has a hairline in every row of every entry; the outcome stands left of it, the cell right of it is never empty: a number, a dash, a condition with its word, a clock or a hand', () => {
        const { container } = list();
        for (const key of ['ev-hold', 'ev-acid', 'ev-hit', 'ev-miss', 'ev-crit', 'ev-cure', 'ev-fire']) {
          const a = act(container, `event:${key}`);
          expect(a.querySelectorAll('[data-column-line]')).toHaveLength(a.querySelectorAll('[data-target]').length);
          for (const f of a.querySelectorAll('[data-target] [data-figure]')) expect(f.querySelector('[data-number], [data-outcome], [data-dash], svg')).not.toBeNull();
        }
        // The outcome of every row that is not waiting stands left of the line, whether it took damage or not: a miss says its cross there, a dash right of it.
        const [scout, hold] = act(container, 'event:ev-hold').querySelectorAll('[data-target]');
        expect(scout.querySelector('[data-figure]')?.textContent).toBe('Paralyzed');
        expect(scout.querySelector('[data-outcome-cell] [data-outcome]')).not.toBeNull();
        expect(hold.querySelector('[data-outcome-cell] [data-outcome]')).not.toBeNull();
        expect(hold.querySelector('[data-figure] [data-dash]')).not.toBeNull();
        const miss = act(container, 'event:ev-miss');
        expect(miss.querySelector('[data-outcome-cell] [data-outcome]')).not.toBeNull();
        expect(miss.querySelector('[data-figure] [data-dash]')).not.toBeNull();
        // Mixed entry (Acid Splash): the Bandit failed and took damage, the Cult Fanatic saved: both outcomes left, a number and a dash right.
        const [bandit, fanatic] = act(container, 'event:ev-acid').querySelectorAll('[data-target]');
        expect(bandit.querySelector('[data-outcome-cell] [data-outcome]')).not.toBeNull();
        expect(bandit.querySelector('[data-figure] [data-number]')?.textContent).toBe('5');
        expect(fanatic.querySelector('[data-outcome-cell] [data-outcome]')).not.toBeNull();
        expect(fanatic.querySelector('[data-figure] [data-dash]')).not.toBeNull();
        // Healing is said by the heart, the number and its word: no outcome at all.
        expect(act(container, 'event:ev-cure').querySelector('[data-outcome]')).toBeNull();
        // Waiting says so right of the line (a clock, a hand), never left, on the same axis as a dash.
        const fire = [...act(container, 'event:ev-fire').querySelectorAll('[data-target]')];
        expect(fire.slice(-2).map((t) => t.querySelectorAll('[data-figure] [data-axis] [data-outcome]').length)).toEqual([1, 1]);
        expect(fire.slice(-2).map((t) => t.querySelectorAll('[data-outcome-cell] [data-outcome]').length)).toEqual([0, 0]);
      });

      it('a word wider than its number (a Maul\'s "bludgeoning") stands under symbol and number as one group, and the cell for a miss has the same axis', () => {
        const { container } = list({}, { cut: 'word' });
        const row = act(container, 'event:ev-maul').querySelector('[data-target]')!;
        expect(row.querySelector('[data-type-word]')?.textContent).toBe('bludgeoning');
        expect(row.querySelector('[data-figure] [data-number]')?.textContent).toBe('12');
        expect(row.querySelectorAll('[data-figure] [data-symbols] [role=img]')).toHaveLength(1);
        expect(row.querySelector('[data-outcome-cell] [data-outcome]')).not.toBeNull();
        expect(act(list().container, 'event:ev-miss').querySelector('[data-axis]')).not.toBeNull();
      });

      it('?target=head keeps an attack\'s damage in the head; its row has the line and says its outcome right of it', () => {
        look('?target=head');
        const { container } = list();
        expect(act(container, 'event:ev-hit').querySelectorAll('[data-column-line]')).toHaveLength(1);
        expect(act(container, 'event:ev-hit').querySelector('[data-target] [data-figure] [data-number]')).toBeNull();
        expect(head(container, 'event:ev-hit')?.querySelector('[data-number]')?.textContent).toBe('17');
      });
    });

    it('an attack on one creature: the head says who, what and against what, the number stands in the creature\'s row', () => {
      const { container } = list();
      expect(head(container, 'event:ev-hit')?.textContent).toMatch(/^Longsword\s*22 vs AC 15\s*$/);
      expect(head(container, 'event:ev-hit')?.querySelector('[data-figure]')).toBeNull();
      expect(rowsOf(container, 'event:ev-hit').join()).toMatch(/Hit17$/);
      expect(rowsOf(container, 'event:ev-miss')).toEqual([expect.stringMatching(/Miss$/)]);
      expect(rowsOf(container, 'event:ev-crit')).toEqual(['OdoDownCritical hit10slashing']);
      expect(rowsOf(container, 'event:ev-cure')).toEqual([expect.stringMatching(/Odo.*9healing$/)]);
      // A player is not sent what the creature took: the rolled sum stands there, muted.
      const player = list({ viewer: 'player' }).container;
      expect(rowsOf(player, 'event:ev-hit').join()).toMatch(/Hit17$/);
      expect(act(player, 'event:ev-hit').querySelector('[data-target] [data-number]')?.hasAttribute('data-applied')).toBe(false);
    });

    it('two types: their symbols stand one above the other left of the number, one type: its word; three or more: one symbol for the sum, whose tooltip names every type', () => {
      const { container } = list();
      const sum = act(container, 'event:ev-hit').querySelector('[data-target] [data-figure]')!;
      expect(sum.querySelectorAll('[data-symbols] [role=img]')).toHaveLength(2);
      expect(sum.querySelector('[data-type-symbols]')).toBeNull();
      expect(sum.querySelector('[data-type-word]')).toBeNull();
      expect(act(container, 'event:ev-crit').querySelector('[data-type-word]')?.textContent).toBe('slashing');
      const types = list({}, { cut: 'types' }).container;
      // Meteor Swarm: the head's number has the stack, the targets' bare numbers have none.
      const meteor = act(types, 'event:ev-meteor');
      expect(meteor.querySelectorAll('[data-head-figure] [data-symbols] [role=img]')).toHaveLength(2);
      expect(meteor.querySelectorAll('[data-target] [data-symbols] [role=img]')).toHaveLength(0);
      // Flame Tongue (four types): one muted symbol, no types beside or under the number.
      const flame = act(types, 'event:ev-flame').querySelector('[data-target] [data-figure]')!;
      const symbol = flame.querySelectorAll('[data-symbols] [role=img]');
      expect(symbol).toHaveLength(1);
      expect(symbol[0].getAttribute('aria-label')).toBe('Slashing, fire, radiant and force damage.');
      expect(flame.querySelector('[data-type-symbols]')).toBeNull();
      window.history.pushState({}, '', '/dev/log-neu?target=head');
      const other = list().container;
      window.history.pushState({}, '', '/dev/log-neu');
      expect(head(other, 'event:ev-hit')?.querySelectorAll('[data-symbols] [role=img]')).toHaveLength(2);
      expect(rowsOf(other, 'event:ev-hit').join()).not.toMatch(/\d/);
    });

    it('a sign beside two stacked types stands alone at the height of its type\'s symbol; the totals add up', () => {
      const { container } = list();
      const row = act(container, 'event:ev-edge').querySelector('[data-target]')!;
      expect(row.querySelectorAll('[data-figure] [data-symbols] [role=img]')).toHaveLength(2);
      const marks = row.querySelectorAll('[data-stack-signs] [data-mark]');
      expect([...marks].map((m) => m.getAttribute('aria-label'))).toEqual(['Resistant to fire']);
      expect(row.querySelectorAll('[data-pairs] svg')).toHaveLength(0);
      // The fire slot is the second: the sign stands in it.
      expect(row.querySelectorAll('[data-stack-signs] > span')[1].querySelector('[data-mark]')).not.toBeNull();
      expect(row.querySelector('[data-number]')?.textContent).toBe('11');
    });

    it('opened, several types are one line each, then the sum; a creature whose types were treated differently says its split', () => {
      const { container } = render(<Fight {...fight('gm', { cut: 'types', applied: true })} viewer="gm" form="F" dice="closed" />);
      const flame = container.querySelector<HTMLElement>('[data-act="event:ev-flame"]')!;
      fireEvent.click(flame.querySelector<HTMLElement>('button[aria-expanded]')!);
      expect([...flame.querySelectorAll('[data-source]')].map((d) => d.textContent)).toEqual([expect.stringMatching(/^To hit/), expect.stringMatching(/^Slashing/), expect.stringMatching(/^Fire/), expect.stringMatching(/^Radiant/), expect.stringMatching(/^Force/), 'Total41']);
      const meteor = container.querySelector<HTMLElement>('[data-act="event:ev-meteor"]')!;
      expect([...meteor.querySelectorAll('[data-target]')].map((t) => t.querySelectorAll('[data-mark]').length)).toEqual([0, 0, 0, 1, 1]);
      // A sign stands with the symbol of ITS type (never with the type the creature still takes), and says so in words.
      const pairOf = (name: string) => [...meteor.querySelectorAll('[data-target]')].find((t) => t.textContent?.startsWith(name))!.querySelector('[data-pairs]')!;
      expect(['Imp', 'Brann'].map((n) => [...pairOf(n).querySelectorAll('[data-mark]')].map((m) => m.getAttribute('aria-label')))).toEqual([['Immune to fire'], ['Resistant to fire']]);
      expect(['Imp', 'Brann'].map((n) => pairOf(n).querySelectorAll('svg, img').length)).toEqual([2, 2]);
      fireEvent.click(meteor.querySelector<HTMLElement>('[data-target] button[aria-label^="Imp"], button[aria-label^="Imp"]')!);
      expect([...meteor.querySelectorAll('[data-split] > div')].map((l) => l.textContent)).toEqual(['Fire0', 'Bludgeoning71']);
    });

    it('marks: immune stands alone, resistant and vulnerable cancel, half is not said where a made save says it', () => {
      const marks = (key: string, rows: string[]) => rows.map((name) => [...act(list({}, { applied: true }).container, key).querySelectorAll('[data-target]')].find((t) => t.textContent?.startsWith(name))?.querySelectorAll('[data-mark]'));
      const fire = marks('event:ev-fire', ['Cult Fanatic', 'Imp', 'Brann']);
      expect(fire.map((m) => [...(m ?? [])].map((e) => e.getAttribute('data-mark')))).toEqual([[], ['immunity'], ['resistance']]);
    });

    it('each entry reserves the room of its own marks, none without: the number ends on the right line', () => {
      const { container } = list();
      const var_ = (key: string, name: string) => act(container, key).style.getPropertyValue(name);
      expect(var_('event:ev-fire', '--marks')).toBe('1.25rem');
      // One number line for the whole log: every entry's number box is two digits wide and centred on the same line (a three-digit one hangs out 6.4 px each side).
      expect(['event:ev-fire', 'event:ev-hit', 'r-perception'].map((k) => var_(k, '--num'))).toEqual(['1.6rem', '1.6rem', '1.6rem']);
      expect(var_('event:ev-hit', '--marks')).toBe('0rem');
      expect(var_('event:ev-hold', '--marks')).toBe('0rem');
    });

    it('names the type once, under the head\'s number; ?word=rows under every number', () => {
      const words = (more?: Partial<FightProps>) => [...act(list(more).container, 'event:ev-fire').querySelectorAll('[data-type-word]')].map((w) => w.textContent);
      expect(words()).toEqual(['fire']);
      expect(words({ word: 'rows' })).toEqual(['fire', 'fire', 'fire', 'fire', 'fire']);
    });

    it('every number of a row or card row is bold, before and after the hit points are changed; the head\'s is the roll, one step heavier', () => {
      const weights = (container: HTMLElement) => [...act(container, 'event:ev-fire').querySelectorAll<HTMLElement>('[data-number]')].map((n) => (n.className.includes('font-extrabold') ? 'head' : n.className.includes('font-bold') ? 'bold' : 'other'));
      expect(weights(list().container)).toEqual(['head', 'bold', 'bold', 'bold', 'bold']);
      expect(weights(list({}, { applied: true }).container)).toEqual(['head', ...Array(6).fill('bold')]);
    });

    it('a row\'s number keeps its applied state (data-applied) once the hit points are changed; the head\'s is the roll, but where it stands for a lone target not changed yet', () => {
      const bold = (container: HTMLElement, key = 'event:ev-fire') => [...act(container, key).querySelectorAll('[data-number]')].map((n) => n.hasAttribute('data-applied'));
      expect(bold(list().container)).toEqual([true, false, false, false, false]);
      expect(bold(list({}, { applied: true }).container)).toEqual(Array(7).fill(true));
      const { events, rolls } = fight('gm');
      const hit = events['ev-hit'];
      const open = { ...events, 'ev-hit': { ...hit, targets: [{ ...hit.targets[0], damage: { amount: 17, applied: false, defenses: [] } }] } };
      expect(bold(render(<Fight events={open} rolls={rolls} viewer="gm" form="F" dice="closed" />).container, 'event:ev-hit')).toEqual([false]);
    });

    it('a number without a symbol of its own has the dice beside it, a save\'s head a d20, nobody else', () => {
      const { container } = list();
      expect(head(container, 'r-perception')?.querySelectorAll('.lucide-dices')).toHaveLength(1);
      expect(head(container, 'event:ev-miss')?.querySelectorAll('.lucide-dices')).toHaveLength(1);
      expect(act(container, 'event:ev-fire').querySelectorAll('[data-roll] .lucide-dices')).toHaveLength(4);
      expect(head(container, 'event:ev-fire')?.querySelectorAll('.lucide-dices')).toHaveLength(0);
    });

    it('the head opens to every die by its source, a row to its own save; nothing else moves', () => {
      const { container, getByRole } = list();
      const rows = () => [...container.querySelectorAll('[data-target]')].map((t) => t.outerHTML);
      const before = rows();
      fireEvent.click(getByRole('button', { name: 'Imp, show the dice' }));
      fireEvent.click(act(container, 'event:ev-hit').querySelector<HTMLElement>('button[aria-expanded]')!);
      fireEvent.click(act(container, 'event:ev-fire').querySelector<HTMLElement>('button[aria-expanded]')!);
      expect(rows()).toEqual(before);
      expect([...container.querySelectorAll('[data-row-dice]')].map((d) => d.textContent)).toEqual([expect.stringMatching(/5.*1d20 \+ 3.*Immune/)]);
      expect([...act(container, 'event:ev-hit').querySelectorAll('[data-source]')].map((d) => d.textContent)).toEqual([expect.stringMatching(/^To hit17.*9.*22$/), expect.stringMatching(/^Slashing51d8 \+ 38$/), expect.stringMatching(/^Radiant452d69$/), 'Total17']);
      expect(act(container, 'event:ev-fire').querySelector('[data-dice]')?.textContent).toMatch(/^63425134.*8d6/);
      expect(act(container, 'event:ev-hold').querySelector('[data-opens]')).toBeNull();
    });

    it('a player has the rolled sum as today, and no dice or type where a number is not sent', () => {
      const { container } = list({ viewer: 'player' });
      expect(head(container, 'event:ev-fire')?.textContent).toContain('28');
      expect(rowsOf(container, 'event:ev-fire')).toEqual(['BanditFail', 'Cult FanaticSuccess', 'Brann17Success', 'OdoWaiting', 'Unknown creatureDM\u2019s call']);
      expect(act(container, 'event:ev-fire').querySelectorAll('[data-target] .lucide-dices')).toHaveLength(1);
      expect(act(container, 'event:ev-fire').querySelectorAll('[data-target] [data-number]')).toHaveLength(0);
    });
  });

  it('the player\'s save card in form F: who casts what, the DC once, their own row', () => {
    const { container } = render(<StateCard step={3} spell="fireball" event={buildEvent('fireball', 'rolled', ['odo', 'tamsin'])} card={null} draft={cardDraft(false)} />);
    expect(container.querySelector('[data-action-head]')?.textContent).toMatch(/Maren casts Fireball3rd level.*DC\s?15\s?DEX.*28fire/);
    expect([...container.querySelectorAll('[data-target]')].map((t) => t.textContent)).toEqual([expect.stringMatching(/^TamsinDEX.*Your save$/)]);
  });

  it.each([true, false])('the DM\'s cards in the forms L and F (L: %s): the spell is named once, by the title, and a waiting save keeps its button', (ruled) => {
    const { container, getByRole } = render(<StateCard step={4} spell="fireball" event={buildEvent('fireball', 'rolled', ['odo'])} card={null} draft={cardDraft(ruled)} />);
    expect(container.textContent?.match(/Fireball/g)).toHaveLength(1);
    expect(container.textContent).toContain('4 of 5 saves are in.');
    expect(container.querySelectorAll('[data-target]')).toHaveLength(5);
    expect(container.querySelectorAll('[data-target-line]')).toHaveLength(4);
    expect(getByRole('button', { name: 'Roll the save for Odo' })).toBeInTheDocument();
  });
});
