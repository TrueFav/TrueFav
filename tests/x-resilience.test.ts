import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { startCapture } from '../src/integrations/x/capture';
import { extractPost } from '../src/integrations/x/extract';
import type { CapturedPost } from '../src/lib/types';

function timeline() {
  const win = new Window({ url: 'https://x.com/home' });
  const doc = win.document as unknown as Document;
  const saved: CapturedPost[] = [];
  const anchors: Element[] = [];
  const stop = startCapture(
    doc,
    {
      settings: () => ({ captureEnabled: true, actions: ['like', 'bookmark'], tagPromptEnabled: false }),
      async save(post) {
        saved.push(post);
        return { ...post, tags: [], savedAt: '2026-12-21T00:00:00Z', updatedAt: '2026-12-21T00:00:00Z' };
      },
      saved(_, anchor) {
        anchors.push(anchor);
      },
      failed(error) {
        throw error;
      },
    },
    15,
  );
  function post(id: string, markup: string) {
    const card = doc.createElement('article');
    card.dataset.href = '/alice/status/' + id;
    card.innerHTML =
      '<a href="/alice">Alice</a><a href="/alice/status/' +
      id +
      '">1時間</a>' +
      '<div lang="ja" dir="auto">テスト投稿</div><div role="toolbar">' +
      markup +
      '</div>';
    doc.body.append(card);
    return card;
  }
  function click(button: Element) {
    const event = new win.MouseEvent('click', { bubbles: true, button: 0 });
    Object.defineProperty(event, 'isTrusted', { value: true });
    button.dispatchEvent(event as unknown as Event);
  }
  return {
    post,
    click,
    saved,
    anchors,
    async close() {
      stop();
      await win.happyDOM.close();
    },
  };
}

test('Xの新旧の表示が混ざっても、投稿リンク・投稿者・操作と選択状態が揃えば保存する', async (t) => {
  const f = timeline();
  t.after(f.close);
  const mixed = f.post(
    '201',
    '<span role="button" data-engagement-action="like" aria-pressed="false"><i></i></span>',
  );
  mixed.dataset.testid = 'tweet';
  const like = mixed.querySelector('[role="button"]')!;
  f.click(like.firstElementChild!);
  const updated = like.cloneNode(true) as Element;
  updated.setAttribute('aria-pressed', 'true');
  like.replaceWith(updated);
  const alt = f
    .post('202', '<button title="Bookmark" aria-pressed="false"></button>')
    .querySelector('button')!;
  f.click(alt);
  alt.setAttribute('aria-pressed', 'true');
  const slot = f.post('203', '<button data-engagement-action="bookmark" aria-checked="false"></button>');
  slot.querySelector('[role="toolbar"]')!.removeAttribute('role');
  const mark = slot.querySelector('button')!;
  f.click(mark);
  mark.setAttribute('aria-checked', 'true');
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(f.saved.map((p) => p.id + ':' + p.source).sort(), [
    '201:like',
    '202:bookmark',
    '203:bookmark',
  ]);
  assert.ok(f.saved.every((p) => p.text === 'テスト投稿' && p.author.handle === 'alice'));
  assert.ok(f.anchors.includes(updated));
});

test('Xで投稿IDや操作種別が矛盾する場合や引用・メニュー・非表示のボタンには反応しない', async (t) => {
  const f = timeline();
  t.after(f.close);
  for (const [index, attrs] of [
    'data-engagement-action="reply" data-testid="like"',
    'data-engagement-action="like" aria-label="Bookmark"',
    'data-engagement-action="like" hidden',
    'data-engagement-action="like" aria-checked="true"',
    'title="Dislike"',
    'aria-label="Like this comment"',
    'aria-labelledby="outside"',
  ].entries()) {
    const card = f.post(String(301 + index), '<button ' + attrs + ' aria-pressed="false"></button>');
    card.insertAdjacentHTML('beforeend', '<span id="outside">Like</span>');
    const button = card.querySelector('button')!;
    f.click(button);
    button.setAttribute('aria-pressed', 'true');
  }
  for (const [index, section] of [
    'role="menu"',
    'data-testid="tweetText"',
    'data-testid="quoteTweet"',
  ].entries()) {
    const card = f.post(
      String(401 + index),
      '<div ' + section + '><button data-testid="like" aria-pressed="false"></button></div>',
    );
    card.dataset.testid = 'tweet';
    const button = card.querySelector('button')!;
    f.click(button);
    button.setAttribute('aria-pressed', 'true');
  }
  const conflict = f.post('501', '<button data-testid="like"></button>');
  conflict.dataset.testid = 'tweet';
  conflict.querySelector('a[href*="/status/"]')!.innerHTML = '<time>昨日</time>';
  conflict.insertAdjacentHTML('afterbegin', '<a href="/alice/status/502"><time>今日</time></a>');
  assert.equal(extractPost(conflict), null);
  conflict.querySelector('a')!.remove();
  conflict.dataset.href = '/alice/status/503';
  assert.equal(extractPost(conflict), null);
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(f.saved, []);
});
