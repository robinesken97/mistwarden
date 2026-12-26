// Added for Mistwarden on 2026-12-18.
/**
 * The pure halves of "a token names an NPC sheet only to who may know it" (services/sheetHp.ts sheetIdsSentTo):
 * the token rule (utils/tokenMask.ts tokenSentTo `sheetNamed`), the effect rows (services/effects.ts projectEffects
 * `namesSheet`: a sheet not named goes as its bound token) and a combat event's creatures (services/combatEventView.ts
 * `namesSheet`). The sockets are npcSheetIdPrivacy.integration.test.ts. No database.
 */

import type { ActiveEffect } from '@prisma/client';
import { tokenSentTo, type MaskableToken } from '../../utils/tokenMask';
import { tokenForRecipient } from '../../utils/spirit-layer';
import type { Token } from '../../websocket/shared';
import { projectEffects, type Seen } from '../effects';
import { collectModifiers, hpMaxBonus } from '../../utils/rules/effects/evaluate';
import type { Effect } from '../../utils/rules/effects/model';
import { projectCombatEvent, eventSheetIds, type CombatViewer } from '../combatEventView';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';

const token = (over: Partial<MaskableToken> = {}): MaskableToken => ({
  id: 't', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, name: 'Vizier', imageUrl: '',
  rotation: 0, conditions: [], metadata: {}, characterId: 'npc-sheet', controlledBy: null, ...over,
});

describe('tokenSentTo: the sheet a token names', () => {
  it('is null for a recipient the sheet is not named to, and when the caller says nothing', () => {
    expect(tokenSentTo(token(), false, false, false, false).characterId).toBeNull();
    expect(tokenSentTo(token(), false).characterId).toBeNull();
  });
  it('is kept where the sheet is named to them, and always for the controller', () => {
    expect(tokenSentTo(token(), false, false, false, true).characterId).toBe('npc-sheet');
    expect(tokenSentTo(token(), true).characterId).toBe('npc-sheet');
  });
  it('is null beside a hidden name for all but the controller, whatever the caller says; nothing else goes with it', () => {
    const [hidden, shown] = [token({ nameHidden: true }), token()].map((t) => tokenSentTo(t, false, false, false, true));
    expect(hidden).toEqual({ ...shown, name: '', characterId: null });
    expect(tokenSentTo(token({ nameHidden: true }), true)).toMatchObject({ name: 'Vizier', characterId: 'npc-sheet' });
  });
  it('is kept beside a hidden name for the sheet\'s own owner', () => {
    expect(tokenSentTo(token({ nameHidden: true }), false, false, false, 'owner')).toMatchObject({ name: '', characterId: 'npc-sheet' });
  });
  it('leaves a token with no sheet as it is', () => {
    expect(tokenSentTo(token({ characterId: null }), false).characterId).toBeNull();
    expect(tokenSentTo(token({ characterId: undefined }), false).characterId).toBeUndefined();
  });
});

describe('tokenForRecipient: the hit points behind a hidden name', () => {
  const hp = { current: 7, max: 20, temp: 0 };
  const names = (named: boolean) => Object.assign(() => named, { hpOf: () => hp });
  const sent = (over: Partial<MaskableToken>, named: boolean, userId = 'u2') => tokenForRecipient(token({ hp: null, showHpBar: false, nameHidden: true, ...over }) as Token, userId, false, names(named));
  it('go with the token to who is shown them: a sheet they read, or a bar that is on', () => {
    expect(sent({}, true)).toMatchObject({ characterId: null, hp, showHpBar: true });
    expect(sent({ showHpBar: true }, false)).toMatchObject({ characterId: null, hp, showHpBar: true });
  });
  it('are kept back otherwise, from an obscured token, and from one whose name is shown, which its sheet tells', () => {
    expect(sent({}, false)).not.toHaveProperty('hp');
    expect(sent({ obscured: true }, true)).toMatchObject({ hp: null, showHpBar: false });
    expect(sent({ nameHidden: false }, true)).toMatchObject({ characterId: 'npc-sheet' });
    expect(sent({ nameHidden: false }, true)).not.toHaveProperty('hp');
  });
  it('leave the controller\'s copy as it was', () => {
    expect(sent({ controlledBy: 'u1' }, true, 'u1')).toMatchObject({ characterId: 'npc-sheet', hp: null, showHpBar: false });
  });
});

