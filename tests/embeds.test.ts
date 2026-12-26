import assert from 'node:assert/strict';
import test from 'node:test';
import { embedForCard, resolveEmbed } from '../src/integrations/embeds';
import { xEmbed } from '../src/integrations/x/embed';
import { xEmbedHeight } from '../src/integrations/x/embed-size';
import { libraryRow } from '../src/lib/attachment-summary';
import { canSupplementWithEmbed, isRepeatedLink } from '../src/lib/card-external';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { cardPreference, detailPreference, xCardPreference } from '../src/lib/embed-preference';
import type { Bookmark, Post } from '../src/lib/types';

const url = 'https://x.com/example/status/123';
const card: Bookmark = {
  kind: 'bookmark',
  id: 'demo',
  title: 'x.com',
  text: '',
  url,
  tags: [],
  savedAt: '',
  updatedAt: '',
};

test('タイトル・取得した投稿者や日時だけなら本文を埋め込みで補い、保存内容は残す', () => {
  for (const basic of [
    { title: '保存したタイトル' },
    { postedAt: '2026-01-01' },
    {
      title: '共有した投稿',
      social: { network: 'x', actions: [], author: { name: '投稿者', handle: 'demo' } },
      postedAt: '2026-01-01',
      text: url,
    },
  ]) {
    const bookmark = Object.freeze({ ...card, ...basic });
    assert.equal(embedForCard(bookmark)?.network, 'x');
    assert.equal(bookmark.title, basic.title ?? card.title);
  }
  assert.equal(
    embedForCard({
      ...card,
      title: '動画タイトル',
      url: 'https://youtu.be/sample_0-12',
      postedAt: '2026-01-01',
    })?.network,
    'youtube',
  );
  assert.equal(
    embedForCard({
      ...card,
      title: '動画タイトル',
      url: 'https://www.nicovideo.jp/watch/sm123',
      nicoAuthor: { name: '投稿者' },
    })?.network,
    'niconico',
  );
});

test('本文や画像を保存済みなら自動で埋め込まない。メモとタグは別に残す', () => {
  assert.equal(canSupplementWithEmbed({ ...card, memo: '行きたい', tags: ['旅'] }), true);
  assert.equal(canSupplementWithEmbed({ ...card, text: '  ' + url + '\n' }), true);
  assert.equal(isRepeatedLink({ ...card, text: '  ' + url + '\n' }), true);
  assert.equal(isRepeatedLink({ ...card, text: 'https://example.org/other' }), false);
  assert.equal(isRepeatedLink({ ...card, text: '本文 ' + url }), false);
  assert.equal(canSupplementWithEmbed({ ...card, text: '投稿の本文' }), false);
  assert.equal(canSupplementWithEmbed({ ...card, text: '参考 ' + url }), false);
  assert.equal(canSupplementWithEmbed({ ...card, text: url + '\n' + url }), false);
  assert.equal(canSupplementWithEmbed({ ...card, textEdited: true }), false);
  const photo = {
    ...card,
    kind: 'post' as const,
    author: { name: 'Alice', handle: 'alice' },
    links: [],
    media: [{ type: 'image' as const, url: 'https://example.org/photo.jpg' }],
    postedAt: null,
    source: 'like' as const,
  };
  assert.equal(canSupplementWithEmbed(photo), false);
  assert.equal(canSupplementWithEmbed({ ...photo, media: [], text: '本文 ' + url }), false);
  assert.equal(canSupplementWithEmbed({ ...photo, media: [], text: url }), true);
  for (const saved of [
    { textEdited: true, text: url },
    { title: '補ったタイトル', text: '短い本文' },
    { avatarOverride: '' },
    { postedAtCleared: true },
    { instagram: { authorCleared: true } },
    { pageImage: '' },
    { youtubeChannel: '' },
    { authorOverride: '投稿者' },
    { pageImage: 'https://example.org/image.png' },
    { text: '保存本文' },
  ] satisfies Partial<Bookmark>[])
    assert.equal(embedForCard({ ...card, ...saved }), undefined);
});

