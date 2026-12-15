// 通常版のビルドやローカル設定に依存しない。毎回、空の出力先から始める。
import { lstat, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const assets = {
  'index.html': 'web/pages/index.html',
  'viewer.js': 'web/pages/viewer.js',
  'style.css': 'web/pages/style.css',
  'icon.svg': 'public/icon.svg',
  'LICENSE.txt': 'LICENSE.txt',
  'ASSETS.md': 'ASSETS.md',
};

function policy(drive, edit) {
  const google = 'https://accounts.google.com/gsi/';
  const files = 'https://www.googleapis.com/drive/v3/files';
  const connections = [google, files, files + '/'];
  if (edit) {
    connections.push(
      'https://www.googleapis.com/drive/v2/files/',
      'https://www.googleapis.com/upload/drive/v2/files/',
    );
  }
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "img-src 'self'",
    "script-src 'self'" + (drive ? ' ' + google + 'client' : ''),
    "style-src 'self'" + (drive ? ' ' + google + 'style' : ''),
    ...(drive ? ['connect-src ' + connections.join(' '), 'frame-src ' + google] : []),
  ].join('; ');
}

export async function buildPages(mode, clientId = '', root = 'release') {
  if (!['demo', 'drive', 'edit'].includes(mode)) throw Error('公開モードを確認してください。');
  const edit = mode === 'edit';
  const drive = mode === 'drive' || edit;
  const files = { ...assets };
  if (drive) {
    if (!/^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) || clientId.length > 255)
      throw Error('Web アプリケーション用の Google クライアント ID を確認してください。');
    files['connect.js'] = 'web/pages/connect.js';
    files['drive.js'] = 'web/pages/drive.js';
  }
  if (edit) {
    files['editor.js'] = 'web/pages/editor.js';
    files['memo.js'] = 'web/pages/memo.js';
  }

  await mkdir(root, { recursive: true });
  const out = await mkdtemp(join(root, 'pages-' + mode + '-'));
  for (const [name, path] of Object.entries(files)) {
    if (!(await lstat(path)).isFile()) throw Error('通常ファイルが必要です ' + path);
    let content = await readFile(path, 'utf8');
    if (name === 'index.html') {
      const csp = policy(drive, edit);
      const marker = '<meta name="truefav-memo-edit" content="enabled" />';
      content = content.replace('__CSP__', csp).replace('__CLIENT_ID__', drive ? clientId : '');
      if (edit) content = content.replace('</head>', marker + '\n  </head>');
      if (
        content.includes(marker) !== edit ||
        !content.includes('content="' + csp + '"') ||
        !content.includes('name="truefav-google-client" content="' + (drive ? clientId : '') + '"')
      )
        throw Error('試験ページの設定欄を確認してください。');
    }
    await writeFile(join(out, name), content, { flag: 'wx' });
  }
  return out;
}

if (import.meta.main) {
  // 標準出力は Actions が受け取る今回のフォルダー名だけ。
  console.log(await buildPages(process.argv[2] ?? 'demo', process.env.TRUEFAV_WEB_GOOGLE_CLIENT_ID));
}
