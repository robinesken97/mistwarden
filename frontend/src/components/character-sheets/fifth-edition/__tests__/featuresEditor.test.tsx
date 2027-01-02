/**
 * Editing Features & Traits on the 5E sheet.
 *
 * The reported bug: "Add Feature" did nothing. The button appended a blank row
 * to the sheet, but the rows were *derived* from the sheet through the shared
 * reader — and that reader drops entries with no name, which is right for
 * storage and wrong for an editor, because a row you are about to type into is
 * nameless by definition. So the new row was discarded on the same render that
 * created it and the button looked dead.
 *
 * These drive the real editor: click the button, expect a row to type into.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { chooseOption } from '@/test/select';
import { resyncFeatures } from '@/utils/rules/effects/resync';
import type { Character } from '../../../../types';
import { openNth } from './editorNav';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
}));

/** The 18 skills, all unproficient. */
function blankSkills(): Record<string, { proficient: boolean; expertise: boolean; bonus: number }> {
  const keys = [
    'acrobatics', 'animalHandling', 'arcana', 'athletics', 'deception', 'history',
    'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception',
    'performance', 'persuasion', 'religion', 'sleightOfHand', 'stealth', 'survival',
  ];
  return Object.fromEntries(keys.map((k) => [k, { proficient: false, expertise: false, bonus: 0 }]));
}

const ability = { score: 10, modifier: 0 };

function characterWith(sheet: Record<string, unknown>): Character {
  return {
    id: 'char-1',
    userId: 'user-1',
    name: 'Marshkin',
    gameSystem: 'FIFTH_EDITION',
    campaignId: null,
    tokenImageUrl: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    data: {
      characterName: 'Marshkin',
      class: 'Fighter',
      level: 1,
      race: 'Human',
      proficiencyBonus: 2,
      stats: {
        strength: ability, dexterity: ability, constitution: ability,
        intelligence: ability, wisdom: ability, charisma: ability,
      },
      skills: blankSkills(),
      ...sheet,
    },
  } as unknown as Character;
}

/** Open the editor on its Features tab. */
function renderFeaturesTab(sheet: Record<string, unknown>) {
  const result = render(
    <FifthEditionCharacterEditor
      character={characterWith(sheet)}
      onSave={vi.fn().mockResolvedValue(undefined)}
      onCancel={vi.fn()}
    />
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Features' }));
  return result;
}

/** Every feature's name, row by row. */
function featureNames(): string[] {
  const rows = document.querySelectorAll('button[aria-expanded]:not([role=combobox])').length;
  return Array.from({ length: rows }, (_, i) => {
    openNth(i + 1);
    return (screen.getByLabelText(/^Feature \d+ name$/) as HTMLInputElement).value;
  });
}

/** The box of one feature, its row opened. */
function box(label: string): HTMLElement {
  openNth(Number(/\d+/.exec(label)![0]));
  return screen.getByLabelText(label);
}

describe('Add Feature', () => {
  it('adds an empty row to type into', () => {
    renderFeaturesTab({ featuresAndTraits: ['MarshKin-Amphibious'] });

    expect(featureNames()).toEqual(['MarshKin-Amphibious']);

    fireEvent.click(screen.getByRole('button', { name: 'Add a feature' }));

    expect(featureNames()).toEqual(['MarshKin-Amphibious', '']);
  });

  it('adds a row to a sheet that has no features at all', () => {
    renderFeaturesTab({});

    expect(screen.getByText('No features added yet.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add a feature' }));

    expect(featureNames()).toEqual(['']);
  });

  it('adds several rows in a row', () => {
    renderFeaturesTab({});
    const add = screen.getByRole('button', { name: 'Add a feature' });

    fireEvent.click(add);
    fireEvent.click(add);
    fireEvent.click(add);

    expect(featureNames()).toEqual(['', '', '']);
  });

  it('keeps the row while a name is typed into it', () => {
    renderFeaturesTab({});
    fireEvent.click(screen.getByRole('button', { name: 'Add a feature' }));

    const input = box('Feature 1 name');
    fireEvent.change(input, { target: { value: 'MarshKin-Frog Leap' } });

    expect(featureNames()).toEqual(['MarshKin-Frog Leap']);
  });

  it('lets a description be typed on a row whose name is still blank', () => {
    // The description box is on the same row, so it has to survive too.
    renderFeaturesTab({});
    fireEvent.click(screen.getByRole('button', { name: 'Add a feature' }));

    const description = box('Feature 1 description');
    fireEvent.change(description, { target: { value: 'Typed before the name.' } });

    expect((description as HTMLTextAreaElement).value).toBe('Typed before the name.');
  });
});

