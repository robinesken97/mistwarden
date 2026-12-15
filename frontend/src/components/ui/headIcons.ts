// Pilot (R2, draft PR, never merged): block heads with icons, photographed in the app.
// Only on a /dev/ page with ?icons=a|b|c|d|e: a = R's recommendation, b = its alternative, c = a with other icons for the
// three heads that had none, d = a + icons in the rows' leading slot, e = d + icons on sub-headers. No query: nothing changes.
import { createElement, type ReactNode } from 'react';
import {
  Archive, BotMessageSquare, BookCopy, BookMarked, Bot, Castle, Download, Gauge, Hammer, IdCard, KeyRound, Mail, MessageCircle, MessagesSquare, Music,
  OctagonAlert, Palette, Paintbrush, PlayCircle, Puzzle, Scale, ScrollText, Settings2, ShieldCheck, ShieldHalf, SlidersHorizontal, SlidersVertical,
  Swords, Timer, ToggleRight, TriangleAlert, UserPen, UserPlus, UserRound, Users, Workflow, Armchair, LayoutList, Dices, type LucideIcon,
} from 'lucide-react';

const Q = import.meta.env.DEV && typeof window !== 'undefined' && window.location.pathname.startsWith('/dev/') ? new URLSearchParams(window.location.search).get('icons') : null;
export const ICONS = Q && 'abcde'.includes(Q) && Q.length === 1 ? Q : null;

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
const HEADS = ICONS === 'b' ? B : ICONS === 'c' ? C : ICONS ? A : {};

/** The head's icon for the variant, by its title; nothing without the query. */
export function headIcon(title: unknown): ReactNode {
  const Icon = typeof title === 'string' ? HEADS[title] : undefined;
  return Icon ? createElement(Icon, { className: 'my-[calc(.5cap-.625rem)] size-5 shrink-0 text-brand-ink', 'aria-hidden': true }) : undefined;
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
  return ICONS === 'e' && typeof title === 'string' ? SUBS[title] : undefined;
}
