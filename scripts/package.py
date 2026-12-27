"""ビルド済みの TrueFav から単体デモ、本体ZIP、ソースZIPを作る。"""

import argparse
import base64
import hashlib
import json
import posixpath
import re
import subprocess
from html import escape
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urlsplit
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'release'
DIST = ROOT / 'dist'
WEB = ROOT / 'web-dist'
BROWSERS = {
    'truefav': DIST,
    'edge-brave': ROOT / 'dist-chromium',
    'firefox': ROOT / 'dist-firefox',
    'safari-source': ROOT / 'dist-safari',
}
NOTICES = ('LICENSE.txt', 'ASSETS.md', 'THIRD_PARTY_LICENSES.txt')
DOC_LANGUAGES = ('en', 'ko', 'zh-CN', 'zh-TW')
READMES = ('README.md', *(f'README.{lang}.md' for lang in ('ja', 'ko', 'zh-CN', 'zh-TW')))
PRIVACY_DOCS = ('docs/privacy.md', *(f'docs/privacy.{lang}.md' for lang in DOC_LANGUAGES))
COMMON = {
    'index.html', 'embed.html', 'instagram-demo.mp4', 'privacy.html', *NOTICES,
    'assets/pdf-reader.js', 'assets/pdf-worker.js',
}
# 本体には利用者向けの手順だけを入れる。開発資料や掲載文案はソースZIPで配布する。
APP_GUIDES = (
    *READMES, 'LICENSE.txt', 'ASSETS.md', 'mcp/README.md', 'scripts/serve-web.mjs',
    'docs/start.md', 'docs/faq.md', 'docs/browsers.md', 'docs/phase-2.md',
    'docs/guide.md', 'docs/sites.md', 'docs/storage.md',
    *PRIVACY_DOCS, 'docs/continuity.md',
)
EXTENSION = {
    'manifest.json', 'background.js', 'content.js', 'review.js', 'review.html', 'icon.svg',
    'icons/16.png', 'icons/48.png', 'icons/128.png',
    *(f'_locales/{lang}/messages.json' for lang in ('ja', 'en', 'ko', 'zh_CN', 'zh_TW')),
}
# 本体とソースに同じ言語の紹介・使い方・画面例をそろえる。
WEB_GUIDES = {
    'languages.css',
    'about/index.html', 'about/style.css', 'about/preview.png', 'about/gallery.png',
    'guide/index.html', 'guide/style.css', 'guide/save.png', 'guide/search.png', 'guide/sync.png',
    *(f'about/{lang}/{name}' for lang in DOC_LANGUAGES for name in ('index.html', 'gallery.png', 'preview.png')),
    *(f'guide/{lang}/{name}' for lang in DOC_LANGUAGES for name in ('index.html', 'search.png')),
}
WEB_MEDIA = {
    'collections.css',
    *(f'guide/examples/{name}.{ext}' for name in ('travel', 'research', 'creative', 'ai', 'journal', 'bookmarks', 'reading') for ext in ('mp4', 'png')),
    *(f'about/android/{lang}.{ext}' for lang in ('ja', 'en') for ext in ('mp4', 'png')),
    *(f'about/android/{lang}.vtt' for lang in ('ja', *DOC_LANGUAGES)),
    *(f'videos/{n}-{lang}.{ext}' for n in range(1,5) for lang in ('ja','en') for ext in ('mp4','png','vtt')),
    *(f'videos/{n}-{lang}.vtt' for n in range(1,5) for lang in ('ko','zh-CN','zh-TW')),
}
WEB_FILES = {
    'android-privacy.html', 'mobile-release.json', 'guide/search.js',
    *WEB_MEDIA,
    *(f'{section}/{lang}index.html' for section in ('migrate','videos') for lang in ('','en/','ko/','zh-CN/','zh-TW/')),
    'manifest.webmanifest', 'sw.js', 'handoff.html', 'icons/180.png', 'icons/192.png', 'icons/512.png',
    *WEB_GUIDES,
}
# Worker の開発用フォルダーには接続情報やローカルDBも入る。拡張子で選ばず、配布対象を列挙する。
REMOTE_SOURCE = {
    'remote/languages.ts', 'remote/test/languages.test.mjs',
    'remote/access.ts', 'remote/cloud.ts', 'remote/consent.ts', 'remote/detail-search.ts', 'remote/protocol.ts', 'remote/worker.ts',
    'remote/tsconfig.json', 'remote/README.md', 'remote/package.json', 'remote/package-lock.json',
    'remote/wrangler.jsonc', 'remote/migrations/0001_connections.sql',
    'remote/migrations/0002_share_days.sql',
    'remote/migrations/0003_split.sql',
    'remote/change-status.ts', 'remote/migrations/0004_change_status.sql', 'remote/test/status.test.mjs',
    'remote/test/mobile.test.mjs', 'remote/test/settings.test.mjs',
    'remote/test/flow.test.mjs', 'remote/test/clients.test.mjs', 'remote/test/runtime.mjs', 'remote/test/dropbox-fixture.ts',
    'remote/test/browser.mjs', 'remote/test/split-publisher.mjs',
}
# 手元の実サービス試験や過去の履歴を記した HANDOFF.md は配布しない。
SOURCE_ROOT = {
    'src/lib/android-privacy.json', 'web/mobile-release.json', 'web/analytics-choice.css',
    'scripts/new-tab.json', 'public/page-panel.js',
    *REMOTE_SOURCE,
    *READMES, 'CHANGELOG.md', 'MAINTENANCE.md', 'LICENSE.txt', 'ASSETS.md', '.nvmrc', '.gitignore',
    '.github/workflows/social-capture.yml', 'src/integrations/migrations/catalog.json',
    '.github/FUNDING.yml', '.github/workflows/pages.yml', 'web/pages/index.html', 'web/pages/style.css',
    *(f'web/{name}' for name in WEB_GUIDES | WEB_MEDIA),
    '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/ISSUE_TEMPLATE/feature_request.yml',
    '.gitattributes', '.prettierrc.json', '.prettierignore', 'index.html',
    'package.json', 'package-lock.json', 'tsconfig.json', 'truefav.config.example.json',
}
SOURCE_TYPES = {
    'docs': {'.md'},
    'mcp': {'.ts', '.js', '.mjs', '.md'},
    'public': {'.css', '.svg', '.png', '.mp4', '.html', '.json'},
    'scripts': {'.css', '.mjs', '.py', '.ts'},
    'src': {'.css', '.ts'},
    'tests': {'.ts'},
    'web': {'.js', '.png', '.webmanifest'},
}


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def check_remote_source(name, data):
    """ファイル名が同じでも、配布用の設定例を運用中の設定で置き換えた状態では配布しない。"""
    if name not in REMOTE_SOURCE:
        raise ValueError(f'Unexpected Worker file: {name}')
    if name == 'remote/wrangler.jsonc':
        # .invalid の接続先、ゼロ埋めしたKVとD1のIDのみを含む確認済みの雛形。
        # コメント、重複キー、別環境の設定への書き足しも防ぐため、改行を除き全文を照合する。
        template = '67c252b2f0c3589e6fa8fabd201809c7df982114d7452961ce3c3456c77b7138'
        if hashlib.sha256(data.replace(b'\r\n', b'\n')).hexdigest() != template:
            raise ValueError('Restore the reviewed placeholder remote/wrangler.jsonc before packaging')
    if name == 'remote/package-lock.json':
        # ローカル依存や認証情報を埋め込んだ取得先は同梱しない。値はログにも残さない。
        for dependency in json.loads(data)['packages'].values():
            resolved = dependency.get('resolved')
            if resolved is not None and not re.fullmatch(
                r'https://registry\.npmjs\.org/[@A-Za-z0-9._+/-]+\.tgz', resolved
            ):
                raise ValueError('Unexpected Worker dependency source')


