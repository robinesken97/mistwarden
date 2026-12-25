// Added for Mistwarden on 2026-12-25.
/** The scene's conditions in the top bar: those the players know of, on every screen, and nothing without one. */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { CampaignMap } from '@/types';
import SceneLine, { sceneSentence } from '../SceneLine';

type Scene = CampaignMap['sceneConditions'];
const show = (sceneConditions: Scene) => render(<SceneLine conditions={sceneConditions} />).container;

describe('SceneLine', () => {
  it('names what the players are sent, and leaves out what the DM keeps', () => {
    const scene: Scene = [{ id: 'a', label: 'Rain', shown: true, effects: [] }, { id: 'b', label: 'Wind', effects: [] }, { id: 'c', label: 'Curse', shown: false, effects: [] }];
    const text = show(scene).textContent;
    expect(text).toContain('Rain, Wind');
    expect(text).not.toContain('Curse');
  });

  it('is not there with nothing to show', () => {
    expect(show([{ id: 'c', label: 'Curse', shown: false, effects: [] }])).toBeEmptyDOMElement();
    expect(show(undefined)).toBeEmptyDOMElement();
  });

  it('says what a condition does', () => {
    expect(sceneSentence({ label: 'Rain', effects: ['rangedDisadvantage', 'sightPerceptionDisadvantage'] })).toBe('Rain: ranged attacks have disadvantage, Perception by sight has disadvantage.');
    expect(sceneSentence({ label: 'Snow', effects: [] })).toBe('Snow.');
  });
});
