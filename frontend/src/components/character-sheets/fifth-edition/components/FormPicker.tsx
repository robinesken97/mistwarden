// Added for Mistwarden on 2026-12-22.
/**
 * FormPicker.tsx: the creatures a druid may become now (Wild Shape), or a cast of Polymorph can make of its target, in the shared picker. The server sends the list and the
 * limit it was chosen by; a press takes the shape and closes the picker.
 */

import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Footprints, type LucideIcon } from 'lucide-react';
import { InlineGlyph } from '@/components/campaign/OptionIcon';
import { creatureParts } from '@/components/campaign/identityParts';
import ActionIcon from '@/components/ui/ActionIcon';
import { ELEMENT_SYMBOLS } from '@/components/ui/nameSymbol';
import { tokenIconUrl } from '@/components/campaign/map/tokenSymbols';
import type { FormShapeActions } from '@/components/character/useSheetForm';
import type { FormOptionsAck } from '@/services/socket';
import { creatureTypeIcon } from '@/utils/tokenIcons';
import { CREATURE_DISC, tokenKind, tokenRing } from '@/utils/tokenColours';
import { crText } from '@/utils/rules/transform';
import { speedParts } from './FactList';
import { justShown, pressIsEarly } from './justShown';
import { PickerDialog } from './LibraryPicker';

/** A short list needs no search field. */
const SEARCH_FROM = 8;
/** An 18 px symbol before its word, centred on the word's capitals (rules §5). */
const SYMBOL = 'mr-1 inline-block size-[1.125rem] [vertical-align:calc(.35em-9px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.5625rem)]';
const BARRED_WORD = { fly: 'flying', swim: 'swimming', climb: 'climbing', burrow: 'burrowing' };

type Listed = Extract<FormOptionsAck, { ok: true }>;

/** What the level allows, as parts of the title's second line: "[gauge] up to CR 1/4 | [wing] no flying speed"; none where the server left the limit out. */
export function limitParts({ maxCr, noSpeeds }: Listed['limit']): React.ReactNode[] {
  if (maxCr === undefined) return [];
  return [
    ...(maxCr === null ? [] : [<InlineGlyph icon={ELEMENT_SYMBOLS.challenge as LucideIcon}>{`up to CR ${crText(maxCr)}`}</InlineGlyph>]),
    ...noSpeeds.map((speed) => <><ActionIcon name={speed} size={18} className={SYMBOL} />no {BARRED_WORD[speed]} speed</>),
  ];
}

export function FormPicker({ title, subtitle, icon, shape, onClose }: {
  title: string;
  subtitle?: string | readonly string[];
  icon: React.ComponentProps<typeof PickerDialog>['icon'];
  shape: Pick<FormShapeActions, 'options' | 'take'>;
  onClose: () => void;
}) {
  const [answer, setAnswer] = useState<FormOptionsAck>();
  const [search, setSearch] = useState('');
  const { options } = shape;
  useEffect(() => {
    let current = true;
    void options().then((ack) => { if (current) setAnswer(ack); });
    return () => { current = false; };
  }, [options]);
  // A second tap of the press that opened the picker lands on the list as it appears.
  useLayoutEffect(() => { if (answer?.ok) justShown(); }, [answer]);
  const listed = answer?.ok ? answer.options : [];
  const wanted = search.trim().toLowerCase();
  // Where only one type may be taken (Wild Shape: beasts), a row says the size alone: "Medium", not "Medium beast".
  const only = answer?.ok && answer.limit.types.length === 1 ? new RegExp(`\\s+${answer.limit.types[0]}\\b.*`, 'i') : null;
  // A speed that says more than the parts can is shown as printed, behind the footprints.
  const speedsOf = (speed: string | null | undefined) => {
    const parts = speedParts(speed, SYMBOL, 18);
    return parts.length || !speed ? parts : [<span key="speed"><Footprints className={SYMBOL} strokeWidth={2} aria-hidden="true" />{speed}</span>];
  };
  const types = answer?.ok ? answer.limit.types : [];
  const group = types.length ? types.map((t) => `${t.charAt(0).toUpperCase()}${t.slice(1)}s`).join(' or ') : 'Creatures';
  const limit = answer?.ok ? limitParts(answer.limit) : [];
  const rows = listed.filter((o) => o.name.toLowerCase().includes(wanted)).map((o) => ({
    id: o.id,
    name: o.name,
    group,
    // The creature's own picture, as its page shows it; else its type's symbol.
    symbol: { src: tokenIconUrl(creatureTypeIcon(o.creatureType) ?? 'person'), picture: o.picture, ring: tokenRing(tokenKind('npc', null)), ...CREATURE_DISC },
    parts: [...creatureParts([...(o.challengeRating ? [`CR ${o.challengeRating}`] : []), ...(o.creatureType ? [only ? o.creatureType.replace(only, '') : o.creatureType] : [])]), ...speedsOf(o.speed)],
  }));
  return (
    <PickerDialog
      title={title}
      subtitle={limit.length ? [...(typeof subtitle === 'string' ? [subtitle] : subtitle ?? []), ...limit] : subtitle}
      icon={icon}
      what={group.toLowerCase()}
      size="lg"
      search={search}
      onSearch={setSearch}
      filters={null}
      // A refusal is read where a picker reads its errors.
      query={{ isLoading: !answer, isError: answer?.ok === false, error: answer?.ok === false ? { response: { data: { message: answer.error } } } : null }}
      total={listed.length}
      rows={rows}
      onPick={(id) => { if (!pressIsEarly()) { onClose(); shape.take(id); } return ''; }}
      onClose={onClose}
      action="Use"
      noSearch={listed.length < SEARCH_FROM}
    />
  );
}
