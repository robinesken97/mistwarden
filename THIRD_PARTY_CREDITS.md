# Third-Party Credits

## Fonts

Mistwarden bundles the open-source fonts its font choices use, and each instance serves them itself: visitors' browsers do not fetch them from another site. The files are the [Google Fonts](https://fonts.google.com/) builds of each family, kept in `frontend/src/assets/fonts/`. All of them are licensed under the **SIL Open Font License 1.1** (OFL-1.1); each family's copyright notice and the full licence text are in [`frontend/src/assets/fonts/OFL.txt`](frontend/src/assets/fonts/OFL.txt) and in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

| Font | Designer | License |
|------|----------|---------|
| [Quicksand](https://fonts.google.com/specimen/Quicksand) | Andrew Paglinawan | OFL-1.1 |
| [Inter](https://fonts.google.com/specimen/Inter) | Rasmus Andersson | OFL-1.1 |
| [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono) | JetBrains | OFL-1.1 |
| [MedievalSharp](https://fonts.google.com/specimen/MedievalSharp) | Wojciech Kalinowski | OFL-1.1 |
| [Merriweather](https://fonts.google.com/specimen/Merriweather) | Sorkin Type | OFL-1.1 |
| [Playfair Display](https://fonts.google.com/specimen/Playfair+Display) | Claus Eggers Sorensen | OFL-1.1 |
| [Lora](https://fonts.google.com/specimen/Lora) | Cyreal | OFL-1.1 |
| [Poppins](https://fonts.google.com/specimen/Poppins) | Indian Type Foundry | OFL-1.1 |
| [Nunito](https://fonts.google.com/specimen/Nunito) | Vernon Adams et al. | OFL-1.1 |
| [Fira Code](https://fonts.google.com/specimen/Fira+Code) | Nikita Prokopov | OFL-1.1 |
| [Caveat](https://fonts.google.com/specimen/Caveat) | Impallari Type | OFL-1.1 |
| [Patrick Hand](https://fonts.google.com/specimen/Patrick+Hand) | Patrick Wagesreiter | OFL-1.1 |
| [Raleway](https://fonts.google.com/specimen/Raleway) | Multiple designers | OFL-1.1 |
| [Source Sans 3](https://fonts.google.com/specimen/Source+Sans+3) | Paul D. Hunt | OFL-1.1 |
| [Source Code Pro](https://fonts.google.com/specimen/Source+Code+Pro) | Paul D. Hunt | OFL-1.1 |
| [Cinzel](https://fonts.google.com/specimen/Cinzel) | Natanael Gama | OFL-1.1 |
| [EB Garamond](https://fonts.google.com/specimen/EB+Garamond) | Georg Duffner | OFL-1.1 |
| [UnifrakturMaguntia](https://fonts.google.com/specimen/UnifrakturMaguntia) | j. 'mach' wust | OFL-1.1 |
| [Crimson Text](https://fonts.google.com/specimen/Crimson+Text) | Sebastian Kosch | OFL-1.1 |

Comfortaa and Open Sans are named as fallbacks in the default font choice. They are not bundled, and are used only on a device that has them installed.

### SIL Open Font License 1.1

The SIL Open Font License (OFL) allows fonts to be used, studied, modified, and redistributed freely as long as they are not sold by themselves. The full licence text is in [`frontend/src/assets/fonts/OFL.txt`](frontend/src/assets/fonts/OFL.txt), and at https://scripts.sil.org/OFL.

## Game Content

Mistwarden contains game content, which it takes from CozyVTT: the sheets of its three game systems, the arithmetic they work out, and their example characters. An administrator can also import creature and spell data from the [Open5e](https://open5e.com/) SRD API into an instance's own database. The 5E content comes from the System Reference Document 5.1, under the Creative Commons Attribution 4.0 International License (CC BY 4.0), and the Fantasy d20 content from rules released under the ORC License. The Horror d100 sheet follows rules released under the ORC License too: its characteristics and their rolls, its derived attributes, its skills, its weapons table and most of its conditions are theirs, in Mistwarden's own words rather than the rules', as are the professions, weapons, wealth levels and equipment names its example characters use; its arrangement, its story notes and the boxes themselves are not from those rules. The licensed material is not offered under Mistwarden's AGPL-3.0 licence. [GAME_CONTENT_NOTICES.md](GAME_CONTENT_NOTICES.md) has each licence's notice and the credits it asks for, and the app shows them in **About Mistwarden**.

## Music

Mistwarden ships no music. The optional starter music pack ([DEPLOYMENT.md](docs/DEPLOYMENT.md#optional-starter-music-pack)) is downloaded from incompetech.com when an administrator runs its import, not shipped with the code: the repository holds only the list of tracks, `backend/src/scripts/starter-music.json`. Every track in it is by Kevin MacLeod, licensed under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/) (CC BY 4.0), as incompetech.com states for its catalog (checked 2026-12-05). The import stores each track's credit as its description, in the form incompetech.com asks for:

> Title Kevin MacLeod (incompetech.com) Licensed under Creative Commons: By Attribution 4.0 https://creativecommons.org/licenses/by/4.0/

with the track's title in place of *Title*.

## Icons

UI icons are provided by [Lucide](https://lucide.dev/), licensed under the ISC License (Copyright (c) Lucide Icons and Contributors). The icons Lucide derives from [Feather](https://github.com/feathericons/feather) are under the MIT License (Copyright (c) 2013-present Cole Bemis). The action symbols (`frontend/src/components/campaign/map/actionIconData.ts`) are Lucide path data (rabbit, arrow-big-left-dash, handshake, venetian-mask, bell-ring, binoculars, package-open, anchor, arrow-right-to-line, mountain-snow, waves-horizontal, siren, chevrons-down, shovel) redrawn on the app's glyph grid; Stand up is Mistwarden's own.

### Element symbols

The symbols of a few game elements (reaction, pointer, half damage, resisted, immune, vulnerable, the upcast slot, cloak, the DC target, dice set, languages) come from open icon sets and are drawn by one component, `frontend/src/components/ui/ElementIcon.tsx`. The Lucide ones are components of the `lucide-react` package above. The rest are path data in `frontend/src/components/campaign/map/elementIconData.ts`, scaled and re-centred on the app's glyph grid and otherwise unchanged. [game-icons.net](https://game-icons.net/) icons are licensed under the [Creative Commons Attribution 3.0 Unported License](https://creativecommons.org/licenses/by/3.0/) (CC BY 3.0); [Phosphor Icons](https://github.com/phosphor-icons/core) (Copyright (c) 2023 Phosphor Icons) and [Tabler Icons](https://github.com/tabler/tabler-icons) (Copyright (c) 2020-2026 Paweł Kuna) are MIT-licensed, with the notice in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

| Element | Icon | Credit |
|---------|------|--------|
| Reaction | riposte | Icons by Andy Meneely from game-icons.net, CC BY 3.0 |
| Half damage | half-heart | Icons by Lorc from game-icons.net, CC BY 3.0 |
| Cloak | cape | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| Dice set | dice-twenty-faces-twenty | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| Pointer | hand-pointing | Phosphor Icons, MIT |
| Resisted | barricade | Phosphor Icons, MIT |
| DC target | target-arrow | Tabler Icons, MIT |
| Immune, vulnerable, upcast slot, languages | ban, heart-crack, diamond-plus, languages | Lucide, ISC |

## Pictures

The pictures in the repository are Mistwarden's own work, except the dice below, which come from dicefont, and the token and Library symbols below, which come from game-icons.net where the table names an icon. The logo, the picture the app uses as its mascot and the app's icons are the Mistwarden lantern (drawn in `frontend/src/components/common/MistwardenArt.tsx`, 2026-11-24), which replaced CozyVTT's artwork. None came from a game publisher.

- `assets/default-logo.png` and `frontend/public/default-logo.png`: the logo
- `frontend/public/default-mascot.png`: the mascot
- `frontend/public/favicon.svg`, `frontend/public/favicon-32.png`, `frontend/public/favicon-192.png`, `frontend/public/icon-512.png` and `frontend/public/apple-touch-icon.png`: the app's icons, which a browser shows in a tab or on a home screen
- `backend/assets/practice/courtyard.png`, `backend/assets/practice/practice-notice.png`, `backend/assets/practice/wilds.png` and `backend/assets/practice/practice-sketch.png`: the practice campaign's maps and handouts, Mistwarden's own work, drawn as SVG by `backend/scripts/render-practice-pictures.js` (2026-11-28, 2026-12-04); `backend/assets/practice/practice-handbook.md`, its sample document, Mistwarden's own text (2026-12-04)
- `frontend/src/components/sheet/tab-sheet/fight/sword.svg`: the `sword` icon of [Lucide](https://lucide.dev/) (ISC License, the `lucide-react` package above), with a thinner stroke, 1.6 px at any size
- `frontend/src/components/sheet/tab-sheet/fight/fangs.svg` (fangs, Icons by Skoll) and `frontend/src/components/sheet/tab-sheet/fight/claw-slashes.svg` (claw-slashes, Icons by Lorc): from game-icons.net, CC BY 3.0, the background removed (2026-12-23)
- `frontend/src/components/sheet/tab-sheet/fight/horseshoe.svg` (horseshoe, Icons by Delapouite), `frontend/src/components/sheet/tab-sheet/fight/reptile-tail.svg` (reptile-tail, Icons by Delapouite) and `frontend/src/components/sheet/tab-sheet/fight/bull-horns.svg` (bull-horns, Icons by Lorc): from game-icons.net, CC BY 3.0, the background removed (2026-12-25)
- `docs/images/lantern-dark.webp`, `docs/images/lantern-light.webp`: the logo of `assets/default-logo.png` on a patch in GitHub's page colour, written by `scripts/readme-pictures.mjs` (2026-12-26)
- `docs/images/space-1.svg`, `docs/images/space-20.svg`, `docs/images/space-48.svg`, `docs/images/space-54.svg`, `docs/images/space-55.svg`, `docs/images/space-85.svg`, `docs/images/space-145.svg`, `docs/images/space-196.svg`: empty pictures that hold the README's descriptions in the middle beside its pictures, made for Mistwarden (2026-12-26)
- `docs/images/table.webp`, `docs/images/map.webp`, `docs/images/aim.webp`, `docs/images/log.webp`, `docs/images/sheet.webp`, `docs/images/builder.webp`, `docs/images/print.webp`, `docs/images/books.webp`, `docs/images/devices.webp`: the README's pictures, screenshots of Mistwarden's development pages (`map.webp` and `aim.webp` are animations of them) with invented and SRD 5.1 names (2026-12-26, taken by `scripts/readme-pictures.mjs`), with the battle map `frontend/src/pages/dev/themes/inn.webp`, Mistwarden's own work, drawn on a canvas by `inn.draw.mjs` beside it (2026-12-26); the token and other symbols in them are credited in this file, the SRD 5.1 material in [GAME_CONTENT_NOTICES.md](GAME_CONTENT_NOTICES.md)
- `docs/mockups/gm-overview/current-390.png`, `docs/mockups/gm-overview/current-820.png`, `docs/mockups/gm-overview/current-1440.png`, `docs/mockups/gm-overview/mockup-390.png`, `docs/mockups/gm-overview/mockup-820.png`, `docs/mockups/gm-overview/mockup-1440.png`, `docs/mockups/gm-overview/built-390.png`, `docs/mockups/gm-overview/built-1440.png`, `docs/mockups/gm-overview/built-points-390.png` and `docs/mockups/gm-overview/built-points-1440.png`: screenshots of the Party overview (`GmCharacterOverviewModal`) and of its mockup `docs/mockups/gm-overview.html`, Mistwarden's own work (2026-12-12), with invented characters, SRD 5.1 classes and conditions, credited in [GAME_CONTENT_NOTICES.md](GAME_CONTENT_NOTICES.md)
- `frontend/src/pages/dev/themes/dungeon.svg` and `frontend/src/pages/dev/themes/meadow.svg`: the dungeon and meadow grounds of the theme check page `/dev/themes-table` (development builds only), plain shapes drawn as SVG, Mistwarden's own work (2026-12-20)
- `frontend/src/pages/dev/themes/valley.webp`: the sample travel map of the same page, Mistwarden's own work (2027-01-01), drawn by `valley.draw.mjs` beside it; `frontend/src/pages/dev/themes/valley-castle.webp`, `frontend/src/pages/dev/themes/valley-mill.webp`, `frontend/src/pages/dev/themes/valley-stones.webp` and `frontend/src/pages/dev/themes/valley-village.webp` are its places, cut out of it
- `frontend/src/pages/dev/tokenArt/beast.webp`, `frontend/src/pages/dev/tokenArt/captain.webp`, `frontend/src/pages/dev/tokenArt/chest.webp`, `frontend/src/pages/dev/tokenArt/dragon.webp`, `frontend/src/pages/dev/tokenArt/figure.webp`, `frontend/src/pages/dev/tokenArt/goblin.webp`, `frontend/src/pages/dev/tokenArt/guard.webp`, `frontend/src/pages/dev/tokenArt/hooded.webp`, `frontend/src/pages/dev/tokenArt/owl.webp`, `frontend/src/pages/dev/tokenArt/round.webp`, `frontend/src/pages/dev/tokenArt/shade.webp`, `frontend/src/pages/dev/tokenArt/spider.webp` and `frontend/src/pages/dev/tokenArt/wolf.webp`: the sample token pictures of the check page `/dev/token-portrait` (development builds only), Mistwarden's own work, drawn as SVG by `draw.mjs` beside them (2027-01-01)
- `frontend/src/components/ui/SmiteIcon.tsx`: the winged sword of a smite with its chevrons and star, Mistwarden's own drawing (2026-12-21), written as SVG in the component; its damage-type signs are the app's own damage symbols

### Dice

The dice on roll buttons, in rows and beside a roll (`frontend/src/assets/dice/`, drawn by `components/ui/DieButton.tsx` and `components/ui/RolledDie.tsx`) come from [dicefont](https://github.com/fponticelli/dicefont) by Franco Ponticelli, licensed under the [Creative Commons Attribution 3.0 Unported License](https://creativecommons.org/licenses/by/3.0/) (CC BY 3.0). Changed: drawn in the text's colour (`currentColor`), brought to one scale, each die centred on its drawing, and the small versions (`dN-klein.svg`) with heavier lines and no number.

- d4: `frontend/src/assets/dice/d4-1.svg`, `frontend/src/assets/dice/d4-2.svg`, `frontend/src/assets/dice/d4-3.svg`, `frontend/src/assets/dice/d4-4.svg`, `frontend/src/assets/dice/d4-klein.svg`
- d6: `frontend/src/assets/dice/d6-1.svg`, `frontend/src/assets/dice/d6-2.svg`, `frontend/src/assets/dice/d6-3.svg`, `frontend/src/assets/dice/d6-4.svg`, `frontend/src/assets/dice/d6-5.svg`, `frontend/src/assets/dice/d6-6.svg`, `frontend/src/assets/dice/d6-klein.svg`
- d8: `frontend/src/assets/dice/d8-1.svg`, `frontend/src/assets/dice/d8-2.svg`, `frontend/src/assets/dice/d8-3.svg`, `frontend/src/assets/dice/d8-4.svg`, `frontend/src/assets/dice/d8-5.svg`, `frontend/src/assets/dice/d8-6.svg`, `frontend/src/assets/dice/d8-7.svg`, `frontend/src/assets/dice/d8-8.svg`, `frontend/src/assets/dice/d8-klein.svg`
- d10: `frontend/src/assets/dice/d10-0.svg`, `frontend/src/assets/dice/d10-1.svg`, `frontend/src/assets/dice/d10-2.svg`, `frontend/src/assets/dice/d10-3.svg`, `frontend/src/assets/dice/d10-4.svg`, `frontend/src/assets/dice/d10-5.svg`, `frontend/src/assets/dice/d10-6.svg`, `frontend/src/assets/dice/d10-7.svg`, `frontend/src/assets/dice/d10-8.svg`, `frontend/src/assets/dice/d10-9.svg`, `frontend/src/assets/dice/d10-10.svg`, `frontend/src/assets/dice/d10-klein.svg`
- d12: `frontend/src/assets/dice/d12-1.svg`, `frontend/src/assets/dice/d12-2.svg`, `frontend/src/assets/dice/d12-3.svg`, `frontend/src/assets/dice/d12-4.svg`, `frontend/src/assets/dice/d12-5.svg`, `frontend/src/assets/dice/d12-6.svg`, `frontend/src/assets/dice/d12-7.svg`, `frontend/src/assets/dice/d12-8.svg`, `frontend/src/assets/dice/d12-9.svg`, `frontend/src/assets/dice/d12-10.svg`, `frontend/src/assets/dice/d12-11.svg`, `frontend/src/assets/dice/d12-12.svg`, `frontend/src/assets/dice/d12-klein.svg`
- d20: `frontend/src/assets/dice/d20-1.svg`, `frontend/src/assets/dice/d20-2.svg`, `frontend/src/assets/dice/d20-3.svg`, `frontend/src/assets/dice/d20-4.svg`, `frontend/src/assets/dice/d20-5.svg`, `frontend/src/assets/dice/d20-6.svg`, `frontend/src/assets/dice/d20-7.svg`, `frontend/src/assets/dice/d20-8.svg`, `frontend/src/assets/dice/d20-9.svg`, `frontend/src/assets/dice/d20-10.svg`, `frontend/src/assets/dice/d20-11.svg`, `frontend/src/assets/dice/d20-12.svg`, `frontend/src/assets/dice/d20-13.svg`, `frontend/src/assets/dice/d20-14.svg`, `frontend/src/assets/dice/d20-15.svg`, `frontend/src/assets/dice/d20-16.svg`, `frontend/src/assets/dice/d20-17.svg`, `frontend/src/assets/dice/d20-18.svg`, `frontend/src/assets/dice/d20-19.svg`, `frontend/src/assets/dice/d20-20.svg`, `frontend/src/assets/dice/d20-klein.svg`

### Token symbols

A token with no picture is drawn as a symbol for its creature type or class. Where the table names no other source, the symbols are from [game-icons.net](https://game-icons.net/), licensed under the [Creative Commons Attribution 3.0 Unported License](https://creativecommons.org/licenses/by/3.0/) (CC BY 3.0). Each file is the white-on-transparent download of the icon named beside it, renamed for what it stands for; the only change is a width and height of 512 added to its `<svg>` tag, so a canvas draws it at a known size.

| File | Icon | Credit |
|------|------|--------|
| `frontend/src/assets/token-icons/aberration.svg` | tentacle-strike | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/beast.svg` | wolf-head | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/celestial.svg` | angel-wings | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/construct.svg` | robot-golem | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/dragon.svg` | dragon-head | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/elemental.svg` | fire-ring | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/fey.svg` | fairy | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/fiend.svg` | imp-laugh | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/giant.svg` | giant | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/humanoid.svg` | cowled | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/monstrosity.svg` | spiked-tentacle | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/ooze.svg` | slime | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/plant.svg` | oak | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/undead.svg` | skull-crossed-bones | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/barbarian.svg` | barbarian | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/bard.svg` | lyre | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/cleric.svg` | – | Mistwarden's own drawing (2026-12-15) |
| `frontend/src/assets/token-icons/druid.svg` | – | Mistwarden's own drawing (2026-12-15) |
| `frontend/src/assets/token-icons/fighter.svg` | crossed-swords | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/monk.svg` | meditation | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/paladin.svg` | – | Mistwarden's own drawing (2026-12-15) |
| `frontend/src/assets/token-icons/ranger.svg` | high-shot | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/rogue.svg` | – | Mistwarden's own drawing (2026-12-15) |
| `frontend/src/assets/token-icons/sorcerer.svg` | magic-swirl | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/warlock.svg` | – | Mistwarden's own drawing (2026-12-15) |
| `frontend/src/assets/token-icons/wizard.svg` | wizard-staff | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/person.svg` | person | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/token-icons/party.svg` | users | [Lucide](https://lucide.dev/), ISC License, white with a wider stroke |

### Library symbols

In the Library, a spell is drawn with a symbol of its own where it has one (the `glyph-` files, named for the picture), else one for what it does (healing: a cross), else one for its school, and an item with one for its kind (`spell.svg` and `item.svg` for any other), and an option of the Options tab (species, class, background, feat, condition) with its own (a class has one of the `class-` symbols, named for the picture; `class-swords.svg` is `option-class.svg` again; an SRD species has its `species-` drawing, and a feat the drawing of its kind, `feat-`, or one of the item and spell drawings), on the same disc as a token's symbol. They are from [game-icons.net](https://game-icons.net/) under the same licence (CC BY 3.0), downloaded and changed as the token symbols above (2026-12-05).

| File | Icon | Credit |
|------|------|--------|
| `frontend/src/assets/library-icons/class-cleric.svg` | – | Mistwarden's own drawing (2026-12-15), the class's token symbol |
| `frontend/src/assets/library-icons/class-druid.svg` | – | Mistwarden's own drawing (2026-12-15), the class's token symbol |
| `frontend/src/assets/library-icons/class-paladin.svg` | – | Mistwarden's own drawing (2026-12-15), the class's token symbol |
| `frontend/src/assets/library-icons/class-rogue.svg` | – | Mistwarden's own drawing (2026-12-15), the class's token symbol |
| `frontend/src/assets/library-icons/class-warlock.svg` | – | Mistwarden's own drawing (2026-12-15), the class's token symbol |
| `frontend/src/assets/library-icons/class-axe.svg` | battle-axe | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-book.svg` | open-book | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-bow.svg` | bow-arrow | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-dagger.svg` | daggers | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-fist.svg` | fist | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-flame.svg` | fire-silhouette | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-gear.svg` | cog | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-hat.svg` | pointy-hat | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-leaf.svg` | oak-leaf | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-harp.svg` | harp | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-shield.svg` | templar-shield | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-sigil.svg` | holy-symbol | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-swords.svg` | crossed-swords | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/class-tentacles.svg` | tentacles-skull | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/spell-abjuration.svg` | magic-shield | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/spell-conjuration.svg` | magic-portal | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/spell-divination.svg` | crystal-ball | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/spell-enchantment.svg` | spiral-bloom | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/spell-evocation.svg` | fireball | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/spell-illusion.svg` | domino-mask | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/spell-necromancy.svg` | death-skull | Icons by Sbed from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/spell-transmutation.svg` | cauldron | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/spell.svg` | sparkles | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-fire-bomb.svg` | fire-bomb | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-fire-ray.svg` | fire-ray | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-hand-bandage.svg` | hand-bandage | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-healing.svg` | healing | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-health-increase.svg` | health-increase | Icons by Sbed from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-hospital-cross.svg` | hospital-cross | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-arrow-cluster.svg` | arrow-cluster | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-energy-shield.svg` | energy-shield | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-robe.svg` | robe | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-imprisoned.svg` | imprisoned | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-lightning-branches.svg` | lightning-branches | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-laser-precision.svg` | laser-precision | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-prayer.svg` | prayer | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-cancel.svg` | cancel | Icons by Sbed from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-teleport.svg` | teleport | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-night-sleep.svg` | night-sleep | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-sonic-shout.svg` | sonic-shout | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-rune-sword.svg` | rune-sword | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-moon.svg` | moon | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-ice-bolt.svg` | ice-bolt | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-heart-wings.svg` | heart-wings | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-heart-beats.svg` | heart-beats | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-heart-shield.svg` | heart-shield | Icons by Delapouite from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/glyph-angel-outfit.svg` | angel-outfit | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-sunbeams.svg` | sunbeams | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-eclipse.svg` | eclipse | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-invisible-face.svg` | invisible-face | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-lotus.svg` | lotus | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-armor.svg` | breastplate | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-gear.svg` | knapsack | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-mount.svg` | horse-head | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-potion.svg` | potion-ball | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-ring.svg` | ring | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-rod.svg` | crystal-wand | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-scroll.svg` | scroll-unfurled | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-shield.svg` | checked-shield | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-staff.svg` | wizard-staff | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-tool.svg` | toolbox | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-trade.svg` | two-coins | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-vehicle.svg` | old-wagon | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-wand.svg` | fairy-wand | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-weapon.svg` | broadsword | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-wondrous.svg` | magic-lamp | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-abacus.svg` | abacus | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-anvil-impact.svg` | anvil-impact | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-arrow-cluster.svg` | arrow-cluster | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-bagpipes.svg` | bagpipes | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-barrel.svg` | barrel | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-basket.svg` | basket | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-beer-stein.svg` | beer-stein | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-blanket.svg` | blanket | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-bo.svg` | bo | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-book-cover.svg` | book-cover | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-caltrops.svg` | caltrops | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-camp-cooking-pot.svg` | camp-cooking-pot | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-campfire.svg` | campfire | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-camping-tent.svg` | camping-tent | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-candles.svg` | candles | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-card-random.svg` | card-random | Icons by Faithtoken from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-chest.svg` | chest | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-claw-hammer.svg` | claw-hammer | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-cloak.svg` | cloak | Icons by Lucas from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-compass.svg` | compass | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-crowbar.svg` | crowbar | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-crystal-ball.svg` | crystal-ball | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-domino-mask.svg` | domino-mask | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-drum.svg` | drum | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-empty-wood-bucket.svg` | empty-wood-bucket | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-first-aid-kit.svg` | first-aid-kit | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-fishing-pole.svg` | fishing-pole | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-flute.svg` | flute | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-gears.svg` | gears | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-grapple.svg` | grapple | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-guitar.svg` | guitar | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-hand-saw.svg` | hand-saw | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-herbs-bundle.svg` | herbs-bundle | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-holy-grail.svg` | holy-grail | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-hourglass.svg` | hourglass | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-hunting-horn.svg` | hunting-horn | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-jug.svg` | jug | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-key.svg` | key | Icons by Sbed from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-knot.svg` | knot | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-ladder.svg` | ladder | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-lantern.svg` | lantern | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-lockpicks.svg` | lockpicks | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-lyre.svg` | lyre | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-magnifying-glass.svg` | magnifying-glass | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-manacles.svg` | manacles | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-marbles.svg` | marbles | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-meal.svg` | meal | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-mirror-mirror.svg` | mirror-mirror | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-nails.svg` | nails | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-padlock.svg` | padlock | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-paint-brush.svg` | paint-brush | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-poison-bottle.svg` | poison-bottle | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-pouch-with-beads.svg` | pouch-with-beads | Icons by Seregacthtuf from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-quill-ink.svg` | quill-ink | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-quiver.svg` | quiver | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-ringing-bell.svg` | ringing-bell | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-rolled-cloth.svg` | rolled-cloth | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-rolling-dices.svg` | rolling-dices | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-scales.svg` | scales | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-school-bag.svg` | school-bag | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-sewing-needle.svg` | sewing-needle | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-shirt.svg` | shirt | Icons by Lucas from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-soap.svg` | soap | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-spade.svg` | spade | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-spyglass.svg` | spyglass | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-square-bottle.svg` | square-bottle | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-torch.svg` | torch | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-trowel.svg` | trowel | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-war-pick.svg` | war-pick | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-water-flask.svg` | water-flask | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-wax-seal.svg` | wax-seal | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/gear-whistle.svg` | whistle | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item.svg` | swap-bag | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/option-background.svg` | scroll-text | [Lucide](https://lucide.dev/), ISC License, white with a thinner stroke |
| `frontend/src/assets/library-icons/option-class.svg` | crossed-swords | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/option-meal.svg` | meal | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/option-water-flask.svg` | water-flask | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/option-condition.svg` | heart-beats | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/option-feat.svg` | laurel-crown | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/option-species.svg` | woman-elf-face | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/species-dwarf.svg` | dwarf-face | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/species-elf.svg` | fruit-tree | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/species-halfling.svg` | clover | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/species-human.svg` | compass | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/species-dragonborn.svg` | double-dragon | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/species-gnome.svg` | gears | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/species-half-elf.svg` | linked-rings | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/species-half-orc.svg` | muscle-up | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/species-tiefling.svg` | ram-profile | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/feat-skill.svg` | tinker | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/feat-body.svg` | biceps | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/feat-mind.svg` | brain | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/feat-luck.svg` | rolling-dices | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/feat-movement.svg` | run | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/item-bow.svg` | bow-arrow | Icons by Delapouite from game-icons.net, CC BY 3.0, lines thickened and re-centred |
| `frontend/src/assets/library-icons/weapon-ammunition.svg` | – | Mistwarden's own drawing (2026-12-21) |
| `frontend/src/assets/library-icons/weapon-one-handed.svg` | sword-brandish | Icons by Delapouite from game-icons.net, CC BY 3.0, changed: background removed (2026-12-27) |
| `frontend/src/assets/library-icons/weapon-two-handed.svg` | two-handed-sword | by Akaru44, shared in [game-icons/icons issue 635](https://github.com/game-icons/icons/issues/635) and offered to game-icons.net in [pull request 863](https://github.com/game-icons/icons/pull/863) (not merged there); used with credit, removed on request |

### Choice symbols

The options of a class feature's choice (Fighting Style, Eldritch Invocations, Pact Boon, Metamagic, Favored Enemy, Natural Explorer) have a symbol of their own on the same disc (`frontend/src/utils/optionIcons.ts`). Those named `choice-` are from [game-icons.net](https://game-icons.net/) under the same licence (CC BY 3.0), downloaded and changed as the symbols above (2026-12-19): the black background square is removed and a width and height of 512 added to the `<svg>` tag; where a table row says re-centred, the `viewBox` is also shifted so the drawing's ink sits in the middle of the disc. The two `glyph-` files are the spell drawings of the spell-icon set, unchanged. Twinned Spell uses Lucide's `copy-plus` (ISC, above), and the ten dragons use the app's own damage symbols; a spell's option shows its school's symbol (above).

| File | Icon | Credit |
|------|------|--------|
| `frontend/src/assets/library-icons/choice-all-seeing-eye.svg` | all-seeing-eye | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-angel-outfit.svg` | angel-outfit | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-archery-target.svg` | archery-target | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-armor-vest.svg` | armor-vest | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-barbed-spear.svg` | barbed-spear | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-blade-bite.svg` | blade-bite | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-broken-shield.svg` | broken-shield | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-burning-eye.svg` | burning-eye | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-carnival-mask.svg` | carnival-mask | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-chameleon-glyph.svg` | chameleon-glyph | Icons by DarkZaitzev from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-chat-bubble.svg` | chat-bubble | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-chisel.svg` | chisel | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-cowled.svg` | cowled | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-crossed-sabres.svg` | crossed-sabres | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-cursed-star.svg` | cursed-star | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-desert.svg` | desert | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-dice-fire.svg` | dice-fire | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-drama-masks.svg` | drama-masks | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-eyestalk.svg` | eyestalk | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-face-to-face.svg` | face-to-face | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-fairy.svg` | fairy | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-feather.svg` | feather | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-fire-ring.svg` | fire-ring | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-frog.svg` | frog | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-giant.svg` | giant | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-heart-bottle.svg` | heart-bottle | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-heart-shield.svg` | heart-shield | Icons by Delapouite from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-high-grass.svg` | high-grass | Icons by Delapouite from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-hourglass.svg` | hourglass | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-imp-laugh.svg` | imp-laugh | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-imp.svg` | imp | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-jump-across.svg` | jump-across | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-lighthouse.svg` | lighthouse | Icons by Delapouite from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-mirror-mirror.svg` | mirror-mirror | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-mountains.svg` | mountains | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-parrot-head.svg` | parrot-head | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-pine-tree.svg` | pine-tree | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-psychic-waves.svg` | psychic-waves | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-relic-blade.svg` | relic-blade | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-robot-golem.svg` | robot-golem | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-screaming.svg` | screaming | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-secret-book.svg` | secret-book | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-shadow-follower.svg` | shadow-follower | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-shield-opposition.svg` | shield-opposition | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-shouting.svg` | shouting | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-skull-crossed-bones.svg` | skull-crossed-bones | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-slime.svg` | slime | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-snail.svg` | snail | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-snowflake-1.svg` | snowflake-1 | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-speaker-off.svg` | speaker-off | Icons by Delapouite from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-spectacles.svg` | spectacles | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-spell-book.svg` | spell-book | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-spiked-dragon-head.svg` | spiked-dragon-head | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-spiked-tentacle.svg` | spiked-tentacle | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-spiky-explosion.svg` | spiky-explosion | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-stopwatch.svg` | stopwatch | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-sword-brandish.svg` | sword-brandish | Icons by Delapouite from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-sword-spin.svg` | sword-spin | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-telescope.svg` | telescope | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-tombstone.svg` | tombstone | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-venus-flytrap.svg` | venus-flytrap | Icons by Caro Asercion from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/choice-warhammer.svg` | warhammer | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-warlock-eye.svg` | warlock-eye | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/choice-wolf-head.svg` | wolf-head | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-imprisoned.svg` | imprisoned | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-robe.svg` | robe | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-fire-spell-cast.svg` | fire-spell-cast | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-burning-meteor.svg` | burning-meteor | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-lightning-storm.svg` | lightning-storm | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-frozen-arrow.svg` | frozen-arrow | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-disintegrate.svg` | disintegrate | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-bird-cage.svg` | bird-cage | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-three-burning-balls.svg` | three-burning-balls | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-aura.svg` | aura | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-fire-wave.svg` | fire-wave | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-time-bomb.svg` | time-bomb | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-fire-shield.svg` | fire-shield | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-wildfires.svg` | wildfires | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/glyph-energy-sword.svg` | energy-sword | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-fire-zone.svg` | fire-zone | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-anvil-impact.svg` | anvil-impact | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/glyph-devil-mask.svg` | devil-mask | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-smoking-volcano.svg` | smoking-volcano | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-fragmented-meteor.svg` | fragmented-meteor | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-firewall.svg` | firewall | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-winged-sword.svg` | winged-sword | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-falling-star.svg` | falling-star | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-candle-light.svg` | candle-light | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-spectre.svg` | spectre | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-sun-spear.svg` | sun-spear | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-heraldic-sun.svg` | heraldic-sun | Icons by Caro Asercion from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-ice-spell-cast.svg` | ice-spell-cast | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-frozen-ring.svg` | frozen-ring | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-frozen-block.svg` | frozen-block | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-lightning-trio.svg` | lightning-trio | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-bolt-spell-cast.svg` | bolt-spell-cast | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-voodoo-doll.svg` | voodoo-doll | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-dead-wood.svg` | dead-wood | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-skeletal-hand.svg` | skeletal-hand | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-death-zone.svg` | death-zone | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-pointing.svg` | pointing | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/glyph-broken-heart.svg` | broken-heart | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-ragged-wound.svg` | ragged-wound | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-heart-drop.svg` | heart-drop | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-dunce-cap.svg` | dunce-cap | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-grim-reaper.svg` | grim-reaper | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-jester-hat.svg` | jester-hat | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-evil-eyes.svg` | evil-eyes | Icons by Skoll from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-supersonic-arrow.svg` | supersonic-arrow | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-water-splash.svg` | water-splash | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-gas-mask.svg` | gas-mask | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-snake-tongue.svg` | snake-tongue | Icons by Delapouite from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-shattered-glass.svg` | shattered-glass | Icons by Lorc from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/glyph-spiky-pit.svg` | spiky-pit | Icons by Delapouite from game-icons.net, CC BY 3.0, re-centred |
| `frontend/src/assets/library-icons/glyph-crown-of-thorns.svg` | crown-of-thorns | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-circular-sawblade.svg` | circular-sawblade | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-curled-tentacle.svg` | curled-tentacle | Icons by Lorc from game-icons.net, CC BY 3.0 |
| `frontend/src/assets/library-icons/glyph-earth-crack.svg` | earth-crack | Icons by Lorc from game-icons.net, CC BY 3.0 |

## Campaign Export/Import Libraries

| Package | Purpose | License |
|---------|---------|---------|
| [yazl](https://github.com/thejoshwolfe/yazl) | Writes the ZIP archives of campaign exports and instance backups; it brings one package, buffer-crc32 (MIT) | MIT |
| [yauzl](https://github.com/thejoshwolfe/yauzl) | Reads the ZIP archives a campaign import or a backup restore is given; it brings one package, pend (MIT) | MIT |
| [file-type](https://github.com/sindresorhus/file-type) | Magic byte detection for asset file validation | MIT |

## Core Application Libraries

Mistwarden is built on widely-used open-source libraries distributed under permissive licenses (MIT, ISC, and Apache-2.0). Two sets of packages come with other licences, unmodified: libvips, the image library inside the prebuilt binaries that sharp loads (LGPL-3.0-or-later), and a few packages the Prisma command-line tool brings into the backend image (EPL-2.0 and the Unlicense). [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) names them. This is not an exhaustive list: the complete dependency tree and each package's license are recorded in `backend/package-lock.json` and `frontend/package-lock.json`.

| Package | Purpose | License |
|---------|---------|---------|
| [React](https://react.dev/) | Frontend UI library | MIT |
| [React Router](https://reactrouter.com/) | Moves between the app's pages (8.x) | MIT |
| [Vite](https://vitejs.dev/) | Frontend build tooling | MIT |
| [Tailwind CSS](https://tailwindcss.com/) | The app's styles, built into its stylesheet (4.x) | MIT |
| [Playwright](https://playwright.dev/) | Browser smoke tests, for development only; not part of an instance | Apache-2.0 |
| [Zustand](https://github.com/pmndrs/zustand) | Live session state store | MIT |
| [TanStack Query](https://tanstack.com/query) | REST data fetching / caching | MIT |
| [Framer Motion](https://motion.dev/) | Animations | MIT |
| [react-markdown](https://github.com/remarkjs/react-markdown) | Renders personal notes and documents written in Markdown | MIT |
| [remark-gfm](https://github.com/remarkjs/remark-gfm) | Tables, strikethrough, task lists and autolinks in that Markdown | MIT |
| [remark-breaks](https://github.com/remarkjs/remark-breaks) | A single newline as a line break in that Markdown | MIT |
| [Express](https://expressjs.com/) | Backend HTTP framework | MIT |
| [Multer](https://github.com/expressjs/multer) | Reads uploaded files and forms on the backend | MIT |
| [Prisma](https://www.prisma.io/) | Database ORM (7.x) and the tool that applies database migrations, with `@prisma/adapter-pg`, which connects it through the `pg` driver, also Apache-2.0 | Apache-2.0 |
| [Socket.IO](https://socket.io/) | Real-time WebSocket transport | MIT |
| [Zod](https://zod.dev/) | Runtime validation | MIT |
| [otplib](https://github.com/yeojz/otplib) | Authenticator (two-factor) codes, with its `@otplib/*` parts and the `@noble/hashes` and `@scure/base` they use, all MIT | MIT |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | Fills the instance's fillable character sheet form PDF in the browser, loaded only when a form is filled, and checks an uploaded form on the backend; it brings @pdf-lib/standard-fonts, @pdf-lib/upng (MIT), pako (MIT AND Zlib) and tslib (0BSD) | MIT |
| [sharp](https://github.com/lovell/sharp) | Picture thumbnails, and picture sizes for Universal VTT export | Apache-2.0 |

The tools that only build or test the app include [Lightning CSS](https://lightningcss.dev/), which Tailwind CSS and Vite use to build and minify the stylesheet, under the Mozilla Public License 2.0 (MPL-2.0), and caniuse-lite, the browser-support data from [Can I Use](https://caniuse.com/) that the linter's React Hooks rules bring in through Babel, under the Creative Commons Attribution 4.0 International License (CC-BY-4.0). Both are used unmodified while the app is built or tested, and none of their code or data is part of an instance.
