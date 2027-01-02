"""The names a user guide prints in bold are names the app shows.

A guide writes a button, tab, menu entry or setting in bold. This check reads
every bold name in USER_GUIDES and looks for it in the source of the frontend,
comments and tests left out. A renamed button fails here until the guide
follows. It does not know where in the app a name stands: a name that moved to
another menu passes.

Bold text that ends in a full stop, colon, question or exclamation mark inside
the bold (**Who can read it.**) leads in a paragraph and is no name. A path such
as **Settings › Rules** is read as its parts, and so are the choices
of a switch, **Grid | Off**. Bold text that is no name of the app, such as a
browser's own menu entry or an example, goes into EXCEPTIONS below.

    python3 -m unittest discover -s scripts/tests

Run from the repository root. Standard library only.
"""

import html
import os
import re
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from test_gm_wording import USER_GUIDES, prose  # noqa: E402

SOURCE = os.path.join(ROOT, 'frontend', 'src')
BOLD = re.compile(r'\*\*(?!\s)(.+?)(?<!\s)\*\*')
PARTS = re.compile(r'\s*(?:›|→|\|)\s*')
LEAD_IN = re.compile(r'[.:!?]["\')]?$')
# A comment in the source. A `//` after a colon belongs to an address.
COMMENT = re.compile(r'/\*.*?\*/|(?<!:)//[^\n]*', re.S)
# A value (**Back to 16**), a key (**Ctrl+A**) or a symbol alone (**✕**): nothing to look up.
VALUE = re.compile(r'\d|^(?:Ctrl|Cmd|Shift|Alt)\+|^\W+$')
EXCEPTIONS = {
    # Put together by the app from two pieces.
    'Ask DM', 'DM only, not on the sheet', 'DM, not in session', 'Draw (D)', 'End rage',
    'This character has changed', 'To SE', 'When the DM reveals it',
    # In the invitation email, which the server writes.
    'Accept Invitation',
    # The name of a rule, until its section is rewritten.
    'The Search action',
    # The browser's own menus.
    'Add to Home Screen', 'Add to Home screen', 'Edit Actions…', 'Install app', 'Open image in new tab',
}


def plain(text):
    """Text with entities, escapes, quotes and white space in one form."""
    text = html.unescape(text).replace("\\'", "'")
    text = re.sub(r"[‘’]", "'", text)
    text = re.sub(r"[“”]", '"', text)
    return re.sub(r'\s+', ' ', text)


def app_text():
    parts = []
    for folder, folders, files in os.walk(SOURCE):
        folders[:] = [f for f in folders if f not in ('__tests__', 'test', 'dev')]
        for name in files:
            if name.endswith(('.ts', '.tsx')) and '.test.' not in name:
                with open(os.path.join(folder, name), encoding='utf-8') as f:
                    parts.append(plain(COMMENT.sub(' ', f.read())))
    return '\n'.join(parts)


def names(text):
    """Each bold name of a guide with its line number."""
    for number, line in prose(text):
        for bold in BOLD.findall(line):
            if LEAD_IN.search(bold) and not bold.endswith('...'):
                continue
            for part in PARTS.split(plain(bold)):
                name = part.strip().strip('"')
                if name and not VALUE.search(name):
                    yield number, name


def shown(name, app):
    """Whether the name stands in the app's text as whole words."""
    at = app.find(name)
    while at >= 0:
        end = at + len(name)
        if not app[at - 1:at].isalnum() and not app[end:end + 1].isalnum():
            return True
        at = app.find(name, at + 1)
    return False


def missing(text, app):
    """The bold names of a guide that the app's text does not hold as whole words."""
    return [(number, name) for number, name in names(text) if name not in EXCEPTIONS and not shown(name, app)]


class GuideNames(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = app_text()
        cls.guides = {}
        for guide in USER_GUIDES:
            with open(os.path.join(ROOT, guide), encoding='utf-8') as f:
                cls.guides[guide] = f.read()

    def test_every_bold_name_in_a_guide_stands_in_the_app(self):
        for guide, text in self.guides.items():
            found = missing(text, self.app)
            with self.subTest(guide=guide):
                self.assertEqual([f'{guide}:{number}: {name}' for number, name in found], [], 'Not in the app. Use its name, or end a lead-in with its full stop inside the bold.')

    def test_every_exception_is_still_needed(self):
        used = {name for text in self.guides.values() for _, name in names(text)}
        self.assertEqual(sorted(name for name in EXCEPTIONS if name not in used or shown(name, self.app)), [])

    def test_reads_the_names_of_a_line(self):
        for line, found in [
            ('Press **Save** in **Settings › Rules**.', ['Save', 'Settings', 'Rules']),
            ('**Snap: Grid | Off**', ['Snap: Grid', 'Off']),
            ('**Who can read it.** Only you.', []),
            ('Choose **Import...** there.', ['Import...']),
            ('**Back to 16**, **Ctrl+A** or **✕**', []),
            ('`**kwargs**` is code.', []),
        ]:
            with self.subTest(line=line):
                self.assertEqual([name for _, name in names(line)], found)

    def test_finds_a_name_as_whole_words_only(self):
        self.assertEqual(missing('**Save** and **Sav**\n**Don’t ask**', plain("label=\"Save\" title='Don\\'t ask'")), [(1, 'Sav')])

    def test_a_comment_is_no_text_of_the_app(self):
        source = "// Old name\n/* Older\nname */ const at = 'https://a.b/c'; // Gone"
        self.assertEqual(COMMENT.sub(' ', source).split(), ['const', 'at', '=', "'https://a.b/c';"])


if __name__ == '__main__':
    unittest.main()
