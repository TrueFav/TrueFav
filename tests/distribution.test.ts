import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { demoCover } from '../src/ui/demo-cover';

const text = (path: string) => readFileSync(path, 'utf8');

test('本体のMIT表記と素材一覧は同じ版を対象にする', () => {
  const pkg = JSON.parse(text('package.json'));
  const lock = JSON.parse(text('package-lock.json')).packages[''];
  assert.equal(pkg.license, 'MIT');
  assert.equal(lock.license, pkg.license);
  assert.equal(pkg.private, true);

  const license = text('LICENSE.txt');
  const assets = text('ASSETS.md');
  assert.ok(license.includes('TrueFav ' + pkg.version));
  assert.ok(assets.includes('TrueFav ' + pkg.version));
  assert.match(license, /^MIT License\s+Copyright \(c\) 2026 TrueFav contributors/);
  assert.match(license, /copies or substantial portions of the Software/);
  assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS"/);
  assert.match(license, /ASSETS\.md/);
  assert.match(assets, /ロゴ画像自体にもMITライセンスは適用しません/);
});

test('動画とMCPで使う表紙は同じ制作時のものを収録する', () => {
  const video = readFileSync('public/instagram-demo.mp4');
  const digest = createHash('sha256').update(video).digest('hex');
  const source = text('src/ui/demo-cover.ts');
  assert.ok(source.includes('// MP4 SHA-256: ' + digest), '動画と表紙を一緒に生成してください。');

  const bytes = Buffer.from(demoCover, 'base64');
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  assert.equal(video.toString('ascii', 4, 8), 'ftyp');
});
