/**
 * Every row is the one row (Robin 14.12., "alles möglichst einheitlich bei den
 * Zeilen"): components/ui/Row.tsx and the ROWS block of index.css. A row kind
 * built by hand drifts from it the next time a token changes, so this fails
 * when a new local copy appears:
 *  - a row-like flex or grid with a hairline and its own vertical padding (a
 *    hand-built settings or list row) outside the primitive;
 *  - a new segmented control or switch (role="radiogroup" / role="switch")
 *    outside the shared ones (ChoiceSegments, cardParts Seg, SettingsBlocks OnOff);
 *  - uppercase on a source label (a book's tag reads as it is written).
 * Existing exceptions are listed with a reason and their count; an entry that no
 * longer matches fails too, so the list only shrinks.
 */
import { describe, it, expect } from 'vitest';

const SOURCES = import.meta.glob(['/src/**/*.tsx', '/src/**/*.ts', '!/src/**/__tests__/**', '!/src/**/*.test.ts', '!/src/**/*.test.tsx'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>;
const STYLESHEETS = import.meta.glob('/src/**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** The utility without its variants (md:, pointer-coarse:, !). */
const bare = (cls: string) => cls.split(':').pop()!.replace(/!$/, '').replace(/^!/, '');

/** Class strings in a source: every quoted or templated literal. */
const literals = (source: string) => [...source.matchAll(/(['"`])((?:(?!\1)[^\n])*?)\1/g)].map((m) => m[2]);

/** A class string that lays out a row by hand: flex or grid, centred, a top hairline and its own vertical padding. */
function isHandRow(text: string): boolean {
  const cls = text.split(/\s+/).map(bare);
  return cls.some((c) => c === 'flex' || c === 'grid' || c === 'inline-flex')
    && cls.some((c) => c === 'items-center' || c === 'justify-between')
    && cls.some((c) => /^border-t(-[1-9]\d*|-\[[^\]]+\])?$/.test(c))
    && cls.some((c) => /^-?p[yt]-/.test(c));
}

const count = (re: RegExp, source: string) => (source.match(re) ?? []).length;
const SEGMENT_OR_SWITCH = /(?<=\s)role=["{']+(radiogroup|switch)["}']+/g;

/** Hand-built rows that stay for now, each with why (Waves 2 and 3 of the row unification take them). */
const HAND_ROWS: Record<string, [number, string]> = {
  '/src/components/admin/AdminLibraryTab.tsx': [1, 'admin library settings rows: Wave 3 (admin dashboard rows onto SettingsRow)'],
  '/src/components/campaign/AtmosphereMusic.tsx': [1, 'the Now playing card footer, a toolbar, not a row'],
  '/src/components/character-sheets/fifth-edition/components/SpellcastingBlock.tsx': [1, 'the sheet spell rows: Wave 3 (sheet rows onto the primitive)'],
  '/src/components/character-sheets/fifth-edition/levelUp/LevelUpWizard.tsx': [1, 'the wizard footer (actions), not a row'],
  '/src/components/character/builder/CharacterBuilder.tsx': [1, 'the builder footer (step buttons), not a row'],
  '/src/components/character/builder/abilitySkillSteps.tsx': [1, 'a table head over number columns, not a row'],
  '/src/pages/AdminPage.tsx': [2, 'admin table footers: Wave 3'],
  '/src/pages/CharacterPrintPage.tsx': [1, 'the print page footer, not a row'],
  '/src/pages/ProfilePage.tsx': [1, 'the profile form footer: Wave 3 (profile and MFA)'],
  '/src/pages/SetupWizardPage.tsx': [1, 'the setup wizard footer (actions), not a row'],
};

/** Segmented controls and switches outside the shared ones, each with why. */
const LOCAL_SEGMENTS: Record<string, [number, string]> = {
  '/src/components/ui/ChoiceSegments.tsx': [1, 'the house segmented control'],
  '/src/components/campaign/map/cardParts.tsx': [2, 'Seg (the rail cards\' adapter of the house segment: shared sizes and label) and the ColourGrid swatches'],
  '/src/components/ui/SettingsBlocks.tsx': [1, 'OnOff: the one switch'],
  '/src/components/admin/ClassIconDialog.tsx': [1, 'an icon grid picker (a radiogroup of tiles), not segments'],
  '/src/components/campaign/AtmosphereMoods.tsx': [1, 'mood tiles (a radiogroup of cards), not segments'],
  '/src/components/campaign/ItemEditor.tsx': [2, 'the type tiles and the material rows (a radiogroup of shared rows)'],
  '/src/components/campaign/PaintStrip.tsx': [1, 'the paint colour strip: Wave 3 (audit item 8, PaintControls/PaintStrip)'],
  '/src/components/campaign/RulesetControls.tsx': [1, 'the ruleset cards (a radiogroup of cards)'],
  '/src/components/character-sheets/fifth-edition/levelUp/LevelUpWizard.tsx': [1, 'level-up choice cards: Wave 3 (builder Segmented)'],
  '/src/components/character/builder/NewCharacterChooser.tsx': [1, 'start choice cards: Wave 3 (builder Segmented)'],
  '/src/components/character/builder/gearSteps.tsx': [1, 'gear package cards: Wave 3 (builder Segmented)'],
  '/src/components/character/builder/ui.tsx': [1, 'builder Segmented: Wave 3 (onto ChoiceSegments)'],
  '/src/components/documents/NewDocumentDialog.tsx': [2, 'document kind and template cards (radiogroups of cards)'],
};

/** A sub-header spaced by hand (tone="sub"): its own bottom margin in numbers, a margin on what follows it, or its group's line at another distance than 16. */
const SUB_HEADER_BY_HAND = [
  /<BlockHeader\b(?=[^>]*\btone="sub")[^>]*className="[^"]*(?<![\w])-?m[by]?-\d/g,
  /<BlockHeader\b(?=[^>]*\btone="sub")[^>]*>[^\n]*<\/BlockHeader>\s*(?:\{\/\*[^\n]*\*\/\}\s*)?(?:\{[^\n]*\(\s*)?<\w+\b[^>]*className="[^"]*(?<![\w])-?m[ty]-\d/g,
  /className="[^"]*\bborder-t\b[^"]*\bpt-[^4"][^"]*"[^>]*>\s*<(?:BlockHeader\b[^>]*\btone="sub"|GroupHeading)/g,
];
const SUB_HEADERS: Record<string, [number, string]> = {
  '/src/components/character-sheets/fifth-edition/FifthEditionCharacterView.tsx': [1, 'the sheet\'s Notes panel: the sheet wave'],
  '/src/components/character-sheets/fifth-edition/components/SkillsList.tsx': [1, 'the sheet\'s own skills: the sheet wave'],
};

function audit(match: (file: string, source: string) => number, allowed: Record<string, [number, string]>) {
  const found = Object.fromEntries(Object.entries(SOURCES).map(([file, source]) => [file, match(file, source)]).filter(([, n]) => (n as number) > 0)) as Record<string, number>;
  const fresh = Object.entries(found).filter(([file, n]) => n > (allowed[file]?.[0] ?? 0)).map(([file, n]) => `${file}: ${n}`);
  const stale = Object.entries(allowed).filter(([file, [n]]) => (found[file] ?? 0) < n).map(([file, [n]]) => `${file}: ${found[file] ?? 0} of ${n}`);
  return { fresh, stale };
}

describe('the one row (ui/Row, index.css ROWS)', () => {
  it('recognises a hand-built row and leaves the primitive alone', () => {
    expect(isHandRow('flex items-center justify-between gap-4 border-t border-ink/10 py-4 first:border-t-0')).toBe(true);
    expect(isHandRow('grid items-center gap-x-3 border-t md:py-2.5')).toBe(true);
    expect(isHandRow('row row-split')).toBe(false);
    expect(isHandRow('flex items-center gap-2 py-4')).toBe(false);
    expect(isHandRow('flex items-center border-t-0 py-0')).toBe(false);
  });

  it('has no new hand-built row: build it with Row, SettingsRow, BlockRow or a library row', () => {
    const { fresh, stale } = audit((_, source) => literals(source).filter(isHandRow).length, HAND_ROWS);
    expect(fresh, 'a row-like flex/grid with a hairline and its own py: use components/ui/Row').toEqual([]);
    expect(stale, 'fewer hand-built rows than listed: lower or remove the entry').toEqual([]);
  });

  it('has no new local segmented control or switch: use ChoiceSegments, Seg or OnOff', () => {
    const { fresh, stale } = audit((_, source) => count(SEGMENT_OR_SWITCH, source), LOCAL_SEGMENTS);
    expect(fresh, 'a local radiogroup/switch: use ChoiceSegments (segments) or OnOff (a switch)').toEqual([]);
    expect(stale, 'fewer local segments than listed: lower or remove the entry').toEqual([]);
  });

  it('leaves the gap under a sub-header to its group (index.css --sub-gap)', () => {
    const hits = (source: string) => SUB_HEADER_BY_HAND.reduce((n, re) => n + count(re, source), 0);
    expect(hits('<BlockHeader tone="sub" className="mb-3">Light</BlockHeader>')).toBe(1);
    expect(hits('<BlockHeader tone="sub" as="div">Effects</BlockHeader>\n  <ul aria-label="Effects" className="-mt-2.5">')).toBe(1);
    expect(hits('<div className="mt-3 border-t border-ink/12 pt-3">\n  <BlockHeader tone="sub">Standard actions</BlockHeader>')).toBe(1);
    expect(hits('<BlockHeader tone="sub" className="mb-(--sub-gap)">Light</BlockHeader>')).toBe(0);
    const { fresh, stale } = audit((_, source) => hits(source), SUB_HEADERS);
    expect(fresh, 'a sub-header with its own margin: use RowGroup, a Block or mb-(--sub-gap)').toEqual([]);
    expect(stale, 'fewer than listed: lower or remove the entry').toEqual([]);
  });

  it('has no row with a hint as a group title: that is a RowGroup with a note', () => {
    const hits = Object.entries(SOURCES).filter(([, source]) => /role="group"[^>]*>\s*<div className=\{BLOCK_ROW\}><RowLabel/.test(source)).map(([file]) => file);
    expect(hits).toEqual([]);
  });

  it('has no Row, SettingsRow or BlockRow that overrides its padding, border or height', () => {
    // The row owns its 12 / line / 12 and its height; rows that need another rhythm are a BlockRows list of their own, not `py-0!` on the row.
    const TAG = /<(Row|SettingsRow|BlockRow|SettingsSegRow)\b/g;
    const OVERRIDE = /(^|[\s:'"`])!?-?(p[ytb]?|min-h|h|border-t|border-b|border)(-[^\s'"`]+)?!?(?=[\s'"`]|$)/;
    /** The opening tag's attributes: up to the first `>` outside braces, braced values blanked. */
    const attrsAt = (source: string, from: number) => {
      let depth = 0;
      let out = '';
      for (let i = from; i < source.length; i++) {
        const c = source[i];
        if (c === '>' && depth === 0) return out;
        if (c === '{') depth++;
        if (depth === 0 || (depth === 1 && /\sclassName=\{$/.test(out) && c !== '{' && c !== '}')) out += c;
        else if (depth === 1 && c === '{') out += c;
        if (c === '}') { depth--; if (depth === 0) out += c; }
      }
      return '';
    };
    const bad = Object.entries(SOURCES).flatMap(([file, source]) => [...source.matchAll(TAG)].flatMap((m) => {
      const cn = /\sclassName=(?:"([^"]*)"|\{([^{}]*)\})/.exec(attrsAt(source, m.index + m[0].length));
      return cn && OVERRIDE.test(cn[1] ?? cn[2]) ? [`${file}: <${m[1]} className=${cn[1] ?? cn[2]}>`] : [];
    }));
    expect(bad).toEqual([]);
  });

  it('writes no source label in capitals', () => {
    const tsx = Object.entries(SOURCES).flatMap(([file, source]) => source.split('\n')
      .filter((line) => /\buppercase\b/.test(line) && /source/i.test(line)).map((line) => `${file}: ${line.trim().slice(0, 80)}`));
    const css = Object.entries(STYLESHEETS).flatMap(([file, sheet]) => [...sheet.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)]
      .filter(([, selector, body]) => /source/i.test(selector) && /text-transform:\s*uppercase/.test(body)).map(([, selector]) => `${file}: ${selector.trim()}`));
    expect([...tsx, ...css]).toEqual([]);
  });

  it('draws every label over one control with FieldLabel, 12 px of ink over it on every surface', () => {
    const files = (re: RegExp) => Object.entries(SOURCES).filter(([, source]) => re.test(source)).map(([file]) => file);
    // A 16/600 header that names one field.
    expect(files(/<BlockHeader(?![^>]*tone="sub")[^>]*as="label"/)).toEqual([]);
    // The 6 px label of dialogs and its trim to the hanging letters.
    expect(files(/trim-both_cap_text|settings-field/)).toEqual([]);
    expect(STYLESHEETS['/src/index.css']).not.toContain('.settings-field');
    // The profile's 12/500 labels (other screens' hand labels: their own waves).
    expect(files(/<label[^>]*text-(xs|sm) font-medium/).filter((file) => /\/(ProfilePage|MFASetupPage|ChangeEmailForm|MFASection|Field|SettingsBlocks)\.tsx$/.test(file))).toEqual([]);
  });

  it('draws every note under a control with the one .hint (14/20 muted, ink-trimmed), 13 px staying for tooltips and menus', () => {
    const files = (re: RegExp) => Object.entries(SOURCES).filter(([, source]) => re.test(source)).map(([file]) => file);
    // cardParts' own Help (13/18) is gone: Hint is the note.
    expect(files(/<Help\b|export function Help\b/)).toEqual([]);
    const own = (name: string) => Object.entries(SOURCES).find(([file]) => file.endsWith(name))?.[1] ?? '';
    for (const name of ['/ui/Block.tsx', '/ui/Field.tsx', '/ui/SettingsBlocks.tsx', '/ui/AutomationHint.tsx']) expect(own(name), name).not.toMatch(/text-\[(13px|0\.8125rem)\]|leading-\[(1\.125rem|18px)\]/);
    expect(own('/ui/Block.tsx')).toMatch(/'hint text-sm text-ink-muted'/);
    expect(own('/ui/Field.tsx')).toMatch(/className="hint text-sm /);
    expect(STYLESHEETS['/src/index.css']).toMatch(/\.hint \{ line-height: var\(--row-l2-lh\); text-box: trim-both cap alphabetic; text-wrap: pretty; \}/);
    // Two notes under a prompt card's buttons keep the 12 px between them.
    expect(own('/ui/PromptCard.tsx')).toMatch(/-mt-1 flex flex-col gap-3">\{children\}/);
    // The Safari 17 fallback is layered, so a caller's margin utility still wins.
    expect(STYLESHEETS['/src/index.css']).toMatch(/@layer components \{ @supports not \(text-box: trim-both cap alphabetic\) \{ \.hint \{ margin-block/);
    // No hand-drawn 12 px note beside the Hint in the pass-time card.
    expect(files(/text-xs text-stone-gray/).filter((f) => f.endsWith('/PassTime.tsx'))).toEqual([]);
  });

  it('keeps every row length a token in index.css', () => {
    const css = STYLESHEETS['/src/index.css'];
    for (const token of ['--row-air', '--row-l2', '--row-l2-lh', '--row-lift', '--row-tb', '--row-ring', '--grp-line', '--row-sub', '--sub-gap', '--row-note', '--head-gap', '--block-gap', '--sheet-gap', '--row-rule']) {
      expect(css, token).toMatch(new RegExp(`${token}:`));
    }
    // A plain 1fr over and under a Library row's lines let the clipped second line make the row 74 to 86 px high, not 64.
    expect(css).not.toMatch(/grid-template-rows: 1fr auto/);
  });

  it('draws the action rows\' symbols from the action map, not a second set in the file', () => {
    // The standard actions carried their own lucide icons and a grey SymbolDisc ring; the token card's movement rows had no symbol at all.
    const actions = SOURCES['/src/components/character-sheets/fifth-edition/components/StandardActions.tsx'];
    expect(actions).not.toMatch(/lucide-react/);
    expect(actions).not.toMatch(/SymbolDisc|GREY_RING/);
    const movement = SOURCES['/src/components/campaign/tokenCard/MovementSlot.tsx'];
    expect(movement).not.toMatch(/<SettingsRow/);
    expect(movement.match(/<Row\b[^>]*lead=\{<ActionDisc/g)).toHaveLength(4);
  });

  it('places the dice line\'s words in em or rem, so they scale at 1920 (no px offset)', () => {
    const dice = Object.entries(SOURCES).find(([file]) => file.endsWith('/DiceResult.tsx'))?.[1] ?? '';
    expect(dice).not.toMatch(/-top-px|[-+]\d+px\)/);
  });

  it('sets every gap between two lines of a dice entry from --row-l2, with no mt-u8, no px and no mono expression line', () => {
    const dice = Object.entries(SOURCES).find(([file]) => file.endsWith('/DiceResult.tsx'))?.[1] ?? '';
    expect(dice).not.toMatch(/mt-u8|-top-\[\.0625rem\]|font-mono text-xs leading-4|py-\[\.1em\]|flex-\[1_1_4rem\]/);
    expect(dice).toMatch(/LINE_GAP = 'mt-\(--row-l2\)'/);
    expect(dice).toMatch(/gap-y-\(--row-l2\)/);
    // One layout (the formula after the dice) and one total column for the dice panel and the sheet's log: no layout switch, no mono expression line of the log's own.
    expect(dice).not.toMatch(/DiceLogDev|DiceLogLayout|layout === /);
    const log = Object.entries(SOURCES).find(([file]) => file.endsWith('/play/PlayRollLog.tsx'))?.[1] ?? '';
    expect(log).not.toMatch(/font-mono|mt-u8|LayoutContext/);
    expect(log).toMatch(/rollColumns/);
  });

  it('has one note-to-first-row rule in the block and no prop for it (24 px, Robin 15.12.)', () => {
    const tsx = Object.entries(SOURCES).filter(([, source]) => /\bafterNote\b/.test(source)).map(([file]) => file);
    expect(tsx).toEqual([]);
    const css = STYLESHEETS['/src/index.css'];
    expect(css).not.toMatch(/row-list-note/);
    expect(css).toMatch(/\.hint \+ \.row-list/);
    expect(css).toMatch(/p \+ \.sheet-rows \{ margin-top: calc\(var\(--head-gap\)/);
  });

  it('spaces the sheet\'s sections by one token, with no hairline between them', () => {
    const view = Object.entries(SOURCES).find(([file]) => file.endsWith('/FifthEditionCharacterView.tsx'))?.[1] ?? '';
    expect(view).not.toMatch(/'flex min-w-0 flex-col gap-4'|grid gap-7/);
    expect(view).toMatch(/gap-y-\(--sheet-gap\)/);
    expect(view).toMatch(/className=\{SHEET_COLUMN\}/);
    const places = Object.entries(SOURCES).find(([file]) => file.endsWith('/EquipmentPlaces.tsx'))?.[1] ?? '';
    expect(places).not.toMatch(/not-first:border-t|not-last:border-b/);
    const inventory = Object.entries(SOURCES).find(([file]) => file.endsWith('/InventoryList.tsx'))?.[1] ?? '';
    expect(inventory).not.toMatch(/'mt-2\.5'|mb-1\.5 grid/);
    expect(inventory).toMatch(/row-group-ruled/);
  });

  it('has one button in a sheet\'s heads: the ghost HeadButton, which has no height there; a worded one is HEAD_GHOST', () => {
    const file = (name: string) => Object.entries(SOURCES).find(([path]) => path.endsWith(`/${name}.tsx`))?.[1] ?? '';
    expect(file('HeadButton')).toMatch(/-my-4[^]*<IconButton ghost size="hit"/);
    for (const name of ['FifthEditionCharacterView', 'FeatureGroups', 'AttacksList', 'ActiveEffects', 'SpellcastingBlock', 'SkillsList']) {
      const heads = file(name).match(/<h[2-4] className=\{(?:SHEET_TITLE|cn\(HEAD_ROW)[^]*?<\/h[2-4]>/g) ?? [];
      for (const head of heads) expect(head, name).not.toMatch(/SHEET_CHIP|SHEET_PILL|<Button|<Select|\bborder\b|rounded-full/);
    }
    expect(file('FeaturePointer')).not.toMatch(/StatusPill|CHIP_LINK/);
    // 12 px over every head's line, 16 at the standard actions' group line, 12 between the turn's chips.
    expect(file('SpellcastingBlock').match(/const HEAD_ROW = .*/)?.[0]).toMatch(/pb-3'/);
    expect(file('FeatureGroups')).not.toMatch(/pb-2\.5'/);
    expect(file('AttacksList')).not.toMatch(/'mt-3 border-t border-ink\/12 pt-3'/);
    expect(file('StandardActions')).not.toMatch(/grid-cols-2 gap-2"|mt-2\.5 border-t/);
  });

  it('spaces the dev pages\' sheet columns by the sheet\'s own class', () => {
    for (const name of ['RideSheet', 'ActTurn', 'EquipmentSheet']) {
      const source = Object.entries(SOURCES).find(([path]) => path.endsWith(`/dev/${name}.tsx`))?.[1];
      if (source !== undefined) expect(source, name).not.toMatch(/flex flex-col gap-4/);
    }
  });

  it('keeps the roll pickers\' custom-roll footer on the sections\' text line (px-3), under one hairline', () => {
    const footer = Object.entries(SOURCES).find(([file]) => file.endsWith('/CustomRollFooter.tsx'))?.[1] ?? '';
    expect(footer).toMatch(/border-t border-ink\/12 px-3 py-4/);
    expect(footer).not.toMatch(/px-4/);
    expect(footer).not.toMatch(/Fireball Damage/);
  });
  it('keeps the GM dialogs on the shared blocks (groups, rows, notes, the Modal footer): no hand hairline, stat tile, radio card or note', () => {
    const files = ['ConfigureVibeModal', 'CampaignImportDialog', 'EndSessionModal', 'InvitePlayerModal'].map((n) => `/${n}.tsx`);
    for (const [file, source] of Object.entries(SOURCES).filter(([f]) => files.some((n) => f.endsWith(n)))) {
      expect(source, `${file}: the action row by hand, use the Modal footer`).not.toMatch(/DIALOG_ACTIONS/);
      expect(source, `${file}: a hairline by hand, use RowGroup or the row rule`).not.toMatch(/border-t border-moss-green|pt-2 border-t/);
      expect(source, `${file}: a stat tile or a radio card by hand, use Row`).not.toMatch(/StatCard|bg-parchment\/50|RADIO_MARK|border-brand-ink\/50/);
      expect(source, `${file}: a note by hand, use Hint or a group note`).not.toMatch(/<p[^>]*className="[^"]*text-xs[^"]*text-(warm-gray|ink-muted)/);
      expect(source, `${file}: a label by hand, use FieldLabel`).not.toMatch(/<label[^>]*className="[^"]*text-(xs|sm)[^"]*"/);
      expect(source, `${file}: a middle dot or a bar between parts of a line`).not.toMatch(/ \| Assets|·/);
    }
    const src = (name: string) => Object.entries(SOURCES).find(([file]) => file.endsWith(`/${name}`))?.[1] ?? '';
    // Every part that scrolls shows it (fade), and the invite list is the shared RadioList that scrolls in itself (`scrolls`): the note and the email switch stay in sight under it.
    for (const name of ['ConfigureVibeModal.tsx', 'CampaignImportDialog.tsx', 'InvitePlayerModal.tsx']) expect(src(name), `${name}: a scroller without the fade`).toMatch(/scrollFade\(more, \{ axis: 'y' \}\)/);
    expect(src('InvitePlayerModal.tsx'), 'InvitePlayerModal: the people list is RadioList and RadioRow').toMatch(/<RadioList[^>]*scrolls=[\s\S]*<RadioRow/);
    expect(src('InvitePlayerModal.tsx'), 'InvitePlayerModal: a hand list of rows, max-h or a margin on the note').not.toMatch(/INVITEE_|max-h-64|<Hint className/);
    expect(src('ConfigureVibeModal.tsx'), 'ConfigureVibeModal: Restore Defaults asks first, with the shared ConfirmDialog').toMatch(/<ConfirmDialog[\s\S]*confirmLabel="Restore Defaults"/);
    expect(src('ConfigureVibeModal.tsx'), 'ConfigureVibeModal: Restore Defaults a block gap (24 px) under Add Period, not in its block').toMatch(/>\s*Add Period\s*<\/Button>\s*\)\}\s*<Button[^>]*>\s*Restore Defaults/);
    expect(src('NoticeText.tsx'), 'NoticeText: an address breaks after a slash, never inside a word').toMatch(/<wbr \/>/);
    const creatures = src('CreatureLibrary.tsx');
    expect(creatures, 'CreatureLibrary: the credit and the notes are Hint, not italic or hand-ruled text').not.toMatch(/\bitalic\b|px-4 py-2 border-t|<p className="(mt-[14] )?text-xs text-stone-gray( mt-1)?">/);
  });

  it('keeps the asset files on the shared blocks (no hand heading, hand fact box, hand list gap, hand note or hand picked-asset row)', () => {
    const src = (path: string) => Object.entries(SOURCES).find(([file]) => file.endsWith(path))?.[1] ?? '';
    expect(src('/assets/AssetDetailPanel.tsx')).not.toMatch(/text-lg font-semibold text-brand-ink|space-y-[0-9]|flex items-center gap-3 p-3 bg-parchment|font-mono text-sm/);
    expect(src('/assets/AssetCard.tsx')).not.toMatch(/mt-1 text-sm text-stone-gray|justify-between text-sm text-stone-gray mb-3|text-lg font-semibold text-brand-ink/);
    expect(src('/assets/AssetPicker.tsx')).not.toMatch(/space-y-[0-9]|gap-3 p-2 bg-fill rounded-lg|block text-sm font-medium text-stone-gray/);
    expect(src('/assets/FramingDialog.tsx')).not.toMatch(/gap-u12|text-xs text-ink-muted text-center/);
    expect(src('/pages/AssetLibraryPage.tsx')).not.toMatch(/flex flex-col gap-2 mb-6/);
  });

  it('keeps the character dialogs on the shared blocks (rows, groups, notes, the footer)', () => {
    const files = ['Assign', 'Delete', 'Import', 'New'].map((n) => `/${n}CharacterModal.tsx`).concat('/StaleSaveDialog.tsx');
    for (const [file, source] of Object.entries(SOURCES).filter(([f]) => files.some((n) => f.endsWith(n)))) {
      expect(source, `${file}: a framed panel by hand`).not.toMatch(/glass-panel|bg-parchment/);
      expect(source, `${file}: a radio card by hand, use RadioRow`).not.toMatch(/RADIO_MARK|border-2 cursor-pointer/);
      expect(source, `${file}: the action row by hand, use the Modal footer`).not.toMatch(/DIALOG_ACTIONS/);
      expect(source, `${file}: a note by hand, use Hint or a group note`).not.toMatch(/mt-1 text-xs text-ink-muted/);
    }
  });

  it('keeps RadioRow a filled row (the menu\'s chosen fill), never a ring or a frame round the row', () => {
    const radio = Object.entries(SOURCES).find(([file]) => file.endsWith('/character/RadioRow.tsx'))?.[1] ?? '';
    expect(radio).toMatch(/has-\[:checked\]:before:bg-ink\/\[\.08\]/);
    // The empty circle (or, in CheckRow, the empty rounded square) of a row that is not chosen is the one border.
    expect(radio.replace(/border-t-transparent|size-5 rounded-(?:full|md) border border-ink\/40/g, '')).not.toMatch(/\bring-|\bborder/);
  });

  it('draws the combat and session panels from the shared blocks (no hand hairline, sub-header, head or note)', () => {
    const src = (name: string) => Object.entries(SOURCES).find(([file]) => file.endsWith(`/${name}`))?.[1] ?? '';
    expect(src('GmCharacterOverviewModal.tsx')).not.toMatch(/border-t border-ink\/10|mt-2\.5/);
    expect(src('InitiativeTracker.tsx')).not.toMatch(/border-moss-green\/10|space-y-1"|text-xs text-stone-gray text-center|text-xs mt-1/);
    // The combatant row: no override of the row (a trailing `!`), no rounded or filled row box, no break inside a word.
    // The one `!` allowed is the name button's `min-h-0!`: it keeps its drawn size where the phone's panel gives every button 44 px (.finger-controls, unlayered).
    expect(src('InitiativeTracker.tsx').replace(/touch-hit min-h-0!/g, 'touch-hit')).not.toMatch(/[\w\])]!['" ]|\brow\b[^"'\n]*rounded-lg|overflow-wrap:anywhere|col-span-full/);
    expect(src('GmToolPanelContainer.tsx')).not.toMatch(/uppercase tracking-wider/);
    for (const file of ['VibeTracker.tsx', 'SessionControls.tsx']) {
      expect(src(file)).not.toMatch(/text-sm font-semibold text-brand-ink|text-xs text-warm-gray|italic|bg-parchment\/60/);
    }
  });

  it("keeps a row's actions at its end on a touch screen (one line, their ink on the row's line), and draws its fill inside the two hairlines", () => {
    const css = STYLESHEETS['/src/index.css'];
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*\.row > \.row-acts \{ margin-right: -\.9375rem; \}/);
    expect(css).not.toMatch(/\.row > \.row-acts \{[^}]*grid-column: 1 \/ -1/);
    expect(css).toMatch(/\.row\.row-fill::before \{[^}]*inset: \.25rem -\.5rem;[^}]*border-radius/);
  });

  it('draws the chat and the play roll log from the shared blocks (Row, PanelHeader, Hint, Who/What), no hand-built copies', () => {
    const src = (name: string) => Object.entries(SOURCES).find(([file]) => file.endsWith(`/${name}`))?.[1] ?? '';
    const chat = src('ChatMessage.tsx') + src('ChatPanel.tsx');
    expect(chat).not.toMatch(/italic|border-moss-green|mt-2 pt-2 border-t|space-y-2/);
    expect(chat).toMatch(/PanelHeader/);
    const log = src('PlayRollLog.tsx');
    // Every entry is a card; a roll is the dice panel's own dense DiceResult, never a second version of its kind word.
    expect(log).toMatch(/<DiceResult\b[^>]*\bdense\b/);
    expect(log).not.toMatch(/border-l-4|font-semibold text-brand-ink|KIND_INK|<Row\b/);
  });

  it('keeps the Scenes files on the shared blocks (no hand group label, hand note, hand step pill or middle-dot size line)', () => {
    const src = (name: string) => Object.entries(SOURCES).find(([file]) => file.endsWith(`/campaign/${name}.tsx`))?.[1] ?? '';
    expect(src('MapManager')).not.toMatch(/listLabel|text-xs font-medium text-stone-gray|sceneGridInfo|text-\[0\.8125rem\] leading-\[18px\]/);
    expect(src('SceneCopyDialog')).not.toMatch(/leading-\[18px\]|h-10 pointer-coarse:h-11 w-full/);
    expect(src('MapGridShapeFields')).not.toMatch(/text-xs text-stone-gray mt-1/);
    expect(src('GridAlign')).not.toMatch(/min-h-5 text-sm|truncate text-xs|border-brand bg-brand\/15 font-semibold text-brand-ink' : 'border-ink\/20 text-ink-muted',\n\s*\)\}\n\s*>\n\s*<Cap>\{v\}/);
  });

  it('keeps the table dialogs on the shared blocks (no hand label, note, hairline-less list, spinner, pill grid, middle-dot square, hand checkbox row, hand button, margin on a note)', () => {
    const src = (path: string) => Object.entries(SOURCES).find(([file]) => file.endsWith(path))?.[1] ?? '';
    expect(src('/campaign/TemporaryHpDialog.tsx')).not.toMatch(/text-xs|text-warm-gray|mb-1\.5|DIALOG_ACTIONS|variant="secondary"|touch-target/);
    expect(src('/campaign/TokenTransferConfirmation.tsx')).not.toMatch(/Loader2|grid-cols-2 gap-2|max-h-36|min-h-8|aria-pressed|-mx-2|variant="secondary"|touch-target|DIALOG_ACTIONS/);
    expect(src('/campaign/InvitationModal.tsx')).not.toMatch(/text-warm-gray|space-y-2|py-8|text-lg font-semibold|DIALOG_ACTIONS|sr-only|has-\[:checked\]|variant="danger"|max-h-64|mt-u/);
    expect(src('/map/StatBlockCards.tsx')).not.toMatch(/ · |text-\[0\.8125rem\]|leading-4|font-body font-bold text-ink/);
    expect(src('/compact/ToolStrip.tsx')).not.toMatch(/leading-snug/);
    // A Hint takes no margin of its own: its gaps come from the Block, a list after it from index.css (.hint + .row-list, .group-note).
    for (const file of ['/campaign/TemporaryHpDialog.tsx', '/campaign/TokenTransferConfirmation.tsx', '/campaign/InvitationModal.tsx', '/map/StatBlockCards.tsx', '/compact/ToolStrip.tsx']) {
      expect(src(file)).not.toMatch(/<Hint[^>]*className="[^"]*\bm[tblrxy]?-/);
    }
  });

  it('keeps the session history, Campaign info, token roster and token fields on the shared blocks (no hand row, group head, note, divider, middle dot or label over one control)', () => {
    const src = (name: string) => Object.entries(SOURCES).find(([file]) => file.endsWith(`/campaign/${name}.tsx`))?.[1] ?? '';
    expect(src('SessionHistory')).not.toMatch(/border-warm-amber|border-moss-green|text-\[11px\]|text-xs|italic|` · `/);
    expect(src('CampaignInfo')).not.toMatch(/pt-2 border-t|border-b border-moss-green|text-xs text-warm-gray|text-stone-gray font-medium/);
    expect(src('TokenRoster')).not.toMatch(/pl-\[2\.125rem\]|border-t border-moss-green|text-xs font-semibold|\(hidden\)|\(obscured\)/);
    expect(src('TokenRotationField')).not.toMatch(/<label|text-xs text-stone-gray/);
    expect(src('TokenManager')).not.toMatch(/<label[^>]*text-xs text-stone-gray font-medium block mb-u4/);
    expect(src('TokenVisionField')).not.toMatch(/text-xs text-stone-gray|text-xs medium|mt-u4|mt-1/);
  });
});