describe('removing a feature', () => {
  it('removes the row that was clicked', () => {
    renderFeaturesTab({ featuresAndTraits: ['First', 'Second', 'Third'] });

    openNth(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Second' }));

    expect(featureNames()).toEqual(['First', 'Third']);
  });

  it('does not bring back a template feature that was removed', () => {
    // The template's copy lives in the separate `features` field. If the editor
    // re-read that on every render, deleting the row would be undone instantly.
    renderFeaturesTab({
      featuresAndTraits: ['Mine'],
      features: [{ name: 'Second Wind', description: 'Regain 1d10.' }],
    });

    expect(featureNames()).toEqual(['Mine', 'Second Wind']);

    openNth(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Second Wind' }));

    expect(featureNames()).toEqual(['Mine']);
  });
});

describe('what the editor starts with', () => {
  it('shows a hand-typed list unchanged', () => {
    renderFeaturesTab({
      featuresAndTraits: [
        'MarshKin-Amphibious',
        'MarshKin-Prehensile Tongue',
        'Aspiring Shadow Warrior',
      ],
    });

    expect(featureNames()).toEqual([
      'MarshKin-Amphibious',
      'MarshKin-Prehensile Tongue',
      'Aspiring Shadow Warrior',
    ]);
  });

  it('surfaces template features that were stored but never shown', () => {
    renderFeaturesTab({
      features: [{ name: 'Second Wind', description: 'Regain 1d10 + fighter level.' }],
    });

    expect(featureNames()).toEqual(['Second Wind']);
    expect((box('Feature 1 description') as HTMLTextAreaElement).value).toBe(
      'Regain 1d10 + fighter level.'
    );
  });
});

describe('saving', () => {
  it('keeps two features that share a name', async () => {
    // Ability Score Improvement is taken at levels 4 and 8; both rows must be saved.
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <FifthEditionCharacterEditor
        character={characterWith({
          featuresAndTraits: [
            { name: 'Ability Score Improvement', description: '+2 STR (level 4)' },
            { name: 'Ability Score Improvement', description: '+1 DEX, +1 CON (level 8)' },
          ],
        })}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Features' }));
    expect(featureNames()).toEqual(['Ability Score Improvement', 'Ability Score Improvement']);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0] as Record<string, unknown>;
    expect(saved.featuresAndTraits).toEqual([
      { name: 'Ability Score Improvement', description: '+2 STR (level 4)' },
      { name: 'Ability Score Improvement', description: '+1 DEX, +1 CON (level 8)' },
    ]);
  });
});

describe("a feature's uses (Mistwarden, 2026-12-06)", () => {
  it('keep what is spent while "12" goes over "1", and cut it once the box is left', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<FifthEditionCharacterEditor character={characterWith({ featuresAndTraits: [{ name: 'Rage', description: '', uses: { max: 9, used: 5, recharge: 'long' } }, { name: 'Ki', description: '', uses: { max: 9, used: 5, recharge: 'short' } }] })} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Features' }));
    for (const value of ['1', '12']) fireEvent.change(box('Feature 1 uses'), { target: { value } });
    fireEvent.blur(box('Feature 1 uses'));
    for (const value of ['0', '03']) fireEvent.change(box('Feature 2 uses'), { target: { value } });
    fireEvent.blur(box('Feature 2 uses'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect((onSave.mock.calls[0][0] as Record<string, unknown>).featuresAndTraits).toMatchObject([
      { uses: { max: 12, used: 5, recharge: 'long' } }, { uses: { max: 3, used: 3, recharge: 'short' } },
    ]);
  });

  it('are set by hand with their recharge, kept on save, and cleared with 0', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<FifthEditionCharacterEditor character={characterWith({ featuresAndTraits: ['Second Wind', { name: 'Rage', description: '', uses: { max: 2, used: 1, recharge: 'long' } }] })} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Features' }));

    expect(box('Feature 2 uses')).toHaveValue(2);
    expect(box('Feature 1 recharge')).toBeDisabled();
    fireEvent.change(box('Feature 1 uses'), { target: { value: '1' } });
    fireEvent.blur(box('Feature 1 uses'));
    chooseOption(box('Feature 1 recharge'), 'short');
    fireEvent.change(box('Feature 2 uses'), { target: { value: '0' } });
    fireEvent.blur(box('Feature 2 uses'));

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect((onSave.mock.calls[0][0] as Record<string, unknown>).featuresAndTraits).toEqual([
      { name: 'Second Wind', description: '', uses: { max: 1, used: 0, recharge: 'short' }, blocksMode: { uses: 'manual' } },
      { name: 'Rage', description: '', blocksMode: { uses: 'manual' } },
    ]);
  });
});

describe("a feature's foretold rolls", () => {
  it('are a count the owner sets by hand, never one the editor sets, kept with the d20s on save, and cleared with 0', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<FifthEditionCharacterEditor character={characterWith({ featuresAndTraits: ['Second Wind', { name: 'Foreseer', description: '', foretold: { count: 2 } }], foretoldRolls: [3, 17] })} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Features' }));

    expect(box('Feature 1 foretold rolls')).toHaveValue(0);
    expect(box('Feature 2 foretold rolls')).toHaveValue(2);
    fireEvent.change(box('Feature 2 foretold rolls'), { target: { value: '3' } });
    fireEvent.blur(box('Feature 2 foretold rolls'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    let saved = onSave.mock.calls[0][0] as Record<string, unknown>;
    expect(saved.featuresAndTraits).toEqual([{ name: 'Second Wind', description: '' }, { name: 'Foreseer', description: '', foretold: { count: 3 } }]);
    expect(saved.foretoldRolls).toEqual([3, 17]);

    fireEvent.change(box('Feature 2 foretold rolls'), { target: { value: '0' } });
    fireEvent.blur(box('Feature 2 foretold rolls'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    saved = onSave.mock.calls[1][0] as Record<string, unknown>;
    expect(saved.featuresAndTraits).toEqual([{ name: 'Second Wind', description: '' }, { name: 'Foreseer', description: '' }]);
  });
});

describe('"Update features" after a count typed by hand', () => {
  const surge = {
    name: 'Action Surge', description: '', origin: { kind: 'class', owner: 'Fighter', level: 2 },
    uses: { max: 1, used: 0, recharge: 'short' }, blocksMode: { uses: 'computed' },
  };
  const sheet = { level: 5, classes: [{ name: 'Fighter', level: 5 }] };
  const sync = (features: unknown[]) => (resyncFeatures({ ...sheet, featuresAndTraits: features }, [], { classes: [], races: [], backgrounds: [], feats: [] } as never).sheet as { featuresAndTraits: Array<{ uses?: object }> }).featuresAndTraits[0].uses;
  const saved = async (edit: () => void) => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<FifthEditionCharacterEditor character={characterWith({ ...sheet, featuresAndTraits: [surge] })} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Features' }));
    edit();
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    return (onSave.mock.calls[0][0] as { featuresAndTraits: unknown[] }).featuresAndTraits;
  };

  it('keeps the count', async () => {
    // Untouched, the library's count is written.
    expect(sync([{ ...surge, uses: { ...surge.uses, max: 3 } }])).toMatchObject({ max: 1 });
    const features = await saved(() => {
      fireEvent.change(box('Feature 1 uses'), { target: { value: '3' } });
      fireEvent.blur(box('Feature 1 uses'));
    });
    expect(sync(features)).toMatchObject({ max: 3 });
  });

  it('keeps the recharge', async () => {
    const features = await saved(() => chooseOption(box('Feature 1 recharge'), 'At dawn'));
    expect(sync(features)).toMatchObject({ max: 1, recharge: 'dawn' });
  });
});
