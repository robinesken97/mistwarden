# Changelog

All notable changes to Mistwarden are documented in this file. Mistwarden is based on [CozyVTT](https://github.com/CheekyChinchilla/CozyVTT) 1.7.0 by CheekyChinchilla (AGPL-3.0); CozyVTT's own history follows below the Mistwarden releases.

## [Unreleased]

### Fixed (small leaks: zone dice per member, an area's DC, the AI summary)
- One spectator, or one player whose character is not on the map, made every zone roll on a lit map the GM's alone for the whole table (#456). A zone's damage roll on a creature only some players are sent now goes to each player who is sent it, live and in the dice history and in their AI summary, and to nobody else. The ids of who it went to are stored with the roll and never sent. A creature a player is sent only as a shape reads "Unknown creature", with no roller named (no `userId` or `userName`). The roll is no "secret" to the members it goes to, the roller included. A push's chat line has no way per member and stays the GM's unless every player is sent the creature.
- A Grapple or Shove contest roll (`contest.roll`) went to the whole table with the creature's name, whoever was sent that creature. It goes the same way as a zone's dice.
- An area's save DC reached every player on `area:added`, `areas:state` (on join and after a change) and in `GET .../areas` while "Players see AC and DC" is off. It goes to the GM, to the player whose own area it is, and to everyone once the switch is on; else it is null.
- A player's AI session summary could hold a combat roll the dice history keeps from them (another creature's save). It follows the dice history's filters; the GM's own summary holds the GM-only chat lines.
- Importing an archive with one optional rule (cover, flanking, feats, multiclassing) this version does not know, or a bad value of one, dropped every optional rule. It drops that one alone.
