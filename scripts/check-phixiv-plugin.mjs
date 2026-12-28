// 通常版のビルドを残したまま、同じデータをプラグインのない版で開く。実サービスに接続しない。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { omitRegistrations, preparePluginFixture } from './plugin-fixture.mjs';

const temp = await realpath(tmpdir());
const staging = await mkdtemp(join(temp, 'truefav-no-phixiv-'));
const source = (name) => join(staging, name);
const omit = (file, entries) => omitRegistrations(source(file), entries);

try {
  await preparePluginFixture(source, { full: true, exclude: 'src/integrations/phixiv' });
  await omit('src/lib/phixiv.ts', [
    "import { artworkLink } from '../integrations/phixiv/link';",
    'phixiv: artworkLink,',
  ]);
  await omit('src/integrations/artwork.ts', ["import { phixiv } from './phixiv';", 'phixiv,']);
  const run = (...args) =>
    execFileSync(process.execPath, args, {
      cwd: staging,
      stdio: 'inherit',
      windowsHide: true,
      env: {
        ...process.env,
        TRUEFAV_WEB_GOOGLE_CLIENT_ID: '',
        TRUEFAV_IOS_SHORTCUT_URL: '',
        TRUEFAV_WEB_PUBLIC_URL: '',
      },
    });
  run('node_modules/typescript/bin/tsc', '--noEmit');
  run(
    '--import',
    'tsx',
    '--input-type=module',
    '-e',
    [
      "import assert from 'node:assert/strict';",
      "import { phixivAvailable, phixivLink, phixivImagePath, validPhixivImagePath } from './src/lib/phixiv.ts';",
      "import { remoteCardThumbnails } from './src/lib/card-thumbnails.ts';",
      "import { pairRemote, UnsupportedPhixiv } from './src/lib/mcp-remote.ts';",
      'assert.equal(phixivAvailable, false);',
      "const url = 'https://www.pixiv.net/artworks/456';",
      "const path = 'img-master/img/2025/10/15/01/02/03/456_p0_master1200.jpg';",
      'assert.equal(validPhixivImagePath(url, path), true);',
      'assert.deepEqual(phixivLink(url, true), {});',
      'assert.deepEqual(phixivLink(url, true, true, path), {});',
      "assert.equal(phixivImagePath({ kind:'bookmark', url, pixiv:{previewUrl:'https://i.pximg.net/' + path} }), undefined);",
      "const card = { kind:'bookmark', url, pixiv:{coverSource:'https://i.pximg.net/' + path} };",
      'assert.deepEqual(remoteCardThumbnails(card, {phixiv:true}), []);',
      "assert.deepEqual(remoteCardThumbnails(card, {phixiv:true, linked:true}), ['https://embed.pixiv.net/artwork.php?illust_id=456']);",
      "await assert.rejects(pairRemote('https://example.invalid','unused',{tag:'AI', phixiv:true}), UnsupportedPhixiv);",
    ].join('\n'),
  );
  run('--import', 'tsx', 'scripts/build.mjs');
  run('scripts/build-web.mjs');
  run('scripts/check-web.mjs');
  run('scripts/build-mcp.mjs');
  run('scripts/check-mcp.mjs');

  const browser = (script, env) =>
    execFileSync(process.execPath, ['scripts/browser-' + script + '-check.mjs'], {
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, ...env },
    });
  browser('pixiv-cover', {
    TRUEFAV_TEST_NO_PHIXIV: '1',
    TRUEFAV_WEB_BUILD: source('web-dist'),
    TRUEFAV_BUILD: source('dist'),
  });
  browser('phixiv', { TRUEFAV_NO_PHIXIV_BUILD: source('web-dist') });
} finally {
  assert.equal(dirname(await realpath(staging)), temp);
  await rm(staging, { recursive: true, force: true, maxRetries: 3 });
}
