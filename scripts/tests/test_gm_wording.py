"""The user guides name the campaign roles the way the app does.

Robin chose this wording on 13.12.: the role that runs a campaign is the
"Dungeon Master" in prose and "DM" for short (badges also say PC and SP for
the player and the spectator, and the spectator stays "Spectator" in prose).
Until then this check held the opposite rule (no guide wrote DM).
It now reads the prose of the user guides in USER_GUIDES: code spans and
fenced blocks are left out, since they hold `GM` and `SPECTATOR`, the stored
values, and the code that reads them. Pages for developers (API notes, the
websocket and RBAC references) name the stored values and are not read.

    python3 -m unittest discover -s scripts/tests

Run from the repository root. Standard library only.
"""

import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

ROLE = re.compile(r"\bGMs?\b|GM['’]s|\b[Gg]ame[ -][Mm]asters?\b")
FENCE = re.compile(r'^\s{0,3}(`{3,}|~{3,})')
CODE_SPAN = re.compile(r'(`+)(?!`).*?(?<!`)\1(?!`)')
# The page at the guide's old address, which says where it went.
POINTER = 'docs/DM_GUIDE.md'
# The guides a person using the app reads.
USER_GUIDES = ('README.md', 'docs/USER_GUIDE.md', 'docs/GM_GUIDE.md', 'docs/PLAYER_GUIDE.md')


def tracked_markdown():
    out = subprocess.run(['git', '-C', ROOT, 'ls-files', '-z', '--', '*.md'], capture_output=True, check=True).stdout.decode()
    return [name for name in out.split('\0') if name]


def prose(text):
    """Each line of the text outside fences, with its code spans taken out, and its number."""
    fence = None
    for number, line in enumerate(text.splitlines(), 1):
        opened = FENCE.match(line)
        if fence:
            if opened and opened.group(1)[0] == fence[0] and len(opened.group(1)) >= len(fence):
                fence = None
            continue
        if opened:
            fence = opened.group(1)
            continue
        yield number, CODE_SPAN.sub('', line)


def lines_with_an_old_role_name(name, text):
    return [f'{name}:{number}' for number, line in prose(text) if ROLE.search(line)]


class RoleWording(unittest.TestCase):
    def test_no_guide_uses_the_old_role_names(self):
        found = []
        for name in USER_GUIDES:
            with open(os.path.join(ROOT, name), encoding='utf-8') as f:
                found += lines_with_an_old_role_name(name, f.read())
        self.assertEqual(found, [])

    def test_the_stored_role_in_code_is_not_counted(self):
        text = 'The role `GM` is shown as DM.\n\n```ts\nif (role === "GM") {}\n```\n'
        self.assertEqual(lines_with_an_old_role_name('x.md', text), [])

    def test_the_old_names_in_prose_are_counted(self):
        for line in ['Ask your GM.', "The GM's notes.", 'The game master.', 'GMs']:
            with self.subTest(line=line):
                self.assertEqual(lines_with_an_old_role_name('x.md', line), ['x.md:1'])

    def test_the_new_names_and_look_alikes_are_not_counted(self):
        for line in ['Ask your DM.', 'The Dungeon Master.', 'See [the guide](docs/GM_GUIDE.md).', 'The `isGM` flag.']:
            with self.subTest(line=line):
                self.assertEqual(lines_with_an_old_role_name('x.md', line), [])

    def test_the_guides_and_the_pointer_are_files_that_exist(self):
        tracked = set(tracked_markdown())
        for name in {POINTER, *USER_GUIDES}:
            with self.subTest(name=name):
                self.assertIn(name, tracked)


if __name__ == '__main__':
    unittest.main()
