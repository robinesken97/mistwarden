/**
 * The themes in the new look: the default is what it was, the three others are
 * the sketches' values (nacht/skizzen/themes), and every theme, the custom ones
 * from hostile picks included, passes the sketches' contrast rows.
 */
import { it, expect } from 'vitest';
import { PRESET_THEMES, buildCustomThemeColors, deriveReadableTokens, type CustomPicks, type ThemeColors } from '@/themes';
import { contrastRatioChannels, parseRgb } from '../color';
import { over, toLch } from '../themeLadder';

// deriveReadableTokens of the default theme before the themes changed.
const DEFAULT_BEFORE: Record<string, string> = {
  '--rgb-ink-secondary': '194 192 182', '--rgb-ink-muted': '177 175 167', '--rgb-accent-text': '22 18 40', '--rgb-brand-text': '22 18 40',
  '--rgb-brand-hover': '194 185 233', '--rgb-danger-fill': '200 70 60', '--rgb-brand-ink': '186 175 230', '--rgb-on-brand': '22 18 40',
  '--rgb-accent-ink': '186 175 230', '--rgb-spirit-ink': '186 164 237', '--rgb-danger-ink': '218 134 128', '--rgb-success': '34 139 68',
  '--rgb-success-ink': '46 187 92', '--rgb-warning': '191 129 20', '--rgb-warning-ink': '232 156 24', '--rgb-info': '37 99 190',
  '--rgb-info-ink': '108 157 226', '--rgb-damage-ink': '218 128 180', '--rgb-check-ink': '37 186 199', '--rgb-token-player': '59 130 246',
  '--rgb-token-player-ink': '119 167 250', '--rgb-token-hostile': '239 68 68', '--rgb-token-hostile-ink': '244 129 129', '--rgb-token-friendly': '21 128 61',
  '--rgb-token-friendly-ink': '29 181 85', '--rgb-token-neutral': '251 191 36', '--rgb-token-neutral-ink': '251 191 36', '--rgb-token-object': '120 113 108',
  '--rgb-token-object-ink': '163 161 155', '--rgb-dt-acid': '190 242 100', '--rgb-dt-cold': '125 190 240', '--rgb-dt-fire': '234 100 16',
  '--rgb-dt-force': '212 50 55', '--rgb-dt-lightning': '234 179 8', '--rgb-dt-necrotic': '167 139 250', '--rgb-dt-poison': '101 163 13',
  '--rgb-dt-psychic': '236 72 153', '--rgb-dt-radiant': '254 249 195', '--rgb-dt-thunder': '204 51 128', '--rgb-ring-help': '46 187 92',
  '--rgb-ring-harm': '229 57 53', '--rgb-ring-plain': '177 175 167', '--rgb-coin-gp': '224 180 105', '--rgb-coin-sp': '201 201 209',
  '--rgb-coin-cp': '201 138 90', '--rgb-coin-ep': '159 195 216', '--rgb-coin-pp': '227 225 234',
};

it('leaves every colour of the default theme as it was', () => {
  const now = deriveReadableTokens(PRESET_THEMES[0].colors);
  expect(Object.fromEntries(Object.keys(DEFAULT_BEFORE).map((key) => [key, now[key]]))).toEqual(DEFAULT_BEFORE);
});

/** A theme as the sketches' tables name its roles. */
function roles(colors: ThemeColors) {
  const d = deriveReadableTokens(colors);
  const g = (name: string) => d[`--rgb-${name}`]!;
  return {
    light: toLch(colors.bgBase).L > 0.6,
    page: colors.bgBase, card: colors.bgSurface, fill: colors.bgSurfaceLight, well: colors.bgSurfaceDark, hover: g('fill-on'),
    ink: colors.ink, sec: g('ink-secondary'), muted: g('ink-muted'), accent: g('brand-ink'), onAccent: g('brand-text'),
    button: colors.accent, onButton: g('accent-text'),
    danger: g('danger-ink'), success: g('success-ink'), warning: g('warning-ink'), info: g('info-ink'), damage: g('damage-ink'), check: g('check-ink'), spirit: g('spirit-ink'),
    player: g('token-player-ink'), hostile: g('token-hostile-ink'), friendly: g('token-friendly-ink'), neutral: g('token-neutral-ink'), object: g('token-object-ink'),
    ringPlayer: g('ring-token-player'), ringHostile: g('ring-token-hostile'), ringFriendly: g('ring-token-friendly'), neutralRing: g('ring-token-neutral'), neutralEdge: g('ring-token-neutral-edge'),
    ringHelp: g('ring-help'), ringHarm: g('ring-harm'), ringPlain: g('ring-plain'), concentration: g('ring-concentration'), die: g('die'),
    dt: Object.fromEntries(Object.entries(d).filter(([k]) => k.startsWith('--rgb-dt-')).map(([k, v]) => [k.slice('--rgb-dt-'.length), v])),
  };
}

