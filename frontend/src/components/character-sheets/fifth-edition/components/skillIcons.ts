// Added for Mistwarden on 2026-12-16.
// The sheet's missing element symbols (the rules' section 5, "one look per game element"): one lucide glyph per skill, the
// proficiency tile's and the saving throw's. 14 px inline before the word. Chosen at real size on a contact sheet against a second
// choice each; none is a glyph the app already gives another meaning (actions, heads, tabs, states).
import { Angry, Atom, CheckCheck, Church, CircleCheckBig, Drama, Dumbbell, FileSearch, Glasses, HandCoins, Landmark, Mic, PawPrint, PersonStanding, Radar, ShieldAlert, Speech, Stethoscope, Tent, Cat, TreePine, type LucideIcon } from 'lucide-react';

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
  medicine: Stethoscope,
  nature: TreePine,
  perception: Radar,
  performance: Mic,
  persuasion: Speech,
  religion: Church,
  sleightOfHand: HandCoins,
  stealth: Cat,
  survival: Tent,
};

/** Proficiency and Expertise are the owner's pair of 14.12. (circle-check-big, check-check); the vital tile and the parts of a worked-out value read these two. */
export const PROFICIENCY_ICON: LucideIcon = CircleCheckBig;
export const EXPERTISE_ICON: LucideIcon = CheckCheck;
export const SAVE_ICON: LucideIcon = ShieldAlert;
