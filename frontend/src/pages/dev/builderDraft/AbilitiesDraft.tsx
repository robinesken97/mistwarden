// Added for Mistwarden on 2027-01-02.
/** Draft of the Abilities step: ?form=a six rows with what each ability is for, ?form=b six low tiles; ?method=standard | pointBuy | manual. */
import { useState, type ReactNode } from 'react';
import { Dices, Minus, PencilLine, Plus, Sigma, WandSparkles } from 'lucide-react';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import NumberField from '@/components/ui/NumberField';
import AbilityWord from '@/components/ui/AbilityWord';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Select } from '@/components/ui/Input';
import { BlockRows } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { EditorField } from '@/components/campaign/EditorWindow';
import { NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { ABILITY_ICONS } from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import { AddRow, PROSE, Ruled } from '@/components/character/builder/lists';
import { SHORT } from '@/components/character/builder/originSteps';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { CHOICE_RING } from '@/utils/optionIcons';
import { ABILITIES, POINT_BUY_BUDGET, POINT_BUY_COST, STANDARD_ARRAY, pointBuySpent, type AbilityMethod } from '@/utils/characterBuilder';
import { abilityModifier } from '@/utils/rules/fifthEdition';
import type { Ability } from '@/utils/levelUp';
import { cn } from '@/utils/cn';
import { CLERIC_STATE } from '../clericSample';
import { Halves, Task, Terms } from './parts';

const q = new URLSearchParams(window.location.search);
const CAP = '[text-box:trim-both_cap_alphabetic]';
const METHODS: Array<[AbilityMethod, string]> = [['standard', 'Standard'], ['pointBuy', 'Point Buy'], ['roll', 'Roll'], ['manual', 'Manual']];
const MAIN: Ability = 'wisdom';
/** What an ability is for, in words a beginner knows; the main one says what the class does with it. */
const USE: Record<Ability, string> = {
  strength: 'Melee, climbing', dexterity: 'Armor class, stealth', constitution: 'Hit points, stamina',
  intelligence: 'Lore, finding clues', wisdom: 'Your spells, noticing things', charisma: 'Talking, bluffing',
};
const SUGGESTED: Record<Ability, number> = { strength: 12, dexterity: 13, constitution: 14, intelligence: 8, wisdom: 15, charisma: 10 };
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function AbilitiesDraft({ foot }: { foot: (words: ReactNode) => ReactNode }) {
  const tiles = q.get('form') === 'b';
  const [method, setMethod] = useState((q.get('method') ?? 'standard') as AbilityMethod);
  const [base, setBase] = useState(method === 'pointBuy' ? { ...CLERIC_STATE.base, strength: 10 } : CLERIC_STATE.base);
  const [free, setFree] = useState(CLERIC_STATE.speciesChoices);
  const phone = useMediaQuery('(max-width: 639px)');
  const race = (a: Ability) => (a === 'charisma' ? 2 : 0) + free.filter((x) => x === a).length;
  const total = (a: Ability) => base[a] + race(a);
  const left = POINT_BUY_BUDGET - pointBuySpent(base);
  const assign = (a: Ability, value: number) => {
    const holder = ABILITIES.find((b) => b !== a && base[b] === value);
    setBase({ ...base, [a]: value, ...(holder ? { [holder]: base[a] } : {}) });
  };
  const can = (a: Ability, d: number) => {
    const next = base[a] + d;
    return method === 'pointBuy' ? next >= 8 && next <= 15 && POINT_BUY_COST[next] - POINT_BUY_COST[base[a]] <= left : next >= 1 && next <= 30;
  };
  const control = (a: Ability, wide = false) => (method === 'standard' || method === 'roll' ? (
    <span className={cn('fields-mid', wide ? 'w-full' : 'w-22')}>
      <Select aria-label={`${capital(a)} score`} value={base[a]} display={String(base[a])} onChange={(e) => assign(a, Number(e.target.value))} className={cn(SELECT_BOX, 'min-w-0 font-bold')}>
        {STANDARD_ARRAY.map((v) => { const holder = ABILITIES.find((b) => base[b] === v); return <option key={v} value={v}>{holder && holder !== a ? `${v}, now ${SHORT[holder]}` : v}</option>; })}
      </Select>
    </span>
  ) : (
    <span className={cn('flex items-center', wide ? 'w-full justify-between' : 'w-27 justify-center max-sm:w-25')}>
      <IconButton ghost size="hit" icon={Minus} label={`${capital(a)} lower`} disabled={!can(a, -1)} onClick={() => setBase({ ...base, [a]: base[a] - 1 })} />
      {method === 'manual'
        ? <NumberField aria-label={`${capital(a)} score`} min={1} max={30} value={base[a]} fallback="before" onChange={(n) => setBase({ ...base, [a]: n })} className={cn(NUMBER_BOX, 'w-12 max-sm:w-10 px-1! text-center font-bold')} />
        : <span className={cn(CAP, 'w-12 max-sm:w-10 text-center font-bold')}>{base[a]}</span>}
      <IconButton ghost size="hit" icon={Plus} label={`${capital(a)} raise`} disabled={!can(a, 1)} onClick={() => setBase({ ...base, [a]: base[a] + 1 })} />
    </span>
  ));

  const how = method === 'standard' ? 'Give each ability one of 15, 14, 13, 12, 10 and 8.'
    : method === 'pointBuy' ? `Buy each ability from 8 to 15. Higher numbers cost more, ${POINT_BUY_BUDGET} points in all.`
      : method === 'manual' ? 'Type the numbers you have, without the race bonus. It is added for you.' : 'Give each ability one of your rolls.';
  const segments = <ChoiceSegments label="Method" hideLabel options={METHODS} value={method} onChange={(m) => setMethod(m)} />;

  const SLOT = { control: method === 'standard' || method === 'roll' ? 'w-22' : 'w-27 max-sm:w-25', cost: 'w-8 max-sm:hidden', part: 'w-9 max-sm:hidden', sum: 'w-11 max-sm:hidden', mod: 'w-14' };
  const head = (word: string, slot: string) => <span className={cn(CAP, slot, 'text-center text-sm text-ink-muted')}>{word}</span>;
  const rows = (
    <div className="mt-6">
      <div className="mb-6 flex items-center justify-end gap-2 max-sm:gap-0">
        {head('Base', SLOT.control)}{method === 'pointBuy' && head('Cost', SLOT.cost)}{head('Race', SLOT.part)}{head('Total', SLOT.sum)}{head('Modifier', SLOT.mod)}
      </div>
      <BlockRows className="border-t border-hairline">
        {ABILITIES.map((a) => (
          <div key={a} data-row-item="">
            <Row lead={<SymbolDisc icon={ABILITY_ICONS[a]} ring={CHOICE_RING} className="size-10" />} title={capital(a)}
              line={<span className="library-row-parts">{phone && <span>Total {total(a)}{race(a) ? `, ${signed(race(a))} race` : ''}</span>}{a === MAIN && <span className="font-semibold text-brand-ink">Main ability</span>}<span>{USE[a]}</span></span>}
              trailing={<span className="-my-0.5 flex items-center gap-2 text-center text-base max-sm:gap-0">
                {control(a)}
                {method === 'pointBuy' && <span className={cn(CAP, SLOT.cost, 'text-ink-muted')}>{POINT_BUY_COST[base[a]]}</span>}
                <span className={cn(CAP, SLOT.part, 'text-ink-secondary')}>{race(a) ? signed(race(a)) : ''}</span>
                <span className={cn(CAP, SLOT.sum, 'font-semibold')}>{total(a)}</span>
                <span className={cn(CAP, SLOT.mod, 'text-2xl leading-6 font-bold')}>{signed(abilityModifier(total(a)))}</span>
              </span>} />
          </div>
        ))}
      </BlockRows>
    </div>
  );

  const bonus = (
    <RowGroup title="Race bonus" count="Half-Elf" as="div">
      <p className={PROSE}>A half-elf gets +2 Charisma and +1 to two other abilities you choose.</p>
      <div className="fields-mid field-row mt-6 grid grid-cols-2 gap-2">
        {[0, 1].map((i) => (
          <EditorField key={i} label="+1 to">
            <Select aria-label={`Free +1, number ${i + 1}`} value={free[i]} display={SHORT[free[i]]} className={cn(SELECT_BOX, 'min-w-0')} onChange={(e) => setFree(free.map((x, j) => (j === i ? e.target.value as Ability : x)))}>
              {ABILITIES.filter((a) => a !== 'charisma' && a !== free[1 - i]).map((a) => <option key={a} value={a}>{capital(a)}</option>)}
            </Select>
          </EditorField>
        ))}
      </div>
      <SettingsRow label="Custom origin" hint="Place +2 and +1 where you like, if your DM allows it." className="mt-2"><OnOff label="Custom origin" checked={false} onChange={() => {}} /></SettingsRow>
    </RowGroup>
  );
  const feats = (
    <RowGroup title="Improvements and feats" count="Cleric 3" as="div">
      <p className={PROSE}>A cleric raises abilities or takes a feat at levels 4, 8, 12, 16 and 19. You are level 3: the next one is at level 4.</p>
      <div className="mt-6"><BlockRows><Ruled><AddRow label="Extra feat, if your DM allows it" onClick={() => {}} /></Ruled><Ruled><AddRow label="Bonus from something else" onClick={() => {}} /></Ruled></BlockRows></div>
    </RowGroup>
  );

  const help = (
    <RowGroup title="How it works" as="div">
      <Terms rows={[
        ['Base', <PencilLine key="i" />, 'The number you give an ability here.'],
        ['Total', <Sigma key="i" />, 'Your base and the race bonus together.'],
        ['Modifier', <Dices key="i" />, 'You add it to your d20 rolls. A total of 10 or 11 gives +0. Every 2 more give +1, and 8 or 9 gives\u00a0−1.'],
      ]} />
    </RowGroup>
  );

  return (
    <>
      <Task title="Set your six abilities"
        end={<>
          {method === 'pointBuy' && <span className="text-base font-semibold whitespace-nowrap text-ink">Points left <span className="font-normal text-ink-muted">{left} of {POINT_BUY_BUDGET}</span></span>}
          <Button type="button" variant="soft" onClick={() => setBase(SUGGESTED)}><WandSparkles className="size-4.5 shrink-0" aria-hidden="true" />Suggest for a cleric</Button>
        </>}>
        {how} Wisdom matters most: it makes a cleric&rsquo;s spells stronger.
      </Task>
      {tiles ? (
        <>
          <div className="shrink-0 pt-4">
            {segments}
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-6">
              {ABILITIES.map((a) => (
                <div key={a} className="flex min-w-0 flex-col items-center gap-3 rounded-xl bg-fill px-3 pt-4 pb-4">
                  <span className="flex items-center gap-2"><AbilityWord ability={a} size={16} className={cn(CAP, 'text-ink!')} />{a === MAIN && <span className={cn(CAP, 'text-sm font-semibold text-brand-ink')}>Main</span>}</span>
                  <span className={cn(CAP, 'text-[2rem] leading-8 font-bold')}>{signed(abilityModifier(total(a)))}</span>
                  <span className={cn(CAP, 'text-sm text-ink-muted')}><span className="text-base font-semibold text-ink">{total(a)}</span>{race(a) ? ` with ${signed(race(a))} race` : ''}</span>
                  {control(a, true)}
                </div>
              ))}
            </div>
          </div>
          <Halves left="minmax(0,1fr)" aside={<div>{feats}</div>}><div>{help}{bonus}</div></Halves>
        </>
      ) : (
        <Halves left="minmax(0,1.35fr)" aside={<div>{help}{bonus}{feats}</div>}>{segments}{rows}</Halves>
      )}
      {method === 'pointBuy' && left > 0 && foot(`${left} points left`)}
    </>
  );
}
