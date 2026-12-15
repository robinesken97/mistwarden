// Pilot (R2, draft PR, never merged): block heads with icons, photographed in the app.
// Only on a /dev/ page with ?icons=a|b|c|d|e|f|g: a = R's recommendation, b = its alternative, c = a with other icons for the
// three heads that had none, d = a + icons in the rows' leading slot, e = d + icons on sub-headers. f = c + sub-headers + bare row icons (Rules tab), g = c + sub-headers. No query: nothing changes.
import { createElement, type ReactNode } from 'react';
import {
  Archive, BotMessageSquare, BookCopy, BookMarked, Bot, Castle, Download, Gauge, Hammer, IdCard, KeyRound, Mail, MessageCircle, MessagesSquare, Music,
  OctagonAlert, Palette, Paintbrush, PlayCircle, Puzzle, Scale, ScrollText, Settings2, ShieldCheck, ShieldHalf, SlidersHorizontal, SlidersVertical,
  Swords, Timer, ToggleRight, TriangleAlert, UserPen, UserPlus, UserRound, Users, Workflow, Armchair, LayoutList, Dices, Lightbulb, Hash, Pencil, Maximize2, Weight, Book, ShieldQuestion, BrickWall, ArrowLeftRight, Star, Network, TrendingUp, BadgeCheck, BatteryLow, Siren, Grab, WandSparkles, Award, Droplet, Sword, Repeat, Gem, Shirt, Dice5, CircleDot, BatteryCharging, Backpack, Focus, Crosshair, ShieldBan, HeartPulse, HeartCrack, ListChecks, Footprints, Hourglass, Undo2, Sparkles, ListFilter, type LucideIcon,
} from 'lucide-react';

const Q = import.meta.env.DEV && typeof window !== 'undefined' && window.location.pathname.startsWith('/dev/') ? new URLSearchParams(window.location.search).get('icons') : null;
export const ICONS = Q && 'abcdefg'.includes(Q) && Q.length === 1 ? Q : null;

const A: Record<string, LucideIcon> = {
  General: SlidersHorizontal, 'Chat and players': MessagesSquare, Export: Download, Members: Users, Invitations: Mail,
  'Delete campaign': TriangleAlert, 'Danger Zone': TriangleAlert, Ruleset: Scale, 'At the table': PlayCircle, 'Character builder': Hammer,
  'Rule parameters': Settings2, 'Changing equipment in combat': Swords, Automation: Workflow, 'Books in this campaign': BookMarked,
  'Profile Information': IdCard, Security: ShieldCheck, Appearance: Palette,
};
const B: Record<string, LucideIcon> = {
  General: LayoutList, 'Chat and players': MessageCircle, Export: Archive, Members: UserRound, Invitations: UserPlus,
  'Delete campaign': OctagonAlert, 'Danger Zone': OctagonAlert, Ruleset: ScrollText, 'At the table': Armchair, 'Character builder': UserPen,
  'Rule parameters': SlidersVertical, 'Changing equipment in combat': ShieldHalf, Automation: Bot, 'Books in this campaign': BookCopy,
  'Profile Information': UserRound, Security: KeyRound, Appearance: Paintbrush,
};
const C: Record<string, LucideIcon> = { ...A, General: Castle, Automation: ToggleRight, 'Rule parameters': Gauge };
const HEADS = ICONS === 'b' ? B : ICONS === 'c' || ICONS === 'f' || ICONS === 'g' ? C : ICONS ? A : {};

/** The head's icon for the variant, by its title; nothing without the query. */
export function headIcon(title: unknown, danger = false): ReactNode {
  const Icon = typeof title === 'string' ? HEADS[title] : undefined;
  // A danger head's icon takes the head's red.
  return Icon ? createElement(Icon, { className: `my-[calc(.5cap-.625rem)] size-5 shrink-0 ${danger ? 'text-danger-ink' : 'text-brand-ink'}`, 'aria-hidden': true }) : undefined;
}

const ROWS: Record<string, LucideIcon> = { 'Message cooldown': Timer, 'Players may use AI writing help': BotMessageSquare, 'Include audio': Music };
/** D and E: the row's leading icon (muted, 20 px, no ring). */
export function rowLead(label: unknown): ReactNode {
  const Icon = (ICONS === 'd' || ICONS === 'e') && typeof label === 'string' ? ROWS[label] : undefined;
  return Icon ? createElement(Icon, { className: 'size-5 text-ink-muted', 'aria-hidden': true }) : undefined;
}

const SUBS: Record<string, LucideIcon> = { 'Optional rules': Puzzle, 'Ability scores': Dices, 'Change Password': KeyRound };
/** E: the lilac sub-header's icon. */
export function subIcon(title: unknown): LucideIcon | undefined {
  return (ICONS === 'e' || ICONS === 'f' || ICONS === 'g') && typeof title === 'string' ? SUBS[title] : undefined;
}

// F: a bare 20 px muted icon in the row's text column (every switch and segment row of the Rules tab). T's proposals, [C] where T had none.
const TEXT: Record<string, LucideIcon> = {
  'Inspiration effect': Lightbulb, 'Inspiration as points': Hash,
  'Players may draw': Pencil, 'Creature size from stat block': Maximize2, 'Track encumbrance': Weight, 'Players read book texts': Book, 'Players see creature defenses': ShieldQuestion,
  Cover: BrickWall, Flanking: ArrowLeftRight, Feats: Star, Multiclassing: Network,
  Leveling: TrendingUp, 'DM approves level-ups': BadgeCheck,
  Exhaustion: BatteryLow, Surprise: Siren, Grapple: Grab, 'One spell slot per turn': WandSparkles, 'Heroic inspiration': Award, 'Bloodied marker': Droplet,
  Weapons: Sword, 'Free weapon changes': Repeat, Shields: ShieldHalf, 'Rings, cloaks and other worn items': Gem, 'Change armor in combat': Shirt,
  Preset: SlidersHorizontal, Rolls: Dice5, 'Spell slots on cast': CircleDot, 'Ammunition and charges': BatteryCharging, 'Equipment slots': Backpack, 'Durations and round clock': Timer, 'Concentration saves': Focus,
  'Attack and damage': Crosshair, 'Damage resistances': ShieldBan, 'Conditions on rolls': HeartPulse, 'Death saves': HeartCrack, 'Standard actions': ListChecks, 'Opportunity attacks': Footprints, 'Time to react': Hourglass, Reactions: Undo2,
  'Effects on others': Sparkles, 'Content policy': ListFilter,
};
/** F: the icon on the left edge of the row's text block, centred on the whole block; its words move 28 px (20 + 8) to the right. */
export function textMark(title: unknown): ReactNode {
  const Icon = ICONS === 'f' && typeof title === 'string' ? TEXT[title] : undefined;
  return Icon ? createElement(Icon, { className: 'absolute top-1/2 left-0 size-5 -translate-y-1/2 text-ink-muted', 'aria-hidden': true }) : undefined;
}
