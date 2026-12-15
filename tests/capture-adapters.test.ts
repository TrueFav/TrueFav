import { exampleFormat } from '../src/lib/example-site';
import { example } from '../src/integrations/example/capture';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { startSocialCapture, socialTarget } from '../src/content/social';
import { captureAdapters } from '../src/integrations/capture';
import { socialOrigins } from '../src/lib/social';
import { cardPublication } from '../src/content/publication';

const video = socialOrigins.tiktok + '/@sample/video/7123456789012345678';

const noSaves = {
  async save() {
    return assert.fail('保存の依頼が届いた');
  },
  saved() {
    assert.fail('未確定の操作が保存された');
  },
  failed() {
    assert.fail('検出の失敗で保存の再試行を求めた');
  },
};

test('同梱から外したサイトと未登録の独自ドメインには操作監視を付けない', async () => {
  const win = new Window({ url: video });
  const doc = win.document as unknown as Document;
  doc.body.innerHTML =
    '<article data-published-at="2026-01-02"><button aria-label="Like"></button></article>';
  const button = doc.querySelector('button')!;
  const stub = {
    defaultView: win,
    addEventListener() {
      assert.fail('監視が始まった');
    },
  } as unknown as Document;

  const original = captureAdapters.tiktok;
  try {
    assert.equal(socialTarget(button)?.url, video);
    assert.equal(cardPublication(button, video, 'tiktok'), '2026-01-02');

    delete captureAdapters.tiktok;
    assert.equal(socialTarget(button), undefined);
    assert.equal(cardPublication(button, video, 'tiktok'), undefined);
    startSocialCapture(stub, noSaves, 'tiktok')();

    win.happyDOM.setURL('https://unregistered.example/notes/1');
    startSocialCapture(stub, noSaves)();
  } finally {
    captureAdapters.tiktok = original;
    await win.happyDOM.close();
  }
});

test('一部の判定が失敗しても他の操作と監視解除を妨げない', async (t) => {
  const win = new Window({ url: video });
  const doc = win.document as unknown as Document;
  doc.body.innerHTML = '<button aria-label="Like"></button>';
  const button = doc.querySelector('button')!;
  let click: ((event: unknown) => void) | undefined;
  const stub = {
    defaultView: win,
    addEventListener(name: string, listener: typeof click) {
      if (name === 'click') click = listener;
    },
    removeEventListener(name: string, listener: typeof click) {
      if (name === 'click' && click === listener) click = undefined;
    },
  } as unknown as Document;

  const warnings = t.mock.method(console, 'warn', () => {});
  const original = captureAdapters.tiktok;
  const fail = (): never => {
    throw new Error('判定できない投稿 ' + video);
  };

  try {
    captureAdapters.tiktok = { target: fail, watchBookmarks: fail };
    const stop = startSocialCapture(stub, noSaves, 'tiktok');
    assert.ok(click);
    click({ isTrusted: true, button: 0, target: button });
    captureAdapters.tiktok.target = () => ({ url: video, action: 'like', element: button, active: fail });
    click({ isTrusted: true, button: 0, target: button });
    stop();
    assert.equal(click, undefined);
    assert.equal(warnings.mock.callCount(), 3);
    for (const call of warnings.mock.calls)
      assert.ok(!JSON.stringify(call.arguments).includes(video), '警告に投稿URLを出さない');

    win.happyDOM.setURL(socialOrigins.pixiv + '/artworks/123');
    button.setAttribute('aria-label', 'ブックマーク');
    assert.equal(socialTarget(button)?.action, 'bookmark');
  } finally {
    captureAdapters.tiktok = original;
    await win.happyDOM.close();
  }
});

test('SNSひな形は指定したサイトの詳細ページで、操作した投稿だけを対象にする', async (t) => {
  const page = 'https://social.example/posts/42';
  const win = new Window({ url: page + '?from=home' });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  doc.body.innerHTML =
    '<main><article><button data-favorite aria-pressed="false"><span/></button><aside><button data-favorite aria-pressed="false"></button></aside></article></main>';
  const child = doc.querySelector('span')!;
  const intent = example.target(child);
  assert.equal(intent?.url, page);
  assert.equal(intent.action, 'like');
  assert.equal(intent.active(), false);
  intent.element.setAttribute('aria-pressed', 'true');
  assert.equal(intent.active(), true);
  intent.element.removeAttribute('data-favorite');
  intent.element.setAttribute('data-save', '');
  assert.equal(example.target(child)?.action, 'bookmark');
  assert.equal(example.target(doc.querySelector('aside button')!), undefined);
  assert.equal(exampleFormat.canonical(new URL('https://other.example/posts/42')), undefined);
  win.happyDOM.setURL('https://social.example/');
  assert.equal(example.target(child), undefined);
});
