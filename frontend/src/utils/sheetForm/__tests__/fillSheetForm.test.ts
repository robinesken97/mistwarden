/**
 * Filling a fillable 5E character sheet form. The form is a small one made
 * here with pdf-lib, with a few of the common form's field names (one with
 * the trailing space such forms carry); the character uses SRD content only.
 */
import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFCheckBox, PDFName, PDFTextField, StandardFonts } from 'pdf-lib';
import { fillSheetForm, countMatchedFields, fittingSize } from '../fillSheetForm';
import { BOX_CHARS, SPELL_ROWS, sheetFormValues, splitText } from '../sheetFormFields';
import { sheetDerivedAttacks } from '../../sheetAttacks';
import { fifthEditionCharacter } from '@/components/character-sheets/fifth-edition/__tests__/fifthEditionFixture';
import type { FifthEditionCharacterData } from '@/types/game-systems';

async function tinyForm(text: string[], checks: string[] = [], multiline: string[] = []): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const form = doc.getForm();
  text.forEach((name, i) => {
    const field = form.createTextField(name);
    if (multiline.includes(name)) field.enableMultiline();
    field.addToPage(page, { x: 20, y: 760 - i * 22, width: 300, height: multiline.includes(name) ? 60 : 18 });
  });
  checks.forEach((name, i) => form.createCheckBox(name).addToPage(page, { x: 400, y: 760 - i * 22, width: 12, height: 12 }));
  return doc.save();
}

function wizard(over: Record<string, unknown> = {}): FifthEditionCharacterData {
  return fifthEditionCharacter({
    characterName: 'Ilsa',
    class: 'Wizard',
    level: 3,
    stats: { strength: { score: 8, modifier: -1 }, dexterity: { score: 14, modifier: 2 }, constitution: { score: 12, modifier: 1 }, intelligence: { score: 16, modifier: 3 }, wisdom: { score: 10, modifier: 0 }, charisma: { score: 10, modifier: 0 } },
    savingThrows: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { proficient: a === 'intelligence', bonus: 0, otherBonus: 0 }])),
    attacks: [
      { name: 'Quarterstaff', attackBonus: 1, damageRoll: '1d6-1', damageType: 'bludgeoning' },
      { name: 'Dagger', attackBonus: 4, damageRoll: '1d4+2', damageType: 'piercing' },
      { name: 'Light crossbow', attackBonus: 4, damageRoll: '1d8+2', damageType: 'piercing' },
      { name: 'Sling', attackBonus: 4, damageRoll: '1d4+2', damageType: 'bludgeoning', range: 30 },
    ],
    spellcasting: {
      class: 'Wizard',
      ability: 'Intelligence',
      cantrips: ['Fire Bolt'],
      slots: { 1: { total: 4, expended: 1 }, 2: { total: 2, expended: 0 } },
      spells: [
        { name: 'Magic Missile', level: 1, prepared: true, ritual: false, concentration: false },
        { name: 'Shield', level: 1, prepared: false, ritual: false, concentration: false },
      ],
    },
    ...over,
  }).data as FifthEditionCharacterData;
}

/** The form with one field's own font entry (/DA) taken out, as some forms have it. */
async function withoutOwnFont(bytes: Uint8Array, name: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  doc.getForm().getField(name).acroField.dict.delete(PDFName.of('DA'));
  return doc.save();
}

async function readBack(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  const text = (name: string) => (form.getField(name) as PDFTextField).getText();
  const checked = (name: string) => (form.getField(name) as PDFCheckBox).isChecked();
  return { doc, text, checked };
}

