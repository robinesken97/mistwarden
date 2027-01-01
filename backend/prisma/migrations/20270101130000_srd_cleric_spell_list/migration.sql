-- Mistwarden, 2027-01-01: the SRD import took the spells of every cleric domain
-- for the cleric's own (services/spellSeed.ts SRD_CLERIC_SPELLS). Imported SRD
-- spells outside the SRD's cleric list leave it, as a new import leaves them
-- out. One that names no other class keeps it, so none is left without a
-- class. A spell somebody wrote or imported from a book is not touched.
UPDATE "SpellTemplate"
SET "classes" = array_remove("classes", 'Cleric')
WHERE "source" = 'srd' AND "campaignId" IS NULL AND 'Cleric' = ANY("classes")
  AND cardinality(array_remove("classes", 'Cleric')) > 0
  AND lower("name") NOT IN (
    'guidance', 'light', 'mending', 'resistance', 'sacred flame', 'spare the dying', 'thaumaturgy',
    'bane', 'bless', 'command', 'create or destroy water', 'cure wounds', 'detect evil and good', 'detect magic', 'detect poison and disease', 'guiding bolt', 'healing word', 'inflict wounds', 'protection from evil and good', 'purify food and drink', 'sanctuary', 'shield of faith',
    'aid', 'augury', 'blindness/deafness', 'calm emotions', 'continual flame', 'enhance ability', 'find traps', 'gentle repose', 'hold person', 'lesser restoration', 'locate object', 'prayer of healing', 'protection from poison', 'silence', 'spiritual weapon', 'warding bond', 'zone of truth',
    'animate dead', 'beacon of hope', 'bestow curse', 'clairvoyance', 'create food and water', 'daylight', 'dispel magic', 'glyph of warding', 'magic circle', 'mass healing word', 'meld into stone', 'protection from energy', 'remove curse', 'revivify', 'sending', 'speak with dead', 'spirit guardians', 'tongues', 'water walk',
    'banishment', 'control water', 'death ward', 'divination', 'freedom of movement', 'guardian of faith', 'locate creature', 'stone shape',
    'commune', 'contagion', 'dispel evil and good', 'flame strike', 'geas', 'greater restoration', 'hallow', 'insect plague', 'legend lore', 'mass cure wounds', 'planar binding', 'raise dead', 'scrying',
    'blade barrier', 'create undead', 'find the path', 'forbiddance', 'harm', 'heal', 'heroes'' feast', 'planar ally', 'true seeing', 'word of recall',
    'conjure celestial', 'divine word', 'etherealness', 'fire storm', 'plane shift', 'regenerate', 'resurrection', 'symbol',
    'antimagic field', 'control weather', 'earthquake', 'holy aura',
    'astral projection', 'gate', 'mass heal', 'true resurrection'
  );
