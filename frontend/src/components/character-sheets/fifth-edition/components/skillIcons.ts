// Added for Mistwarden on 2026-12-16.
// The sheet's missing element symbols (the rules' section 5, "one look per game element"): one lucide glyph per skill, the
// proficiency tile's and the saving throw's. 14 px inline before the word. Chosen at real size on a contact sheet against a second
// choice each; none is a glyph the app already gives another meaning (actions, heads, tabs, states).
import { Angry, Atom, Church, Drama, Dumbbell, FileSearch, Glasses, HandCoins, Landmark, Medal, Mic, PawPrint, PersonStanding, Radar, ShieldAlert, Speech, Stethoscope, Tent, Cat, TreePine, type LucideIcon } from 'lucide-react';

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

export const PROFICIENCY_ICON: LucideIcon = Medal;
export const SAVE_ICON: LucideIcon = ShieldAlert;
