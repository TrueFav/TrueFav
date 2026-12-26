import assert from 'node:assert/strict';
import test from 'node:test';
import { embedForCard, resolveEmbed } from '../src/integrations/embeds';
import { instagramPostEmbed } from '../src/integrations/instagram/embed';
import { tiktokEmbed } from '../src/integrations/tiktok/embed';
import { createBookmark } from '../src/lib/bookmark';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import { embedText } from '../src/ui/embed-text';

const video = 'https://www.tiktok.com/@demo/video/7234567890123456789';
const reel = 'https://www.instagram.com/reel/Lake_414b/';

test('動画・写真は1件の投稿だけを参照し、共有パラメーターと再生指定を除外する', () => {
  for (const [url, kind] of [
    [video, true],
    [video.replace('/video/', '/photo/'), false],
  ] as const) {
    assert.deepEqual(tiktokEmbed(url + '?autoplay=1&token=private#extra'), {
      network: 'tiktok',
      mode: 'frame',
      url,
      video: kind,
      src: 'https://www.tiktok.com/player/v1/7234567890123456789?autoplay=0&description=1&music_info=1',
    });
  }
  for (const [url, kind] of [
    [reel, true],
    [reel.replace('/reel/', '/p/'), false],
  ] as const) {
    assert.deepEqual(instagramPostEmbed(url + '?igsh=private'), {
      network: 'instagram',
      mode: 'frame',
      url,
      video: kind,
      src: url + 'embed/captioned/',
    });
  }
  for (const url of [
    'https://vt.tiktok.com/short/',
    'https://vm.tiktok.com/short/',
    'https://www.tiktok.com/@demo',
    'https://www.tiktok.com/user/../@demo/video/123',
    'https://www.instagram.com/direct/inbox/',
    'https://www.instagram.com/stories/demo/123/',
    'https://www.instagram.com/%2e%2e/p/abc/',
    'https://www.instagram.com.example.org/p/abc/',
  ]) {
    assert.equal(tiktokEmbed(url), undefined, url);
    assert.equal(instagramPostEmbed(url), undefined, url);
  }
});

test('TikTokとInstagramは各版でタイトルだけのカードも同じプレーヤーに渡す', async () => {
  for (const url of [video, reel]) {
    const card = await createBookmark({ url, text: '', title: '', memo: '手元のメモ' });
    const target = embedForCard(card)!;
    assert.equal(target.url, url);
    assert.equal(embedForCard(card, []), undefined);
    assert.equal(embedForCard({ ...card, text: '保存した本文' }), undefined);
    assert.deepEqual(embedForCard({ ...card, title: '自分のタイトル' }), target);
    assert.equal(embedForCard({ ...card, title: '自分のタイトル', text: '保存した本文' }), undefined);
    for (const surface of ['extension', 'web', 'android'] as const) {
      const ctrl = new AbortController();
      assert.deepEqual(await resolveEmbed(target, surface, ctrl.signal), target);
      ctrl.abort();
      assert.equal(await resolveEmbed(target, surface, ctrl.signal), undefined);
    }
  }
});

test('自動表示と解除は選択するサービス名を5言語で案内する', () => {
  const before = currentLanguage();
  try {
    for (const language of Object.keys(languages)) {
      setLanguage(language);
      for (const key of ['automatic', 'revoke'] as const) {
        assert.match(embedText(key, tiktokEmbed(video)!), /TikTok/);
        assert.match(embedText(key, instagramPostEmbed(reel)!), /Instagram/);
      }
    }
  } finally {
    setLanguage(before);
  }
});
