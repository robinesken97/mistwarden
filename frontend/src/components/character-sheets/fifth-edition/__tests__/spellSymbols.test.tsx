// Added for Mistwarden on 2026-12-22.
/** A spell's symbol and ring are the same under a weapon, in Active Effects and in the Spells tab; an effect that is no spell keeps its own. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import { AttacksList } from '../components/AttacksList';
import { ActiveEffects } from '../components/ActiveEffects';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { sheetDerivedAttacks, sheetSpellSymbol } from '@/utils/sheetAttacks';
import { spellSymbol } from '@/utils/libraryRowContent';
import { damageDiscIcon } from '@/components/campaign/spellMarkIcons';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import type { EffectView } from '@/types/effects';
import type { SpellSummary } from '@/types/spells';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket: { emitEffectEnd: vi.fn() } }) }));

const sheet = {
  attacks: [], level: 5, classes: [{ name: 'Paladin', level: 5 }], proficiencyBonus: 3, stats: { dexterity: { score: 18 }, strength: { score: 16 } },
  inventory: [{ name: 'Longsword', equipped: true }],
  spellcasting: { ability: 'Charisma', spells: [{ name: 'Divine Favor', level: 1, school: 'evocation' }, { name: 'Hunter\u2019s Mark', level: 1, school: 'divination' }, { name: 'Branding Smite', level: 2, school: 'evocation' }] },
} as unknown as FifthEditionCharacterData;
const running = (name: string): EffectView => ({
  id: `fx-${name}`, remainingRounds: 8, pending: false, concentration: false, canEnd: true, canAccept: false, targetCharacterId: 'me', effect: { ...srdSpellEffect(name)! },
});
/** The disc as the Spells tab draws it for this row. */
const discHtml = (name: string, school: string) => {
  const { container } = render(<SymbolDisc {...spellSymbol({ name, school })} className="size-10" />);
  const html = container.innerHTML;
  cleanup();
  return html;
};
const symbolOf = (name: string) => sheetSpellSymbol(sheet, name);

beforeEach(() => cleanup());

describe('sheetSpellSymbol', () => {
  it('reads the school from the sheet row, or from the linked library spell', () => {
    expect(symbolOf('Divine Favor')!).toEqual(spellSymbol({ name: 'Divine Favor', level: 1, school: 'evocation' } as never));
    const linked = [{ name: 'Divine Favor', school: 'necromancy' } as SpellSummary, null, null];
    expect(sheetSpellSymbol(sheet, 'Divine Favor', linked)!.ring).toBe(spellSymbol({ name: 'Divine Favor', school: 'necromancy' }).ring);
    expect(symbolOf('Bless')!.ring).toBe(spellSymbol({ name: 'Bless' }).ring);
    // A row typed with a curly apostrophe is the same spell.
    expect(spellSymbol({ name: 'Hunter\u2019s Mark' })).toEqual(spellSymbol({ name: "Hunter's Mark" }));
    // No row of the sheet and nothing said by the name: the block keeps the glyph it had.
    expect(symbolOf('Sneak Attack')).toBeUndefined();
  });
});

describe('the same symbol everywhere', () => {
  it("shows Divine Favor as its damage's sun, the log's cast line too, though only the name is known there", () => {
    expect(spellSymbol({ name: 'Divine Favor', school: 'evocation' }).icon).toBe(damageDiscIcon('radiant'));
    const Sun = damageDiscIcon('radiant');
    const sun = render(<Sun className="size-4 text-ink" />).container.innerHTML;
    cleanup();
    expect(render(<CastSymbol name="Divine Favor" className="size-4" />).container.innerHTML).toBe(sun);
    cleanup();
    expect(render(<CastSymbol name="Homebrew Spell" className="size-4" />).container.querySelector('.lucide-wand-sparkles')).toBeTruthy();
  });

  it.each([['Divine Favor', 'evocation'], ['Hunter\u2019s Mark', 'divination']])('under the weapon: %s as on the Spells tab', (name, school) => {
    const applied = [running(name)];
    render(<AttacksList attacks={[]} derived={sheetDerivedAttacks(sheet, [], { applied })} applied={applied} symbolOf={symbolOf} turn={{ data: sheet }} onRollAttack={vi.fn()} onRollDamage={vi.fn()} />);
    const html = within(screen.getByRole('list', { name: 'Can be added on Longsword' })).getByRole('listitem').querySelector('.symbol-disc')!.outerHTML;
    expect(html).toBe(discHtml(applied[0].effect.name, school));
  });

  it('in Active Effects: a running Branding Smite as on the Spells tab, an effect of a feature as before', () => {
    const reckless = { ...running('Bless'), id: 'fx-r', effect: { name: 'Reckless', source: { kind: 'feature', name: 'Reckless Attack' }, modifiers: [] } } as unknown as EffectView;
    const { container } = render(<ActiveEffects effects={[]} applied={[running('Branding Smite'), reckless]} characterId="me" symbolOf={symbolOf} />);
    const discs = [...container.querySelectorAll('li .symbol-disc')].map((disc) => disc.outerHTML);
    expect(discs[0]).toBe(discHtml('Branding Smite', 'evocation'));
    expect(discs[1]).toContain('--ring: #8d8b96');
  });
});
