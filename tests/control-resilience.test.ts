import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { startSocialCapture } from '../src/content/social';
import { createBookmark } from '../src/lib/bookmark';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function feed() {
  const win = new Window({ url: 'https://bsky.app/' });
  const doc = win.document as unknown as Document;
  const saved: string[] = [];
  const anchors: Element[] = [];
  const stop = startSocialCapture(doc, {
    async save(url, action) {
      saved.push(action + ' ' + url);
      return createBookmark({ url, title: '', text: '' });
    },
    saved(_, anchor) {
      anchors.push(anchor);
    },
    failed(error) {
      throw error;
    },
  });
  function post(id: string) {
    const item = doc.createElement('div');
    item.dataset.testid = 'feedItem-by-alice.example';
    item.innerHTML =
      '<a title="昨日" href="/profile/alice.example/post/' +
      id +
      '"></a>' +
      '<div><button data-testid="likeBtn" aria-label="Like"></button>' +
      '<button data-testid="postBookmarkBtn" aria-label="Add to saved posts"></button></div>';
    doc.body.append(item);
    return item;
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
    stop,
    async close() {
      stop();
      await win.happyDOM.close();
    },
  };
}

test('同じ操作欄の連続クリックは別々に確認し、遅れて描き直された同じ投稿のボタンに追従する', async (t) => {
  const f = feed();
  t.after(f.close);
  const card = f.post('3abcxy2');
  const [like, save] = card.querySelectorAll('button');
  f.click(like);
  like.setAttribute('aria-label', 'Unlike');
  f.click(save);
  const next = save.cloneNode(true) as Element;
  save.remove();
  await sleep(40);
  like.after(next);
  next.setAttribute('aria-label', 'Remove from saved posts');
  await sleep(870);
  const url = 'https://bsky.app/profile/alice.example/post/3abcxy2';
  assert.deepEqual(f.saved.sort(), ['bookmark ' + url, 'like ' + url]);
  assert.equal(f.anchors.length, 2);
  assert.ok(f.anchors.includes(next));
  assert.ok(f.anchors.includes(like));
});

test('別投稿への再利用、別位置、選択の解除、別操作への変更、監視停止では保存しない', async (t) => {
  const f = feed();
  t.after(f.close);
  for (const scenario of ['recycle', 'position', 'undo', 'action', 'conflict']) {
    const card = f.post('3' + scenario);
    const like = card.querySelector('button')!;
    f.click(like);
    const next = like.cloneNode(true) as Element;
    next.setAttribute('aria-label', 'Unlike');
    like.replaceWith(next);
    if (scenario === 'recycle') card.querySelector('a')!.href = '/profile/alice.example/post/3changed';
    if (scenario === 'position') next.parentElement!.append(next);
    if (scenario === 'action') {
      next.setAttribute('data-testid', 'postBookmarkBtn');
      next.setAttribute('aria-label', 'Remove from saved posts');
    }
    if (scenario === 'undo') f.click(next);
    if (scenario === 'conflict') next.after(next.cloneNode(true));
  }
  const stopped = feed();
  t.after(stopped.close);
  const button = stopped.post('3stop').querySelector('button')!;
  stopped.click(button);
  button.setAttribute('aria-label', 'Unlike');
  stopped.stop();
  await sleep(880);
  assert.deepEqual(f.saved, []);
  assert.deepEqual(stopped.saved, []);
});
