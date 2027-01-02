// Added for Mistwarden on 2026-12-25.
// The sheet editor's "Character" section: the pictures, who the character is and the sheet's colour.

import { originWords } from '@/utils/originWords';
import { useId, type Dispatch, type SetStateAction } from 'react';
import { ChevronDown, Palette, User, X } from 'lucide-react';
import NumberField from '@/components/ui/NumberField';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { Block } from '@/components/ui/Block';
import BackTo from '@/components/ui/BackTo';
import { EditorField } from '@/components/campaign/EditorWindow';
import { FIELD_BOX, NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import { SHEET_NAME_MAX, SHEET_SHORT_TEXT_MAX } from '@/constants/sheetLimits';
import { cn } from '@/utils/cn';
import PortraitNotes from '../../PortraitNotes';
import CardPicture from './CardPicture';
import { COLOR_PRESETS } from '../colorPresets';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { elementSymbol } from '@/components/ui/nameSymbol';
import { useOriginSymbol } from '@/hooks/useOriginSymbol';
import { optionSymbol } from '@/utils/libraryRowContent';
import { classIcon, NumberEntry, TextEntry, type EditorForm } from './shared';

type Preset = (typeof COLOR_PRESETS)[number];

export interface ThemeColour {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  selected: Preset;
  isCustom: boolean;
  hex: string;
  has: boolean;
  pick: (preset: Preset) => void;
  /** A colour of one's own, from the picker or typed. */
  custom: (hex: string) => void;
  /** None of its own: the theme's. */
  clear: () => void;
}

export interface Pictures {
  /** A token picture can be uploaded here (not for a template). */
  allowed: boolean;
  portrait: string | undefined;
  token: string | null;
  portraitInputId: string;
  onPortrait: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onToken: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemovePortrait: () => void;
  onRemoveToken: () => void;
  /** The token picture becomes the player's own token. */
  personal: boolean;
}

interface Props {
  form: EditorForm;
  /** A stand-in edits: the name, class and level are shown, not offered. */
  standsIn: boolean;
  pictures: Pictures;
  colour: ThemeColour;
  onLevel: (level: number) => void;
  onLevelFocus: () => void;
  onLevelBlur: () => void;
  /** Without class, level, species and background, which have steps of their own (EditWindow). */
  brief?: boolean;
}

function Circle({ htmlFor, title, src, alt }: { htmlFor: string; title: string; src: string | null | undefined; alt: string }) {
  return (
    <label htmlFor={htmlFor} title={title} className="block cursor-pointer rounded-full peer-focus-visible:outline-2 peer-focus-visible:outline-brand">
      <div className={`grid h-24 w-24 place-items-center overflow-hidden rounded-full border-[1.5px] bg-surface-dark text-ink-muted ${src ? 'border-ink/18' : 'border-dashed border-ink/20'}`}>
        {src ? <img src={src} alt={alt} className="size-full object-cover" /> : <User aria-hidden="true" className="size-8" />}
      </div>
    </label>
  );
}

function Picture({ label, input, onChange, title, src, alt, children, notes }: {
  label: string; input: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; title: string; src: string | null | undefined; alt: string;
  children?: React.ReactNode; notes: React.ReactNode;
}) {
  return (
    <Block className="min-w-0 items-center">
      <FieldLabel as="div" className="justify-center!">{label}</FieldLabel>
      <div className="mx-auto w-24">
        <input id={input} type="file" accept="image/*" aria-label={title} onChange={onChange} className="peer sr-only" />
        <Circle htmlFor={input} title={title} src={src} alt={alt} />
        {children}
      </div>
      {notes}
    </Block>
  );
}

const RemovePicture = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <button type="button" onClick={onClick} className="mx-auto mt-1 flex min-h-11 items-center gap-1.5 text-sm whitespace-nowrap text-ink-muted hover:text-ink">
    <X aria-hidden="true" className="size-4 shrink-0" /> {children}
  </button>
);

