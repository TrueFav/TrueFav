import assert from 'node:assert/strict';
import test from 'node:test';
import { planEmbed } from '../src/integrations/embeds';
import { embedPlugins } from '../src/integrations/embeds/registry';
import {
  resolveShortEmbed,
  shortEmbedDestination,
  shortEmbedSource,
  shortPlugin,
} from '../src/integrations/embeds/short-embed';
import type { Bookmark } from '../src/lib/types';

const link = (url: string): Bookmark => ({
  kind: 'bookmark',
  id: 'sample',
  url,
  title: 'タイトル',
  memo: '自分のメモ',
  text: '',
  tags: [],
  savedAt: '',
  updatedAt: '',
});
const surfaces = ['browser', 'android-inline', 'android-player', 'external-only'] as const;
const x = 'https://x.com/demo/status/123';
const clip = 'https://www.tiktok.com/@demo/video/345';
const reel = 'https://www.instagram.com/reel/abc/';
const video = 'https://youtu.be/sample_0-12';

test('通常のカードは同じ投稿を表示し、手動操作の開き方だけ端末の対応状況に合わせる', () => {
  for (const url of [x, clip, reel, video]) {
    const card = link(url);
    const browser = planEmbed(card, 'browser');
    const android = planEmbed(card, 'android-inline');
    assert.equal(browser.kind, 'inline');
    assert.equal(android.kind, 'inline');
    assert.deepEqual(android.target, browser.target);
    assert.equal(browser.openInCard, url === x);
    assert.equal(android.openInCard, url !== video);
    assert.equal(planEmbed(card, 'browser', []).kind, 'none');
  }
});

test('カード内に表示できない環境では利用できるプレーヤーだけを提案する', () => {
  for (const surface of ['android-player', 'external-only'] as const) {
    assert.deepEqual(planEmbed(link(clip + '?private=1'), surface), {
      kind: 'external',
      src: 'https://www.tiktok.com/player/v1/345?autoplay=0&description=1&music_info=1',
    });
    assert.equal(planEmbed(link(reel), surface).kind, 'none');
    for (const url of [x, video])
      assert.equal(planEmbed(link(url), surface).kind, surface === 'android-player' ? 'player' : 'none');
  }
});

test('通常・短縮・外部表示のどの経路でも本文や手動編集を優先する', () => {
  for (const url of [x, clip, reel, video, 'https://t.co/abc', 'https://vm.tiktok.com/abc/']) {
    for (const surface of surfaces) {
      for (const edit of [
        { text: '本文' },
        { textEdited: true },
        { pageImage: '' },
        { purged: true },
      ] as const)
        assert.equal(planEmbed({ ...link(url), ...edit }, surface).kind, 'none');
    }
  }
});

test('連携を外すと短縮元の許可・確認と外部プレーヤーもなくなり、別の連携は残る', async () => {
  for (const [service, url, short, other] of [
    ['x', x, 'https://t.co/abc', clip],
    ['tiktok', clip, 'https://vt.tiktok.com/abc/', x],
  ] as const) {
    const without = embedPlugins.filter((plugin) => plugin.short?.service !== service);
    const card = Object.freeze(link(short + '?tracking=ignore'));
    const source = { service, url: short };
    for (const surface of surfaces) {
      const expected = surface === 'external-only' ? { kind: 'none' } : { kind: 'short', source };
      assert.deepEqual(planEmbed(card, surface), expected);
      assert.equal(planEmbed(card, surface, without).kind, 'none');
      assert.equal(planEmbed(link(url), surface, without).kind, 'none');
    }
    assert.equal(planEmbed(link(other), 'browser', without).kind, 'inline');
    assert.equal(shortPlugin(service, without), undefined);
    assert.equal(shortEmbedSource(card, without), undefined);
    assert.equal(shortEmbedDestination(service, url, without), undefined);
    const forbidden = async () => assert.fail('外した連携で転送先を問い合わせた');
    assert.equal(await resolveShortEmbed(source, forbidden, () => true, undefined, without), undefined);
    assert.equal(card.url, short + '?tracking=ignore');
  }
});
