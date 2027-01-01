// Added for Mistwarden on 2026-12-16.
// The sheet's missing element symbols (the rules' section 5, "one look per game element"): one lucide glyph per skill, the
// proficiency tile's and the saving throw's. 14 px inline before the word. Chosen at real size on a contact sheet against a second
// choice each; none is a glyph the app already gives another meaning (actions, heads, tabs, states).
import { createElement, forwardRef } from 'react';
import { Angry, Atom, CheckCheck, Church, CircleCheckBig, Drama, Dumbbell, FileSearch, Glasses, HandCoins, Landmark, Mic, PawPrint, PersonStanding, Radar, ShieldCheck, Speech, Stethoscope, Tent, Cat, TreePine, type LucideIcon, type LucideProps } from 'lucide-react';

/**
 * A drawing whose ink stands above or under the middle of its box, with the view box moved by that much (units of 24),
 * so that the symbol and its word share one middle.
 */
export const centred = (Icon: LucideIcon, rise: number) =>
  forwardRef<SVGSVGElement, LucideProps>((props, ref) => createElement(Icon, { ref, viewBox: `0 ${rise} 24 24`, ...props })) as LucideIcon;

export const SKILL_ICONS: Record<string, LucideIcon> = {
  acrobatics: PersonStanding,
  animalHandling: PawPrint,
  arcana: Atom,
  athletics: Dumbbell,
  deception: Drama,
  history: Landmark,
  insight: Glasses,
  intimidation: Angry,
  investigation: FileSearch,
  medicine: centred(Stethoscope, -0.5),
  nature: centred(TreePine, 0.5),
  perception: Radar,
  performance: Mic,
  persuasion: centred(Speech, -0.5),
  religion: centred(Church, -0.5),
  sleightOfHand: HandCoins,
  stealth: Cat,
  survival: Tent,
};

/** Proficiency and Expertise are the owner's pair of 14.12. (circle-check-big, check-check); the vital tile and the parts of a worked-out value read these two. */
export const PROFICIENCY_ICON: LucideIcon = CircleCheckBig;
export const EXPERTISE_ICON: LucideIcon = CheckCheck;
export const SAVE_ICON: LucideIcon = ShieldCheck;
