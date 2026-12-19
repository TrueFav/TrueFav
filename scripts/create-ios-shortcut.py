#!/usr/bin/env python3
"""公式Web版の共有画面を開く、配布前の未署名ショートカットを生成する。"""

import argparse
from pathlib import Path
import plistlib
import uuid


DESTINATION = Path(__file__).resolve().parents[1] / 'test-results/ios193/TrueFavに保存.shortcut'
PREFIX = 'https://truefav.github.io/index.html#share=&text='


def action(name, **parameters):
    # 固定の名前から作る参照ID。端末、時刻、利用者によらず同じ入力ファイルを再生成できる。
    identifier = 'is.workflow.actions.' + name
    key = uuid.uuid5(uuid.NAMESPACE_URL, PREFIX + identifier)
    return {
        'WFWorkflowActionIdentifier': identifier,
        'WFWorkflowActionParameters': {'UUID': str(key).upper(), **parameters},
    }


def output(previous, name):
    return {
        'Type': 'ActionOutput',
        'OutputUUID': previous['WFWorkflowActionParameters']['UUID'],
        'OutputName': name,
    }


def text_with_variable(prefix, variable):
    # ショートカットのテキスト中の変数は、UTF-16で位置を指定した置換文字1つ。
    offset = len(prefix.encode('utf-16-le')) // 2
    return {
        'WFSerializationType': 'WFTextTokenString',
        'Value': {
            'string': prefix + '\ufffc',
            'attachmentsByRange': {f'{{{offset}, 1}}': variable},
        },
    }


def workflow():
    # 共有された文章の一部分だけを抽出せず、URLでも文章でも入力全体を一度だけ変換する。
    encoded = action('urlencode', WFEncodeMode='Encode',
                     WFInput=text_with_variable('', {'Type': 'ExtensionInput'}))
    address = action('gettext', WFTextActionText=text_with_variable(
        PREFIX, output(encoded, 'URL Encoded Text')))
    open_url = action('openurl', WFInput={
        'WFSerializationType': 'WFTextTokenAttachment',
        'Value': output(address, 'Text'),
    })
    return {
        'WFWorkflowActions': [encoded, address, open_url],
        'WFWorkflowClientVersion': '4018.0.4',
        'WFWorkflowMinimumClientVersion': 900,
        'WFWorkflowMinimumClientVersionString': '900',
        'WFWorkflowIcon': {'WFWorkflowIconGlyphNumber': 61440, 'WFWorkflowIconStartColor': 4282601983},
        'WFWorkflowTypes': ['ActionExtension'],
        'WFQuickActionSurfaces': [],
        'WFWorkflowInputContentItemClasses': ['WFURLContentItem', 'WFStringContentItem'],
        'WFWorkflowOutputContentItemClasses': [],
        'WFWorkflowImportQuestions': [],
        'WFWorkflowHasShortcutInputVariables': True,
        'WFWorkflowHasOutputFallback': False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=DESTINATION, help='未署名 .shortcut の出力先')
    parser.add_argument('--check', action='store_true', help='既存ファイルを変更せず照合する')
    args = parser.parse_args()
    path = args.output
    if path.suffix != '.shortcut':
        parser.error('出力先には .shortcut を指定してください。')

    expected = workflow()
    data = plistlib.dumps(expected, fmt=plistlib.FMT_BINARY)
    if not args.check and not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open('xb') as target:
            target.write(data)
    if not path.is_file() or path.read_bytes() != data or plistlib.loads(data) != expected:
        parser.error('ファイルがないか、未署名の雛形と一致しません。別の出力先を指定してください。')
    print(f'未署名の雛形を照合しました（実機未確認）。{path}')


if __name__ == '__main__':
    main()