test('動画と一致する表紙・作品タグは残して埋め込む。解除・手動修正・添付は優先する', () => {
  const youtube = {
    ...card,
    title: '動画のタイトル',
    url: 'https://www.youtube.com/watch?v=sample_0-12',
    pageImage: 'https://i.ytimg.com/vi/sample_0-12/hqdefault.jpg',
  };
  const nico = {
    ...card,
    url: 'https://www.nicovideo.jp/watch/sm123',
    pageImage: 'https://nicovideo.cdn.nimg.jp/thumbnails/123/123.1.L',
    nicoTags: ['旅行'],
  };
  assert.equal(embedForCard(youtube)?.network, 'youtube');
  assert.equal(embedForCard(nico)?.network, 'niconico');
  assert.equal(embedForCard({ ...nico, pageImage: undefined })?.network, 'niconico');
  for (const video of [youtube, nico]) {
    for (const changes of [
      { pageImage: '' },
      { pageImage: video === youtube ? nico.pageImage : youtube.pageImage },
      { pageImage: video.pageImage + '?token=private' },
      { text: '動画の説明' },
      { textEdited: true },
      { authorOverride: '別名' },
      { postedAtCleared: true },
      { attachments: { images: [{ data: 'test' }] } },
    ] satisfies Partial<Bookmark>[]) {
      const saved = { ...video, ...changes };
      assert.equal(embedForCard(saved), undefined);
      assert.equal(embedForCard(libraryRow(saved)), undefined);
    }
  }
  assert.equal(
    embedForCard({ ...youtube, pageImage: youtube.pageImage.replace('sample', 'second') }),
    undefined,
  );
});

test('Xの動画サムネイルと投稿リンクは埋め込む。写真・動画本体・不正な画像が混じれば控える', () => {
  const poster = {
    type: 'video' as const,
    url,
    previewUrl: 'https://pbs.twimg.com/tweet_video_thumb/abc.jpg',
  };
  const post: Post = {
    ...card,
    kind: 'post',
    id: '123',
    author: { name: 'Example', handle: 'example' },
    postedAt: null,
    links: [],
    media: [poster],
    source: 'like',
  };
  assert.equal(embedForCard(post)?.network, 'x');
  assert.equal(embedForCard({ ...post, id: '456' }), undefined);
  for (const extra of [
    { ...poster, type: 'image' as const, url: 'https://pbs.twimg.com/media/photo.jpg' },
    { ...poster, url: 'https://example.org/clip.mp4' },
    { ...poster, previewUrl: 'https://example.org/bad.jpg' },
  ]) {
    assert.equal(embedForCard({ ...post, media: [poster, extra] }), undefined);
    assert.equal(embedForCard({ ...post, media: [extra, poster] }), undefined);
  }
});

test('Xの高さ通知は同じ公式フレームからの有効な寸法だけを使用', () => {
  const sender = {} as Window;
  const message = (height: unknown, method = 'twttr.private.resize') => ({
    source: sender,
    origin: 'https://platform.twitter.com',
    data: { 'twttr.embed': { method, params: [{ width: 300, height }] } },
  });
  assert.equal(xEmbedHeight(message(816.2), sender), 817);
  assert.equal(xEmbedHeight(message(162), sender), 162);
  assert.equal(xEmbedHeight(message(200), {} as Window), undefined);
  assert.equal(xEmbedHeight({ ...message(200), source: null }, null), undefined);
  assert.equal(xEmbedHeight({ ...message(200), origin: 'https://example.com' }, sender), undefined);
  assert.equal(xEmbedHeight(message(200, 'twttr.private.rendered'), sender), undefined);
  for (const height of [0, -1, '300', null, NaN, Infinity, 200000])
    assert.equal(xEmbedHeight(message(height), sender), undefined);
});

