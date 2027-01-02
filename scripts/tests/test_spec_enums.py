"""Every `enum` of backend/docs/API_DOCUMENTATION.yaml is a list the code holds.

A value added to a validator was missed in the catalogue, so a client written
by it did not know the value. This reads the lists of strings in backend/src
(`['a', 'b'] as const`, `z.enum([...])`, with the lists they spread), the
unions of string types (the values of one field through the kinds of a union
too, `| { kind: 'a' } | { kind: 'b' }`) and the enums of the Prisma schema, and asks that each
enum of the catalogue has exactly the values of one of them. It does not know
which list a route uses, so it finds a list that changed, not one that was
mistaken for another. `NOT_ONE_LIST` names those the code holds in no one
list, with the reason.

    python3 -m unittest discover -s scripts/tests

Run from the repository root. Standard library only.
"""

import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SPEC = os.path.join(ROOT, 'backend', 'docs', 'API_DOCUMENTATION.yaml')
SOURCE = os.path.join(ROOT, 'backend', 'src')
SCHEMA = os.path.join(ROOT, 'backend', 'prisma', 'schema.prisma')

WORD = r"""'[^'\n]*'|"[^"\n]*\""""
COMMENT = re.compile(r'(?<![:\'"])//[^\n]*|/\*.*?\*/', re.S)
NAMED = re.compile(r'\bconst (\w+)(?::[^=\n]+)? = \[([^\[\]]*)\]')
LIST = re.compile(r'\[([^\[\]]*)\]')
KINDS = re.compile(r'(?:^\s*\| \{.*\n?)+', re.M)
FIELD = re.compile(r'\b(\w+): ((?:%s)(?:\s*\|\s*(?:%s))*)' % (WORD, WORD))
UNION = re.compile(r'(?:%s)(?:\s*\|\s*(?:%s))+' % (WORD, WORD))

NOT_ONE_LIST = {
    ('PREPARATION', 'COMPLETED', 'ARCHIVED'): 'SETTABLE_STATUSES in validators/campaigns.ts names them by the Prisma enum',
    ('GM', 'WHISPER'): 'what a DM may send; a message by REST is never PLAYER',
    ('PLAYER', 'SPECTATOR'): 'the members of a campaign but for its GM',
    ('next', 'end'): 'services/nowPlaying.ts compares `at` with each',
    ('die', 'extraD20'): 'routes/characters.ts compares `use` with each',
    ('pick', 'unpick', 'swap', 'learn', 'forget', 'imbue'): 'validators/characterChoices.ts, a schema for each action',
    ('A wall reaches too far outside the map. Walls can extend up to 500 squares past its edges.', 'Maximum 5000 wall segments per map',
     'A wall segment with that id is already on this map'): 'messages, each a constant of its own',
    ('healthy', 'degraded'): 'worked out in app.ts and routes/admin.ts',
    ('flexible', 'FIFTH_EDITION', 'FANTASY_D20', 'HORROR_D100'): 'SUPPORTED_GAME_SYSTEMS, and sheets of none',
    ('unidentified', 'curse'): 'services/itemSecrets.ts writes each by itself',
    ('stats', 'list', 'text', 'table'): 'validators/game-systems/flexible.schema.ts, a schema for each type',
    ('creatures', 'spells', 'classes', 'subclasses', 'species', 'backgrounds', 'feats'): 'ENTRY_KINDS in services/librarySources.ts without the items',
    ('reveal', 'hide'): 'the fog operations that name cells',
    ('reveal_all', 'hide_all'): 'the fog operations that name none',
}


def words(text):
    return [w[1:-1] for w in re.findall(WORD, text)]


