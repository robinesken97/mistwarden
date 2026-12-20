// Shared UI primitives — see individual files for usage notes.
export { default as Button, type ButtonProps, type ButtonVariant } from './Button';
export { default as Modal, DIALOG_ACTIONS, SCROLL_TO_EDGE, type ModalProps, type ModalSize } from './Modal';
export { default as SlideOver, SlideOverTitle, SlideOverClose, SlideOverHeader, useSlideOverTitleId, type SlideOverProps } from './SlideOver';
export { default as FloatingLayer, type FloatingLayerProps } from './FloatingLayer';
export { Input, Textarea, Select, type InputProps, type SelectProps } from './Input';
export { default as Field, type FieldProps, type FieldControlProps } from './Field';
export { default as CheckChip, type CheckChipProps, type CheckChipTone } from './CheckChip';
export { default as Tooltip, type TooltipProps } from './Tooltip';
export { DieButton, DieIcon, DIE_GLYPHS, type DieIconProps } from './DieButton';
export { default as RollEntry, type RollEntryProps } from './RollEntry';
export { default as GlyphIcon, type GlyphIconProps } from './GlyphIcon';
export { default as DamageTypeIcon, DAMAGE_GLYPHS, DAMAGE_COLOUR, damageTypeName, type DamageTypeIconProps } from './DamageTypeIcon';
export { default as DamageTypeSelect, type DamageTypeSelectProps } from './DamageTypeSelect';
export { default as StateIcon, type StateIconProps } from './StateIcon';
export { default as Price, CoinIcon, COIN_NAMES, type Coin, type PriceProps } from './Price';
export { default as QuantitySelect, type QuantitySelectProps } from './QuantitySelect';
export { default as AutomationHint, type AutomationHintProps } from './AutomationHint';
export { default as IconButton, type IconButtonProps, type IconButtonTone } from './IconButton';
export { PanelHeader, SectionHeader, type PanelHeaderProps, type SectionHeaderProps } from './PanelHeader';
export { default as ListRow, type ListRowProps } from './ListRow';
export { default as StatusPill, type StatusPillProps, type StatusPillTone } from './StatusPill';
export { SettingsPage, SettingsCard, SettingsRow, SettingsSegRow, SettingsSplitRow, SettingsField, OnOff, PAGE_PAD, CAP, EX, FIELD, type SettingsTab } from './SettingsBlocks';
export { Block, BlockHeader, BlockStack, Hint, type BlockHeaderProps } from './Block';
export { FeedLine, Who, What, type FeedLineProps } from './FeedLine';
// EffectRow is not in this barrel: it pulls in campaign/LibraryRow (react-query), which pages that mock react-query cannot load. Import '@/components/ui/EffectRow'.
export { default as LibraryField, type LibraryFieldProps } from './LibraryField';
export { default as PromptCard, type PromptCardProps, type PromptAction } from './PromptCard';
export { default as TitleTile, type TitleTileProps } from './TitleTile';
