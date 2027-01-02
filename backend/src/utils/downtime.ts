// Added for Mistwarden on 2026-12-25.
/**
 * What the days between adventures cost one character and bring it, by SRD 5.1 (rules/dayRules.ts). Pure: nothing is rolled
 * or written (services/downtime.ts).
 */

import type { DowntimePlan } from '../validators/downtime';
import {
  coinWords, crafting, craftingLifestyleCost, hirelingCost, lifestyleCost, payFrom, professionLifestyle, purseCp, purseOf, recuperating,
  RESEARCH_CP_PER_DAY, spellcastingServiceCost, spellCopying, DOWNTIME_HOURS_PER_DAY, TRAINING_CP_PER_DAY, TRAINING_DAYS, type Cost, type Lifestyle, type Purse,
} from './rules/dayRules';
import { hasFeature } from './rules/effects/castingOptions';
import { skillLabel } from './rules/fifthEdition';
import { sheetLevel } from './levelUpRules';

/** Something learned or made over more than one stretch of days: `days` done `of` those it takes. */
export interface DowntimeProject { kind: 'training' | 'crafting' | 'magicItem' | 'level'; name: string; days: number; of: number }
export interface DowntimeKept { /** The ids of the last stretches of days applied, the latest first. */ applied?: string[]; /** Those of them whose days the campaign's time passed with. */ passed?: string[]; /** Those whose days it did not pass with. One in neither was applied before they were kept. */ stood?: string[]; projects?: DowntimeProject[] }

/** An activity's checks. `complication`: its chance in percent. `gainCp` is for each check passed, with `all` once where all of them are. */
export interface Venture { checks: Array<{ skill: string; dc: number }>; gainCp: number; all?: true; complication: number }
/** The coins so many passed checks bring. */
export const ventureGain = ({ checks, gainCp, all }: Venture, passed: number): number => (all ? (passed === checks.length ? gainCp : 0) : gainCp * passed);

export interface DowntimeOutcome {
  costs: Array<{ what: string; cp: number; /** The least it costs: the DM may ask for more. */ atLeast?: true }>;
  totalCp: number;
  /** What the purse is worth before. */
  purseCp: number;
  /** What is missing; absent where the purse pays for it. */
  shortCp?: number;
  /** The coins after paying; the ones before where it cannot. */
  purse: Purse;
  /** The project the days go into, as it stands after them. */
  project?: DowntimeProject & { done?: true };
  /** The level the character has now trained for (level training, finished). */
  trainedFor?: number;
  /** Why these days cannot be spent as asked: nothing is taken. */
  refused?: string;
  /** The save after recuperating. */
  save?: { ability: 'con'; dc: number };
  /** The checks the activity asks for, and what they may bring (ventureGain). */
  venture?: Venture;
  notes: string[];
}

/** How many applied ids a sheet keeps, so that a request sent again late is known. */
export const APPLIED_MAX = 10;
/** The most projects a sheet keeps. */
export const PROJECTS_MAX = 20;

const LEVEL_MAX = 20;
/** What the coins of each activity with checks go into. */
const VENTURE_COST = { carousing: 'Carousing', sellingItem: 'Finding a buyer', gambling: 'Stake', work: 'Work', religiousService: 'Offerings' } as const;