def code_lists(sources, schema=''):
    """Each list of strings in the sources, as a set of its values."""
    texts = [COMMENT.sub('', s) for s in sources]
    everywhere = {name: body for text in texts for name, body in NAMED.findall(text)}

    def values(body, named, seen=()):
        """The values of a list's body; None where something in it is no string or known list."""
        found = words(body)
        for part in (p.strip() for p in re.sub(WORD, '', body).split(',')):
            spread = part[3:] if part.startswith('...') else None
            if spread in named and spread not in seen:
                more = values(named[spread], named, seen + (spread,))
                if more is None:
                    return None
                found += more
            elif part:
                return None
        return found

    lists = set()
    for text in texts:
        # A name of the file itself goes before the same name elsewhere.
        named = {**everywhere, **dict(NAMED.findall(text))}
        for body in LIST.findall(text):
            found = values(body, named)
            if found:
                lists.add(frozenset(found))
        for union in UNION.findall(text):
            lists.add(frozenset(words(union)))
        for kinds in KINDS.findall(text):
            fields = {}
            for name, union in FIELD.findall(kinds):
                fields.setdefault(name, set()).update(words(union))
            lists.update(frozenset(f) for f in fields.values())
    for body in re.findall(r'^enum \w+ \{(.*?)^\}', schema, re.S | re.M):
        lists.add(frozenset(re.findall(r'^\s*(\w+)', re.sub(r'//[^\n]*', '', body), re.M)))
    return lists


def spec_enums(text):
    """(line, values) of each enum: in one line, or an item a line under it."""
    lines = text.split('\n')
    found = []
    for i, line in enumerate(lines):
        inline = re.search(r'\benum:\s*\[([^\]]*)\]', line)
        if inline:
            items = re.findall(WORD + r'|[^,]+', inline.group(1))
        elif re.search(r'^\s*(?:- )?enum:\s*$', line):
            items = []
            for after in lines[i + 1:]:
                item = re.match(r'\s*- (.*)$', after)
                if not item:
                    break
                items.append(item.group(1))
        else:
            continue
        found.append((i + 1, [x.strip().strip('\'"') for x in items if x.strip()]))
    return found


def strays(enums, lists, known=()):
    """The enums with two values or more, numbers aside, that no list has."""
    allowed = {frozenset(k) for k in known}
    return [(line, values) for line, values in enums
            if len(values) > 1 and not all(re.fullmatch(r'-?[\d.]+|null', v) for v in values)
            and frozenset(v for v in values if v != 'null') not in lists | allowed]


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


class SpecEnums(unittest.TestCase):
    maxDiff = None

    def test_reads_lists_spreads_unions_and_both_forms_of_enum(self):
        lists = code_lists(["const A = ['a', 'b'] as const; // ['x', 'y']\nconst B = [...A, 'c'] as const;\ntype C = 'd' | 'e';\ntype K =\n  | { kind: 'j'; n: 1 }\n  | { kind: 'k' | 'l' };"], 'enum F {\n  G\n  H // I\n}\n')
        self.assertEqual(lists, {frozenset('ab'), frozenset('abc'), frozenset('de'), frozenset('GH'), frozenset('jkl'), frozenset('kl')})
        spec = "kind: { type: string, enum: [a, b, c] }\nx:\n  enum:\n    - d\n    - 'e'\nn: { enum: [1, 2] }\nold:\n  enum: [a, c]\n"
        self.assertEqual(spec_enums(spec), [(1, ['a', 'b', 'c']), (3, ['d', 'e']), (6, ['1', '2']), (8, ['a', 'c'])])
        self.assertEqual(strays(spec_enums(spec), lists), [(8, ['a', 'c'])])

    def test_every_enum_of_the_catalogue_is_a_list_of_the_code(self):
        sources = [read(os.path.join(folder, name)) for folder, _, names in os.walk(SOURCE) if '__tests__' not in folder
                   for name in names if name.endswith('.ts') and not name.endswith('.test.ts')]
        found = strays(spec_enums(read(SPEC)), code_lists(sources, read(SCHEMA)), NOT_ONE_LIST)
        self.assertEqual([], ['API_DOCUMENTATION.yaml:%d %s' % (line, ', '.join(values)) for line, values in found],
                         'no list in backend/src has exactly these values: a value was added or taken away there')


if __name__ == '__main__':
    unittest.main()
