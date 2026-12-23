import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { presentationFor } from '../src/integrations/presentation';
import { bookmarkCardTitle } from '../src/lib/pixiv';
import type { Bookmark } from '../src/lib/types';
import { bookmarkOptions } from '../src/ui/bookmark-options';

const extension = { web: false, demo: false, shared: false };
const web = { ...extension, web: true };
const instagram = 'https://www.instagram.com/creator/reel/example/';
const pixiv = 'https://www.pixiv.net/artworks/12345678';
const youtube = 'https://www.youtube.com/watch?v=aBcd_1234-5';
const nico = 'https://www.nicovideo.jp/watch/sm12345678';

function page(url: string): Bookmark {
  return {
    kind: 'bookmark',
    id: 'test',
    url,
    title: '編集した見出し',
    text: '本文',
    tags: [],
    savedAt: '',
    updatedAt: '',
  };
}

const preview = {
  title: '編集した見出し',
  demo: false,
  sample: false,
  attached: false,
  showSample: () => assert.fail('実データからサンプルを開かない'),
  previewLink: () => assert.fail('プレビュー画像に接続しない'),
};

test('表示部品は投稿URLで選ぶ。登録を外しても編集したタイトルと投稿本文は残る', () => {
  const post = Object.freeze(page(instagram));
  const site = presentationFor(post.url);
  assert.equal(site?.authorHint?.(post.url), '@creator');
  assert.equal(site?.card?.(post)?.hideTitle, false);
  assert.equal(site?.card?.({ ...post, title: 'www.instagram.com' })?.hideTitle, true);
  assert.equal(presentationFor('https://www.instagram.com/creator/'), undefined);
  assert.equal(presentationFor(post.url, {}), undefined);
  assert.equal(bookmarkCardTitle(post), '編集した見出し');
  assert.equal(post.text, '本文');
});

test('編集画面の補足だけを追加できる。投稿と一覧ページ、他サイトの設定は混ざらない', () => {
  const registry = { reddit: { authorHint: () => 'u/example' } };
  const post = 'https://www.reddit.com/r/example/comments/abc123/';
  assert.equal(presentationFor(post, registry)?.authorHint?.(post), 'u/example');
  assert.equal(presentationFor('https://www.reddit.com/r/example/', registry), undefined);
  assert.equal(presentationFor(instagram, registry), undefined);
  assert.equal(presentationFor('https://example.com/', registry), undefined);
});

test('専用プレビューのないサービスにも保存形式の判定で表示を追加できる', () => {
  const registry = { bluesky: { editorHelp: () => '追加の説明' } };
  const profile = 'https://bsky.app/profile/creator.example';
  assert.equal(presentationFor(profile, registry), undefined);
  assert.equal(presentationFor(profile + '/post/test1234', registry), registry.bluesky);
});

test('投稿や作品を通常のページとして再取得しない。動画では保存済みの画像だけを編集する', () => {
  for (const url of [instagram, pixiv, nico]) {
    const post = page(url);
    const options = bookmarkOptions(post, web);
    assert.equal(options.description, presentationFor(url)?.editorHelp?.());
    assert.equal(options.allowPageImage, false);
    assert.equal(options.article, undefined);
  }
  const saved = { ...page(youtube), pageImage: 'https://i.ytimg.com/vi/aBcd_1234-5/hqdefault.jpg' };
  assert.equal(bookmarkOptions(page(youtube), web).allowPageImage, false);
  assert.equal(bookmarkOptions(saved, extension).allowPageImage, true);
  assert.equal(bookmarkOptions(saved, { ...web, demo: true }).allowPageImage, false);
  assert.equal(bookmarkOptions(undefined, web).allowPageImage, true);
  assert.equal(bookmarkOptions(undefined, extension).allowPageImage, false);
});

test('表紙を解除した作品や添付済みの作品では、再表示しても表紙を取り直さない', () => {
  const post = page(pixiv);
  const site = presentationFor(post.url);
  const cover = site?.card?.(post)?.cover;
  assert.ok(cover);
  assert.equal(cover({ ...preview, attached: true }), undefined);
  const cleared = site?.card?.({ ...post, pixiv: { coverCleared: true } })?.cover;
  assert.ok(cleared);
  assert.equal(cleared(preview), undefined);
});

test('動画の表示は保存先と対応するサムネイルだけを使い、別動画・デモ・添付済み画像を除く', async (t) => {
  const window = new Window();
  t.after(() => window.happyDOM.close());
  for (const [url, pageImage] of [
    [youtube, 'https://i.ytimg.com/vi/aBcd_1234-5/hqdefault.jpg'],
    [nico, 'https://nicovideo.cdn.nimg.jp/thumbnails/12345678/12345678.00001234.L'],
  ]) {
    const site = presentationFor(url);
    const post = { ...page(url), pageImage };
    const cover = site?.card?.(post)?.cover;
    assert.ok(cover);
    assert.equal(cover({ ...preview, demo: true }), undefined);
    assert.equal(cover({ ...preview, attached: true }), undefined);
    assert.equal(
      site?.card?.({ ...post, pageImage: pageImage.replace('1234', '4332') })?.cover?.(preview),
      undefined,
    );
    const frame = window.document.createElement('a') as unknown as HTMLAnchorElement;
    assert.equal(
      cover({
        ...preview,
        previewLink: (source, label, _, urls) => {
          assert.equal(source, post);
          assert.ok(label.includes(post.title));
          assert.deepEqual(urls, [pageImage]);
          return frame;
        },
      }),
      frame,
    );
    assert.equal(frame.classList.contains('video-thumbnail'), true);
  }
});
