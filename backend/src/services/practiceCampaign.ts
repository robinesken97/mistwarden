// Added for Mistwarden on 2026-11-28.
/**
 * The practice campaign: one per user, opened from the dashboard, with
 * something of every feature to try, and a reset that puts it back as it
 * was. Two scenes: the courtyard (square grid, walls, doors, a light, fog,
 * one spell area of each element) and the wilds (hex grid, hidden, obscured
 * and object tokens, a rider on a mount, conditions, temporary hit points,
 * the spirit plane, drawings, the other spell area shapes, a horse without
 * vision, a creature down), the two in scene folders, and a scene template
 * on a flat-topped hex grid. Besides them: the sample character (an item
 * and a spell linked to the campaign's Item and Spell Library), a note in a
 * note folder, a past session with notes, two gallery pictures in two
 * folders, two documents (Markdown and PDF), token templates, campaign items,
 * a campaign spell, a weather effect and a vibe. The coverage test
 * (practiceCampaignCoverage.e2e.test.ts) fails when a kind of thing the app
 * knows is missing here.
 *
 * Its content goes through the checks every other way in goes through: the
 * campaign's fields through the create and update schemas, each map, its
 * tokens, walls, doors, light, fog, drawings and spell areas through the
 * campaign importer's prepareMap (which holds each to what the map, token,
 * wall, light, drawing and area routes store), the token links the importer
 * leaves out (character, controller, mount) through the token checks and
 * the mount rules, the character through its game system's sheet schema,
 * and the note, session notes, gallery pictures, document and token
 * templates through their routes' schemas. Anything any of them would
 * change or leave out stops the build, so what is stored is what is written
 * below. The pictures and the document are bundled with the backend
 * (assets/practice; the pictures drawn by scripts/render-practice-pictures.js)
 * and stored as the ZIP import stores a file: copied into the campaign's
 * uploads folder, a picture written again by sharp, with a thumbnail.
 *
 * What depends on a player (the Scout on the courtyard and Practice Hero's
 * token in the wilds given to them, the sketch shown to them, the Masked
 * Courier revealed to them, a whisper) is
 * set only when the campaign has a player when it is made or reset; without
 * one it is left out.
 *
 * Once that is saved, seedPracticeTable sets the table as if a fight were
 * under way: an initiative order on the courtyard, a few chat messages and
 * one dice roll of each kind, each through the service a GM's own request
 * goes through. The order lives in memory, so a server restart clears it.
 *
 * Only the server sets Campaign.isPractice, here; no route writes it and an
 * import never carries it.
 */

import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { z } from 'zod';
import { CreateCampaignSchema, UpdateCampaignSchema, defaultInspirationEffect } from '../validators/campaigns';
import { CreatePersonalNoteSchema } from '../validators/personalNotes';
import { AddGalleryPictureSchema, UpdateGalleryPictureSchema } from '../validators/gallery';
import { CreateCharacterSchema } from '../validators/characters';
import { validateTokenShapes } from '../validators/tokens';
import { CreateTokenTemplateSchema } from '../validators/tokenTemplates';
import { UpdateSessionNotesSchema } from '../validators/sessionNotes';
import { CreateDocumentSchema, TYPED_DOCUMENT_MIME } from '../validators/documents';
import { applyIdentityToSheet, validateCharacterData } from '../validators/game-systems';
import { FolderOrderSchema } from '../validators/folders';
import { CreateItemSchema } from '../validators/items';
import { CreateSpellSchema } from '../validators/spells';
import { inventoryRowFrom } from './itemGive';
import { spellAreaJson } from './spellSeed';
import { withSpellMechanics } from './spellMechanics';
import { ImportReport, prepareMap } from './campaignImportContent';
import { ATMOSPHERE_EFFECTS } from './atmosphereAudio';
import { DEFAULT_VIBE_SETTINGS, findVibePeriod, normalizeVibeSettings, preserveAtmosphereAudio } from '../utils/vibe-presets';
import { cellAt, cellOnMap, type GridFrame } from '../utils/tokenCentre';
import { mount, mountRefusal, untangleMounts } from '../utils/mounts';
import type { Token } from '../websocket/shared';
import { toJson, withEffectsColumn } from '../utils/prisma-json';
import { holdOwnerCreates } from '../utils/ownerLimit';
import { addToMemberCharacters } from '../utils/memberCharacters';
import { deleteFile, ensureDirectory, getFilePath, writeFileAtomically } from '../utils/fileUtils';
import { reencodePicture } from '../utils/reencodePicture';
import { generateThumbnail } from '../utils/thumbnails';
import logger from '../utils/logger';
import type { Server } from 'socket.io';
import { readTokens } from '../utils/prisma-json';
import { shownAtAfter } from '../utils/shownAt';
import { ChatMessageSchema } from '../validators/chat';
import type { DiceRollInput } from '../validators/dice';
import { sendChatMessage } from './chat';
import { rollForMember } from './dice';
import { addCombatant, setInitiative, startCombat } from './initiative';
import { areaStored } from './mapAreas';
import { clearState as clearCombatState } from '../websocket/initiativeState';
import { sendSystemMessage } from '../websocket/utils';

/** Where the bundled pictures are: backend/assets/practice, beside src and dist alike. */
export const PRACTICE_PICTURES_DIR = path.resolve(__dirname, '../../assets/practice');

/** The tag the practice campaign's own pictures carry, which a reset finds them by. */
export const PRACTICE_TAG = 'practice campaign';

export const PRACTICE_CAMPAIGN_NAME = 'Practice campaign';
export const PRACTICE_CHARACTER_NAME = 'Practice Hero';
export const PRACTICE_NOTE_TITLE = 'How this practice campaign works';
export const PRACTICE_COURTYARD_NAME = 'Practice courtyard';
export const PRACTICE_WILDS_NAME = 'Practice wilds';
export const PRACTICE_TEMPLATE_NAME = 'Template: river camp';
/** The scene folders: the courtyard in the first, the wilds in its subfolder. */
export const PRACTICE_SCENE_FOLDER = 'Practice scenes';
export const PRACTICE_WILDS_FOLDER = `${PRACTICE_SCENE_FOLDER}/Beyond the gate`;
export const PRACTICE_NOTE_FOLDER = 'Getting started';

const SQ = 70;
const COLS = 24;
const ROWS = 18;

/** The bundled files, by the file each is: the pictures drawn by the render script, and one typed document. */
const PICTURES = {
  map: { file: 'courtyard.png', name: PRACTICE_COURTYARD_NAME, type: 'MAP' },
  notice: { file: 'practice-notice.png', name: 'Practice notice', type: 'MAP' },
  wilds: { file: 'wilds.png', name: PRACTICE_WILDS_NAME, type: 'MAP' },
  sketch: { file: 'practice-sketch.png', name: 'Sketch of the wilds', type: 'MAP' },
  handbook: { file: 'practice-handbook.md', name: 'Practice handbook', type: 'DOCUMENT' },
  // Not bundled: written by leafletPdf below.
  leaflet: { file: 'practice-leaflet.pdf', name: 'Practice leaflet', type: 'DOCUMENT' },
} as const;
type PictureKey = keyof typeof PICTURES;
const PICTURE_KEYS = Object.keys(PICTURES) as PictureKey[];

