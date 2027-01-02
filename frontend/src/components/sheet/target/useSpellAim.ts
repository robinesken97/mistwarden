// Added for Mistwarden on 2026-12-25.
/**
 * "First the action, then the target" for the spells of the sheet: what useSpellCast hands over once its own questions
 * (level, material, Metamagic, slot, concentration) are answered. Null where a cast stays as it was: no map, no token,
 * damage by hand, a spectator, the sheet's own page; with real dice all but a spell that attacks or whose darts hit by themselves (tab-spells/index.tsx). The slot goes through the sheet's cast, once, on an ok answer.
 */

import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import api from '@/services/api';
import { CAST_UNROLLED, WITHOUT_TARGET, cancelTargets, chooseTargets, useTargets, type TargetChoice, type TargetNeed } from '@/stores/targetStore';
import { spellIgnores, spellRangeOf, type Metamagic } from '@/utils/rules/effects';
import { charismaCount, sculptCount, sculptProblem } from '@/utils/rules/effects/castingOptions';
import type { CombatCasting } from '@/utils/rules/effects/combatEvent';
import type { AreaSpec } from '@/utils/areaGeometry';
import { requestSpellArea, type SpellAoE } from '@/utils/spells';
import type { SheetCore } from '../model/core';
import type { SheetProps } from '../types';
import { reachFtOf, spellReach } from './reach';
import { sendPress, spellPress, type Decision, type PressSend, type SpellPressInput } from './request';
import { useAimPlace } from './useWeaponAim';

/** A cast as useSpellCast has it, for one level or the other. */
export interface AimedCast {
  /** Null for a cantrip and a ritual. */
  level: number | null;
  /** The levels the bar offers, where the level says how many it takes; empty where none is to choose. */
  levels: readonly number[];
  metamagic: readonly Metamagic[];
  overchannel: boolean;
  castFrom?: NonNullable<PressSend['turn']>['castFrom'];
  /** The player goes on without a material component that is missing. */
  agreed: boolean;
  press: (level: number | null) => SpellPressInput;
  /** The sheet's own cast; `healsOther`: another creature than the caster is among the targets (Blessed Healer). */
  request: (level: number | null, healsOther: boolean) => CastRequest;
  run: PressSendRun;
  /** Why the sheet, as it is now, could not pay for the cast. */
  problem: (request: CastRequest) => string | null;
  /** The cast without a target, as it was before. */
  today: (level: number | null) => void;
}
type PressSendRun = NonNullable<PressSend['cast']>['run'];

export interface SpellAim {
  /** What this cast would ask of the map; `way: 'plain'` where it stays as it was. */
  look: (press: SpellPressInput) => Decision;
  start: (source: TargetChoice['source'], cast: AimedCast) => void;
  /** The bar offers to place a cast's lasting area, its concentration and save DC the caster's. */
  offer: (source: TargetChoice['source'], area: SpellAoE, saveDc: number | null) => void;
  /** Ends this row's open choice; false where it has none. */
  cancel: (key: string) => boolean;
  /** A spell's text, which alone says how many creatures it takes; empty where it is withheld. */
  read: (spellId: string) => Promise<string>;
}

/** How many targets a choice takes, to see whether a slot level changes it. */
export const needCount = (need: TargetNeed): number => (need.kind === 'several' ? need.max : need.kind === 'rays' ? need.count : 1);

/** The line of a step that asks whom a cast spares. */
const spareLine = (max: number) => `Choose up to ${max} ${max === 1 ? 'creature' : 'creatures'} to spare.`;
const NOBODY = () => undefined;
const NOT_HEIGHTENED = 'The creature with Disadvantage must be a target.';

