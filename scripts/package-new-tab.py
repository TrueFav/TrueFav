"""TrueFav New Tab 用の独立した Chrome ウェブストア提出 ZIP を作成する。"""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / 'dist-new-tab'


def package(destination):
    release = json.loads((ROOT / 'scripts/new-tab.json').read_bytes())
    destination.mkdir(parents=True, exist_ok=True)
    archive = destination / f"TrueFav-New-Tab-{release['version']}-Chrome-Web-Store.zip"
    locales = {'ja', 'en', 'ko', 'zh_CN', 'zh_TW'}
    names = {
        'manifest.json', 'new-tab.html', 'new-tab.css', 'new-tab.js', 'LICENSE.txt',
        'icons/16.png', 'icons/48.png', 'icons/128.png',
        *(f'_locales/{lang}/messages.json' for lang in locales),
    }
    files = {}
    for name in sorted(names):
        path = BUILD / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f'Check new tab build: {name}')
        files[name] = path.read_bytes()
    manifest = json.loads(files['manifest.json'])
    # 公開鍵はローカルのテスト用。ストアの初回登録では Google が ID を割り当てる。
    manifest.pop('key', None)
    if (manifest['version'] != release['version'] or manifest['name'] != release['name']
            or manifest['chrome_url_overrides'] != {'newtab': 'new-tab.html'}
            or manifest['default_locale'] != 'ja' or manifest['description'] != '__MSG_summary__'
            or set(manifest) != {'manifest_version', 'name', 'version', 'description', 'default_locale',
                                'minimum_chrome_version', 'externally_connectable', 'chrome_url_overrides',
                                'content_security_policy', 'icons'}):
        raise ValueError('Unexpected manifest. Rebuild the new tab extension and check its scope.')
    for lang in locales:
        msg = json.loads(files[f'_locales/{lang}/messages.json'])
        if msg != {'summary': {'message': release['descriptions'][lang]}}:
            raise ValueError(f'Stale locale: {lang}')
    files['manifest.json'] = (json.dumps(manifest, indent=2) + '\n').encode()
    with ZipFile(archive, 'x') as output:
        for name, data in files.items():
            output.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(archive) as check:
        if check.testzip() or {name: check.read(name) for name in check.namelist()} != files:
            raise ValueError('New tab ZIP validation failed')
    print(hashlib.sha256(archive.read_bytes()).hexdigest(), archive.name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=ROOT / 'release')
    package(parser.parse_args().out)