def check_build(version):
    """別の版のファイルを混ぜないよう、書き出す前に検査する。"""
    if not (WEB / 'sw.js').is_file():
        raise ValueError('Run npm run build:web first')
    for folder in BROWSERS.values():
        if read_json(folder / 'manifest.json')['version'] != version:
            raise ValueError(f'Rebuild {folder.name} before packaging')
    policies = (DIST / 'privacy.html').read_bytes()
    if (WEB / 'privacy.html').read_bytes() != policies:
        raise ValueError('Rebuild the web policies before packaging')
    # 旧版の素材やライセンスが配布先の一部だけに残らないようにする。
    for name in ('LICENSE.txt', 'ASSETS.md', 'public/instagram-demo.mp4'):
        if (DIST / Path(name).name).read_bytes() != (ROOT / name).read_bytes():
            raise ValueError(f'Rebuild after changing {name}')
    if read_json(ROOT / 'package.json')['license'] != 'MIT':
        raise ValueError('Check the license before packaging')
    for path in ('public/manifest.json', 'package-lock.json'):
        if read_json(ROOT / path)['version'] != version:
            raise ValueError(f'Check version in {path}')
    if read_json(ROOT / 'truefav.config.example.json') != {'googleClientId': '', 'dropboxAppKey': ''}:
        raise ValueError('The source example must have empty public IDs')


