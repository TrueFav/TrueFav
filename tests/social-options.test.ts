import assert from 'node:assert/strict';
import test from 'node:test';
import { captureAdapters, postAdapters } from '../src/integrations/capture';
import { captureTerms, socialDescriptions } from '../src/integrations/capture-descriptions';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { captureOrigins } from '../src/lib/social';
import { availableCaptureServices, siteLabel, supportsCustomServers } from '../src/ui/social-options';

test('初回選択と設定の候補から手動専用と配布対象外の連携を除く。案内の登録だけでは有効にならない', (t) => {
  const original = availableCaptureServices();
  assert.equal(original[0], 'x');
  assert.ok(original.includes('misskey'));
  assert.ok(!original.some((key) => ['instagram', 'threads', 'reddit'].includes(key)));

  const { x } = postAdapters;
  const { misskey } = captureAdapters;
  t.after(() => {
    postAdapters.x = x;
    captureAdapters.misskey = misskey;
  });
  delete postAdapters.x;
  delete captureAdapters.misskey;

  const remaining = availableCaptureServices();
  assert.deepEqual(
    remaining,
    original.filter((key) => key !== 'x' && key !== 'misskey'),
  );
  assert.deepEqual(remaining.filter(supportsCustomServers), ['mastodon']);
  assert.ok(socialDescriptions.misskey());
});

test('初回選択ではサーバー名、設定ではサービスとサーバー名を併記し、利用規約は対象サーバーだけに表示', () => {
  const origin = captureOrigins.misskey;
  assert.equal(siteLabel('misskey', origin, 'start'), 'misskey.io');
  assert.equal(siteLabel('misskey', origin, 'settings'), 'Misskey · misskey.io');
  assert.equal(siteLabel('youtube', captureOrigins.youtube, 'settings'), 'YouTube');
  const terms = captureTerms('misskey', origin);
  assert.ok(terms);
  assert.equal(new URL(terms.href).hostname, 'support.misskey.io');
  assert.equal(captureTerms('misskey', 'https://misskey.io.example'), undefined);
  assert.equal(captureTerms('mastodon', origin), undefined);
});

test('連携の案内を画面を開いた時点の言語で取得する', (t) => {
  const previous = currentLanguage();
  t.after(() => setLanguage(previous));
  setLanguage('en');
  assert.match(socialDescriptions.youtube(), /video URL/);
  setLanguage('ja');
  assert.match(socialDescriptions.youtube(), /動画のURL/);
});
