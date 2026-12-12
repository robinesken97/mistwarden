/**
 * WebKit paints an element with `opacity` (its own transparency layer) inside a CSS multi-column box at the wrong place:
 * the dice marks of the second column of skills showed up in a column under the list, beside the inventory. Nothing inside the
 * columns may carry an opacity class (jsdom does not paint, so the classes are what can be checked).
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { SkillsList, SKILL_NAMES } from '../components/SkillsList';

const skills = Object.fromEntries(Object.keys(SKILL_NAMES).map((key) => [key, { proficient: false, expertise: false, bonus: 1 }]));

describe('the skills list, in columns', () => {
  it('has no transparency layer inside the columns', () => {
    const { container } = render(<SkillsList skills={skills} customSkills={[{ name: 'Tinker', proficient: true, expertise: false, bonus: 2 }]} onRoll={() => {}} />);
    const columns = container.querySelectorAll('[class*="columns-"]');
    expect(columns.length).toBeGreaterThan(0);
    for (const box of columns) {
      for (const el of box.querySelectorAll('*')) {
        const classes = (el.getAttribute('class') ?? '').split(/\s+/);
        expect(classes.filter((c) => /(^|:)opacity-/.test(c))).toEqual([]);
      }
    }
  });
});
