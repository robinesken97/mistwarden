// Added for Mistwarden on 2026-12-19.
// ============================================
// SpellMarkIcon: the symbol a spell without an own glyph carries on its disc (utils/spellMarks.ts),
// an existing icon that plainly fits it: a condition's or effect's pictogram (StateIcon) or a lucide
// line icon, both at the 1.6 px stroke of the other disc symbols.
// ============================================

import {
  Archive, ArrowUp, ArrowUpFromLine, Ban, Bed, Bell, Binoculars, Biohazard, Bird, Bone, BookOpen, Brain, Bug, Building, Castle, Cat, Cherry, ChevronsRight, ChevronsUp, Church, CircleHelp, Cloud, CloudFog, CloudHail, CloudLightning, CloudSun, Compass, Copy, Dices, Dog, DoorClosed, DoorOpen, Drama, Dumbbell, Eraser, Expand, Eye, Feather, Fish, Flame, Flower, Footprints, Gavel, Gem, Ghost, Grab, Hammer, Hand, HandFist, Haze, HeartHandshake, HeartPlus, HeartPulse, Hourglass, House, Image, Key, Lamp, Languages, Laugh, Layers, Leaf, Lightbulb, Link, Lock, Mail, MapPin, Megaphone, MessageCircle, Mic, Mountain, Music, Orbit, PawPrint, Rabbit, Radar, Rainbow, Route, Scale, ScanEye, ScanSearch, ScrollText, Search, Send, ShieldBan, ShieldCheck, ShieldHalf, Shovel, Skull, Smile, Speech, Sprout, Squirrel, Star, Sun, Sunrise, Sword, Swords, Telescope, Tent, TreeDeciduous, TreePine, Trees, Unlink, Unlock, UserX, Users, Utensils, Vault, VolumeX, Waves, Wheat, Wind, Wrench,
} from 'lucide-react';
import type { ComponentType } from 'react';
import StateIcon from '@/components/ui/StateIcon';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import SmiteIcon, { type SmiteSign } from '@/components/ui/SmiteIcon';
import type { DamageType } from '@/utils/rules/effects/model';
import type { SpellMark } from '@/utils/spellMarks';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';

/** The lucide icons a spell mark may name; a name here is a name in SRD_SPELL_MARKS. */
export const SPELL_MARK_LUCIDE = {
  Archive,
  ArrowUp,
  ArrowUpFromLine,
  Ban,
  Bed,
  Bell,
  Binoculars,
  Biohazard,
  Bird,
  Bone,
  BookOpen,
  Brain,
  Bug,
  Building,
  Castle,
  Cat,
  Cherry,
  ChevronsRight,
  ChevronsUp,
  Church,
  CircleHelp,
  Cloud,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudSun,
  Compass,
  Copy,
  Dices,
  Dog,
  DoorClosed,
  DoorOpen,
  Drama,
  Dumbbell,
  Eraser,
  Expand,
  Eye,
  Feather,
  Fish,
  Flame,
  Flower,
  Footprints,
  Gavel,
  Gem,
  Ghost,
  Grab,
  Hammer,
  Hand,
  HandFist,
  Haze,
  HeartHandshake,
  HeartPlus,
  HeartPulse,
  Hourglass,
  House,
  Image,
  Key,
  Lamp,
  Languages,
  Laugh,
  Layers,
  Leaf,
  Lightbulb,
  Link,
  Lock,
  Mail,
  MapPin,
  Megaphone,
  MessageCircle,
  Mic,
  Mountain,
  Music,
  Orbit,
  PawPrint,
  Rabbit,
  Radar,
  Rainbow,
  Route,
  Scale,
  ScanEye,
  ScanSearch,
  ScrollText,
  Search,
  Send,
  ShieldBan,
  ShieldCheck,
  ShieldHalf,
  Shovel,
  Skull,
  Smile,
  Speech,
  Sprout,
  Squirrel,
  Star,
  Sun,
  Sunrise,
  Sword,
  Swords,
  Telescope,
  Tent,
  TreeDeciduous,
  TreePine,
  Trees,
  Unlink,
  Unlock,
  UserX,
  Users,
  Utensils,
  Vault,
  VolumeX,
  Waves,
  Wheat,
  Wind,
  Wrench,
} as const;
export type SpellMarkLucide = keyof typeof SPELL_MARK_LUCIDE;

/** A lucide icon whose ink sits off the middle of its 24-unit box (measured at 20 px on the disc, 4x, 0.5 px bar): the box's origin moves, as stateIconData's x and y do. */
const INK_ORIGIN: Partial<Record<SpellMarkLucide, string>> = { Grab: '0 1.94 24 24' };

export default function SpellMarkIcon({ mark, size = 20 }: { mark: Exclude<SpellMark, `glyph:${string}`>; size?: number }) {
  const [kind, name] = mark.split(':') as ['state' | 'lucide', string];
  if (kind === 'state') return <StateIcon name={name as StateIconName} size={size} />;
  const Icon = SPELL_MARK_LUCIDE[name as SpellMarkLucide];
  return <Icon aria-hidden="true" strokeWidth={1.6} viewBox={INK_ORIGIN[name as SpellMarkLucide] ?? '0 0 24 24'} style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }} className="shrink-0" />;
}

// The disc's one way in for a symbol that is a component is DiscSymbol.icon (utils/optionIcons.ts): a spell's mark or damage-type symbol reaches it as one, drawn at its own 20 px
// (the pictures' size) whatever className the disc passes. One component per mark or type, so a row does not remount its symbol on every render.
type DiscIcon = ComponentType<{ className?: string; strokeWidth?: number }>;
const MARK_ICONS = new Map<string, DiscIcon>();
const iconOf = (key: string, make: () => DiscIcon): DiscIcon => MARK_ICONS.get(key) ?? (MARK_ICONS.set(key, make()), MARK_ICONS.get(key)!);

/** A spell mark as the disc's `icon`. */
export const spellMarkDiscIcon = (mark: Exclude<SpellMark, `glyph:${string}`>): DiscIcon => iconOf(mark, () => function MarkDiscIcon() { return <SpellMarkIcon mark={mark} size={20} />; });

/** A spell's damage type (its coloured symbol, as everywhere else damage is shown) as the disc's `icon`. */
export const damageDiscIcon = (type: DamageType): DiscIcon => iconOf(`damage:${type}`, () => function DamageDiscIcon() { return <DamageTypeIcon type={type} size={20} />; });

/** A smite's winged sword (components/ui/SmiteIcon) as the disc's `icon`: it takes the size its caller names, else 20 px like the two above (it is a span: a disc's rule for its svg does not reach it, and without a size the sword is drawn 512 px wide). */
export const smiteDiscIcon = (sign: SmiteSign): DiscIcon => iconOf(`smite:${sign}`, () => function SmiteDiscIcon({ className }) { return <SmiteIcon sign={sign} className={className ?? 'size-5'} />; });