def build_files(folder):
    """過去のビルドで残った JS や CSS は使わず、今の画面が読む組だけを収録する。"""
    html = (folder / 'index.html').read_text(encoding='utf-8')
    assets = re.findall(r'(?:src|href)="\./(assets/index-[\w-]+\.(?:js|css))"', html)
    if sorted(Path(name).suffix for name in assets) != ['.css', '.js']:
        raise ValueError(f'Check the assets in {folder.name}')

    files = COMMON.union(assets, WEB_FILES if folder == WEB else EXTENSION)
    if folder == WEB:
        # 公式用の検索設定と、計測を有効にした場合のファイルはそれぞれ一式で確認する。
        verification = 'googlee09f1a84d740f9a5.html'
        discovery = {'robots.txt', 'sitemap.xml', verification, 'about/' + verification}
        analytics = {'site-analytics.js', 'analytics-choice.css', 'site-metrics.html', 'site-metrics.js'}
        if any((folder / name).exists() for name in discovery | analytics):
            files.update(discovery)
        if any((folder / name).exists() for name in analytics):
            files.update(analytics)
    if folder == DIST:
        files.update({'setup.html', 'setup-en.html', 'setup.css',
                      'side-panel.js', 'side-panel.css',
                      'page-panel.html', 'page-panel.js', 'page-rail.js',
                      'quick-search.html', 'quick-search.js', 'quick-search.css'})

    for name in files:
        path = folder / name
        if path.resolve() != path or not path.is_file():
            raise ValueError(f'Missing or linked file: {folder.name}/{name}')
        if folder != DIST and name in COMMON.union(assets) - {'index.html'}:
            if path.read_bytes() != (DIST / name).read_bytes():
                raise ValueError(f'Inconsistent build: {folder.name}/{name}')
    return sorted(files)


