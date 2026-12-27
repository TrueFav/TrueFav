import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { presentationFor } from '../src/integrations/presentation';
import { tiktokPlayer } from '../src/integrations/tiktok/player';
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

test('TikTokの正式な動画・写真URLから投稿番号だけを渡し、短縮URLの展開や他サイトへの接続はしない', () => {
  for (const type of ['video', 'photo']) {
    const url = 'https://www.tiktok.com/@artist/' + type + '/7234567890123456789';
    const saved = url.replace('www.', '') + '/?share=private&autoplay=1#fragment';
    assert.deepEqual(tiktokPlayer(saved), {
      video: type === 'video',
      url,
      src: 'https://www.tiktok.com/player/v1/7234567890123456789?autoplay=0&description=1&music_info=1',
    });
    assert.equal(presentationFor(saved, {}), undefined);
  }
  for (const href of [
    'https://www.tiktok.com/@artist',
    'https://www.tiktok.com/@artist/video/123/embed',
    'https://www.tiktok.com/@artist/video/0',
    'https://www.tiktok.com/@artist/video/123%2f',
    'https://www.tiktok.com@other.test/@artist/video/123',
    'https://www.tiktok.com.other.test/@artist/video/123',
    'http://www.tiktok.com/@artist/video/123',
    'https://vm.tiktok.com/Test/',
    'https://www.tiktok.com/t/Test/',
    instagram,
    nico,
  ])
    assert.equal(tiktokPlayer(href), undefined);
});

test('一覧・詳細のプレーヤーは押すまで接続せず、デモでは通信せず、閉じるとフレームも破棄する', async (t) => {
  const win = new Window({ settings: { disableIframePageLoading: true } });
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: win.document });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
    return win.happyDOM.close();
  });
  for (const url of [instagram, 'https://www.tiktok.com/@creator/video/123?key=private']) {
    const post = Object.freeze(page(url));
    const render = presentationFor(url)?.card?.(post)?.afterTitle;
    assert.ok(render);
    const box = document.createElement('dialog');
    const body = document.createElement('div');
    const footer = document.createElement('div');
    const close = () => {
      box.close();
      box.remove();
    };
    let opens = 0;
    const dialog = (_title: string, _description?: string, options?: { stack?: boolean }) => {
      opens++;
      assert.equal(options?.stack, true);
      // happy-dom は通信を禁止した iframe を文書に接続した瞬間に error にする。
      // 開閉状態だけ実際のダイアログで再現し、本文内の通信結果は試験側から通知する。
      document.body.append(box);
      box.showModal();
      return { box, body, footer, close, setDismissible: () => {} };
    };
    const demo = render({ demo: true, dialog, showSample: () => {} });
    demo.click();
    const action = render({ demo: false, dialog });
    assert.equal(opens, 0);
    assert.equal(body.querySelector('iframe'), null);
    action.click();
    assert.equal(opens, 1);
    // 手動で開いた枠も、順番が来た時点でダイアログが開いていることを確認する。
    await Promise.resolve();
    const frame = body.querySelector('iframe');
    assert.ok(frame);
    assert.equal(new URL(frame.src).host, new URL(url).host);
    assert.equal(frame.referrerPolicy, 'no-referrer');
    assert.equal(frame.src.includes('private'), false);
    assert.doesNotMatch(frame.getAttribute('sandbox') ?? '', /top-navigation|allow-forms/);
    assert.equal(footer.querySelector('a')?.rel, 'noopener noreferrer');
    assert.equal(footer.querySelector('a')?.href.includes('private'), false);
    assert.equal(body.querySelector('script'), null);
    if (url.includes('tiktok.com')) {
      frame.dispatchEvent(new win.Event('error') as unknown as Event);
      assert.equal(body.querySelector('iframe'), null);
      const retry = footer.querySelector<HTMLButtonElement>('.embed-retry');
      assert.ok(retry);
      retry.click();
      await Promise.resolve();
      assert.equal(body.querySelector('iframe')?.src, frame.src);
    }
    close();
    assert.equal(body.querySelector('iframe'), null);
  }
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
