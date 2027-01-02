# Game content notices

The game rules Mistwarden uses, the licences they are under, and the credits those licences ask for. Mistwarden is based on [CozyVTT](https://github.com/CheekyChinchilla/CozyVTT) by CheekyChinchilla (AGPL-3.0), and its game content comes from CozyVTT. The app shows the same credits in **About Mistwarden**, which opens from the dashboard, the profile page, the sign-in page and a campaign's **Campaign Info** panel (see [Credits](docs/USER_GUIDE.md#credits)).

## What game content Mistwarden contains

- **Sheet layouts and arithmetic for three game systems:** 5E (SRD 5.1), Fantasy d20 (ORC) and Horror d100. What each one takes from its open rules is set out under its name below.
- **Example characters** for each system: the ready-made characters the app offers and the files in `Examples/`. Their rules names come from the open rules, and their descriptions are CozyVTT's and Mistwarden's own words.
- **Creatures, spells, classes, character options and items an administrator imports** into the Creature Library, the Spell Library, the class library (classes, species, backgrounds, feats) and the Item Library (weapons, armor, magic items, adventuring gear, equipment packs and tools). The server fetches them from the [Open5e API](https://open5e.com), asking for the SRD 5.1 only, and stores them in that instance's own database. Mistwarden's code holds none of them, apart from short passages of SRD 5.1 text that its tests read: spell text (`backend/src/services/__tests__/fixtures/open5eSrdSpells.json`, and the sentences about saving throws in `srdSpellSaves.json` beside it) two class tables with the first sentence of each feature (`backend/src/services/__tests__/fixtures/open5eSrdClasses.json`), and three species, a background and a feat, some texts cut short (`backend/src/services/__tests__/fixtures/open5eSrdCharacterOptions.json`), and a few weapons, armor entries and magic items (`backend/src/services/__tests__/fixtures/open5eSrdItems.json`), and the sections on adventuring gear, equipment packs and tools (`backend/src/services/__tests__/fixtures/open5eSrdGear.json`), each file crediting them. The one larger piece is the SRD 5.1's classes with their subclasses, species and background as Open5e serves them (`backend/src/services/__tests__/fixtures/open5eSrdLibrary.json`), and the copy the seeds make of it for the frontend's tests (`frontend/src/utils/__tests__/fixtures/srdLibrary.json`), neither of which is part of a build.
- **Creatures and spells an administrator imports from Markdown** under a source tag of their own. They come from the administrator's own files, are stored only in that instance's database, and are not part of Mistwarden; these notices do not cover them.

Everything else in Mistwarden is CozyVTT's and Mistwarden's own work. Third-party software and fonts are credited in [THIRD_PARTY_CREDITS.md](THIRD_PARTY_CREDITS.md) and [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

## 5E (SRD 5.1)

This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

CozyVTT and Mistwarden have reformatted this material and, in places, reworded it.

Mistwarden's 5E sheet is compatible with fifth edition.

The SRD 5.1 creatures and spells an administrator imports reach Mistwarden through Open5e (https://open5e.com), a community project that serves the SRD 5.1 in a structured form. Our thanks to the people who maintain it.

The SRD 5.1 weapons, armor, magic items, adventuring gear, equipment packs and tools an administrator imports reach Mistwarden the same way.

## Fantasy d20 (ORC)

**ORC Notice**

This product is licensed under the ORC License located at the Library of Congress at TX 9-307-067 and available online at various locations including https://paizo.com/orclicense, https://azoralaw.com/orclicense and others. All warranties are disclaimed as set forth therein.

**Attribution**

This product is based on the following Licensed Material:

Pathfinder Player Core © 2023 Paizo Inc., Designed by Logan Bonner, Jason Bulmahn, Stephen Radney-MacFarland, and Mark Seifter. Authors: Alexander Augunas, Kate Baker, Logan Bonner, Jason Bulmahn, Carlos Cabrera, Calder CaDavid, James Case, Eleanor Ferron, Steven Hammond, Joan Hong, Vanessa Hoskins, James Jacobs, Jenny Jarzabski, Erik Keith, Dustin Knight, Lyz Liddell, Luis Loza, Patchen Mortimer, Dennis Muldoon, Stephen Radney-MacFarland, Mikhail Rekun, David N. Ross, Michael Sayre, Mark Seifter, Kendra Leigh Speedling, Mark Thompson, Clark Valentine, Andrew White, Landon Winkler, and Linda Zayas-Palmer

Pathfinder GM Core © 2023 Paizo Inc., Designed by Logan Bonner and Mark Seifter. Authors: Amirali Attar Olyaee, Logan Bonner, Creighton Broadhurst, Jason Bulmahn, James Case, Jesse Decker, Eleanor Ferron, Fabby Garza Marroquín, Jaym Gates, Matthew Goetz, James Jacobs, Brian R. James, Jenny Jarzabski, Dustin Knight, Jason LeMaitre, Lyz Liddell, Luis Loza, Ron Lundeen, Stephen Radney-MacFarland, David N. Ross, Michael Sayre, Mark Seifter, Owen K.C. Stephens, Amber Stewart, Clark Valentine, Landon Winkler, and Linda Zayas-Palmer

These two lines are the credits the publisher gives for these books, copied on 2026-11-11 as reproduced on the publisher's licensed rules reference. Mistwarden's Fantasy d20 sheet records the character the first book's rules build, and its creature stat blocks follow the second book's guidance for building creatures. The sheet also keeps an ability score for each attribute and an alignment field, which those rules do not use.

## Horror d100

**ORC Notice**

This product is licensed under the ORC License held in the Library of Congress at TX 9-307-067 and available online at various locations including www.chaosium.com/orclicense, www.azoralaw.com/orclicense, www.gencon.com/orclicense and others. All warranties are disclaimed as set forth therein.

**Attribution**

This product is based on the following Licensed Material:

"Basic Roleplaying: Universal Game Engine," copyright © 2024 Chaosium Inc., by Jason Durall and Steve Perrin.

Copied on 2026-11-11 from the publisher's ORC page, the first address in the notice above. The publisher also offers a logo for this credit; Mistwarden gives the credit as text.

Mistwarden's Horror d100 sheet follows this document's rules for a character, in its own words rather than the document's.

The sheet takes from that document:

- its characteristics and the rolls they give;
- its derived attributes: hit points, the major wound level, power points, the damage modifier, the experience bonus, MOV, and Sanity with its maximum;
- its skills with their categories, specialties and base chances, among them the weapon classes it offers as Melee Weapon and Firearm specialties, and its experience checks;
- the columns of its weapons table, the way a weapon's damage writes the damage modifier (`+dm` and `+½dm`), the fist a new weapon starts as, and armor values;
- distinctive features, and the wealth levels its wealth box suggests;
- three of the four conditions a character can be under: Major Wound, Unconscious and Temporary Insanity. The fourth, Dying, is CozyVTT's name for the state the document describes for a character at 0 hit points;
- at the table, acting in DEX order.

Its example characters also take the document's professions, wealth levels, two weapons with their numbers (the medium revolver and the fist) and the names of the equipment they carry.

The arrangement of the sheet, its titled story notes, its era, residence and birthplace fields, the boxes that hold possessions, contacts and wealth (the names the examples put in them are the document's), and the Original values it keeps for a character made before CozyVTT 1.7.0 are not taken from that document, and the ORC License does not cover them. The code that holds them is CozyVTT's and Mistwarden's, under the AGPL-3.0.

## Mistwarden's own material

These statements complete the two ORC notices above, as the ORC License asks.

**Reserved Material**

Reserved Material elements in this product include, but may not be limited to: Mistwarden's name and logo, and all elements designated as Reserved Material under the ORC License.

**Expressly Designated Licensed Material**

This product contains no Expressly Designated Licensed Material.

**Adapted Licensed Material**

Mistwarden's code is under the AGPL-3.0. The rules it expresses in the files listed in docs/GAME_SYSTEMS.md are Adapted Licensed Material, which Mistwarden offers under the ORC License.

**Crediting CozyVTT**

Mistwarden's Adapted Licensed Material is based on CozyVTT's, which CozyVTT asks to be credited as follows: CozyVTT, © 2026 CozyVTT Development Team, https://github.com/CheekyChinchilla/CozyVTT.

**Crediting Mistwarden**

If you use our Licensed Material in your own published works, please credit us as follows: Mistwarden, © 2026 Mistwarden contributors, https://github.com/robinesken97/mistwarden.

## Scope

The game content named here is not offered under the AGPL-3.0: SRD material stays under CC-BY-4.0, and ORC Licensed Material under the ORC License. Mistwarden's own code is under the AGPL-3.0. The files that hold material under the ORC License are listed in [Files that hold ORC material](docs/GAME_SYSTEMS.md#files-that-hold-orc-material), and each that can hold a comment says so at its top.

## No affiliation

Mistwarden is an independent product. It is not affiliated with, endorsed, sponsored or approved by any game publisher.