const NOTE_TEXT = [
  'This campaign is for trying things out. Nothing here matters, and Reset campaign in Campaign Settings puts it back as it was.',
  '',
  'Try these:',
  '- Invite a player, then give them the Warden: open the token and set who controls it.',
  '- The fog hides the storehouse and the cellar. Reveal them with the fog tools.',
  '- The storehouse door is open; the cellar door is closed; the cellar\'s back door in the east wall is locked. Open and close doors from the wall tools. The storehouse window is a wall that lets sight through.',
  '- A lantern burns by the storehouse door. Lights are in the light tools.',
  '- A fight is under way: the initiative tracker holds the Scout, the Wolf, the Warden, the Skeleton and a Cellar Rat hidden from the players. Step through a round, then add the Merchant.',
  '- The log holds one roll of each kind, among them a Natural 20, a roll with advantage and a secret roll only you see, and a few sample messages.',
  '- Show the Practice notice to your players from Handouts.',
  '- Practice Hero is a sample 5E character with darkvision. On the sheet, the Moonwater Flask in the inventory comes from the campaign\'s Item Library, which changed since: the sheet offers to apply the change. The Hearth Spark spell comes from the campaign\'s Spell Library.',
  '- Library › Items holds the campaign\'s own items: the Ferry Lantern (mundane), the Moonwater Flask (magic, uncommon) and the Sealed Letter, hidden from players until a character of theirs holds it. Library › Spells holds the Hearth Spark.',
  '- The courtyard holds one spell area of each element, named after it, to see how each looks; the two on the east wall reach into the fog. Erase them from the AoE tool.',
  '',
  'The second scene, Practice wilds (the Scenes tab), has a hex grid and:',
  '- Practice Hero riding a horse: move either and both go. The Horse has vision off, so it gives whoever controls it no sight of its own.',
  '- A Fallen Bandit at 0 hit points, which players see down without its hit points.',
  '- A Masked Courier, obscured like the Shape in the Reeds, but revealed to the first player: they see it as it is, everyone else does not.',
  '- A Lurking Bandit hidden from the players, a Shape in the Reeds they see without its name or picture, and a Hooded Stranger whose name they do not see.',
  '- A Supply Chest, an object token; a Wounded Guard who is poisoned and prone, with temporary hit points; a Torchbearer carrying a light.',
  '- A Restless Spirit on the spirit plane, which players see once the spirit layer is on for them (Spirit Layer on the map rail).',
  '- Drawings of every kind (one only you see) and spell areas of the other shapes.',
  '- Try As player in the top bar to see the scene as the table does.',
  '',
  'Also here: the two scenes in the Practice scenes folder and its subfolder, and Template: river camp under Scenes, to make a scene from; this note in the Getting started folder of your notes; Session 0 with notes under Session › Past Sessions; the Practice handbook and the Practice leaflet, a PDF, in Handouts; two folders of pictures there; the Bandit and Campfire token templates; Dusk as the time of day under Session › Time of Day; falling leaves under Atmosphere.',
  '',
  'Dice sound is a setting of each device, not of the campaign: turn it on under Display on this device › Dice sound.',
  '',
  'To try things with a player, invite a second account, then reset the campaign: the reset gives that player the Scout on the courtyard and Practice Hero and the Horse in the wilds, reveals the Masked Courier to them, shows them the Sketch of the wilds and whispers to them in the chat.',
  '',
  'A reset keeps the members and their characters; maps, notes, the gallery, sessions, token templates, the campaign\'s items and spells, the atmosphere, spell areas, drawings, the chat, the dice log and the initiative order start over. The initiative order is kept only while the server runs: after a server restart the tracker is empty until the next reset.',
].join('\n');

/** A wall from one point to another, in squares. */
const wall = (x1: number, y1: number, x2: number, y2: number, type = 'wall') =>
  ({ x1: x1 * SQ, y1: y1 * SQ, x2: x2 * SQ, y2: y2 * SQ, type });

/** The walls follow the drawing: outer walls with a gate on the west, the storehouse and cellar on the east. */
const WALLS = [
  wall(1, 1, 23, 1),
  wall(1, 17, 23, 17),
  wall(1, 1, 1, 7),
  wall(1, 10, 1, 17),
  // The east wall, with the cellar's locked back door.
  wall(23, 1, 23, 12),
  wall(23, 12, 23, 13, 'door-locked'),
  wall(23, 13, 23, 17),
  // The building's west wall, with the storehouse door and a storehouse window.
  wall(16, 1, 16, 4),
  wall(16, 4, 16, 5, 'door-open'),
  wall(16, 5, 16, 6),
  wall(16, 6, 16, 7, 'window'),
  wall(16, 7, 16, 17),
  // Between storehouse and cellar, with the cellar door.
  wall(16, 8.5, 19, 8.5),
  wall(19, 8.5, 20, 8.5, 'door-closed'),
  wall(20, 8.5, 23, 8.5),
];

/** The lantern outside the storehouse door. */
const LIGHTS = [{ x: 15 * SQ, y: 4.5 * SQ, brightRadius: 2, dimRadius: 4, color: '#ffcc66', enabled: true }];

/** The courtyard is revealed; the storehouse and the cellar (from column 16 on) are fogged. */
function practiceFog() {
  const revealed: boolean[] = [];
  for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) revealed.push(col < 16);
  return { fogCols: COLS, fogRows: ROWS, cellPx: SQ, revealed };
}

/** One spell area of each element, 10 ft across, in rows over the courtyard, so each can be seen on its own; the east column reaches into the fog. */
const AREA_ELEMENTS_SHOWN = ['fire', 'cold', 'water', 'lightning', 'acid', 'poison', 'necrotic', 'radiant', 'thunder', 'force', 'psychic'];
const AREAS = AREA_ELEMENTS_SHOWN.map((element, i) => ({
  shape: 'sphere',
  anchorX: (3 + 4 * (i % 4) + 0.5) * SQ,
  anchorY: (3 + 4 * Math.floor(i / 4) + 0.5) * SQ,
  angle: 0,
  sizeFt: 5,
  widthFt: null,
  exact: false,
  element,
  animated: true,
  label: element[0].toUpperCase() + element.slice(1),
  audience: 'ALL',
  share: 'GM',
}));

const token = (fields: { name: string } & Record<string, unknown>) => ({
  size: { width: 1, height: 1 },
  layer: 'token',
  visible: true,
  rotation: 0,
  conditions: [],
  showHpBar: false,
  notes: '',
  displayMode: 'pog',
  ...fields,
});

/** A token's square, given by column and row from the top; a stored token position counts rows from the map's bottom (frontend utils/tokenCentre.ts). */
const at = (col: number, row: number) => ({ x: col, y: ROWS - 1 - row });

/** Two friendly tokens for the GM to hand out (the Scout goes to the first player, if any), three hostile, one of them hidden, and one neutral. */
const TOKENS = [
  token({ name: 'Scout', type: 'player', disposition: 'friendly', icon: 'ranger', position: at(2, 8), hp: { current: 10, max: 10, temp: 0 }, showHpBar: true }),
  token({ name: 'Warden', type: 'player', disposition: 'friendly', icon: 'fighter', position: at(2, 9), hp: { current: 12, max: 12, temp: 0 }, showHpBar: true }),
  token({ name: 'Wolf', type: 'npc', disposition: 'hostile', icon: 'beast', position: at(12, 13), hp: { current: 11, max: 11, temp: 0 } }),
  token({ name: 'Skeleton', type: 'npc', disposition: 'hostile', icon: 'undead', position: at(20, 13), hp: { current: 13, max: 13, temp: 0 } }),
  token({ name: 'Cellar Rat', type: 'npc', disposition: 'hostile', icon: 'beast', position: at(18, 15), hp: { current: 1, max: 1, temp: 0 }, visible: false, notes: 'Hidden: in the initiative order, but only the DM sees it.' }),
  token({ name: 'Merchant', type: 'npc', disposition: 'neutral', icon: 'humanoid', position: at(6, 4), notes: 'Sells rope and lamp oil.' }),
];

