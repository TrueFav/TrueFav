import assert from 'node:assert/strict';
import test from 'node:test';
import { authorFilter, matchesAuthor } from '../src/lib/author-filter';
import type { Bookmark, Post } from '../src/lib/types';

function bookmark(url: string, fields: Partial<Bookmark> = {}): Bookmark {
  return {
    kind: 'bookmark',
    id: 'example',
    title: '作品',
    text: '',
    tags: [],
    authorOverride: '青空',
    savedAt: '2026-01-05T00:00:00.000Z',
    updatedAt: '2026-01-05T00:00:00.000Z',
    url,
    ...fields,
  };
}

test('Xの保存とURL貼り付けはアカウントでまとめ、同名の別人・別サイトを除く', () => {
  const post: Post = {
    ...bookmark('https://x.com/AO/status/11'),
    kind: 'post',
    author: { name: '空の人', handle: 'AO' },
    postedAt: null,
    source: 'like',
    media: [],
    links: [],
  };
  const author = authorFilter(post)!;
  assert.deepEqual(author, { key: 'https://x.com/ao', label: '青空' });
  const earlier = bookmark('https://mobile.twitter.com/ao/status/12?from=example', {
    authorOverride: '旧名',
  });
  assert.ok(matchesAuthor(earlier, author));
  assert.ok(matchesAuthor(post, authorFilter(earlier)!));
  for (const url of [
    'https://x.com/aoi/status/14',
    'https://www.threads.net/@ao/post/7',
    'https://x.com/i/web/status/14',
    'https://x.com.attacker.example/ao/status/14',
    'https://example.com/',
    'invalid',
  ])
    assert.equal(matchesAuthor(bookmark(url), author), false, url);
});

test('手入力した表示名だけの作品は対象外。pixivは作者IDを使いタイトル・タグ・説明を照合しない', () => {
  const url = 'https://www.pixiv.net/artworks/123';
  const artwork = (authorId?: string) =>
    bookmark(url, { pixiv: { author: '青空', authorId }, authorOverride: undefined });
  const selected = authorFilter(artwork('300'))!;
  assert.equal(selected.label, '青空');
  assert.equal(authorFilter(artwork()), undefined);
  assert.equal(authorFilter(bookmark('https://example.org/', { authorOverride: '@ao' })), undefined);
  assert.equal(matchesAuthor(artwork('301'), selected), false);
  assert.ok(matchesAuthor({ ...artwork('300'), url: 'https://www.pixiv.net/artworks/234' }, selected));
});

test('YouTubeの明示したチャンネルと解除を尊重し、ハンドルだけ大小文字をまとめる', () => {
  const video = (youtubeChannel?: string) =>
    bookmark('https://youtu.be/abcDEFG1234', { youtubeChannel, authorOverride: '@AO' });
  const byHandle = authorFilter(video('https://www.youtube.com/@ao'))!;
  assert.ok(matchesAuthor(video(), byHandle));
  assert.equal(authorFilter(video('')), undefined);
  const channel = 'https://www.youtube.com/channel/UC' + 'Ab'.repeat(11);
  const byId = authorFilter(video(channel))!;
  assert.equal(matchesAuthor(video(channel.replace('A', 'a')), byId), false);
  assert.equal(matchesAuthor(video(channel), byHandle), false);
});

test('投稿者名が空でもプロフィールから判定し、別のサーバーの同名アカウントを区別する', () => {
  const status = (site: string) =>
    bookmark('https://' + site + '/@ao/451', {
      social: { network: 'mastodon', actions: ['like'] },
      authorOverride: '',
    });
  const account = authorFilter(status('social.example'))!;
  assert.equal(account.label, '@ao');
  assert.equal(matchesAuthor(status('another.example'), account), false);
  const actor = (id: string) => bookmark('https://bsky.app/profile/' + id + '/post/abc');
  const bluesky = authorFilter(actor('did%3Aweb%3Aao.example'))!;
  assert.ok(matchesAuthor(actor('did:web:ao.example'), bluesky));
  assert.equal(matchesAuthor(actor('did:web:other.example'), bluesky), false);
});
