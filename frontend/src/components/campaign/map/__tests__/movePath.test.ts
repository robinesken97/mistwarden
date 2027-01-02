// Added for Mistwarden on 2026-12-14 (p08 move-tele).
import { describe, it, expect } from 'vitest';
import { planMovePath, planTips } from '../layers/drawMovePath';
import { paintCell } from '../tools/useDifficultTool';
import { rangeInFeet } from '@/utils/spells';
import { nextTo } from '../TeleportCard';
import { leftChip } from '../../tokenCard/MovementSlot';

const rules = (difficult: string[] = []) => ({ feetPerSquare: 5, difficult: new Set(difficult) });

describe('the way on a 70 by 70 map', () => {
  it('is found well within a frame, and kept while the square stays', () => {
    const feet = { feetPerSquare: 5, difficult: new Set<string>(), blocked: new Set(Array.from({ length: 12 }, (_, i) => `${35},${28 + i}`)) };
    const map = { width: 70, height: 70 };
    const from = { x: 30, y: 34 };
    const times = Array.from({ length: 60 }, (_, i) => {
      const start = performance.now();
      planMovePath(from, { x: 36 + (i % 7), y: 30 + (i % 9) }, feet, 0, 60, map);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    // Under 2 ms when run alone; the bound is wide for a busy machine.
    if (process.env.SHOW_TIMES) console.warn(`median ${times[30].toFixed(2)} ms, slowest ${times[59].toFixed(2)} ms`);
    expect(times[30]).toBeLessThan(20);
    const plan = planMovePath(from, { x: 39.9, y: 34 }, feet, 0, 60, map);
    expect(planMovePath(from, { x: 40.2, y: 34.1 }, feet, 0, 60, map)).toBe(plan);
  });
});

describe('the measured path (mock move-tele 2)', () => {
  it('costs 5 ft a square and 10 ft into difficult terrain, counted on from the feet already moved', () => {
    // Ilse has moved 20 of 30 ft: two squares, then one difficult, then one more difficult.
    const plan = planMovePath({ x: 1, y: 4 }, { x: 5, y: 4 }, rules(['4,4', '5,4']), 20, 30);
    expect(plan.steps.map((s) => s.costFt)).toEqual([5, 5, 10, 10]);
    expect(plan.steps.map((s) => s.totalFt)).toEqual([25, 30, 40, 50]);
    expect(plan.steps.map((s) => s.within)).toEqual([true, true, false, false]);
    expect(plan.costFt).toBe(30);
    expect(planTips(plan)).toEqual({ reach: { index: 1, text: '30 of 30 ft' }, end: { text: '50 of 30 ft', tone: 'danger' } });
  });

  it('is green to the end inside the budget, with no tip where it runs out', () => {
    const plan = planMovePath({ x: 0, y: 0 }, { x: 2, y: 2 }, rules(), 0, 30);
    expect(plan.steps.every((s) => s.within)).toBe(true);
    expect(planTips(plan)).toEqual({ reach: null, end: { text: '10 of 30 ft', tone: 'ok' } });
  });

  it('without a budget (out of a fight, or no speed known) says what the move costs', () => {
    const plan = planMovePath({ x: 0, y: 0 }, { x: 3, y: 0 }, rules(['2,0']), 0, null);
    expect(plan.steps.every((s) => s.within)).toBe(true);
    expect(planTips(plan)).toEqual({ reach: null, end: { text: '20 ft  (3 sq)', tone: 'neutral' } });
  });

  it('red from the first square when the budget is spent already', () => {
    const plan = planMovePath({ x: 0, y: 0 }, { x: 1, y: 0 }, rules(), 30, 30);
    expect(plan.steps[0].within).toBe(false);
    expect(planTips(plan).reach).toBeNull();
  });
});

describe('the token card chip Left', () => {
  it('is green, yellow once a third or less is left, and never below 0', () => {
    expect(leftChip(30, 0)).toEqual({ tone: 'ok', text: '30 of 30 ft left' });
    expect(leftChip(30, 20)).toEqual({ tone: 'warn', text: '10 of 30 ft left' });
    expect(leftChip(30, 45)).toEqual({ tone: 'warn', text: '0 of 30 ft left' });
  });
});

describe('painting difficult squares', () => {
  it('marks a square once and clears it', () => {
    const one = paintCell([], { x: 2, y: 3 }, true);
    expect(one).toEqual([{ x: 2, y: 3 }]);
    expect(paintCell(one, { x: 2, y: 3 }, true)).toBe(one);
    expect(paintCell(one, { x: 2, y: 3 }, false)).toEqual([]);
  });
});

describe('the Teleport card', () => {
  it('reads a spell range in feet from the library words', () => {
    expect(rangeInFeet('500 feet')).toBe(500);
    expect(rangeInFeet('1 mile')).toBe(5280);
    expect(rangeInFeet('Self')).toBeUndefined();
    expect(rangeInFeet(null)).toBeUndefined();
  });

  it('offers to take along creatures whose squares touch the token, diagonals too', () => {
    const at = (x: number, y: number, w = 1) => ({ position: { x, y }, size: { width: w, height: w } });
    expect(nextTo(at(2, 4), at(1, 5))).toBe(true);
    expect(nextTo(at(2, 4), at(4, 4))).toBe(false);
    // A large creature's far square still touches.
    expect(nextTo(at(2, 4), at(3, 2, 2))).toBe(true);
  });

  it('counts hexes on a hex map, and says so', () => {
    const hex = { width: 20, height: 20, gridSize: 50, gridType: 'hexPointy', gridOffsetX: 0, gridOffsetY: 0 };
    const plan = planMovePath({ x: 2, y: 5 }, { x: 2, y: 11 }, { ...rules([]), hex }, 0, null);
    expect(plan.steps).toHaveLength(6);
    expect(planTips(plan).end.text).toBe('30 ft  (6 hex)');
  });
});