describe('filling a sheet form', () => {
  it('writes the library’s text for a feature the sheet holds as a pointer', () => {
    const data = wizard({ featuresAndTraits: [{ name: 'Lamp Trick', description: 'See Lamplighter in the class library.' }] });
    expect(sheetFormValues(data, [], ['You **light** a lamp.']).text['Features and Traits']).toContain('Lamp Trick. You light a lamp.');
  });

  it('fills the fields the form has, by name with stray spaces ignored, and reads back', async () => {
    const form = await tinyForm(
      ['CharacterName', 'ClassLevel', 'Race ', 'STR', 'STRmod', 'ST Intelligence', 'Wpn Name', 'Wpn1 AtkBonus', 'Wpn1 Damage', 'Spells 1014', 'Spells 1015', 'SlotsTotal 19', 'SlotsRemaining 19', 'SpellSaveDC  2', 'Features and Traits'],
      ['Check Box 20', 'Check Box 251'],
      ['Features and Traits'],
    );
    // A box of many lines with no font entry of its own takes the form's default.
    const data = wizard({ featuresAndTraits: [{ name: 'Arcane Recovery', description: 'Recover spell slots on a short rest.' }] });
    const result = await fillSheetForm(await withoutOwnFont(form, 'Features and Traits'), data);
    const { text, checked } = await readBack(result.bytes);
    expect(text('CharacterName')).toBe('Ilsa');
    expect(text('ClassLevel')).toBe('Wizard 3');
    expect(text('Race ')).toBe('Human');
    expect(text('STR')).toBe('8');
    expect(text('STRmod')).toBe('-1');
    expect(text('ST Intelligence')).toBe('+5');
    expect(text('Wpn Name')).toBe('Quarterstaff');
    expect(text('Wpn1 AtkBonus')).toBe('+1');
    expect(text('Wpn1 Damage')).toBe('1d6-1 bludgeoning');
    expect(text('Spells 1014')).toBe('Fire Bolt');
    expect(text('Spells 1015')).toBe('Magic Missile');
    expect(text('SlotsTotal 19')).toBe('4');
    expect(text('SlotsRemaining 19')).toBe('1'); // the form prints this box as slots expended
    expect(text('SpellSaveDC  2')).toBe('13');
    expect(text('Features and Traits')).toContain('Arcane Recovery');
    expect(checked('Check Box 20')).toBe(true); // Intelligence save
    expect(checked('Check Box 251')).toBe(true); // Magic Missile prepared
    expect(result.addedPages).toBe(0);
  });

  it('skips what the form has no field for', async () => {
    const result = await fillSheetForm(await tinyForm(['CharacterName']), wizard());
    expect(result.filled).toBe(1);
    expect(result.skipped).toEqual(expect.arrayContaining(['ClassLevel', 'STR', 'Spells 1015', 'Check Box 20']));
    const { text } = await readBack(result.bytes);
    expect(text('CharacterName')).toBe('Ilsa');
  });

  it('names the numbers of a second casting class on the added page, the form\'s boxes keep the sheet\'s', () => {
    const values = sheetFormValues(wizard({ level: 6, classes: [{ name: 'Wizard', level: 3 }, { name: 'Cleric', level: 3 }] }));
    expect(values.text['SpellcastingAbility 2']).toBe('Intelligence');
    const alone = Number(sheetFormValues(wizard({ level: 6 })).text['SpellSaveDC 2']);
    expect(values.text['SpellSaveDC 2']).toBe(String(alone));
    // Intelligence +3, Wisdom +0.
    expect(values.overflow).toContainEqual({ title: 'More spellcasting', text: expect.stringContaining(`Cleric: Wisdom, save DC ${alone - 3}, attack +`) });
    expect(sheetFormValues(wizard()).overflow).toEqual([]);
  });

  it('puts what does not fit on a page added at the end', async () => {
    const many = Array.from({ length: SPELL_ROWS[1].length + 2 }, (_, i) => ({ name: `Spell ${i + 1}`, level: 1, prepared: false, ritual: false, concentration: false }));
    const longFeature = { name: 'Arcane Recovery', description: 'Recover spell slots. '.repeat(120) };
    const data = wizard({ featuresAndTraits: [longFeature], spellcasting: { class: 'Wizard', ability: 'Intelligence', spells: many } });
    const values = sheetFormValues(data);
    expect(values.overflow.map((o) => o.title)).toEqual(['Features & Traits (continued)', 'More spells']);
    expect(values.overflow[1].text).toBe(`Level 1: Spell ${SPELL_ROWS[1].length + 1}\nLevel 1: Spell ${SPELL_ROWS[1].length + 2}`);
    expect(values.text['Features and Traits'].length).toBeLessThanOrEqual(BOX_CHARS['Features and Traits']);

    const form = await tinyForm(['CharacterName', 'Features and Traits'], [], ['Features and Traits']);
    const result = await fillSheetForm(form, data);
    expect(result.addedPages).toBe(1);
    const { doc } = await readBack(result.bytes);
    expect(doc.getPageCount()).toBe(2);
  });

  it('shrinks a name to fit a one-line field the form gives a fixed size', async () => {
    const doc = await PDFDocument.create();
    const field = doc.getForm().createTextField('Wpn Name');
    field.addToPage(doc.addPage([300, 300]), { x: 10, y: 10, width: 50, height: 16 });
    field.acroField.setDefaultAppearance('/Helv 12 Tf 0 g');
    field.acroField.getWidgets()[0].setDefaultAppearance('/Helv 12 Tf 0 g');
    const result = await fillSheetForm(await doc.save(), wizard());
    const widget = (await readBack(result.bytes)).doc.getForm().getTextField('Wpn Name').acroField.getWidgets()[0];
    const size = Number(/([\d.]+) Tf/.exec(widget.getDefaultAppearance() ?? '')?.[1]);
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThan(12);
  });

  it('puts attacks past the form’s three rows in the box below them', () => {
    expect(sheetFormValues(wizard()).text.AttacksSpellcasting).toBe('Sling +4, 1d4+2 bludgeoning, 30 ft');
  });

  it('lists the worked-out attacks after the stored ones, as the sheet does', () => {
    const data = wizard({ attacks: [{ name: 'Fist', attackBonus: 1, damageRoll: '1', damageType: 'bludgeoning' }], inventory: [{ name: 'Shortsword', equipped: true }, { name: 'Dagger', equipped: true }] });
    const derived = sheetDerivedAttacks(data);
    expect(derived.map((d) => d.name)).toEqual(['Shortsword', 'Dagger', 'Dagger (Off-hand)', 'Unarmed Strike']);
    const text = sheetFormValues(data, derived).text;
    expect([text['Wpn Name'], text['Wpn Name 2'], text['Wpn Name 3']]).toEqual(['Fist', 'Shortsword', 'Dagger']);
    expect(text['Wpn2 AtkBonus']).toBe(`+${derived[0].attackBonus}`);
    expect(text.AttacksSpellcasting).toContain('Dagger (Off-hand)');
    expect(sheetFormValues(data).text['Wpn Name 2']).toBeUndefined();
  });

  it('writes a character the standard font cannot draw a letter of', async () => {
    const result = await fillSheetForm(await tinyForm(['CharacterName']), wizard({ characterName: 'Ilsa ✦ “Ember”' }));
    expect((await readBack(result.bytes)).text('CharacterName')).toBe('Ilsa ? "Ember"');
  });

  it('counts how many of a form’s fields it fills', async () => {
    expect(await countMatchedFields(await tinyForm(['CharacterName', 'Race ', 'Not ours'], ['Check Box 11']))).toEqual({ matched: 3, total: 4 });
  });

  it('cuts text at a word', () => {
    expect(splitText('one two three', 8)).toEqual(['one two', 'three']);
    expect(splitText('short', 8)).toEqual(['short', '']);
  });

  it('sizes a value to fit its box in width as well as height', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const coins = doc.getForm().createTextField('GP');
    coins.addToPage(page, { x: 20, y: 700, width: 29, height: 18 });
    const size = fittingSize(coins, '153', font);
    expect(font.widthOfTextAtSize('153', size)).toBeLessThanOrEqual(29 - 6);
    const bonds = doc.getForm().createTextField('Bonds');
    bonds.enableMultiline();
    bonds.addToPage(page, { x: 20, y: 600, width: 153, height: 35 });
    expect(fittingSize(bonds, 'Short.', font)).toBe(8);
    expect(fittingSize(bonds, 'I have an ancient text that holds terrible secrets that must not fall into the wrong hands.', font)).toBeLessThan(8);
  });

  it('moves what a small box cannot hold to the added page instead of losing it', async () => {
    const items = Array.from({ length: 30 }, (_, i) => ({ name: `Item ${i + 1}`, quantity: 1, equipped: false }));
    const form = await tinyForm(['CharacterName', 'Equipment'], [], ['Equipment']);
    const result = await fillSheetForm(form, wizard({ inventory: items }));
    expect(result.addedPages).toBe(1);
    const { text } = await readBack(result.bytes);
    expect(text('Equipment')).toContain('Item 1');
    expect(text('Equipment')).not.toContain('Item 30');
  });
});

