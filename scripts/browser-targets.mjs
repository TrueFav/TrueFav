import { cp, readFile, writeFile, readdir, unlink } from 'node:fs/promises';
import { join, relative } from 'node:path';

// Chrome 用の設定は元のまま残し、コピーからブラウザごとの設定を作る。
// 拡張 ID が同じでも、Chrome 用の認証設定はほかのブラウザへ引き継がない。
export function browserManifest(chromeManifest, target) {
  const m = structuredClone(chromeManifest);
  delete m.oauth2;
  if (target === 'chromium') return m;

  delete m.key;
  delete m.minimum_chrome_version;
  m.background = { scripts: ['background.js'], persistent: false };

  if (target === 'firefox') {
    m.browser_specific_settings = {
      gecko: {
        id: 'truefav@truefav.github.io',
        strict_min_version: '140.0',
      },
    };
  } else if (target === 'safari') {
    // Safari 向けの変換素材では、利用できない identity 権限を外す。
    m.permissions = m.permissions.filter((p) => p !== 'identity');
    m.optional_permissions = m.optional_host_permissions;
    delete m.optional_host_permissions;
  } else throw new Error('Unexpected browser target');

  return m;
}

export async function buildTargets() {
  const manifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
  // Google 未設定の Chrome 版も、ほかのブラウザ向けの版も oauth2 を持たない。
  // Chrome 専用の接続ガイドをコピーしない版では、そのことを管理画面に伝える。
  const html = await readFile('dist/index.html', 'utf8');
  const withoutGuide = html.replace('<html ', '<html data-setup-guide="false" ');
  if (withoutGuide === html) throw new Error('Missing html element in dist/index.html');

  for (const target of ['chromium', 'firefox', 'safari']) {
    const out = 'dist-' + target;
    const include = (path) => !/^setup(?:-en)?\.(html|css)$/.test(relative('dist', path));
    await cp('dist', out, { recursive: true, filter: include });
    await writeFile(out + '/index.html', withoutGuide);

    for (const path of await readdir(out + '/assets')) {
      if (/^index-[\w-]+\.(js|css)$/.test(path) && !(await readdir('dist/assets')).includes(path))
        await unlink(join(out, 'assets', path));
    }

    await writeFile(
      out + '/manifest.json',
      JSON.stringify(browserManifest(manifest, target), null, 2) + '\n',
    );
  }
}