def source_files():
    """Git が追跡するソースのみを収録する。展開したソース ZIP では同梱の一覧を使う。"""
    if (ROOT / '.git').exists():
        listing = subprocess.check_output(['git', 'ls-files', '-z'], cwd=ROOT)
        names = listing.decode('utf-8').split('\0')
    else:
        names = (ROOT / 'SOURCE_FILES.txt').read_text(encoding='utf-8').splitlines()

    selected = set()
    for name in filter(None, names):
        part = PurePosixPath(name)
        if not part.parts or part.is_absolute() or '..' in part.parts or '\\' in name or ':' in name:
            raise ValueError('Invalid source path')
        if name not in SOURCE_ROOT and part.suffix not in SOURCE_TYPES.get(part.parts[0], set()):
            continue
        path = ROOT / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f'Missing or linked source: {name}')
        if name in REMOTE_SOURCE:
            check_remote_source(name, path.read_bytes())
        selected.add(name)

    required = {
        'scripts/new-tab.json', 'scripts/package-new-tab.py',
        'src/lib/new-tab.ts', 'src/ui/new-tab.ts', 'src/ui/styles/new-tab.css', 'tests/new-tab.test.ts',
        'scripts/build-new-tab.mjs', 'scripts/browser-new-tab-check.mjs', 'src/ui/panel-capture.ts',
        'src/lib/library-visit.ts', 'src/lib/saved-link.ts', 'src/lib/saved-link-index.ts',
        'src/lib/capture-recovery-url.ts', 'src/lib/capture-recovery.ts', 'src/ui/migration-notion.ts',
        'tests/saved-link.test.ts', 'tests/capture-recovery.test.ts',
        'public/page-panel.html', 'public/page-panel.js', 'src/lib/page-panel.ts',
        'src/lib/page-panel-auto.ts', 'src/content/page-rail.ts', 'src/lib/page-rail.ts',
        'tests/page-panel.test.ts', 'scripts/browser-page-panel-check.mjs',
        'src/lib/sidebar-access.ts', 'src/ui/sidebar-access.ts', 'src/ui/settings-advanced.ts',
        'tests/sidebar-access.test.ts', 'scripts/browser-sidebar-access-check.mjs', 'scripts/open-truefav-sidebar.mjs',
        'src/ui/side-panel.ts', 'src/ui/side-panel-settings.ts',
        'public/quick-search.html', 'src/ui/quick-search.ts', 'src/ui/search-settings.ts',
        'src/ui/side-search.ts', 'src/ui/search-box.ts', 'src/lib/search-command.ts',
        'src/lib/open-tabs.ts', 'tests/open-tabs.test.ts', 'src/lib/quick-search.ts', 'src/lib/quick-search-results.ts', 'src/lib/search-window.ts',
        'tests/quick-search.test.ts', 'scripts/browser-quick-search-check.mjs',
        'src/lib/quick-search-translations.ts', 'src/lib/sidebar-search-translations.ts',
        'src/ui/styles/quick-search.css', 'src/ui/styles/search-box.css',
        'src/ui/side-panel-filters.ts', 'src/lib/side-panel.ts', 'src/lib/side-panel-translations.ts',
        'src/ui/styles/side-panel.css', 'tests/side-panel.test.ts', 'scripts/browser-side-panel-check.mjs',
        'src/lib/edition.ts', 'src/ui/edition.ts', 'tests/edition.test.ts',
        'src/lib/migration-csv.ts', 'tests/migration-csv.test.ts',
        'src/lib/video-thumbnail.ts', 'tests/video-thumbnail.test.ts', 'scripts/browser-video-thumbnail-check.mjs',
        'src/lib/extension-launcher.ts', 'tests/extension-launcher.test.ts',
        'scripts/browser-about-check.mjs', 'scripts/browser-guide-check.mjs', 'scripts/web-metadata.mjs',
        'scripts/guide-index.mjs', 'scripts/browser-help-search-check.mjs', 'src/guide/search.ts', 'src/guide/example-videos.ts',
        'src/lib/guide-search.ts', 'src/lib/guide-settings.ts', 'src/ui/guide-results.ts',
        'src/ui/styles/guide-results.css', 'tests/guide-search.test.ts', 'tests/guide-settings.test.ts',
        'scripts/browser-attachment-check.mjs', 'scripts/browser-dialog-check.mjs',
        'scripts/browser-page-image-check.mjs', 'src/lib/page-image.ts', 'src/ui/page-image-choice.ts',
        'src/ui/page-image-editor.ts', 'tests/page-image.test.ts', 'tests/page-image-storage.test.ts',
        'tests/page-image-capture.test.ts', 'scripts/browser-page-image-review-check.mjs',
        'scripts/package.py', 'docs/start.md', 'docs/release.md', 'scripts/make-demo-video.py',
        'public/instagram-demo.mp4', 'src/ui/demo-cover.ts',
        'docs/pages.md', 'scripts/build-pages.mjs', 'scripts/browser-pages-check.mjs',
        'web/pages/viewer.js', 'web/pages/connect.js', 'web/pages/drive.js', 'public/icon.svg',
        'web/pages/editor.js', 'web/pages/memo.js',
        'tests/pages-build.test.ts', 'tests/pages-drive.test.ts', 'src/lib/drive-creation.ts',
        'src/ui/memo-conflict.ts', 'tests/pending-memo.test.ts', 'scripts/browser-drive-pair-check.mjs',
        'src/ui/youtube-channel.ts', 'tests/youtube-channel.test.ts', 'tests/youtube-context.test.ts',
        'tests/youtube-storage.test.ts', 'scripts/browser-public-posts-check.mjs',
        'scripts/browser-youtube-channel-check.mjs', 'scripts/browser-drive-reconnect-check.mjs',
        'scripts/browser-web-upgrade-check.mjs', 'scripts/browser-web-update-check.mjs',
        'tests/fediverse-live.test.ts', 'tests/tiktok-live.test.ts',
        'src/lib/mcp-remote-index.ts', 'src/lib/mcp-remote.ts', 'src/ui/mcp-remote-panel.ts',
        'src/lib/mcp-duration.ts', 'src/ui/settings-ai.ts', 'src/ui/mcp-review-sharing.ts',
        'src/lib/mcp-split.ts', 'scripts/browser-split-check.mjs',
        'src/lib/mcp-paged.ts', 'src/lib/mcp-catalog.ts', 'tests/mcp-paged.test.ts', 'tests/mcp-catalog.test.ts',
        'src/ui/styles/mcp-cloud.css', 'scripts/browser-ai-check.mjs',
        'tests/remote-protocol.test.ts', 'tests/remote-cloud.test.ts', 'tests/remote-publisher.test.ts',
    }
    missing = SOURCE_ROOT.union(required, APP_GUIDES) - selected
    if missing:
        raise ValueError(f'Missing from source list: {sorted(missing)}')
    return sorted(selected)