export function useSpellAim(props: SheetProps, core: SheetCore): SpellAim | null {
  const place = useAimPlace(props, core, true);
  const mappings = useFeatureMappingsQuery().data;
  const client = useQueryClient();
  const campaignId = props.character.campaignId ?? null;
  const sheet = props.character.id;
  const { data } = core;
  const { rolled } = core.mods;

  return useMemo(() => {
    if (!place) return null;
    const { ctx, decide, situationOf, ask, thrown, caught } = place;

    const start: SpellAim['start'] = (from, cast) => {
      const source = { ...from, sheet };
      const base = { mapId: ctx.mapId, actorTokenId: ctx.actorTokenId, secret: ctx.secret, source };

      const open = (named: Pick<CombatCasting, 'careful' | 'heightened'>, next: boolean) => {
        const casting: CombatCasting = {
          ...(cast.metamagic.length > 0 && { metamagic: [...cast.metamagic] }), ...(cast.overchannel && { overchannel: true }), ...named,
        };
        // Sculpt Spells: once the area lies, whom of those in it the spell spares; nobody is an answer too. Until then nothing is sent or spent.
        const spares = (level: number | null, area: AreaSpec, { spell, linked }: SpellPressInput, sendWith: (sculpt: string[]) => NonNullable<TargetChoice['send']>): boolean => {
          const inIt = sculptProblem(data, linked?.school ?? spell.school) ? [] : caught(area, spell.name);
          if (inIt.length === 0) return false;
          const max = sculptCount(Math.max(level ?? 0, spell.level));
          chooseTargets({
            ...base, words: { line: spareLine(max), done: 'Spare', none: 'Spare nobody' }, need: { kind: 'several', max, min: 0, of: inIt }, self: false, reachFt: null, without: null,
            send: (sculpt, _area, how) => sendWith(sculpt)([], area, how),
          }, true);
          return true;
        };
        const at = (level: number | null): Pick<TargetChoice, 'need' | 'send' | 'without' | 'levels'> & { self: boolean; attack: boolean; reachFt: TargetChoice['reachFt'] } | null => {
          const inputWith = (options: CombatCasting) => ({ ...cast.press(level), mappings, ...(Object.keys(options).length > 0 && { casting: options }) });
          const input = inputWith(casting);
          const range = spellReach(input.linked && spellRangeOf(input.linked, rolled), cast.metamagic.includes('Distant Spell'));
          const reach = range === 'self' ? null : range && { ...range, ignore: spellIgnores(rolled) };
          const pressWith = (of: SpellPressInput) => decide(spellPress(ctx, of, (id, picked) => situationOf(id, reach, picked)));
          const decision = pressWith(input);
          if (decision.way === 'plain') return null;
          const { pressed } = decision;
          const sendOf = (of: typeof pressed) => sendPress({
            pressed: of, ask, thrown, agreed: cast.agreed, turn: { ...(cast.castFrom && { castFrom: cast.castFrom }) },
            cast: { spell: (targets) => cast.request(level, targets.some((id) => id !== ctx.actorTokenId)), run: cast.run, problem: cast.problem },
          });
          const send = sendOf(pressed);
          const sendWith = (sculpt: string[]) => {
            const spared = sculpt.length > 0 ? pressWith(inputWith({ ...casting, sculpt })) : decision;
            return spared.way === 'event' ? sendOf(spared.pressed) : send;
          };
          return {
            need: pressed.need!, self: pressed.self, attack: pressed.attack, reachFt: reachFtOf(reach),
            without: () => cast.today(level),
            // Who is in an area only the server says.
            send: async (targets, area, how) => (named.heightened && !area && !targets.includes(named.heightened) ? { ok: false, error: NOT_HEIGHTENED, unsent: true }
              : area && spares(level, area, input, sendWith) ? { ok: true, eventIds: [] } : send(targets, area, how)),
            ...(level !== null && cast.levels.length > 1 && { levels: { at: level, of: cast.levels, to: (picked) => { const { need, send, without, levels } = at(picked)!; return { need, send, without, levels }; } } }),
          };
        };
        const choice = at(cast.level);
        if (!choice) return cast.today(cast.level);
        const { attack, ...rest } = choice;
        chooseTargets({ ...base, ...rest, ...(attack && { mode: 'normal' as const }) }, next);
      };

      // Whom Careful and Heightened Spell are for is said first: an area is sent as it is placed.
      const first = (words: NonNullable<TargetChoice['words']>, need: TargetNeed, name: (targets: string[]) => Parameters<typeof open>[0]) => chooseTargets({
        ...base, words, need, self: true, reachFt: null, without: null,
        send: async (targets) => { open(name(targets), true); return { ok: true, eventIds: [] }; },
      });
      if (cast.metamagic.includes('Careful Spell')) {
        const max = charismaCount(data);
        first({ line: spareLine(max), done: 'Spare' }, { kind: 'several', max }, (careful) => ({ careful }));
      } else if (cast.metamagic.includes('Heightened Spell')) {
        first({ line: 'Choose who has Disadvantage on the save.', done: '' }, { kind: 'one' }, ([heightened]) => ({ heightened }));
      } else open({}, false);
    };

    return {
      look: (press) => decide(spellPress(ctx, { ...press, mappings }, NOBODY)),
      start,
      offer: (from, area, saveDc) => {
        const zone = area.zone && saveDc !== null ? { ...area.zone, saveDc: area.zone.saveDc ?? saveDc } : area.zone;
        const holds = area.concentration ? { id: area.spellId, name: area.label } : undefined;
        // The caster is named only where their sheet holds it: with the rule by hand the server refuses the area otherwise.
        useTargets.setState({ offer: { ...from, sheet, holds, place: (held) => requestSpellArea({ ...area, zone, sheetId: sheet, casterId: held ? sheet : undefined }) } });
      },
      cancel: (key) => {
        if (useTargets.getState().choice?.source.key !== key) return false;
        cancelTargets();
        return true;
      },
      // A text read before counts at once, and is read again beside it: a slow or failed request changes no cast.
      read: (spellId) => client.ensureQueryData({ queryKey: ['campaign-spell', campaignId, spellId], queryFn: () => api.getCampaignSpell(campaignId, spellId), revalidateIfStale: true })
        .then((spell) => spell.description ?? '', () => ''),
    };
  }, [place, mappings, client, campaignId, sheet, data, rolled]);
}

/** Said once a spell that rolls was cast as before though a map was there: no event can say it. Not over a cast the server refused, which stays open. */
export const saidWithoutTarget = (unrolled: boolean) => { if (!useTargets.getState().choice) useTargets.setState({ refusal: { text: unrolled ? CAST_UNROLLED : WITHOUT_TARGET, anyway: false } }); };