describe('projectEffects: a sheet the player is not named', () => {
  const row = (over: Partial<ActiveEffect>) => ({
    id: 'r1', campaignId: 'c', targetTokenId: null, targetCharacterId: null, sourceTokenId: null, sourceCharacterId: null, appliedById: null,
    hidden: false, pending: false, concentrationOf: null, clockTokenId: null, remainingRounds: null, control: null, controlRounds: null,
    setConditions: [], createdAt: new Date(0), effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [] }, ...over,
  }) as unknown as ActiveEffect;
  // The player is sent 'vt' (bound to the NPC sheet) and 'pt' (bound to a PC sheet).
  const seen: Seen = {
    tokenIds: new Set(['vt', 'pt']), sent: new Set(['vt', 'pt']), characterIds: new Set(['npc-sheet', 'pc-sheet']), controlled: new Set(),
    raw: new Map([['vt', { id: 'vt', characterId: 'npc-sheet' }], ['pt', { id: 'pt', characterId: 'pc-sheet' }]]) as unknown as Seen['raw'],
  };
  const viewer = { isGm: false, userId: 'u1', role: 'PLAYER' };
  const names = (id: string) => id === 'pc-sheet';

  it('targets its bound token in place of the sheet; a PC sheet stays named', () => {
    const [npc] = projectEffects([row({ targetCharacterId: 'npc-sheet' })], viewer, seen, new Map(), names);
    expect(npc.targetTokenId).toBe('vt');
    expect(npc).not.toHaveProperty('targetCharacterId');
    const [pc] = projectEffects([row({ targetCharacterId: 'pc-sheet' })], viewer, seen, new Map(), names);
    expect(pc.targetCharacterId).toBe('pc-sheet');
  });
  it('names its source and its mark by the bound token too, and never the sheet', () => {
    const marked = row({
      targetCharacterId: 'pc-sheet', sourceCharacterId: 'npc-sheet',
      effect: { name: 'Mark', source: { kind: 'spell', name: 'Mark' }, modifiers: [], markTargetId: 'npc-sheet' } as unknown as ActiveEffect['effect'],
    });
    const [view] = projectEffects([marked], viewer, seen, new Map(), names);
    expect(view.sourceTokenId).toBe('vt');
    expect(view.effect.markTargetId).toBe('vt');
    expect(JSON.stringify(view)).not.toContain('npc-sheet');
  });
  it('tells the caster alone that a mark is set on a creature they are not sent, never whose', () => {
    const on = (markTargetId?: string) => row({
      targetCharacterId: 'pc-sheet', sourceCharacterId: 'pc-sheet', appliedById: 'u1',
      effect: { name: 'Mark', source: { kind: 'spell', name: 'Mark' }, modifiers: [], ...(markTargetId && { markTargetId }) } as unknown as ActiveEffect['effect'],
    });
    const owners = new Map([['pc-sheet', 'u1']]);
    const sent = (markTargetId: string | undefined, over: Partial<typeof viewer>) => projectEffects([on(markTargetId)], { ...viewer, ...over }, seen, owners, names)[0];
    expect(sent('lurker', {}).marked).toBe(true);
    expect(JSON.stringify(sent('lurker', {}))).not.toContain('lurker');
    // No mark, or one they are sent: nothing to add.
    expect(sent(undefined, {})).not.toHaveProperty('marked');
    expect(sent('vt', {})).not.toHaveProperty('marked');
    // Whoever is not the caster's owner: another player, a spectator, and the owner's own name as a spectator.
    for (const over of [{ userId: 'u2' }, { userId: 'u2', role: 'SPECTATOR' }, { role: 'SPECTATOR' }, { userId: undefined }]) {
      expect(sent('lurker', over)).not.toHaveProperty('marked');
      expect(JSON.stringify(sent('lurker', over))).not.toContain('lurker');
    }
  });
  it('gives the target\'s owner no word of a mark another caster\'s effect carries', () => {
    const [view] = projectEffects([row({
      targetCharacterId: 'pc-sheet', sourceCharacterId: 'npc-sheet', appliedById: 'u1',
      effect: { name: 'Mark', source: { kind: 'spell', name: 'Mark' }, modifiers: [], markTargetId: 'lurker' } as unknown as ActiveEffect['effect'],
    })], viewer, seen, new Map([['pc-sheet', 'u1']]), names);
    expect(view).not.toHaveProperty('marked');
  });
  it('tells the level a spell was cast at to the GM, with the target numbers, and of a source whose sheet or token is theirs', () => {
    const cast = (over: Partial<ActiveEffect>, spellLevel: number | null = 5) => row({
      targetCharacterId: 'pc-sheet', effect: { name: 'Hold Person', source: { kind: 'spell', name: 'Hold Person' }, modifiers: [], ...(spellLevel !== null && { spellLevel }) } as unknown as ActiveEffect['effect'], ...over,
    });
    const sent = (r: ActiveEffect, numbers = false, over: Partial<Seen> = {}) => projectEffects([r], viewer, { ...seen, ...over }, new Map(), names, { numbers, readsWhole: names })[0].effect;
    const [npc, npcToken, pc, unknown, none] = [cast({ sourceCharacterId: 'npc-sheet' }), cast({ sourceTokenId: 'vt' }), cast({ sourceCharacterId: 'pc-sheet' }), cast({ sourceTokenId: 'lurker' }), cast({})];
    for (const r of [npc, npcToken, unknown, none]) expect(sent(r)).not.toHaveProperty('spellLevel');
    expect(sent(pc).spellLevel).toBe(5);
    for (const r of [npc, npcToken, pc, none]) expect(sent(r, true).spellLevel).toBe(5);
    // A source they are not sent is "Unknown", its slot with it, whatever the switch.
    expect(sent(unknown, true)).not.toHaveProperty('spellLevel');
    // Their own creature's; and nothing is said that says it is kept back.
    expect(sent(npcToken, false, { controlled: new Set(['vt']) }).spellLevel).toBe(5);
    expect(sent(cast({ sourceCharacterId: 'pc-sheet' }, null))).toEqual(sent(npc));
    // A caller that passes no rule tells none; the GM reads every one.
    expect(projectEffects([pc], viewer, seen, new Map(), names)[0].effect).not.toHaveProperty('spellLevel');
    for (const r of [npc, npcToken, pc, unknown, none]) expect(projectEffects([r], { isGm: true, userId: 'g', role: 'GM' }, null, new Map())[0].effect.spellLevel).toBe(5);
  });
  it('has a player\'s client count the casting the server counts, its level withheld, and the other once it ends', () => {
    const aid = (id: string, sourceCharacterId: string, level: number, over: Partial<ActiveEffect> = {}) => row({ id, targetCharacterId: 'pc-sheet', sourceCharacterId,
      effect: { name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 * (level - 1) }], duration: { rounds: 4800 }, spellLevel: level } as unknown as ActiveEffect['effect'], ...over });
    const [strong, weak] = [aid('strong', 'npc-sheet', 5), aid('weak', 'pc-sheet', 2)];
    const sent = (rows: ActiveEffect[]) => projectEffects(rows, viewer, seen, new Map(), names, { numbers: false, readsWhole: names });
    const max = (applied: Effect[]) => hpMaxBonus({}, collectModifiers({ sheet: {}, applied }));
    const client = (rows: ActiveEffect[]) => max(sent(rows).filter((r) => !r.pending).map((r) => r.effect));
    for (const rows of [[strong, weak], [weak, strong]]) {
      expect(max(rows.map((r) => r.effect as unknown as Effect))).toBe(20);
      expect(client(rows)).toBe(20);
      expect(sent(rows).filter((r) => r.effect.outweighed).map((r) => r.id)).toEqual(['weak']);
      expect(sent(rows).find((r) => r.id === 'strong')!.effect).not.toHaveProperty('spellLevel');
    }
    // Two castings whose levels are both withheld, the stronger one first.
    expect(client([strong, aid('later', 'npc-sheet', 3)])).toBe(20);
    // The stronger one ends: the rows go out again, and the other counts.
    expect(client([weak])).toBe(5);
    expect(sent([weak])[0].effect).not.toHaveProperty('outweighed');
    // One on another creature, one only proposed and one the GM hides weigh nothing against it: a mark would tell of the hidden one.
    for (const over of [{ targetCharacterId: null, targetTokenId: 'vt' }, { pending: true }, { hidden: true }]) {
      expect(sent([aid('strong', 'npc-sheet', 5, over), weak]).find((r) => r.id === 'weak')!.effect).not.toHaveProperty('outweighed');
    }
    // The GM reads the levels themselves.
    expect(projectEffects([strong, weak], { isGm: true, userId: 'g', role: 'GM' }, null, new Map()).some((r) => r.effect.outweighed)).toBe(false);
  });
  it('names a PC sheet by its token where that keeps its name, but to the token\'s controller and the sheet\'s owner', () => {
    const raw = new Map([...seen.raw, ['pt', { ...seen.raw.get('pt')!, nameHidden: true }]]) as Seen['raw'];
    const on = row({ targetCharacterId: 'pc-sheet', sourceCharacterId: 'pc-sheet', sourceTokenId: 'pt' });
    const sent = (over: Partial<Seen> = {}, owners = new Map<string, string>()) => projectEffects([on], viewer, { ...seen, raw, ...over }, owners, names)[0];
    expect(sent()).toMatchObject({ targetTokenId: 'pt', sourceTokenId: 'pt' });
    expect(JSON.stringify(sent())).not.toContain('pc-sheet');
    expect(sent({ controlled: new Set(['pt']) })).toMatchObject({ targetCharacterId: 'pc-sheet', sourceCharacterId: 'pc-sheet', sourceTokenId: 'pt' });
    expect(sent({ owned: new Set(['pc-sheet']) }, new Map([['pc-sheet', 'u1']]))).toMatchObject({ targetCharacterId: 'pc-sheet', sourceCharacterId: 'pc-sheet', sourceTokenId: 'pt' });
  });
  it('gives the GM the stored row', () => {
    const [view] = projectEffects([row({ targetCharacterId: 'npc-sheet', sourceCharacterId: 'npc-sheet' })], { isGm: true, userId: 'g', role: 'GM' }, null, new Map());
    expect(view.targetCharacterId).toBe('npc-sheet');
    expect(view.sourceCharacterId).toBe('npc-sheet');
  });
});