/** Whether the sheet halves copying evocation spells: the feature Evocation Savant, or the wizard's School of Evocation from its 2nd level (SRD 5.1). */
function evocationSavant(sheet: unknown): boolean {
  if (hasFeature(sheet, 'Evocation Savant')) return true;
  const classes = (sheet as { classes?: unknown } | null | undefined)?.classes;
  return Array.isArray(classes) && classes.some((c: { name?: unknown; subclass?: unknown; level?: unknown } | null) =>
    String(c?.name).toLowerCase() === 'wizard' && String(c?.subclass).toLowerCase() === 'school of evocation' && Number(c?.level) >= 2);
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const daysWord = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const same = (a: DowntimeProject, b: Pick<DowntimeProject, 'kind' | 'name'>) => a.kind === b.kind && a.name.trim().toLowerCase() === b.name.trim().toLowerCase();

export const keptDowntime = (sheet: unknown): DowntimeKept => {
  const kept = (sheet as { downtime?: unknown } | null | undefined)?.downtime;
  return kept && typeof kept === 'object' ? kept as DowntimeKept : {};
};

/** The projects after these days: a finished one goes, the one worked on last stands first. */
export const projectsAfter = (kept: DowntimeKept, project: DowntimeOutcome['project']): DowntimeProject[] => {
  const others = (kept.projects ?? []).filter((p) => !project || !same(p, project));
  if (!project || project.done) return others;
  const { done: _done, ...open } = project;
  return [open, ...others].slice(0, PROJECTS_MAX);
};

/** The lifestyle's price with what the activity does to it. */
function living(lifestyle: Lifestyle, activity: DowntimePlan['activity'], days: number, notes: string[]): Cost {
  if (activity.kind === 'crafting' || activity.kind === 'magicItem') return craftingLifestyleCost(lifestyle, days);
  if (activity.kind !== 'profession') return lifestyleCost(lifestyle, days);
  const earned = professionLifestyle(activity);
  notes.push(`${earned.reason}: a ${earned.lifestyle} lifestyle is free`);
  return lifestyleCost(lifestyle).costCp <= lifestyleCost(earned.lifestyle).costCp ? { costCp: 0, isMinimum: false } : lifestyleCost(lifestyle, days);
}

/** `trainedForLevel`: the level the character has already trained for (its row's). */
export function downtimeOf(sheet: unknown, days: number, plan: Omit<DowntimePlan, 'characterId'>, trainedForLevel?: number | null): DowntimeOutcome {
  const { activity, lifestyle, hirelings, spellService } = plan;
  const notes: string[] = [];
  const costs: DowntimeOutcome['costs'] = [];
  const add = (what: string, { costCp, isMinimum }: Cost) => { if (costCp > 0) costs.push({ what, cp: costCp, ...(isMinimum && { atLeast: true as const }) }); };
  const exact = (costCp: number): Cost => ({ costCp, isMinimum: false });
  add(`${capital(lifestyle)} lifestyle`, living(lifestyle, activity, days, notes));

  const { projects = [] } = keptDowntime(sheet);
  let project: DowntimeOutcome['project'];
  let save: DowntimeOutcome['save'];
  let venture: Venture | undefined;
  let trainedFor: number | undefined;
  let refused: string | undefined;
  /** So many of the days go into it; what is left of them is free. */
  const work = (base: DowntimeProject) => {
    const spent = Math.min(days, Math.max(0, base.of - base.days));
    project = { ...base, days: base.days + spent, ...(base.days + spent >= base.of && { done: true as const }) };
    notes.push(project.done ? `${project.name} is ${base.kind === 'crafting' || base.kind === 'magicItem' ? 'finished' : base.kind === 'level' ? 'done' : 'learned'}${spent < days ? ` after ${daysWord(spent)}` : ''}` : `${project.name}: ${project.days} of ${daysWord(project.of)}`);
    return spent;
  };
  if (activity.kind === 'crafting') {
    const begun = projects.find((p) => same(p, { kind: 'crafting', name: activity.name }));
    const made = crafting(activity.valueCp, activity.crafters ?? 1);
    if (!begun) add('Raw materials', exact(made.materialCp));
    work(begun ?? { kind: 'crafting', name: activity.name, days: 0, of: made.days! });
    notes.push('Needs proficiency with the tools it is made with');
  } else if (activity.kind === 'magicItem') {
    const begun = projects.find((p) => same(p, { kind: 'magicItem', name: activity.name }));
    if (!begun) add('Materials', exact(activity.costCp));
    work(begun ?? { kind: 'magicItem', name: activity.name, days: 0, of: activity.daysNeeded });
  } else if (activity.kind === 'levelTraining') {
    const level = sheetLevel(sheet) + 1;
    if (level > LEVEL_MAX) notes.push(`Level ${LEVEL_MAX}: nothing left to train for`);
    else if ((trainedForLevel ?? 0) >= level) notes.push(`Already trained for level ${level}`);
    else {
      const name = `Level ${level} training`;
      const begun = projects.find((p) => same(p, { kind: 'level', name }));
      if (!begun) add('Level training', exact(activity.costCp));
      work(begun ?? { kind: 'level', name, days: 0, of: activity.daysNeeded });
      if (project?.done) trainedFor = level;
    }
  } else if (activity.kind === 'copying') {
    const savant = activity.school === 'evocation' && evocationSavant(sheet);
    const copied = spellCopying(activity.level, { own: activity.own, savant });
    add(`Copying ${activity.name}`, exact(copied.costCp));
    if (copied.hours > days * DOWNTIME_HOURS_PER_DAY) refused = `Copying takes ${copied.hours} hours: choose at least ${daysWord(Math.ceil(copied.hours / DOWNTIME_HOURS_PER_DAY))}`;
    notes.push(`${copied.hours} ${copied.hours === 1 ? 'hour' : 'hours'} of the days${savant ? `, halved by Evocation Savant` : ''}`);
  } else if (activity.kind === 'training') {
    const spent = work(projects.find((p) => same(p, { kind: 'training', name: activity.name })) ?? { kind: 'training', name: activity.name, days: 0, of: TRAINING_DAYS });
    add('Instructor', exact(spent * TRAINING_CP_PER_DAY));
  } else if (activity.kind === 'researching') {
    add('Research', exact(days * RESEARCH_CP_PER_DAY));
    notes.push('What it brings to light is yours to say');
    if (activity.checks) venture = { checks: activity.checks, gainCp: 0, complication: activity.complication ?? 0 };
  } else if (activity.kind === 'recuperating') {
    const rested = recuperating(days);
    if (rested.save) {
      save = rested.save;
      notes.push('On a success: end one effect that prevents regaining hit points, or advantage for 24 hours on saves against one disease or poison');
    } else notes.push('Fewer than 3 days: no saving throw');
  }
  if ('daysNeeded' in activity && 'checks' in activity) {
    const sells = activity.kind === 'sellingItem';
    add(VENTURE_COST[activity.kind], exact(activity.costCp));
    if (activity.daysNeeded > days) refused = `That takes ${daysWord(activity.daysNeeded)}`;
    venture = { checks: activity.checks, gainCp: activity.gainCp, ...(sells && { all: true as const }), complication: activity.complication };
    if (activity.gainCp > 0) notes.push(sells ? `${activity.name} sells for ${coinWords(activity.gainCp)} where every check is passed. Take it off the sheet then` : `Each check passed brings ${coinWords(activity.gainCp)}`);
  }
  if (venture) {
    notes.push(`Checks: ${venture.checks.map(({ skill, dc }) => `${skillLabel(skill)} DC ${dc}`).join(', ')}`);
    if (venture.complication > 0) notes.push(`${venture.complication}% chance of a complication`);
  }
  if (hirelings?.skilled) add(`${hirelings.skilled} skilled ${hirelings.skilled === 1 ? 'hireling' : 'hirelings'}`, hirelingCost('skilled', hirelings.skilled, days));
  if (hirelings?.untrained) add(`${hirelings.untrained} untrained ${hirelings.untrained === 1 ? 'hireling' : 'hirelings'}`, hirelingCost('untrained', hirelings.untrained, days));
  if (spellService) {
    add('Spellcasting service', exact(spellService.costCp));
    const usual = spellcastingServiceCost(spellService.level);
    notes.push(usual ? `A spell of level ${spellService.level} might cost ${coinWords(usual.minCp)} to ${coinWords(usual.maxCp)}, expensive materials on top` : `No usual price for a spell of level ${spellService.level}`);
  }

  const before = purseOf((sheet as { currency?: unknown } | null | undefined)?.currency);
  const totalCp = costs.reduce((sum, c) => sum + c.cp, 0);
  const after = payFrom(before, totalCp);
  return {
    costs, totalCp, purseCp: purseCp(before), purse: after ?? before, ...(!after && { shortCp: totalCp - purseCp(before) }),
    ...(refused && { refused }), ...(project && { project }), ...(trainedFor && { trainedFor }), ...(save && { save }), ...(venture && { venture }), notes,
  };
}