// Warm Earth, Midnight Court, Slate Modern from the sketches' token table. The
// words marked * are a shade stronger than there, so that they also read on the
// 30 % tint a filled pill hovers with (themes.contrast.test.ts).
const TABLE: Record<string, [string, string, string]> = {
  page: ['240 231 210', '10 15 32', '235 241 248'],
  card: ['252 243 221', '20 26 44', '250 252 254'],
  fill: ['217 208 187', '33 40 58', '212 218 225'],
  well: ['242 234 212', '6 10 26', '237 243 251'],
  hover: ['204 195 175', '43 50 69', '199 205 212'],
  ink: ['32 29 19', '229 235 250', '27 29 32'],
  sec: ['55 48 31', '188 197 221', '44 49 54'],
  muted: ['64 57 41', '175 183 206', '60 64 70'],
  accent: ['34 65 15', '206 184 117' /* * */, '35 76 120' /* * */],
  onAccent: ['249 253 247', '32 26 9', '250 252 254'],
  button: ['34 65 15', '206 184 117' /* * */, '35 76 120' /* * */],
  onButton: ['249 253 247', '32 26 9', '250 252 254'],
  danger: ['138 41 30' /* * */, '220 142 136', '145 43 32' /* * */],
  success: ['22 91 44', '46 187 92', '23 95 46' /* * */],
  warning: ['130 59 2', '232 156 24', '135 61 2'],
  info: ['28 75 143' /* * */, '108 157 226', '30 78 151' /* * */],
  damage: ['143 40 99', '218 128 180', '151 43 105'],
  check: ['18 90 95', '37 186 199', '19 94 100'],
  spirit: ['89 59 163', '186 164 237', '93 61 170' /* * */],
  player: ['8 73 179', '119 167 250', '8 79 194'],
  hostile: ['161 14 14', '244 129 129', '170 16 16' /* * */],
  friendly: ['15 89 43' /* * */, '29 181 85', '15 93 45' /* * */],
  neutral: ['102 74 2', '251 191 36', '112 82 3'],
  object: ['85 80 77', '163 161 155', '91 85 82'],
  ringHelp: ['33 134 66', '46 187 92', '34 138 68'],
  ringHarm: ['226 35 30', '229 57 53', '229 57 53'],
  ringPlain: ['64 57 41', '177 175 167', '60 64 70'],
  concentration: ['89 59 163', '186 164 237', '97 64 178'],
  die: ['55 48 31', '214 212 204', '44 49 54'],
  neutralRing: ['242 197 14', '251 191 36', '242 197 14'],
  neutralEdge: ['144 108 8', '251 191 36', '153 116 8'],
};
const SYMBOLS: Record<string, [string, string, string]> = {
  acid: ['101 124 2', '190 242 100', '105 129 2'], cold: ['23 120 195', '125 190 240', '23 125 204'],
  fire: ['191 82 13', '234 100 16', '200 86 14'], force: ['190 40 45', '212 53 58', '190 40 45'],
  lightning: ['125 69 15', '234 179 8', '125 69 15'], necrotic: ['126 85 248', '167 139 250', '129 91 248'],
  poison: ['2 87 47', '101 163 13', '2 87 47'], psychic: ['219 23 120', '236 72 153', '232 30 130'],
  radiant: ['136 113 1', '254 249 195', '141 118 1'], thunder: ['160 40 100', '204 51 129', '160 40 100'],
};

it.each(['cozy-default', 'midnight-court', 'slate-modern'].map((id, i) => [id, i] as const))('paints %s with the values of the sketches', (id, i) => {
  const r = roles(PRESET_THEMES.find((t) => t.id === id)!.colors);
  const want = (table: Record<string, [string, string, string]>) => Object.fromEntries(Object.entries(table).map(([role, v]) => [role, v[i]]));
  expect(Object.fromEntries(Object.keys(TABLE).map((role) => [role, r[role as keyof typeof r]]))).toEqual(want(TABLE));
  expect(r.dt).toEqual(want(SYMBOLS));
});

// The eight picks the sketches try the custom rule against.
const hex = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)).join(' ');
const picks = (p: Partial<Record<'primary' | 'accent' | 'background' | 'text', string>> & { primary: string }, scheme?: 'dark'): ThemeColors =>
  buildCustomThemeColors({ ...(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, hex(v)])) as unknown as CustomPicks), scheme });
const HOSTILE: [string, ThemeColors][] = [
  ['yellow primary alone', picks({ primary: '#ffe000' })],
  ['navy primary alone, dark', picks({ primary: '#101a60' }, 'dark')],
  ['mid grey background', picks({ primary: '#888888', background: '#808080' })],
  ['pale text on white', picks({ primary: '#c0392b', background: '#ffffff', text: '#cccccc' })],
  ['near-black text on black', picks({ primary: '#00c853', background: '#000000', text: '#222222' })],
  ['white button on white', picks({ primary: '#4a6fa5', background: '#fafafa', accent: '#ffffff' })],
  ['black button on black', picks({ primary: '#8f7fd0', background: '#000000', accent: '#000000' })],
  ['mid button', picks({ primary: '#7C9A6E', background: '#FAF6EC', text: '#3A2E26', accent: '#777777' })],
  ['four picks', picks({ primary: '#7C9A6E', accent: '#D4A55A', background: '#FAF6EC', text: '#3A2E26' })],
];