describe('projectCombatEvent: a creature\'s sheet', () => {
  const creature = (tokenId: string, characterId?: string) => ({ tokenId, mapId: 'm', name: tokenId, ...(characterId && { characterId }) });
  const event: CombatEvent = {
    id: 'e', kind: 'attack', stage: 'resolved', groupId: null, actor: creature('vt', 'npc-sheet'),
    targets: [{ creature: creature('pt', 'pc-sheet'), outcome: 'hit', reactions: [{ name: 'Parry', by: creature('vt', 'npc-sheet') }] }],
    against: { kind: 'ac' }, round: 1, turn: creature('vt', 'npc-sheet'), secret: false, createdAt: '2026-12-18T10:00:00.000Z',
  };
  const viewer = (over: Partial<CombatViewer> = {}): CombatViewer => ({
    isGm: false, controlsActor: false, readsHp: () => false, seesDown: () => false, readsSave: () => false, readByAll: () => false, knowsType: () => null, seeTargetNumbers: false, seeDefenses: false,
    seen: { tokenIds: new Set(['vt', 'pt']), sent: new Set(['vt', 'pt']), characterIds: new Set(), controlled: new Set(), raw: new Map() },
    namesSheet: (id) => id === 'pc-sheet', ...over,
  });

  it('lists every sheet the event names, once', () => {
    expect(eventSheetIds(event).sort()).toEqual(['npc-sheet', 'pc-sheet']);
  });
  it('leaves out an NPC sheet\'s id everywhere for a player; a PC keeps its id', () => {
    const sent = projectCombatEvent(event, viewer());
    expect(sent?.actor).not.toHaveProperty('characterId');
    expect(sent?.turn).not.toHaveProperty('characterId');
    expect(sent?.targets[0].creature).toMatchObject({ characterId: 'pc-sheet' });
    expect(JSON.stringify(sent)).not.toContain('npc-sheet');
  });
  it('leaves it out for the actor\'s controller too where the sheet is not named to them', () => {
    expect(projectCombatEvent(event, viewer({ controlsActor: true }))?.actor).not.toHaveProperty('characterId');
  });
  it('leaves out a PC sheet\'s id where its token keeps its name, but for who controls it', () => {
    const raw = new Map([['pt', { id: 'pt', nameHidden: true }], ['vt', { id: 'vt' }]]) as unknown as Seen['raw'];
    const sent = (controlled: string[]) => projectCombatEvent(event, viewer({ seen: { ...viewer().seen!, raw, controlled: new Set(controlled) } }))?.targets[0].creature;
    expect(sent([])).toEqual({ tokenId: 'pt', mapId: 'm', name: 'pt' });
    expect(sent(['pt'])).toMatchObject({ characterId: 'pc-sheet' });
  });
  it('gives the GM every id', () => {
    expect(JSON.stringify(projectCombatEvent(event, viewer({ isGm: true })))).toContain('npc-sheet');
  });
});