def inline_asset(match):
    asset = (DIST / match[1]).read_text(encoding='utf-8')
    if match[1].endswith('.css'):
        return '<style>' + asset + '</style>'
    if './instagram-demo.mp4' in asset:
        video = base64.b64encode((DIST / 'instagram-demo.mp4').read_bytes()).decode('ascii')
        asset = asset.replace('./instagram-demo.mp4', 'data:video/mp4;base64,' + video)
    return '<script type="module">' + asset.replace('</script', r'<\/script') + '</script>'


def write_demo(destination):
    """デモは単独で開けるよう、画像、動画、方針文書もHTMLに埋め込む。"""
    html = (DIST / 'index.html').read_text(encoding='utf-8')
    html = html.replace('<html lang="ja">', '<html lang="ja" data-demo="true">')
    html = re.sub(r'<title>.*?</title>', '<title>TrueFav — サンプル</title>', html)
    html, css_count = re.subn(r'<link\b[^>]*href="(\./assets/[^"]+\.css)"[^>]*>', inline_asset, html)
    html, js_count = re.subn(r'<script\b[^>]*src="(\./assets/[^"]+\.js)"[^>]*></script>', inline_asset, html)
    if not css_count or js_count != 1 or 'data-demo="true"' not in html:
        raise ValueError('Unexpected extension asset layout')

    policies = (DIST / 'privacy.html').read_text(encoding='utf-8')
    template = '<template id="truefav-policies">' + escape(policies) + '</template>'
    destination.write_text(html.replace('</body>', template + '</body>'), encoding='utf-8')