/** The sample character's sheet: made-up numbers, a level 1 fighter with darkvision 60 ft. */
const HERO_SHEET = {
  class: 'Fighter',
  level: 1,
  race: 'Dwarf',
  proficiencyBonus: 2,
  armorClass: 16,
  darkvisionFeet: 60,
  hp: { maximum: 12, current: 12, temporary: 0 },
  stats: {
    strength: { score: 16, modifier: 3 },
    dexterity: { score: 12, modifier: 1 },
    constitution: { score: 14, modifier: 2 },
    intelligence: { score: 10, modifier: 0 },
    wisdom: { score: 13, modifier: 1 },
    charisma: { score: 8, modifier: -1 },
  },
};

/** Why a practice campaign could not be made or reset; a fault in the content above, never the caller's. */
export class PracticeContentError extends Error {}

/** A bundled picture or document stored in a campaign's uploads folder, its row not yet written. */
interface StoredPicture {
  key: PictureKey;
  row: Prisma.AssetCreateManyInput;
}

/** The bundled document's text, as the typed-document route takes it. */
async function handbookBytes(campaignId: string): Promise<Buffer> {
  const content = await fs.readFile(path.join(PRACTICE_PICTURES_DIR, PICTURES.handbook.file), 'utf8');
  const doc = CreateDocumentSchema.parse({ name: PICTURES.handbook.name, format: 'md', content, scope: 'CAMPAIGN', campaignId });
  return Buffer.from(doc.content, 'utf8');
}

/**
 * A one-page PDF with one line of text, for the PDF reader: written here, so
 * nothing binary is bundled. Each object's byte offset goes into the xref
 * table, as a reader expects.
 */