export default function CharacterSection({ form, standsIn, pictures, colour, onLevel, onLevelFocus, onLevelBlur, brief }: Props) {
  const { data, errors, update, opened } = form;
  const id = useId();
  const words = originWords(form.library.edition);
  const current = colour.isCustom ? colour.hex : colour.selected.name;
  const origin = useOriginSymbol(form.campaignId);

  return (
    <>
      {pictures.allowed && (
        <div className="field-row grid grid-cols-2 gap-x-2">
          <Picture label="Portrait" input={pictures.portraitInputId} onChange={pictures.onPortrait} title="Choose a portrait" src={pictures.portrait} alt="Portrait"
            notes={<PortraitNotes error={errors.portrait} personal={false} errorClassName="hint mt-0! text-center text-sm! [&+*]:mt-3!" noteClassName="" />}>
            {pictures.portrait && <RemovePicture onClick={pictures.onRemovePortrait}>Remove portrait</RemovePicture>}
          </Picture>
          <Picture label="Token picture" input="token-upload" onChange={pictures.onToken} title="Choose a token picture" src={pictures.token} alt={data.characterName || 'Character'}
            notes={<PortraitNotes error={errors.tokenImage} personal={pictures.personal} errorClassName="hint mt-0! text-center text-sm! [&+*]:mt-3!" noteClassName="hint mt-0! text-center text-sm! text-ink-muted" />}>
            {pictures.token && <RemovePicture onClick={pictures.onRemoveToken}>Remove picture</RemovePicture>}
          </Picture>
        </div>
      )}
      {pictures.allowed && <CardPicture src={pictures.portrait || pictures.token} name={data.characterName || 'Character'} />}

      <TextEntry label="Name" id={`${id}-name`} aria-label="Character name" placeholder="Character Name" maxLength={SHEET_NAME_MAX} disabled={standsIn}
        value={data.characterName || ''} onChange={(value) => update('characterName', value)} error={errors.characterName}
        hint={standsIn ? 'The name, picture, class and level are for its own player.' : data.playerName ? `Player: ${data.playerName}` : undefined} />

      {!brief && (
        <>
          <div className="field-row grid grid-cols-2 gap-x-2">
            <TextEntry label="Class" id="fifth-edition-class" icon={classIcon(data.class)} placeholder="e.g. Fighter" maxLength={SHEET_SHORT_TEXT_MAX} disabled={standsIn}
              value={data.class || ''} onChange={(value) => update('class', value)} error={errors.class} />
            <EditorField label="Level" htmlFor="fifth-edition-level">
              <span className="contents" onFocus={onLevelFocus} onBlur={onLevelBlur}>
                <NumberField id="fifth-edition-level" min={1} max={20} fallback={1} value={data.level} onChange={onLevel} disabled={standsIn} aria-describedby={standsIn ? undefined : 'fifth-edition-level-hint'}
                  aria-invalid={errors.level ? true : undefined} className={cn(NUMBER_BOX, 'w-full', errors.level && 'border-danger-ink!')} />
              </span>
              {errors.level && <p className="text-sm leading-5 text-danger-ink">{errors.level}</p>}
              {!standsIn && data.level !== opened.level && opened.level > 0 && <BackTo to={opened.level} label="Level" onClick={() => onLevel(opened.level)} />}
            </EditorField>
            {!standsIn && <p id="fifth-edition-level-hint" className="col-span-2 mt-2 text-center text-sm leading-5 text-ink-muted">{data.classes?.length ? 'A new level here changes only the proficiency bonus.' : 'A new level here changes the proficiency bonus, and hit points and Hit Dice nobody typed.'} Level up does the rest.</p>}
          </div>
          <div className="field-row grid grid-cols-2 gap-x-2">
            <TextEntry label={words.One} id="fifth-edition-race" icon={<SymbolGlyph src={origin('species', data.race ?? '').src} className="block size-3.5" />} placeholder="e.g. Human" maxLength={SHEET_SHORT_TEXT_MAX}
              value={data.race || ''} onChange={(value) => update('race', value)} error={errors.race} />
            <TextEntry label="Background" id="fifth-edition-background" icon={<SymbolGlyph src={optionSymbol('background').src} className="block size-3.5" />} placeholder="e.g. Acolyte" maxLength={SHEET_SHORT_TEXT_MAX}
              value={data.background || ''} onChange={(value) => update('background', value)} />
          </div>
          {(['race', 'background'] as const).map((key) => !!opened[key] && data[key] !== opened[key] && (
            <BackTo key={key} to={opened[key]} label={key === 'race' ? words.One : 'Background'} onClick={() => update(key, opened[key])} />
          ))}
        </>
      )}
      <div className="field-row grid grid-cols-2 gap-x-2">
        <TextEntry label="Alignment" id="fifth-edition-alignment" placeholder="e.g. Lawful Good" maxLength={SHEET_SHORT_TEXT_MAX}
          value={data.alignment || ''} onChange={(value) => update('alignment', value)} />
        <NumberEntry label="Experience Points" icon={elementSymbol('xp')} id="fifth-edition-experience" min={0} fallback={0} value={data.experiencePoints ?? 0}
          onChange={(value) => update('experiencePoints', value)}>
          {(data.experiencePoints ?? 0) !== (opened.experiencePoints ?? 0) && (
            <BackTo to={opened.experiencePoints ?? 0} label="Experience Points" onClick={() => update('experiencePoints', opened.experiencePoints)} />
          )}
        </NumberEntry>
      </div>

      <EditorField label="Theme color">
        <button type="button" title="Change theme color" aria-label={`Theme color: ${colour.has ? current : 'Default'}`} aria-expanded={colour.open} onClick={() => colour.setOpen((open) => !open)}
          className={cn(FIELD_BOX, 'grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2')}>
          <Palette aria-hidden="true" className="size-4.5 text-ink-secondary" />
          <span className="[text-box:trim-both_cap_alphabetic]">{colour.has ? current : 'Default'}</span>
          {/* As a closed select shows it (fields-mid): the word on the box's own middle. */}
          <ChevronDown aria-hidden="true" className="-mr-1 size-4.5 justify-self-end text-ink-muted" />
        </button>
        {colour.has && <BackTo to="Default" label="Theme color" onClick={colour.clear} />}
        {colour.open && (
          <Block>
            <div className="grid grid-cols-2 gap-2">
              {COLOR_PRESETS.map((preset) => {
                const on = colour.has && !colour.isCustom && colour.selected.name === preset.name;
                return (
                  <button key={preset.name} type="button" aria-pressed={on} onClick={() => colour.pick(preset)}
                    className={cn('flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm', on ? 'border-brand bg-brand/15' : 'border-ink/20')}>
                    <span aria-hidden="true" className={`size-4 shrink-0 rounded-full bg-linear-to-r/srgb ${preset.from} ${preset.to}`} />
                    <span className="min-w-0 [text-box:trim-both_cap_alphabetic]">{preset.name}</span>
                  </button>
                );
              })}
            </div>
            <div className="field-row grid grid-cols-[2.75rem_1fr] gap-x-2">
              <input type="color" title="Pick a custom color" aria-label="Pick a custom color" value={colour.hex || '#b91c1c'}
                onChange={(e) => colour.custom(e.target.value)} className="h-11 w-11 cursor-pointer rounded-xl border border-ink/20 bg-surface-dark p-1" />
              <input type="text" aria-label="Custom color hex code" placeholder="#b91c1c" value={colour.hex}
                onChange={(e) => { if (e.target.value === '' || /^#[0-9A-Fa-f]{0,6}$/.test(e.target.value)) colour.custom(e.target.value); }}
                className={cn(FIELD_BOX, 'w-full')} />
            </div>
            <p className="hint text-center text-sm text-ink-muted">Enter hex code (e.g. #b91c1c)</p>
            {errors.themeColor && <p role="alert" className="text-center text-sm text-danger-ink">{errors.themeColor}</p>}
            {colour.isCustom && colour.hex && <p className="text-center text-sm text-ink-muted">Custom: {colour.hex}</p>}
          </Block>
        )}
      </EditorField>
    </>
  );
}