def app_guide(name):
    """各言語のREADMEから開発者向け区間を省き、画像の参照先を本体ZIPに合わせる。"""
    data = (ROOT / name).read_bytes()
    if name not in READMES:
        return data

    public = re.sub(rb'<!-- source-only -->.*?<!-- /source-only -->', b'', data, flags=re.DOTALL)
    if b'<!-- source-only -->' in public or b'<!-- /source-only -->' in public:
        raise ValueError(f'Unpaired source-only markers in {name}')
    return public.replace(b'](web/about/', b'](web-dist/about/')


def write_app(destination, demo, builds):
    with ZipFile(destination, 'w', ZIP_DEFLATED) as archive:
        for prefix, folder in builds.items():
            for name in build_files(folder):
                archive.write(folder / name, prefix + '/' + name)

        for name in APP_GUIDES:
            archive.writestr(name, app_guide(name))
        archive.write(demo, demo.name)
        archive.writestr('はじめに.txt', (ROOT / 'docs/start.md').read_bytes())


def write_source(destination, sources):
    with ZipFile(destination, 'w', ZIP_DEFLATED) as archive:
        for name in sources:
            archive.write(ROOT / name, name)
        archive.write(DIST / 'THIRD_PARTY_LICENSES.txt', 'THIRD_PARTY_LICENSES.txt')
        archive.writestr('SOURCE_FILES.txt', '\n'.join(sources) + '\n')


def checksums(files):
    lines = [hashlib.sha256(path.read_bytes()).hexdigest() + '  ' + path.name for path in files]
    return '\n'.join(lines) + '\n'


# Windowsのドライブ、WSLの共有とマウント、Linux・macOSのホームを検査する。
# サイト側のアカウントURLと区別するため、Unix形式は大文字小文字と直前の文字も見る。
HOME_PATH = re.compile(
    r'(?:'
    r'(?i:[a-z]:/users/|/wsl(?:\.localhost|\$)/[^/\s]+/home/|/mnt/[a-z]/users/)'
    r'|(?<![\w.-])/(?:home|Users)/'
    r')[\w.-]'
)


def check_markdown_links(name, text, files):
    """ZIP内の文書から、同じZIPに含まれているファイルを開けるか確認する。"""
    # 通常のリンク、画像と参照形式の定義を対象とする。山括弧内では空白も使える。
    links = r'(?:\]\(|^ {0,3}\[[^\]\n]+\]:)\s*(?:<([^>\n]+)>|([^\s)]+))'
    for quoted, plain in re.findall(links, text, re.MULTILINE):
        url = urlsplit(quoted or plain)
        if url.scheme or url.netloc or not url.path:
            continue
        target = posixpath.join(posixpath.dirname(name), unquote(url.path))
        if posixpath.normpath(target) not in files:
            raise ValueError(f'Missing link target in {name}: {url.path}')


def check_zip(path):
    with ZipFile(path) as archive:
        names = archive.namelist()
        files = set(names)
        if len(names) != len(files) or archive.testzip() is not None:
            raise ValueError(f'Broken or duplicate entries in {path.name}')
        for name in names:
            item = PurePosixPath(name)
            if item.is_absolute() or '..' in item.parts or '\\' in name or ':' in name:
                raise ValueError(f'Invalid path in {path.name}')
            if item.name in {'truefav.config.json', '.npmrc', '.env'} or item.suffix in {
                '.key', '.pem', '.jsonl', '.log', '.map',
            }:
                raise ValueError(f'Unexpected file in {path.name}: {name}')
            if item.parts[0] == 'remote':
                check_remote_source(name, archive.read(name))

            if item.suffix.lower() in {'.png', '.mp4'}:
                continue
            text = archive.read(name).decode('utf-8')
            # JSON中の二重のバックスラッシュも区切りとして扱う。検出した内容はログに出さない。
            if HOME_PATH.search(re.sub(r'\\+', '/', text)):
                raise ValueError(f'Personal home path in {path.name}: {name}')
            if item.suffix.lower() == '.md':
                check_markdown_links(name, text, files)