/** OKLab distance x 100. */
function apart(a: string, b: string): number {
  const lab = (c: string) => { const { L, C, h } = toLch(c); return [L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)]; };
  const [x, y] = [lab(a), lab(b)];
  return 100 * Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
}

it.each([...PRESET_THEMES.map((t) => [t.name, t.colors] as [string, ThemeColors]), ...HOSTILE])('%s passes the contrast rows', (_name, colors) => {
  const t = roles(colors);
  const worst = (words: string[], on: string[]) => Math.min(...words.flatMap((w) => on.map((b) => contrastRatioChannels(w, b))));
  const all = [t.page, t.card, t.fill, t.hover, t.well];
  const textOn = [t.page, t.card, t.fill, t.hover];
  const ground = [t.page, t.card];
  const crit = over(t.light ? '232 156 24' : t.warning, t.fill, t.light ? 0.2 : 0.14);
  const fumble = over(t.light ? '229 57 53' : t.danger, t.fill, t.light ? 0.16 : 0.14);
  const line = (alpha: number) => Math.min(...ground.map((b) => contrastRatioChannels(over(t.ink, b, alpha), b)));
  const rows: [string, number, number][] = [
    ['ink', worst([t.ink, t.sec, t.muted], all), 6.3],
    ['accent as words', worst([t.accent], textOn), 4.5],
    ['word on the accent fill', contrastRatioChannels(t.onAccent, t.accent), 4.5],
    ['secondary on the washed log rows', worst([t.sec], [crit, fumble]), 6.3],
    ['Critical, Miss and Down on the washed rows', Math.min(worst([t.warning], [crit]), worst([t.danger], [crit, fumble])), 4.5],
    ['word on the primary button', contrastRatioChannels(t.onButton, t.button), 4.5],
    ['primary button against card', contrastRatioChannels(t.button, t.card), 1.25],
    ['acid to poison, radiant to lightning', Math.min(apart(t.dt.acid!, t.dt.poison!), apart(t.dt.radiant!, t.dt.lightning!)), 8],
    ['coloured words', worst([t.danger, t.success, t.warning, t.info, t.damage, t.check, t.spirit], textOn), 4.5],
    ['token words', worst([t.player, t.hostile, t.friendly, t.neutral, t.object], textOn), 4.5],
    ['token rings', worst([t.ringPlayer, t.ringHostile, t.ringFriendly, t.neutralEdge], ground), 3],
    ['effect rings', worst([t.ringHelp, t.ringHarm, t.ringPlain], ground), 3],
    ['concentration ring', worst([t.concentration], ground), 3],
    ['damage symbols', worst(Object.values(t.dt), ground), 3],
    ['hairline', line(0.18), 1.25],
    ['frame line', line(0.2), 1.25],
    ['float edge', line(t.light ? 0.1 : 0.22), 1.15],
    ['page to card', contrastRatioChannels(t.page, t.card), 1.05],
    ['card to fill', contrastRatioChannels(t.card, t.fill), t.light ? 1.22 : 1.08],
    ['page to fill', contrastRatioChannels(t.page, t.fill), t.light ? 1.22 : 1.03],
    ['well to fill', contrastRatioChannels(t.well, t.fill), t.light ? 1.25 : 1.03],
    ['fill to hover', contrastRatioChannels(t.fill, t.hover), 1.08],
  ];
  expect(parseRgb(t.page)).toHaveLength(3);
  expect(rows.filter(([, value, need]) => value + 0.005 < need).map(([name, value]) => `${name} ${value.toFixed(2)}`)).toEqual([]);
});

it('derives everything from the primary colour alone, light unless dark is chosen', () => {
  const light = buildCustomThemeColors({ primary: '31 138 134' });
  const dark = buildCustomThemeColors({ primary: '31 138 134', scheme: 'dark' });
  expect([toLch(light.bgBase).L > 0.6, toLch(dark.bgBase).L > 0.6]).toEqual([true, false]);
  expect([light.adjusted, dark.adjusted]).toEqual([[], []]);
});

it('names the picks it had to move', () => {
  expect(picks({ primary: '#888888', background: '#808080' }).adjusted).toEqual(['background']);
  expect(picks({ primary: '#4a6fa5', background: '#f7f3e9', accent: '#ffffff' }).adjusted).toContain('accent');
  expect(picks({ primary: '#c0392b', background: '#f7f3e9', text: '#cccccc' }).adjusted).toEqual(['text']);
});
