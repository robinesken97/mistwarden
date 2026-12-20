// Added for Mistwarden on 2026-12-16.
import { describe, it, expect } from 'vitest';
import { Anchor, Bell, Binoculars, CheckCheck, CircleCheckBig, Clock, Handshake, Palette, Rabbit, Shield, ShieldCheck, Sparkles, VenetianMask } from 'lucide-react';
import { SKILL_NAMES } from '../components/SkillsList';
import { EXPERTISE_ICON, PROFICIENCY_ICON, SAVE_ICON, SKILL_ICONS } from '../components/skillIcons';

describe('the sheet’s skill symbols', () => {
  it('give each of the eighteen skills its own glyph, the proficiency tile and the saving throw theirs too', () => {
    expect(Object.keys(SKILL_ICONS).sort()).toEqual(Object.keys(SKILL_NAMES).sort());
    const all = [...Object.values(SKILL_ICONS), PROFICIENCY_ICON, EXPERTISE_ICON, SAVE_ICON];
    expect(new Set(all).size).toBe(all.length);
  });

  it('give Proficiency circle-check-big and Expertise check-check, the owner\'s pair', () => {
    expect(PROFICIENCY_ICON).toBe(CircleCheckBig);
    expect(EXPERTISE_ICON).toBe(CheckCheck);
  });

  it('use none of the glyphs the actions, heads and tabs already mean something with', () => {
    const taken = [Handshake, VenetianMask, Rabbit, Binoculars, Anchor, Bell, Shield, ShieldCheck, Sparkles, Clock, Palette];
    for (const glyph of [...Object.values(SKILL_ICONS), PROFICIENCY_ICON, EXPERTISE_ICON, SAVE_ICON]) expect(taken).not.toContain(glyph);
  });
});