def check_outputs(version, app, source, demo, builds, sources):
    """実際に配る ZIP を開き直す。版違い、設定や過去のファイルの混入を検出する。"""
    check_zip(app)
    check_zip(source)
    with ZipFile(source) as archive:
        expected = set(sources).union({'THIRD_PARTY_LICENSES.txt', 'SOURCE_FILES.txt'})
        if set(archive.namelist()) != expected:
            raise ValueError('Unexpected source ZIP contents')
        for name in sources:
            if archive.read(name) != (ROOT / name).read_bytes():
                raise ValueError(f'Source changed: {name}')

    with ZipFile(app) as archive:
        if archive.read(demo.name) != demo.read_bytes():
            raise ValueError('Demo content mismatch')
        expected = set(APP_GUIDES).union({'はじめに.txt', demo.name})
        for name in APP_GUIDES:
            if archive.read(name) != app_guide(name):
                raise ValueError(f'Guide changed: {name}')
        if archive.read('はじめに.txt') != archive.read('docs/start.md'):
            raise ValueError('Getting started guide mismatch')
        for prefix, folder in builds.items():
            for name in build_files(folder):
                expected.add(prefix + '/' + name)
                if archive.read(prefix + '/' + name) != (folder / name).read_bytes():
                    raise ValueError(f'Build changed: {prefix}/{name}')
        if set(archive.namelist()) != expected:
            raise ValueError('Unexpected application ZIP contents')

    # MCP のビルドは別コマンド。片方だけの更新や別バージョンの混入を防ぐ。
    mcp = [OUT / f'TrueFav-MCP-{version}.zip', OUT / f'truefav-mcp-{version}.tgz']
    mcp_hashes = OUT / f'TrueFav-MCP-{version}-SHA256.txt'
    if not any(path.exists() for path in [*mcp, mcp_hashes]):
        return checksums([app, source, demo])
    if not mcp_hashes.exists() or checksums(mcp) != mcp_hashes.read_text(encoding='utf-8'):
        raise ValueError('Run npm run build:mcp and npm run check:mcp first')
    check_zip(mcp[0])
    with ZipFile(mcp[0]) as archive:
        metadata = json.loads(archive.read('package.json'))
        if metadata['version'] != version or metadata.get('license') != 'MIT':
            raise ValueError('MCP version or license mismatch')
        for name in ('LICENSE.txt', 'ASSETS.md', *PRIVACY_DOCS):
            if archive.read(name) != (ROOT / name).read_bytes():
                raise ValueError(f'Rebuild MCP after changing {name}')
    return checksums([app, source, demo, *mcp])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='既存の配布物を上書きせず検証する')
    options = parser.parse_args()

    version = read_json(ROOT / 'package.json')['version']
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('Invalid version')
    check_build(version)
    sources = source_files()
    builds = {**BROWSERS, 'web-dist': WEB}
    OUT.mkdir(exist_ok=True)
    hashes = OUT / f'TrueFav-{version}-SHA256.txt'

    def paths(folder):
        return (
            folder / f'TrueFav-{version}.zip',
            folder / f'TrueFav-source-{version}.zip',
            folder / f'TrueFav-demo-{version}.html',
        )

    if options.check:
        expected = check_outputs(version, *paths(OUT), builds, sources)
        if hashes.read_text(encoding='utf-8') != expected:
            raise ValueError('SHA-256 mismatch')
    else:
        # 途中で検証に失敗しても、前に作成した配布物を壊さない。
        with TemporaryDirectory(dir=OUT) as staging:
            app, source, demo = paths(Path(staging))
            write_demo(demo)
            write_app(app, demo, builds)
            write_source(source, sources)
            expected = check_outputs(version, app, source, demo, builds, sources)
            staged_hashes = Path(staging) / hashes.name
            staged_hashes.write_bytes(expected.encode('utf-8'))
            for path in (app, source, demo, staged_hashes):
                path.replace(OUT / path.name)

    count = len(expected.splitlines())
    print(f'TrueFav {version}: {len(sources)} source files, ZIP contents and {count} checksums OK')


if __name__ == '__main__':
    main()