export function leafletPdf(): Buffer {
  const stream = 'BT /F1 18 Tf 72 720 Td (Practice leaflet: a one-page PDF to open in the reader.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** Write a document into the campaign's document folder: the handbook as the typed-document route writes one, the leaflet as an uploaded PDF. */
async function storeDocument(key: 'handbook' | 'leaflet', campaignId: string, userId: string): Promise<StoredPicture> {
  const { file, name } = PICTURES[key];
  const bytes = key === 'handbook' ? await handbookBytes(campaignId) : leafletPdf();
  const dir = getFilePath('DOCUMENT', 'CAMPAIGN', campaignId);
  await ensureDirectory(dir);
  const id = randomUUID();
  const filePath = path.join(dir, `${id}${path.extname(file)}`);
  try {
    await writeFileAtomically(filePath, bytes);
  } catch (error) {
    await removeFiles([filePath]);
    throw error;
  }
  return {
    key,
    row: {
      id, type: 'DOCUMENT', scope: 'CAMPAIGN', uploadedById: userId, campaignId,
      filename: path.basename(filePath), originalName: file, mimeType: key === 'handbook' ? TYPED_DOCUMENT_MIME.md : 'application/pdf', fileSize: bytes.length,
      filePath: filePath.replace(/\\/g, '/'), thumbnailPath: null, name, description: null, tags: [PRACTICE_TAG],
    },
  };
}

/** Copy, re-encode and thumbnail one bundled picture into the campaign's map folder; the document is written as one. */
async function storePicture(key: PictureKey, campaignId: string, userId: string): Promise<StoredPicture> {
  if (key === 'handbook' || key === 'leaflet') return storeDocument(key, campaignId, userId);
  const { file, name } = PICTURES[key];
  const dir = getFilePath('MAP', 'CAMPAIGN', campaignId);
  await ensureDirectory(dir);
  const id = randomUUID();
  const filePath = path.join(dir, `${id}.png`);
  let thumbnailPath: string | null = null;
  try {
    await fs.copyFile(path.join(PRACTICE_PICTURES_DIR, file), filePath);
    const written = await reencodePicture(filePath);
    if (written) await writeFileAtomically(filePath, written);
    thumbnailPath = await generateThumbnail(filePath);
    const { size } = await fs.stat(filePath);
    return {
      key,
      row: {
        id, type: 'MAP', scope: 'CAMPAIGN', uploadedById: userId, campaignId,
        filename: path.basename(filePath), originalName: file, mimeType: 'image/png', fileSize: size,
        filePath: filePath.replace(/\\/g, '/'), thumbnailPath, name, description: null, tags: [PRACTICE_TAG],
      },
    };
  } catch (error) {
    await removeFiles([filePath, thumbnailPath]);
    throw error;
  }
}

async function removeFiles(files: Array<string | null | undefined>): Promise<void> {
  for (const file of files) {
    if (file) await deleteFile(file).catch((err) => logger.error('Could not remove a practice picture left behind', { err }));
  }
}

const filesOf = (stored: StoredPicture[]) => stored.flatMap((p) => [p.row.filePath, p.row.thumbnailPath]);

/** The creatures the practice tokens of the same name take their stat block from, when the instance has them (the SRD's first). */
export const PRACTICE_CREATURES = ['Wolf', 'Skeleton'];
/** An SRD creature found for a practice token: its id and stat block. */
export type LinkedCreature = { id: string; statBlock: unknown };

/** The tokens, each named in `creatures` carrying that creature's stat block, as a creature placed from the library does: its description is read from there. */
const linkedTokens = (creatures: Record<string, LinkedCreature>) =>
  TOKENS.map((t) => (creatures[t.name] ? { ...t, statBlock: { ...(creatures[t.name].statBlock as object), description: undefined }, creatureTemplateId: creatures[t.name].id } : t));

/** The map as prepareMap takes one from an archive, its picture named by asset id. */
export function practiceMapSource(mapAssetId: string, creatures: Record<string, LinkedCreature> = {}) {
  return {
    name: PRACTICE_COURTYARD_NAME,
    imageAssetRef: mapAssetId,
    width: COLS,
    height: ROWS,
    gridSize: SQ,
    gridType: 'square',
    feetPerSquare: 5,
    diagonalRule: 'flat',
    snapTokens: true,
    folder: PRACTICE_SCENE_FOLDER,
    tokens: linkedTokens(creatures),
    wallSegments: WALLS,
    lights: LIGHTS,
    fogData: practiceFog(),
    fogEnabled: true,
    lightingEnabled: true,
    globalIllumination: true,
    explorationEnabled: true,
    areas: AREAS,
  };
}

// ── The wilds: a hex grid, and every kind of token the courtyard has not ────

const WILDS_COLS = 20;
const WILDS_ROWS = 15;
const WILDS: GridFrame = { width: WILDS_COLS, height: WILDS_ROWS, gridSize: SQ, gridType: 'hexPointy', gridOffsetX: 0, gridOffsetY: 0 };
/** The scene template: the wilds' picture under a flat-topped hex grid. */
const TEMPLATE: GridFrame = { ...WILDS, gridType: 'hexFlat' };

/** The hex at a point of the picture, in map pixels from the top left; it must be on the map. */
function hexAt(frame: GridFrame, x: number, y: number) {
  const cell = cellAt({ x, y }, frame);
  if (!cellOnMap(cell, frame)) throw new PracticeContentError(`Practice hex at ${x}, ${y} is off the map`);
  return cell;
}

export const PRACTICE_MOUNT_NAME = 'Horse';
/** The obscured token a reset reveals to the first player. */
export const PRACTICE_REVEALED_NAME = 'Masked Courier';

/**
 * The wilds' tokens, placed on the picture (scripts/render-practice-pictures.js
 * wildsSvg). Practice Hero rides the Horse and is linked to the sample
 * character; both links are set after prepareMap, which leaves them out.
 */
const WILDS_TOKENS = [
  token({
    name: PRACTICE_MOUNT_NAME, type: 'npc', disposition: 'friendly', icon: 'beast', position: hexAt(WILDS, 520, 630), hp: { current: 13, max: 13, temp: 0 },
    visionEnabled: false, notes: 'Vision off: it gives whoever controls it no sight of its own.',
  }),
  token({ name: PRACTICE_CHARACTER_NAME, type: 'player', disposition: 'friendly', icon: 'fighter', position: hexAt(WILDS, 520, 630), sightRadius: 12, showHpBar: true, hp: { current: 12, max: 12, temp: 0 } }),
  token({
    name: 'Wounded Guard', type: 'npc', disposition: 'friendly', icon: 'humanoid', position: hexAt(WILDS, 300, 880),
    hp: { current: 4, max: 11, temp: 5 }, showHpBar: true, conditions: ['Poisoned', 'Prone'],
  }),
  token({ name: 'Torchbearer', type: 'npc', disposition: 'friendly', icon: 'person', position: hexAt(WILDS, 440, 790), light: { brightRadius: 2, dimRadius: 4, color: '#ffaa44', enabled: true } }),
  token({ name: 'Supply Chest', type: 'object', disposition: null, icon: null, position: hexAt(WILDS, 560, 860), notes: 'An object token: something on the map that is not a creature.' }),
  token({ name: 'Lurking Bandit', type: 'npc', disposition: 'hostile', icon: 'humanoid', position: hexAt(WILDS, 1180, 600), visible: false, notes: 'Hidden: only the DM sees this token.' }),
  token({ name: 'Shape in the Reeds', type: 'npc', disposition: 'hostile', icon: 'beast', position: hexAt(WILDS, 830, 860), obscured: true, notes: 'Obscured: players see that something is there, not what.' }),
  token({
    name: PRACTICE_REVEALED_NAME, type: 'npc', disposition: 'neutral', icon: 'humanoid', position: hexAt(WILDS, 760, 260), obscured: true,
    notes: 'Obscured, and revealed to the first player (after a reset with one): they see it as it is, the others do not.',
  }),
  // Down: at 0 hit points, which players are not shown (showHpBar off).
  token({
    name: 'Fallen Bandit', type: 'npc', disposition: 'hostile', icon: 'humanoid', position: hexAt(WILDS, 900, 650), hp: { current: 0, max: 11, temp: 0 },
    notes: 'Down: at 0 hit points; players do not see its hit points.',
  }),
  token({ name: 'Hooded Stranger', type: 'npc', disposition: 'neutral', icon: 'humanoid', position: hexAt(WILDS, 700, 400), nameHidden: true }),
  token({ name: 'Restless Spirit', type: 'npc', disposition: 'neutral', icon: 'undead', layer: 'spirit', position: hexAt(WILDS, 330, 270) }),
];

/** One spell area of each shape the courtyard lacks, one plain template (element none), one for the GM alone. */
const WILDS_AREAS = [
  { shape: 'cone', anchorX: 640, anchorY: 330, angle: 0, sizeFt: 15, widthFt: null, element: 'none', label: 'Cone, no element' },
  { shape: 'line', anchorX: 160, anchorY: 470, angle: 0, sizeFt: 30, widthFt: 5, element: 'lightning', label: 'Line' },
  { shape: 'cube', anchorX: 700, anchorY: 980, angle: 0, sizeFt: 10, widthFt: null, element: 'acid', label: 'Cube' },
  { shape: 'cylinder', anchorX: 560, anchorY: 140, angle: 0, sizeFt: 10, widthFt: null, element: 'cold', label: 'Cylinder, DM only', audience: 'GM' },
].map((a) => ({ exact: false, animated: true, audience: 'ALL', share: 'GM', ...a }));

/** One drawing of each kind, the GM's; the text over the woods is for the GM alone. */
const WILDS_DRAWINGS = [
  { kind: 'pen', color: '#ffffff', width: 4, points: [[60, 560], [120, 540], [180, 556], [240, 530], [300, 548]] },
  { kind: 'line', color: '#ffe066', width: 4, points: [[90, 700], [330, 700]] },
  { kind: 'arrow', color: '#ffe066', width: 6, points: [[860, 520], [1100, 470]] },
  { kind: 'rect', color: '#ff8844', width: 4, points: [[200, 730], [600, 960]] },
  { kind: 'ellipse', color: '#cc99ff', fillColor: '#cc99ff', width: 3, points: [[180, 120], [480, 420]] },
  { kind: 'polygon', color: '#66ccff', width: 3, points: [[640, 520], [760, 470], [800, 560], [700, 600]] },
  // A text label's letters are its width times 4 pixels high (DrawControls).
  { kind: 'text', color: '#ffffff', width: 8, points: [[400, 1000]], text: 'Camp' },
  { kind: 'text', color: '#ff6666', width: 6, points: [[1060, 430]], text: 'Bandits in the woods', audience: 'GM' },
].map((d) => ({ audience: 'ALL', share: 'GM', ...d }));

/** The wilds are revealed up to the river; the woods beyond (from column 15 on) are fogged. */
function wildsFog() {
  const revealed: boolean[] = [];
  for (let row = 0; row < WILDS_ROWS; row++) for (let col = 0; col < WILDS_COLS; col++) revealed.push(col < 15);
  return { fogCols: WILDS_COLS, fogRows: WILDS_ROWS, cellPx: SQ, revealed };
}

function wildsSource(assetId: string) {
  return {
    name: PRACTICE_WILDS_NAME,
    imageAssetRef: assetId,
    width: WILDS_COLS,
    height: WILDS_ROWS,
    gridSize: SQ,
    gridType: WILDS.gridType,
    feetPerSquare: 5,
    diagonalRule: 'flat',
    snapTokens: true,
    gridColor: '#ffffff',
    gridOpacity: 0.3,
    folder: PRACTICE_WILDS_FOLDER,
    tokens: WILDS_TOKENS,
    fogData: wildsFog(),
    fogEnabled: true,
    lightingEnabled: true,
    globalIllumination: true,
    explorationEnabled: true,
    areas: WILDS_AREAS,
    drawings: WILDS_DRAWINGS,
  };
}

/** A scene template: what the GM copies a scene from. Never current, never sent to a player. */
function templateSource(assetId: string) {
  return {
    name: PRACTICE_TEMPLATE_NAME,
    imageAssetRef: assetId,
    width: WILDS_COLS,
    height: WILDS_ROWS,
    gridSize: SQ,
    gridType: TEMPLATE.gridType,
    feetPerSquare: 5,
    snapTokens: true,
    isTemplate: true,
    fogEnabled: false,
    tokens: [
      token({ name: 'Camp Guard', type: 'npc', disposition: 'friendly', icon: 'humanoid', position: hexAt(TEMPLATE, 300, 820) }),
      token({ name: 'Campfire', type: 'object', disposition: null, icon: null, position: hexAt(TEMPLATE, 380, 860) }),
    ],
  };
}

type MapSource = ReturnType<typeof practiceMapSource> | ReturnType<typeof wildsSource> | ReturnType<typeof templateSource>;

/** A map, ready to write, or a PracticeContentError naming what a check changed or left out. */
function prepareChecked(source: MapSource, mapPictures: string[]) {
  for (const t of source.tokens) {
    const shapes = validateTokenShapes(t);
    if (!shapes.ok) throw new PracticeContentError(`Practice token ${t.name}: ${shapes.message}`);
  }
  const report = new ImportReport();
  const prepared = prepareMap(source, {
    index: 0,
    importTokens: true,
    remapAsset: (ref) => (ref && mapPictures.includes(ref) ? `/api/assets/maps/${ref}` : null),
    isMapPicture: (ref) => mapPictures.includes(ref),
    isTokenPicture: () => false,
    report,
  });
  const { warnings, skipped } = report.result();
  const expected = (list: unknown) => (Array.isArray(list) ? list.length : 0);
  if (
    !prepared || warnings.length > 0 || skipped.length > 0
    || ('fogData' in source && prepared.data.fogData === null)
    || prepared.tokenCount !== source.tokens.length
    || prepared.areas.length !== expected('areas' in source ? source.areas : undefined)
    || prepared.drawings.length !== expected('drawings' in source ? source.drawings : undefined)
  ) {
    throw new PracticeContentError(`The practice map "${source.name}" does not pass its checks: ${JSON.stringify({ warnings, skipped })}`);
  }
  return prepared;
}

/** The courtyard, ready to write, or a PracticeContentError naming what a check changed or left out. */
export function preparePracticeMap(mapAssetId: string, creatures: Record<string, LinkedCreature> = {}) {
  return prepareChecked(practiceMapSource(mapAssetId, creatures), [mapAssetId]);
}

/**
 * The wilds' tokens with the links prepareMap leaves out: Practice Hero's
 * token bound to the sample character and riding the Horse (by the mount
 * rules the token routes apply), both controlled by `playerId` when there
 * is one (as the token route takes a controller: a player of the campaign).
 * The Horse goes to the player too, since the token route lets a player
 * ride only a token they control: moving the rider moves the mount. The
 * Masked Courier is revealed to that player (the importer strips revealedTo).
 */
function linkWildsTokens(tokens: Token[], heroId: string, playerId: string | null): Token[] {
  const hero = tokens.find((t) => t.name === PRACTICE_CHARACTER_NAME);
  const horse = tokens.find((t) => t.name === PRACTICE_MOUNT_NAME);
  if (!hero || !horse) throw new PracticeContentError('The wilds lack Practice Hero or the Horse');
  const linked = tokens.map((t) => (
    t.id === hero.id ? { ...t, characterId: heroId, controlledBy: playerId }
      : t.id === horse.id ? { ...t, controlledBy: playerId }
        : t.name === PRACTICE_REVEALED_NAME && playerId ? { ...t, revealedTo: [playerId] }
          : t));
  const refusal = mountRefusal(linked, hero, horse);
  if (refusal) throw new PracticeContentError(`Practice Hero cannot ride the Horse: ${refusal}`);
  const mounted = mount(linked, hero.id, horse.id);
  if (JSON.stringify(untangleMounts(mounted)) !== JSON.stringify(mounted)) throw new PracticeContentError('The Horse does not hold its rider');
  for (const t of mounted) {
    const shapes = validateTokenShapes(t);
    if (!shapes.ok) throw new PracticeContentError(`Practice token ${t.name}: ${shapes.message}`);
  }
  return mounted;
}

/** The tokens with the one named `name` controlled by `playerId`, as the token route takes a controller. */
function giveToken(tokens: Token[], name: string, playerId: string): Token[] {
  const given = tokens.find((t) => t.name === name);
  if (!given) throw new PracticeContentError(`The courtyard lacks the ${name}`);
  const linked = { ...given, controlledBy: playerId };
  const shapes = validateTokenShapes(linked);
  if (!shapes.ok) throw new PracticeContentError(`Practice token ${name}: ${shapes.message}`);
  return tokens.map((t) => (t.id === given.id ? linked : t));
}

/** The sample character's sheet as its game system's schema keeps it, with its rows linked to the library. */
function heroSheet(ownerName: string, linked: { inventory: unknown[]; spells: unknown[] }) {
  const sheet = applyIdentityToSheet('FIFTH_EDITION', { ...HERO_SHEET, inventory: linked.inventory, spellcasting: { spells: linked.spells } }, PRACTICE_CHARACTER_NAME, ownerName);
  const checked = validateCharacterData('FIFTH_EDITION', sheet);
  if (!checked.success) throw new PracticeContentError(`Practice Hero's sheet does not pass its checks: ${checked.errors.issues[0]?.message}`);
  return checked.data;
}

/** The weather, vibe and spirit layer look the practice campaign starts with. */
export const PRACTICE_WEATHER = 'leaves';
export const PRACTICE_VIBE = 'dusk';
const PRACTICE_SPIRIT_STYLE = 'ethereal';

/** The past session, numbered 0 so a session the GM starts is 1 and never shares its number. */
export const PRACTICE_SESSION_NUMBER = 0;
const SESSION_NOTES = [
  'A sample of a past session, with the notes the DM wrote when it ended.',
  '',
  'The party met the Hooded Stranger by the ford and followed the path to the camp. The guard there was hurt; something moves in the reeds.',
  '',
  'Next time: the woods east of the river.',
].join('\n');

/** Two token templates for Library › Tokens › Templates: a creature and an object. */
const TOKEN_TEMPLATES = [
  { name: 'Bandit', type: 'npc', disposition: 'hostile', hp: { current: 11, max: 11, temp: 0 }, notes: 'A sample token template: place it from Library › Tokens › Templates.' },
  { name: 'Campfire', type: 'object', notes: 'An object template: no hit points, no initiative.' },
];

/** The campaign's own items in Library › Items: a mundane one, a magic one (linked from Practice Hero's sheet), a hidden one. */
const PRACTICE_ITEMS = [
  { name: 'Ferry Lantern', kind: 'gear', costCp: 500, weightLb: 2, description: 'A sample mundane item of the campaign\'s own.' },
  {
    name: 'Moonwater Flask', kind: 'potion', rarity: 'uncommon', costCp: 5000, weightLb: 0.5,
    description: 'A sample magic item. Practice Hero carries one, copied from an older version of this item, so the sheet offers to apply the change.',
  },
  { name: 'Sealed Letter', kind: 'trade', hidden: true, description: 'A sample hidden item: players see it only once a character of theirs holds it.' },
];
export const PRACTICE_LINKED_ITEM = 'Moonwater Flask';

/** The campaign's own spell in Library › Spells, linked from Practice Hero's sheet. */
const PRACTICE_SPELL = {
  name: 'Hearth Spark', level: 0, school: 'Evocation', castingTime: '1 action', range: '30 feet', components: 'V, S', duration: 'Instantaneous',
  element: 'fire', description: 'A sample spell of the campaign\'s own: a spark lights a candle, a lamp or a campfire within range.',
};

/** How long before the flask's item last changed its link was applied, so the sheet shows the library changed. */
const STALE_BY_MS = 24 * 3600 * 1000;

/**
 * The campaign's items and spell, as the library routes write them, and
 * Practice Hero's rows linked to them as the give-item route and the sheet's
 * spell picker add them (the flask's link stale on purpose).
 */
async function writeLibrary(tx: Prisma.TransactionClient, campaignId: string, gmId: string) {
  const inventory: unknown[] = [];
  for (const raw of PRACTICE_ITEMS) {
    const data = CreateItemSchema.parse(raw);
    const item = await tx.itemTemplate.create({ data: { ...withEffectsColumn(data), id: randomUUID(), source: 'custom', campaignId, createdById: gmId } });
    if (item.name === PRACTICE_LINKED_ITEM) {
      inventory.push({ ...inventoryRowFrom(item, 1), librarySyncedAt: new Date(item.updatedAt.getTime() - STALE_BY_MS).toISOString() });
    }
  }
  const data = CreateSpellSchema.parse(PRACTICE_SPELL);
  const spell = await tx.spellTemplate.create({ data: { ...withSpellMechanics(data), area: spellAreaJson(data.area), id: randomUUID(), source: 'custom', campaignId, createdById: gmId } });
  const spells = [{
    name: spell.name, level: spell.level, ritual: spell.ritual, concentration: spell.concentration, prepared: true,
    librarySpellId: spell.id, libraryAppliedId: spell.id, librarySyncedAt: spell.updatedAt.toISOString(),
  }];
  return { inventory, spells };
}

/**
 * Write the content into a campaign that has none: the courtyard (made
 * current), the wilds and the scene template with their spell areas and
 * drawings, the gallery pictures, the GM's note, the past session, the
 * token templates and the campaign's atmosphere; and the sample character,
 * put back as it was when the campaign still has it. What depends on a
 * player goes to the campaign's first player, if it has one.
 */
async function writeContent(tx: Prisma.TransactionClient, campaignId: string, gmId: string, assets: Record<PictureKey, string>): Promise<string> {
  const gm = await tx.user.findUniqueOrThrow({ where: { id: gmId }, select: { displayName: true } });
  const sheet = toJson(heroSheet(gm.displayName, await writeLibrary(tx, campaignId, gmId)));
  let hero = await tx.character.findFirst({ where: { campaignId, userId: gmId, name: PRACTICE_CHARACTER_NAME }, select: { id: true } });
  if (hero) {
    await tx.character.update({ where: { id: hero.id }, data: { data: sheet, gameSystem: 'FIFTH_EDITION' } });
  } else {
    const fields = CreateCharacterSchema.parse({ name: PRACTICE_CHARACTER_NAME, gameSystem: 'FIFTH_EDITION', campaignId });
    hero = await tx.character.create({
      // The GM's, so an NPC sheet (Character.npc), as every sheet a GM makes in a campaign.
      data: { userId: gmId, name: fields.name, data: sheet, gameSystem: 'FIFTH_EDITION', campaignId, tokenImageUrl: null, npc: true },
      select: { id: true },
    });
    await addToMemberCharacters(tx, gmId, campaignId, hero.id);
  }
  const player = await tx.campaignMembership.findFirst({
    where: { campaignId, role: 'PLAYER' },
    orderBy: { joinedAt: 'asc' },
    select: { userId: true },
  });

  // Wolf and Skeleton show the stat block of the instance's creature of the same name, the SRD one first,
  // else one imported for the whole instance; without either they stay plain tokens.
  const found = await tx.creatureTemplate.findMany({
    where: { name: { in: PRACTICE_CREATURES }, campaignId: null },
    select: { id: true, name: true, source: true, statBlock: true },
    orderBy: { createdAt: 'asc' },
  });
  const creatures: Record<string, LinkedCreature> = {};
  for (const c of [...found.filter((f) => f.source === 'srd'), ...found.filter((f) => f.source !== 'srd')]) {
    creatures[c.name] ??= { id: c.id, statBlock: c.statBlock };
  }
  let courtyard: ReturnType<typeof preparePracticeMap>;
  try {
    courtyard = preparePracticeMap(assets.map, creatures);
  } catch (err) {
    // A stat block the token checks refuse: the practice map is made with plain tokens instead.
    if (!(err instanceof PracticeContentError) || Object.keys(creatures).length === 0) throw err;
    courtyard = preparePracticeMap(assets.map);
  }
  // The Scout goes to the first player, so the player tour's token step finds a token of theirs on the current map.
  if (player) courtyard.data.tokens = giveToken(courtyard.data.tokens as unknown as Token[], 'Scout', player.userId) as unknown as Prisma.InputJsonValue;
  const wilds = prepareChecked(wildsSource(assets.wilds), [assets.wilds]);
  wilds.data.tokens = linkWildsTokens(wilds.data.tokens as unknown as Token[], hero.id, player?.userId ?? null) as unknown as Prisma.InputJsonValue;
  const template = prepareChecked(templateSource(assets.wilds), [assets.wilds]);

  let mapId = '';
  for (const prepared of [courtyard, wilds, template]) {
    const id = randomUUID();
    if (prepared === courtyard) mapId = id;
    await tx.map.create({ data: { ...prepared.data, id, campaignId } });
    // The spell areas and drawings, the GM's, as an import gives the GM's share back to the importing GM.
    await tx.mapArea.createMany({ data: prepared.areas.map(({ share: _share, ...area }) => ({ ...areaStored(area), mapId: id, authorId: gmId })) });
    await tx.mapDrawing.createMany({ data: prepared.drawings.map(({ share: _share, ...drawing }) => ({ ...drawing, mapId: id, authorId: gmId })) });
  }

  // The atmosphere, as the settings routes take it; the ambient track playing is the live controls' and is kept.
  const stored = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { vibeSettings: true } });
  const settings = UpdateCampaignSchema.parse({
    vibeSettings: { ...DEFAULT_VIBE_SETTINGS, atmosphereEffect: z.enum(ATMOSPHERE_EFFECTS).parse(PRACTICE_WEATHER) },
    spiritLayerEnabled: false,
    spiritLayerStyle: PRACTICE_SPIRIT_STYLE,
  });
  const vibeSettings = preserveAtmosphereAudio(settings.vibeSettings, stored.vibeSettings);
  const vibe = findVibePeriod(normalizeVibeSettings(vibeSettings), PRACTICE_VIBE);
  if (!vibe) throw new PracticeContentError(`The practice vibe ${PRACTICE_VIBE} is not a period`);
  // The scene folders' order, as the Scenes panel stores it.
  const sceneFolders = FolderOrderSchema.parse({ folders: [PRACTICE_SCENE_FOLDER, PRACTICE_WILDS_FOLDER] });
  await tx.campaign.update({
    where: { id: campaignId },
    data: {
      currentMapId: mapId, vibeSettings: toJson(vibeSettings), currentVibe: vibe.name, sceneFolderOrder: sceneFolders.folders,
      spiritLayerEnabled: settings.spiritLayerEnabled, spiritLayerStyle: settings.spiritLayerStyle,
    },
  });

  const notice = AddGalleryPictureSchema.parse({ assetId: assets.notice, name: PICTURES.notice.name, folder: 'Handouts' });
  const sketch = AddGalleryPictureSchema.parse({ assetId: assets.sketch, name: PICTURES.sketch.name, folder: 'Maps' });
  // Shown to the campaign's first player, when it has one, to see what a picture shown to one player looks like.
  const shown = UpdateGalleryPictureSchema.parse({ shownTo: player ? [player.userId] : [] });
  for (const [picture, shownTo] of [[notice, []], [sketch, shown.shownTo ?? []]] as const) {
    await tx.galleryPicture.create({ data: { campaignId, assetId: picture.assetId, name: picture.name, folder: picture.folder ?? '', shownTo: [...shownTo], shownAt: shownAtAfter(null, [], shownTo, new Date()) } });
  }

  const note = CreatePersonalNoteSchema.parse({ title: PRACTICE_NOTE_TITLE, content: NOTE_TEXT, folder: PRACTICE_NOTE_FOLDER });
  await tx.personalNote.create({ data: { userId: gmId, campaignId, title: note.title, content: note.content ?? '', folder: note.folder ?? null } });
  // The GM's note folders' order, kept on their membership as the Notes panel stores it.
  const noteFolders = FolderOrderSchema.parse({ folders: [PRACTICE_NOTE_FOLDER] });
  await tx.campaignMembership.update({ where: { userId_campaignId: { userId: gmId, campaignId } }, data: { noteFolderOrder: noteFolders.folders }, select: { id: true } });

  const recap = UpdateSessionNotesSchema.parse({ notes: SESSION_NOTES });
  const endedAt = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  await tx.session.create({
    data: { campaignId, sessionNumber: PRACTICE_SESSION_NUMBER, startedAt: new Date(endedAt.getTime() - 3 * 3600 * 1000), endedAt, notes: recap.notes },
  });

  for (const raw of TOKEN_TEMPLATES) {
    const t = CreateTokenTemplateSchema.parse(raw);
    await tx.tokenTemplate.create({
      data: {
        ...t, hp: t.hp ?? Prisma.JsonNull, statBlock: t.statBlock ? toJson(t.statBlock) : Prisma.JsonNull,
        disposition: t.disposition ?? null, createdById: gmId, campaignId,
      },
    });
  }
  return mapId;
}