test('Xの公開用リンクだけを正規化して公式表示に渡す', () => {
  for (const host of ['x.com', 'mobile.twitter.com', 'www.x.com']) {
    assert.deepEqual(xEmbed('https://' + host + '/example/status/123/photo/1?s=secret#extra'), {
      network: 'x',
      mode: 'frame',
      src:
        'https://platform.twitter.com/embed/Tweet.html?dnt=true&id=123&lang=' +
        currentLanguage().toLowerCase(),
      url,
    });
  }
  assert.equal(xEmbed('https://twitter.com/i/web/status/231')?.url, 'https://x.com/i/status/231');
  for (const href of [
    'https://x.com/messages/123',
    'https://x.com/messages/status/123',
    'https://x.com/@test',
    'http://x.com/example/status/123',
    'https://x.com.attacker.invalid/example/status/123',
    'https://user@x.com/example/status/123',
    'https://x.com:443/example/status/123',
    'https://x.com/unknown/%2e%2e/example/status/123',
    url + '/unexpected',
    url + '\n',
  ]) {
    assert.equal(xEmbed(href), undefined, href);
  }
});

test('Xは詳細だけの設定を流用しない。投稿IDは丸めず言語だけを加える', () => {
  const before = currentLanguage();
  try {
    for (const language of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
      setLanguage(language);
      const target = xEmbed('https://x.com/i/web/status/1234567890123456789?tracking=private')!;
      assert.equal(
        target.src,
        'https://platform.twitter.com/embed/Tweet.html?dnt=true&id=1234567890123456789&lang=' +
          language.toLowerCase(),
      );
      assert.equal(detailPreference(target), undefined);
    }
  } finally {
    setLanguage(before);
  }
});

test('Xの自動表示は一覧と詳細で共用し、取り消しや保存不能時は外部接続しない', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map([['truefav.detailPreview.v1.x', 'allow']]);
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key),
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
    });
    const preference = xCardPreference()!;
    assert.equal(preference.enabled(), false);
    assert.equal(preference.set(true), true);
    assert.equal(xCardPreference()!.enabled(), true);
    assert.equal(cardPreference(embedForCard(card)!)!.enabled(), true);
    const video = embedForCard({ ...card, title: '', url: 'https://youtu.be/sample_0-12' })!;
    const old = detailPreference(video)!;
    assert.equal(old.set(true), true);
    assert.equal(cardPreference(video)!.enabled(), false);
    assert.equal(cardPreference(video)!.set(true), true);
    assert.equal(cardPreference(video)!.enabled(), true);
    assert.equal(cardPreference({ ...video, network: 'tiktok' })!.enabled(), false);
    assert.equal(cardPreference({ ...video, mode: 'external' }), undefined);
    assert.equal(preference.set(false), true);
    assert.equal(xCardPreference()!.enabled(), false);
    assert.equal(cardPreference(video)!.enabled(), true);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
    assert.equal(preference.set(true), false);
    assert.equal(preference.enabled(), false);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('プラグインを外した場合、ファイル、削除済みのカードには表示しない', () => {
  assert.equal(embedForCard(card, []), undefined);
  assert.equal(embedForCard({ ...card, trashedAt: '2026-01-01' }), undefined);
  assert.equal(embedForCard({ ...card, purged: true }), undefined);
  assert.equal(embedForCard({ ...card, file: {} as Bookmark['file'] }), undefined);
  assert.equal(
    embedForCard({
      ...card,
      kind: 'post',
      author: { name: 'demo', handle: 'example' },
      postedAt: null,
      media: [],
      links: [],
      source: 'like',
      trashedAt: '2026-01-01',
    })?.network,
    undefined,
  );
  assert.equal(detailPreference(embedForCard(card)!), undefined);
  assert.equal(embedForCard({ ...card, url: 'https://www.reddit.com/comments/abcd123/' }), undefined);
});

test('初期はオフ。YouTubeの再生先を環境別に選び、取り消し後は解決しない', async () => {
  const target = embedForCard({ ...card, title: 'youtu.be', url: 'https://youtu.be/sample_0-12?si=secret' })!;
  assert.equal(detailPreference(target)?.enabled(), false);
  const controller = new AbortController();
  for (const surface of ['web', 'extension', 'android'] as const) {
    const result = await resolveEmbed(target, surface, controller.signal);
    assert.equal(
      result?.src,
      'https://www.youtube' + (surface === 'web' ? '-nocookie' : '') + '.com/embed/sample_0-12',
    );
  }
  controller.abort();
  assert.equal(await resolveEmbed(target, 'web', controller.signal), undefined);
});
