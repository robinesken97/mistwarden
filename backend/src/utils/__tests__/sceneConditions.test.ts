// Added for Mistwarden on 2026-12-26.
import { fromZero, keptMinutes, passSceneMinutes, sceneConditionsSentTo } from '../sceneConditions';
import type { SceneCondition } from '../../validators/maps';

const save = { ability: 'con' as const, dc: 13, everyMinutes: 60 };
const fumes = (more: Partial<SceneCondition> = {}): SceneCondition => ({ id: 'a', label: 'Fumes', shown: true, effects: [], save, ...more });
const passed = (from: number | undefined, minutes: number) => {
  const { list, due } = passSceneMinutes([fumes({ passedMinutes: from })], minutes);
  return [due[0]?.saves ?? 0, list[0].passedMinutes];
};

it('counts the saves due and keeps the rest', () => {
  expect(passed(undefined, 59)).toEqual([0, 59]);
  expect(passed(59, 1)).toEqual([1, 0]);
  expect(passed(20, 480)).toEqual([8, 20]);
  expect(passed(30, 100)).toEqual([2, 10]);
});

it('leaves an entry without a save as it is', () => {
  const plain = fumes({ save: undefined });
  expect(passSceneMinutes([plain], 600)).toEqual({ list: [plain], due: [] });
  expect(fromZero([plain])[0]).not.toHaveProperty('passedMinutes');
});

it('takes the minutes from the stored entry of the same id and save alone', () => {
  const stored = [fumes({ passedMinutes: 40 })];
  const after = (sent: SceneCondition, before: unknown = stored) => keptMinutes(before, [sent])[0].passedMinutes;
  expect(after(fumes({ passedMinutes: 59, label: 'Smoke' }))).toBe(40);
  expect(after(fumes({ id: 'b', passedMinutes: 59 }))).toBe(0);
  expect(after(fumes({ save: { ...save, dc: 14 } }))).toBe(0);
  expect(after(fumes({ save: undefined, passedMinutes: 59 }))).toBeUndefined();
  expect(after(fumes({ passedMinutes: 59 }), 'not a list')).toBe(0);
});

it('sends a player neither the save nor the minutes', () => {
  expect(sceneConditionsSentTo('PLAYER', [fumes({ passedMinutes: 40 })])).toEqual([{ id: 'a', label: 'Fumes', effects: [] }]);
});
