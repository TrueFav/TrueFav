import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { socialTarget } from '../src/content/social';
import { socialOrigins } from '../src/lib/social';

function fixture(url: string, html: string, run: (doc: Document) => void) {
  const win = new Window({ url });
  const doc = win.document as unknown as Document;
  try {
    doc.body.innerHTML = html;
    run(doc);
  } finally {
    void win.happyDOM.close();
  }
}

// 再描画後も同じ投稿の同じ操作であり、解除操作と判別できることを確認する。
function checkReplacement(button: Element, activeButton: string, url: string, action: 'like' | 'bookmark') {
  const before = socialTarget(button)!;
  assert.equal(before?.url, url);
  assert.equal(before.action, action);
  assert.ok(before.element === button);
  assert.equal(before.followReplacement, true);
  assert.equal(before.active(), false);
  const parent = button.parentElement!;
  button.outerHTML = activeButton;
  const after = socialTarget(parent.querySelector('#updated')!)!;
  assert.equal(after?.url, url);
  assert.equal(after.action, action);
  assert.equal(after.active(), true);
  assert.equal(after.current?.(), true);
  return after;
}

const { bluesky, misskey, mastodon } = socialOrigins;
const skyPath = '/profile/demo.example/post/3abc';

test('Blueskyの操作名と日時リンクだけでも投稿を特定し、押下中の表示と解除を区別する', () => {
  fixture(
    bluesky,
    `
    <article>
      <a href="${skyPath}"><time>昨日</time></a>
      <blockquote><a rel="bookmark" href="${skyPath}2"></a><button aria-label="Like"></button></blockquote>
      <button id="like" aria-label="Like (2 likes)" aria-pressed="true"></button>
      <div role="button" id="save" title="保存済投稿へ追加"></div>
    </article>`,
    (doc) => {
      assert.ok(!socialTarget(doc.querySelector('blockquote button')!));
      const liked = checkReplacement(
        doc.querySelector('#like')!,
        '<button id="updated" aria-label="Unlike (3 likes)"></button>',
        bluesky + skyPath,
        'like',
      );
      liked.element.setAttribute('aria-label', 'Add to saved posts');
      assert.equal(liked.current?.(), false);
      const saved = socialTarget(doc.querySelector('#save')!)!;
      assert.equal(saved.action, 'bookmark');
      saved.element.setAttribute('title', '保存を解除');
      assert.equal(saved.active(), true);
      doc
        .querySelector('article')!
        .insertAdjacentHTML('afterbegin', `<a rel="bookmark" href="${skyPath}3"></a>`);
      assert.equal(saved.current?.(), false);
      assert.ok(!socialTarget(saved.element));
    },
  );
});

test('Blueskyでボタン名・投稿者・固定リンクの根拠が不十分な場合は見送る', () => {
  fixture(
    bluesky + skyPath,
    `
    <div data-testid="feedItem-by-demo.example">
      <a rel="bookmark" href="${skyPath}"></a>
      <button aria-label="Like reply"></button>
      <button data-testid="postBookmarkBtn" aria-label="Like"></button>
      <button aria-pressed="true" aria-checked="false"></button>
      <button aria-label="いいねする" disabled></button>
      <div data-testid="postText"><button aria-label="保存する"></button></div>
    </div>
    <article><a aria-label="過去の投稿" href="${skyPath}"></a><button aria-label="Like"></button></article>
    <div data-testid="feedItem-by-other.example"><a href="${skyPath}"><time></time></a><button aria-label="Like"></button></div>
    <div data-testid="postThreadItem-by-demo.example"><a href="${skyPath}2"><time></time></a><button aria-label="Like"></button></div>`,
    (doc) => {
      for (const button of doc.querySelectorAll('button')) assert.ok(!socialTarget(button), button.outerHTML);
    },
  );
});