const assetIds = (stored: StoredPicture[], kept: Partial<Record<PictureKey, string>> = {}) =>
  ({ ...kept, ...Object.fromEntries(stored.map((p) => [p.key, p.row.id as string])) }) as Record<PictureKey, string>;

/** The practice campaign `userId` runs as GM, if any. */
export async function findPracticeCampaign(userId: string) {
  return prisma.campaign.findFirst({
    where: { isPractice: true, memberships: { some: { userId, role: 'GM' } } },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * The practice campaign `userId` runs, made now if they have none. One per
 * user: the find and the create are held in line per user, so two requests
 * at once make one.
 */
export async function openPracticeCampaign(userId: string): Promise<{ campaignId: string; created: boolean }> {
  const existing = await findPracticeCampaign(userId);
  if (existing) return { campaignId: existing.id, created: false };

  const campaignId = randomUUID();
  const stored: StoredPicture[] = [];
  try {
    for (const key of PICTURE_KEYS) stored.push(await storePicture(key, campaignId, userId));
    const fields = CreateCampaignSchema.parse({
      name: PRACTICE_CAMPAIGN_NAME,
      description: 'A small campaign to try things out in. Reset it from Campaign Settings.',
      gameSystem: 'FIFTH_EDITION',
    });
    const outcome = await prisma.$transaction(async (tx) => {
      await holdOwnerCreates(tx, 'practice-campaign', userId);
      const other = await tx.campaign.findFirst({
        where: { isPractice: true, memberships: { some: { userId, role: 'GM' } } },
        select: { id: true },
      });
      if (other) return { campaignId: other.id, created: false };
      await tx.campaign.create({
        data: {
          id: campaignId, name: fields.name, description: fields.description ?? '', gameSystem: fields.gameSystem ?? null,
          ownerId: userId, vibeSettings: toJson(DEFAULT_VIBE_SETTINGS), isPractice: true, inspirationEffect: defaultInspirationEffect(fields.edition),
        },
      });
      await tx.campaignMembership.create({ data: { userId, campaignId, role: 'GM', characterIds: [] } });
      await tx.asset.createMany({ data: stored.map((p) => p.row) });
      await writeContent(tx, campaignId, userId, assetIds(stored));
      return { campaignId, created: true };
    }, { timeout: 20_000 });
    if (!outcome.created) await removeFiles(filesOf(stored));
    return outcome;
  } catch (error) {
    await removeFiles(filesOf(stored));
    throw error;
  }
}

export type ResetOutcome = { reset: true; mapId: string } | { reset: false; reason: 'not-found' | 'not-practice' };

/**
 * Put a practice campaign back as it was made. Its maps go, and with them
 * their drawings, spell areas and explored memory; its notes, gallery,
 * token templates, own items and spells and ended sessions go (a session still open stays); its
 * dice history is cleared (the watermark the dice panel's clear sets) and
 * its chat deleted; the atmosphere is set again. The members, their characters and the campaign's
 * own pictures and document stay, the document's text put back; the sample
 * character's sheet is put back, or the character made again if it was
 * deleted. The initiative order, chat and dice log are the caller's to set
 * again, with seedPracticeTable.
 */
export async function resetPracticeCampaign(campaignId: string, gmId: string): Promise<ResetOutcome> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { isPractice: true } });
  if (!campaign) return { reset: false, reason: 'not-found' };
  if (!campaign.isPractice) return { reset: false, reason: 'not-practice' };

  // The campaign's own pictures and document are used again; one the GM deleted is stored anew,
  // and one a campaign from before it was added gets now.
  const existing = await prisma.asset.findMany({
    where: { campaignId, scope: 'CAMPAIGN', type: { in: ['MAP', 'DOCUMENT'] }, tags: { has: PRACTICE_TAG } },
    select: { id: true, originalName: true, type: true, filePath: true },
  });
  const kept: Partial<Record<PictureKey, string>> = {};
  for (const key of PICTURE_KEYS) {
    const found = existing.find((a) => a.originalName === PICTURES[key].file && a.type === PICTURES[key].type);
    if (found) kept[key] = found.id;
  }
  // The document can be edited: its text is put back.
  const handbook = existing.find((a) => a.id === kept.handbook);
  const handbookText = handbook ? await handbookBytes(campaignId) : null;
  if (handbook && handbookText) await writeFileAtomically(path.resolve(handbook.filePath), handbookText);
  const stored: StoredPicture[] = [];
  try {
    for (const key of PICTURE_KEYS) if (!kept[key]) stored.push(await storePicture(key, campaignId, gmId));
    const outcome = await prisma.$transaction(async (tx): Promise<ResetOutcome> => {
      // Under the campaign's row lock, which making a map current and deleting one also take.
      const [row] = await tx.$queryRaw<Array<{ isPractice: boolean }>>`SELECT "isPractice" FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
      if (!row) return { reset: false, reason: 'not-found' };
      if (!row.isPractice) return { reset: false, reason: 'not-practice' };
      await tx.campaign.update({ where: { id: campaignId }, data: { currentMapId: null, rollHistoryClearedAt: new Date() } });
      await tx.map.deleteMany({ where: { campaignId } });
      await tx.galleryPicture.deleteMany({ where: { campaignId } });
      await tx.personalNote.deleteMany({ where: { campaignId } });
      await tx.tokenTemplate.deleteMany({ where: { campaignId } });
      // The campaign's own items and spells are made again; a sheet's rows linked to one keep their copy.
      await tx.itemTemplate.deleteMany({ where: { campaignId } });
      await tx.spellTemplate.deleteMany({ where: { campaignId } });
      // The chat goes, so seedPracticeTable's messages are not doubled.
      await tx.message.deleteMany({ where: { campaignId } });
      // A session still open (running or paused) stays, so the campaign's status keeps matching it.
      await tx.session.deleteMany({ where: { campaignId, endedAt: { not: null } } });
      if (handbook) await tx.asset.update({ where: { id: handbook.id }, data: { fileSize: handbookText?.length ?? 0, name: PICTURES.handbook.name } });
      if (stored.length > 0) await tx.asset.createMany({ data: stored.map((p) => p.row) });
      const mapId = await writeContent(tx, campaignId, gmId, assetIds(stored, kept));
      return { reset: true, mapId };
    }, { timeout: 20_000 });
    if (!outcome.reset) await removeFiles(filesOf(stored));
    return outcome;
  } catch (error) {
    await removeFiles(filesOf(stored));
    throw error;
  }
}

/** The fight under way on the courtyard: each combatant's initiative, as typed into the tracker. The Merchant is left out, to add. */
const PRACTICE_INITIATIVE: ReadonlyArray<readonly [string, number]> = [['Scout', 18], ['Wolf', 15], ['Cellar Rat', 14], ['Warden', 12], ['Skeleton', 8]];

/** The GM's sample chat: in character, then out of character (sent as a player's message, as the chat's OOC switch does). */
const PRACTICE_CHAT: ReadonlyArray<{ content: string; type?: 'GM' | 'PLAYER' }> = [
  { content: 'The gate creaks open. A wolf pads out from behind the well, and something rattles in the cellar.' },
  { content: 'Out of character: these are sample messages. Type below to add your own; a reset brings these back.', type: 'PLAYER' },
];
const PRACTICE_WHISPER = 'Only you can read this: your Scout hears scratching behind the cellar door.';

/**
 * One roll of each kind the dice log knows and one with none, by the GM:
 * `faces` are the dice's results, in the order the expression rolls them, so
 * the log is the same after every reset (a natural 20, an advantage roll
 * whose higher die is kept). `token` names the token rolled for on the
 * courtyard, as a roll from the tracker or a token's menu sends it; the
 * Cellar Rat's roll is secret.
 */
const PRACTICE_ROLLS: ReadonlyArray<{ roll: DiceRollInput; faces: number[]; token?: string }> = [
  { roll: { expression: '1d20+5', kind: 'attack', characterName: 'Warden', purpose: 'Longsword Attack', label: 'Longsword (Attack +5)' }, faces: [20] },
  { roll: { expression: '1d8+3', kind: 'damage', characterName: 'Warden', purpose: 'Longsword Damage', label: 'Longsword (Damage 1d8+3)' }, faces: [6] },
  { roll: { expression: '2d20kh1+2', kind: 'save', characterName: 'Scout', purpose: 'Dexterity Saving Throw (Advantage)', label: 'Dexterity Save +2' }, faces: [7, 16] },
  { roll: { expression: '1d20+3', kind: 'check', characterName: 'Scout', purpose: 'Perception Check', label: 'Perception +3' }, faces: [12] },
  { roll: { expression: '1d20+2', kind: 'initiative', characterName: 'Wolf', purpose: 'Initiative', label: 'Initiative +2' }, faces: [13], token: 'Wolf' },
  { roll: { expression: '1d10+2', kind: 'hitdie', characterName: PRACTICE_CHARACTER_NAME, purpose: 'Spend a Hit Die (Fighter)', label: 'Fighter d10 (1)' }, faces: [8] },
  { roll: { expression: '1d20', kind: 'custom', characterName: 'Warden', purpose: 'Climbing Check', label: 'Climbing +0' }, faces: [9] },
  { roll: { expression: '1d8+2', kind: 'heal', characterName: 'Scout', purpose: 'Cure Wounds', label: 'Cure Wounds (Healing 1d8+2)' }, faces: [5] },
  { roll: { expression: '3d6' }, faces: [4, 2, 5] },
  { roll: { expression: '1d20+2', kind: 'check', characterName: 'Cellar Rat', purpose: 'Stealth Check', label: 'Stealth +2', secret: true }, faces: [17], token: 'Cellar Rat' },
];

/** A die source giving `faces` in turn, for a roll of one kind of die with `sides` sides. */
function fixedDice(faces: number[], sides: number): () => number {
  let next = 0;
  return () => {
    if (next >= faces.length) throw new PracticeContentError(`A practice roll needs more than ${faces.length} dice`);
    return (faces[next++] - 0.5) / sides;
  };
}

/**
 * Set the practice campaign's table as if a fight were under way, after it
 * was made or reset: the initiative order on the courtyard (in memory, so
 * a server restart clears it), the GM's sample chat (and a whisper to the
 * first player, if any) and the dice log. Each goes through the service the
 * GM's own request goes through, and is sent to the table as that sends it.
 * A refusal is a fault in the content above and throws, except a chat
 * message the campaign's chat cooldown holds back, which is left out.
 */
export async function seedPracticeTable(io: Server, campaignId: string, gmId: string): Promise<void> {
  const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { currentMapId: true } });
  const map = campaign.currentMapId ? await prisma.map.findUnique({ where: { id: campaign.currentMapId }, select: { id: true, tokens: true } }) : null;
  if (!map) throw new PracticeContentError('The practice campaign has no current map');
  const tokens = readTokens(map.tokens);
  const tokenId = (name: string) => {
    const found = tokens.find((t) => t.name === name);
    if (!found) throw new PracticeContentError(`The courtyard lacks the ${name}`);
    return found.id;
  };
  const gm = { campaignId, userId: gmId, role: 'GM' };
  const refused = (what: string, outcome: { ok: boolean; error?: string }) => {
    if (!outcome.ok) throw new PracticeContentError(`${what} was refused: ${outcome.error}`);
  };

  clearCombatState(campaignId);
  for (const [name, value] of PRACTICE_INITIATIVE) {
    const id = tokenId(name);
    refused(`Adding ${name} to the order`, await addCombatant(io, gm, { tokenId: id, mapId: map.id }));
    refused(`${name}'s initiative`, await setInitiative(io, gm, { tokenId: id, mapId: map.id, value }));
  }
  refused('Starting the fight', await startCombat(io, gm));

  await sendSystemMessage(campaignId, 'Practice campaign ready: a fight has started in the courtyard.');
  const player = await prisma.campaignMembership.findFirst({
    where: { campaignId, role: 'PLAYER' },
    orderBy: { joinedAt: 'asc' },
    select: { userId: true },
  });
  const messages = player ? [...PRACTICE_CHAT, { content: PRACTICE_WHISPER, recipientId: player.userId }] : PRACTICE_CHAT;
  for (const message of messages) {
    const outcome = await sendChatMessage(io, gm, ChatMessageSchema.parse(message));
    if (!outcome.ok && outcome.status === 429) {
      logger.warn('A practice chat message was held back by the chat cooldown', { campaignId });
      continue;
    }
    refused('A practice chat message', outcome);
  }

  for (const { roll, faces, token } of PRACTICE_ROLLS) {
    const sides = Number(/d(\d+)/.exec(roll.expression)?.[1]);
    // Each says itself whether it is secret: nobody may be in the campaign yet to be sent the creatures.
    const data = { secret: false, ...roll, ...(token && { tokenId: tokenId(token), mapId: map.id }) };
    refused(`The practice roll ${roll.expression}`, await rollForMember(io, gm, data, undefined, fixedDice(faces, sides)));
  }
}
