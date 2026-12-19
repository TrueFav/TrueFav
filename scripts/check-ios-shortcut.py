#!/usr/bin/env python3
"""未署名のiOSショートカットの構造とTrueFavへの引き渡し規則を検査する。"""

from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import unittest
from urllib.parse import parse_qsl, quote, urlsplit
from uuid import UUID


GENERATOR = Path(__file__).with_name('create-ios-shortcut.py')
PREFIX = 'https://truefav.github.io/index.html#share=&text='


class ShortcutTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / 'TrueFavに保存.shortcut'
        self.write()
        self.data = self.path.read_bytes()
        self.workflow = plistlib.loads(self.data)

    def write(self, *args, check=True):
        return subprocess.run([sys.executable, str(GENERATOR), '--output', str(self.path), *args],
                              check=check, capture_output=True)

    def test_unsigned_and_repeatable(self):
        self.assertTrue(self.data.startswith(b'bplist00'))
        self.write('--check')
        self.path.unlink()
        self.write()
        self.assertEqual(self.path.read_bytes(), self.data)
        self.path.write_bytes(b'other')
        self.assertNotEqual(self.write('--check', check=False).returncode, 0)
        self.assertNotEqual(self.write(check=False).returncode, 0)
        self.assertEqual(self.path.read_bytes(), b'other')

    def test_share_sheet(self):
        self.assertEqual(self.workflow['WFWorkflowTypes'], ['ActionExtension'])
        self.assertEqual(self.workflow['WFWorkflowInputContentItemClasses'],
                         ['WFURLContentItem', 'WFStringContentItem'])
        self.assertIs(self.workflow['WFWorkflowHasShortcutInputVariables'], True)
        self.assertEqual(self.workflow['WFWorkflowImportQuestions'], [])
        self.assertNotIn('WFWorkflowNoInputBehavior', self.workflow)
        self.assertNotIn('WFWorkflowTriggers', self.workflow)

    def test_exact_actions_and_input(self):
        actions = self.workflow['WFWorkflowActions']
        names = [action['WFWorkflowActionIdentifier'] for action in actions]
        self.assertEqual(names, ['is.workflow.actions.urlencode', 'is.workflow.actions.gettext',
                                 'is.workflow.actions.openurl'])
        encode, text, open_url = [action['WFWorkflowActionParameters'] for action in actions]
        self.assertEqual(len({UUID(item['UUID']) for item in (encode, text, open_url)}), 3)
        self.assertEqual(set(encode), {'UUID', 'WFInput', 'WFEncodeMode'})
        self.assertEqual(encode['WFEncodeMode'], 'Encode')
        self.assertEqual(encode['WFInput'], {
            'WFSerializationType': 'WFTextTokenString',
            'Value': {'string': '\ufffc', 'attachmentsByRange': {'{0, 1}': {'Type': 'ExtensionInput'}}},
        })
        self.assertEqual(set(text), {'UUID', 'WFTextActionText'})
        token = text['WFTextActionText']
        self.assertEqual(token['WFSerializationType'], 'WFTextTokenString')
        template = token['Value']['string']
        self.assertEqual(template, PREFIX + '\ufffc')
        self.assertEqual(token['Value']['attachmentsByRange'], {
            f'{{{len(PREFIX)}, 1}}': {
                'Type': 'ActionOutput', 'OutputUUID': encode['UUID'], 'OutputName': 'URL Encoded Text',
            },
        })
        self.assertEqual(set(open_url), {'UUID', 'WFInput'})
        self.assertEqual(open_url['WFInput'], {
            'WFSerializationType': 'WFTextTokenAttachment',
            'Value': {'Type': 'ActionOutput', 'OutputUUID': text['UUID'], 'OutputName': 'Text'},
        })

        # iOSの実行を模擬する範囲はパーセントエンコード1回とURLの組み立てのみ。
        link = 'https://example.org/read?page=1&next=%2B+q#top'
        for value in (link, '次に読む 📚 A+B & #タグ\n' + link):
            target = urlsplit(template.replace('\ufffc', quote(value, safe='')))
            self.assertEqual(target._replace(fragment='').geturl(), 'https://truefav.github.io/index.html')
            self.assertEqual(parse_qsl(target.fragment, keep_blank_values=True),
                             [('share', ''), ('text', value)])


if __name__ == '__main__':
    unittest.main()