test('Mastodonの固定リンクと分かれた件数・操作ラベルは同じ投稿内で照合する', () => {
  fixture(
    mastodon,
    `
    <div role="article" data-id="123">
      <div class="status__quote"><a href="/@other/456"><time></time></a></div>
      <a href="/@demo/123" rel="bookmark"></a>
      <footer>
        <span id="count">24</span><span id="name">いいね</span><span id="save">投稿を保存</span>
        <button aria-checked="false" aria-labelledby="count name"></button>
      </footer>
    </div>
    <span id="other">件数</span>`,
    (doc) => {
      const liked = checkReplacement(
        doc.querySelector('button')!,
        '<button id="updated" aria-checked="true" aria-labelledby="count name"></button>',
        mastodon + '/@demo/123',
        'like',
      );
      for (const names of ['name save', 'name missing', 'other name', 'count', 'save']) {
        liked.element.setAttribute('aria-labelledby', names);
        assert.equal(liked.current?.(), false);
        if (names !== 'save') assert.ok(!socialTarget(liked.element));
      }
      assert.equal(socialTarget(liked.element)?.action, 'bookmark');
      liked.element.classList.add('status__action-bar__favourite');
      assert.ok(!socialTarget(liked.element), 'アイコンの種類と読み上げ名が矛盾');
      liked.element.classList.remove('status__action-bar__favourite');
      doc
        .querySelector('footer')!
        .insertAdjacentHTML('beforebegin', '<a href="/@other/456"><time></time></a>');
      assert.ok(!socialTarget(liked.element));
    },
  );
});

test('Mastodonは引用や本文のリンク、カードIDと異なるリンクを採用しない', () => {
  fixture(
    mastodon,
    `
    <article data-id="123">
      <blockquote><a href="/@other/456"><time></time></a><button title="Favourite"></button></blockquote>
      <div class="status__content"><a rel="bookmark" href="/@other/456"></a></div>
      <button title="Bookmark"></button>
    </article>`,
    (doc) => {
      for (const button of doc.querySelectorAll('button')) assert.ok(!socialTarget(button));
      doc
        .querySelector('article')!
        .insertAdjacentHTML('afterbegin', '<a rel="bookmark" href="/@demo/321"></a>');
      assert.ok(!socialTarget(doc.querySelector('article > button')!));
    },
  );
});

test('Misskeyではヘッダーやリアクションの入れ子と絶対URLに対応し、別のノートを除く', () => {
  fixture(
    misskey,
    `
    <div role="article"><section><div>
      <header><a href="${misskey}/notes/id1?ref=home"></a></header>
      <article><header><a href="/notes/id2"></a></header><footer><button><i class="ti-heart"></i></button></footer></article>
      <blockquote><header><a href="/notes/id3"></a></header><footer><button><i class="ti-plus"></i></button></footer></blockquote>
      <footer><div><span role="button"><span><i class="ti-plus"></i></span></span></div></footer>
    </div></section></div>`,
    (doc) => {
      assert.ok(!socialTarget(doc.querySelector('blockquote i')!));
      assert.equal(socialTarget(doc.querySelector('article i')!)?.url, misskey + '/notes/id2');
      const liked = checkReplacement(
        doc.querySelector('[role="button"]')!,
        '<button id="updated"><span><i class="ti-minus"></i></span></button>',
        misskey + '/notes/id1',
        'like',
      );
      liked.element.insertAdjacentHTML('afterend', '<button><i class="ti-heart"></i></button>');
      assert.equal(liked.current?.(), false);
      assert.ok(!socialTarget(liked.element));
    },
  );
});

test('Misskeyは別サーバーや別ノートへのリンクがヘッダー・フッターに混ざれば見送る', () => {
  fixture(
    misskey,
    `
    <article>
      <header><a href="/notes/id1"></a></header>
      <footer><a href="/notes/id1"></a><button><i class="ti-heart"></i></button></footer>
    </article>`,
    (doc) => {
      const heart = socialTarget(doc.querySelector('i')!)!;
      assert.equal(heart.url, misskey + '/notes/id1');
      for (const path of ['/notes/id2', 'https://else.example/notes/id1']) {
        doc.querySelector('footer a')!.setAttribute('href', path);
        assert.equal(heart.current?.(), false);
        assert.ok(!socialTarget(heart.element));
      }
    },
  );
});
