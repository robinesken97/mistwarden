// Added for Mistwarden on 2026-12-22.
/** The caster-only list (utils/castEffect.ts): written out, every entry an SRD effect that lands on the caster at the level it is cast at. */
import { describe, expect, it } from 'vitest';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { CASTER_ONLY_SPELLS, casterEffect, marksTarget } from '../castEffect';

const cast = (name: string, over: Partial<CastRequest> = {}): CastRequest => ({ name, spellLevel: 1, slotLevel: 1, ritual: false, spend: true, ...over });

describe('casterEffect', () => {
  it('names the ten spells that can only be on the caster, each with an SRD effect', () => {
    expect([...CASTER_ONLY_SPELLS].sort()).toEqual([
      'blink', 'blur', 'branding smite', 'delayed blast fireball', 'divine favor', 'false life', "hunter's mark", 'mislead', 'spiritual weapon', 'time stop',
    ]);
    for (const name of CASTER_ONLY_SPELLS) expect(casterEffect(cast(name)), name).toBeTruthy();
  });

  // Each has an effect in the table, but it lands on others, needs a choice, or a reaction card puts it in force.
  it.each(['Bless', 'Bane', 'Mage Armor', 'Thunderwave', 'Fire Shield', 'Shield'])('never puts %s on the caster', (name) => {
    expect(casterEffect(cast(name))).toBeUndefined();
  });
  it('checks that against spells the table knows', () => {
    for (const name of ['Bless', 'Bane', 'Mage Armor', 'Shield']) expect(srdSpellEffect(name), name).toBeTruthy();
  });

  it('reads the level from the feature that gives it, else the slot, else the spell', () => {
    expect(casterEffect(cast("Hunter's Mark"))?.duration).toEqual({ rounds: 600 });
    expect(casterEffect(cast("Hunter's Mark", { slotLevel: 3 }))?.duration).toEqual({ rounds: 4800 });
    expect(casterEffect(cast("Hunter's Mark", { slotLevel: null, innate: { key: 'k', source: 'Gift', level: 5 } }))?.duration).toEqual({ rounds: 14400 });
    // A ritual or a cantrip has no slot: the spell's own level.
    expect(casterEffect(cast("Hunter's Mark", { slotLevel: null, ritual: true }))?.duration).toEqual({ rounds: 600 });
  });

  it('finds a name typed with a curly apostrophe, as an iPad writes it', () => {
    expect(casterEffect(cast('Hunter\u2019s Mark'))?.name).toBe("Hunter's Mark");
    expect(srdSpellEffect('Hunter\u2018s Mark')?.name).toBe("Hunter's Mark");
  });

  it("takes the instance's own mapping before the SRD table", () => {
    const own = { ...srdSpellEffect('Blur')!, duration: { rounds: 3 } };
    expect(casterEffect(cast('Blur', { spellLevel: 2, slotLevel: 2 }), [{ kind: 'spell', owner: '*', name: 'blur', mapping: { effects: [own] } }])?.duration).toEqual({ rounds: 3 });
  });

  it('is nothing for a cast without its concentration, and for one the server resolves', () => {
    expect(casterEffect(cast('Blur', { keepConcentration: true }))).toBeUndefined();
    expect(casterEffect(cast('Blur', { onServer: true }))).toBeUndefined();
  });

  it("asks for a mark for Hunter's Mark alone", () => {
    expect([...CASTER_ONLY_SPELLS].filter((name) => marksTarget(casterEffect(cast(name))!))).toEqual(["hunter's mark"]);
  });
});
