// Added for Mistwarden on 2026-12-25.
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import UndoLevelUpDialog from '../UndoLevelUpDialog';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const feature = { name: 'Extra Attack', description: '' };
const sheet = {
  level: 5, proficiencyBonus: 3, hp: { current: 38, maximum: 50 }, featuresAndTraits: [feature],
  levelUps: [{
    at: '', level: 5, className: 'Paladin', classLevel: 5, hpGain: 8,
    changes: [
      { path: 'level', before: 4, after: 5 },
      { path: 'proficiencyBonus', before: 2, after: 3 },
      { path: 'hp.maximum', before: 36, after: 44 },
      { path: 'featuresAndTraits', added: [feature] },
    ],
  }],
} as unknown as FifthEditionCharacterData;

const show = (data: FifthEditionCharacterData) => render(<UndoLevelUpDialog data={data} problem={null} busy={false} onCancel={vi.fn()} onConfirm={vi.fn()} />);

describe('UndoLevelUpDialog', () => {
  it('lists what goes back, what is removed and what was changed since', () => {
    show(sheet);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('This takes back level 5 (Paladin 5)');
    expect(dialog).toHaveTextContent(/Goes back.*Level5 to 4.*Proficiency bonus3 to 2/);
    expect(dialog).toHaveTextContent(/Removed.*Extra Attack/);
    // Typed over since the level-up: it stays.
    expect(dialog).toHaveTextContent(/Changed since, stays.*Hit point maximum/);
    expect(dialog).not.toHaveTextContent('50 to');
  });

  it('lists hit points, lost proficiencies and the subclass, and names the spell slots', () => {
    const rogue = {
      level: 3, hp: { current: 28, maximum: 30 }, classes: [{ name: 'Rogue', level: 3, subclass: 'Thief' }],
      skills: { stealth: { proficient: true, expertise: true, modifier: 7 }, arcana: { proficient: true, expertise: false, modifier: 3 } },
      spellcasting: { slots: {} },
      levelUps: [{
        at: '', level: 3, className: 'Rogue', classLevel: 3, hpGain: 8,
        changes: [
          { path: 'level', before: 2, after: 3 },
          { path: 'hp.current', before: 20, after: 28 },
          { path: 'classes', before: [{ name: 'Rogue', level: 2 }], after: [{ name: 'Rogue', level: 3, subclass: 'Thief' }] },
          { path: 'skills.stealth', before: { proficient: true, expertise: false, modifier: 5 }, after: { proficient: true, expertise: true, modifier: 7 } },
          { path: 'skills.arcana', before: { proficient: false, expertise: false, modifier: 1 }, after: { proficient: true, expertise: false, modifier: 3 } },
          // Typed over since, so it stays.
          { path: 'spellcasting.slots', before: {}, after: { first: 2 } },
        ],
      }],
    } as unknown as FifthEditionCharacterData;
    show(rogue);
    const list = (name: string) => screen.getByRole('list', { name });
    expect(list('Goes back')).toHaveTextContent('Hit points28 to 20');
    for (const row of ['ThiefSubclass', 'StealthExpertise', 'ArcanaSkill proficiency']) expect(list('Removed')).toHaveTextContent(row);
    expect(list('Changed since, stays')).toHaveTextContent('Spell slots');
  });

  it('keeps two classes\' hit dice apart: only the pool that changed goes back, by its class', () => {
    const dice = (wizard: number) => [{ class: 'Fighter', die: 'd10', maximum: 3, remaining: 3 }, { class: 'Wizard', die: 'd6', maximum: wizard, remaining: wizard }];
    show({
      level: 5, hitDice: dice(2),
      levelUps: [{ at: '', level: 5, className: 'Wizard', classLevel: 2, hpGain: 4, changes: [{ path: 'level', before: 4, after: 5 }, { path: 'hitDice', before: dice(1), after: dice(2) }] }],
    } as unknown as FifthEditionCharacterData);
    const back = screen.getByRole('list', { name: 'Goes back' });
    expect(back).toHaveTextContent('Hit Dice (Wizard, d6)2 to 1');
    expect(back).not.toHaveTextContent('Fighter');
  });

  it('keeps a refusal outside what scrolls, over the buttons', () => {
    render(<UndoLevelUpDialog data={sheet} problem="The sheet could not be saved." busy={false} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('The sheet could not be saved.');
    expect(alert.parentElement).toContainElement(screen.getByRole('list', { name: 'Removed' }));
    expect(alert.closest('.overflow-y-auto')).toBeNull();
  });

  it('says so where there is nothing to undo', () => {
    show({ level: 4 } as FifthEditionCharacterData);
    expect(screen.getByRole('dialog')).toHaveTextContent('This character has no level-up to undo.');
    expect(screen.queryByText('Goes back')).not.toBeInTheDocument();
  });
});
