import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { ACTION_ICON_GLYPHS } from '@/components/campaign/map/actionIconData';
import { STATE_ICON_GLYPHS } from '@/components/campaign/map/stateIconData';
import { TURN_ROWS } from '@/utils/turnActions';
import ActionIcon from '../ActionIcon';

describe('ActionIcon', () => {
  it('has a symbol for each of the ten standard actions, Stand up, Climb, Swim, Surprised, Fall and Fly', () => {
    for (const { key } of TURN_ROWS) expect(ACTION_ICON_GLYPHS, key).toHaveProperty(key);
    for (const name of ['standUp', 'climb', 'swim', 'surprised', 'fall', 'fly']) expect(ACTION_ICON_GLYPHS, name).toHaveProperty(name);
  });

  it('reuses the state glyphs for Dodge and Fly and draws no other state glyph twice', () => {
    expect(ACTION_ICON_GLYPHS.dodge).toBe(STATE_ICON_GLYPHS.dodging);
    expect(ACTION_ICON_GLYPHS.fly).toBe(STATE_ICON_GLYPHS.wing);
    const stateShapes = new Set(Object.values(STATE_ICON_GLYPHS).map((g) => g.parts.map((p) => p.d).join('|')));
    for (const [name, glyph] of Object.entries(ACTION_ICON_GLYPHS)) {
      if (name === 'dodge' || name === 'fly') continue;
      expect(stateShapes.has(glyph.parts.map((p) => p.d).join('|')), name).toBe(false);
    }
  });

  it('is hidden from screen readers beside its own word and names itself alone', () => {
    const { container, rerender } = render(<ActionIcon name="dash" />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    rerender(<ActionIcon name="dash" label="Dash" />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-label', 'Dash');
  });
});
