// Added for Mistwarden on 2026-12-22.
/**
 * FormPicker.tsx: the beasts a druid may become now (Wild Shape), in the shared picker. The server sends the list and the
 * limit it was chosen by; a press takes the shape and closes the picker.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Footprints } from 'lucide-react';
import ActionIcon from '@/components/ui/ActionIcon';
import { Hint } from '@/components/ui/Block';
import { tokenIconUrl } from '@/components/campaign/map/tokenSymbols';
import type { FormShapeActions } from '@/components/character/useSheetForm';
import type { FormOptionsAck } from '@/services/socket';
import { creatureTypeIcon } from '@/utils/tokenIcons';
import { hueColour, TOKEN_HUES, tokenKind } from '@/utils/tokenColours';
import { npcSpeedOf, npcWalkSpeed } from '@/utils/rules/effects/npcStat';
import { crText } from '@/utils/rules/transform';
import { PickerDialog } from './LibraryPicker';

/** A short list needs no search field. */
const SEARCH_FROM = 8;
/** A second tap of the press that opened the picker lands on the list as it appears: nothing is taken for this long. */
const DEAF_MS = 350;
/** An 18 px symbol before its word, centred on the word's capitals (rules §5). */
const SYMBOL = 'mr-1 inline-block size-[1.125rem] [vertical-align:calc(.35em-9px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.5625rem)]';
const MOVES = ['fly', 'swim', 'climb', 'burrow'] as const;
const MOVE_WORD = { fly: 'Fly', swim: 'Swim', climb: 'Climb', burrow: 'Burrow' };
const BARRED_WORD = { fly: 'flying', swim: 'swimming', climb: 'climbing', burrow: 'burrowing' };

type Listed = Extract<FormOptionsAck, { ok: true }>;

/** What the level allows, in one line: "Beasts up to CR 1/4, no flying or swimming speed." */
export function limitLine({ types, maxCr, noSpeeds }: Listed['limit']): string {
  const kinds = types.length ? types.map((t) => `${t.charAt(0).toUpperCase()}${t.slice(1)}s`).join(' or ') : 'Creatures';
  const cr = maxCr === null ? '' : ` up to CR ${crText(maxCr)}`;
  const barred = noSpeeds.length ? `, no ${noSpeeds.map((s) => BARRED_WORD[s]).join(' or ')} speed` : '';
  return `${kinds}${cr}${barred}.`;
}

/** A printed speed ("40 ft., climb 30 ft.") as one part a movement, each with its symbol (burrowing has none: its word alone). */
function speedParts(speed: string | null): React.ReactNode[] {
  if (!speed) return [];
  const walk = npcWalkSpeed(speed);
  const moves = [
    ...(walk ? [{ word: 'Walk', feet: walk, icon: <Footprints className={SYMBOL} strokeWidth={2} aria-hidden="true" /> }] : []),
    ...MOVES.flatMap((kind) => {
      const feet = npcSpeedOf(speed, kind);
      return feet ? [{ word: MOVE_WORD[kind], feet, icon: kind === 'burrow' ? null : <ActionIcon name={kind} size={18} className={SYMBOL} /> }] : [];
    }),
  ];
  return moves.map(({ word, feet, icon }) => <span key={word} className="whitespace-nowrap">{icon}{word} {feet} ft.</span>);
}

export function FormPicker({ title, icon, shape, onClose }: {
  title: string;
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
  const armed = useRef(false);
  useEffect(() => {
    if (!answer?.ok) return;
    const timer = setTimeout(() => { armed.current = true; }, DEAF_MS);
    return () => clearTimeout(timer);
  }, [answer]);
  const listed = answer?.ok ? answer.options : [];
  const wanted = search.trim().toLowerCase();
  const rows = listed.filter((o) => o.name.toLowerCase().includes(wanted)).map((o) => ({
    id: o.id,
    name: o.name,
    symbol: { src: tokenIconUrl(creatureTypeIcon(o.creatureType) ?? 'person'), ring: hueColour(TOKEN_HUES[tokenKind('npc', null)]) },
    parts: [...(o.challengeRating ? [`CR ${o.challengeRating}`] : []), ...(o.creatureType ? [o.creatureType] : []), ...speedParts(o.speed)],
  }));
  return (
    <PickerDialog
      title={title}
      icon={icon}
      what="beasts"
      search={search}
      onSearch={setSearch}
      filters={null}
      // A refusal is read where a picker reads its errors.
      query={{ isLoading: !answer, isError: answer?.ok === false, error: answer?.ok === false ? { response: { data: { message: answer.error } } } : null }}
      total={listed.length}
      rows={rows}
      onPick={(id) => { if (armed.current) { onClose(); shape.take(id); } return ''; }}
      onClose={onClose}
      action="Use"
      noSearch={listed.length < SEARCH_FROM}
      summary={answer?.ok ? <Hint className="lining-nums">{limitLine(answer.limit)}</Hint> : null}
    />
  );
}
