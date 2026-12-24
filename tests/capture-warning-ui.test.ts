import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { showCaptureWarning } from '../src/content/capture-warning';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { UserError } from '../src/lib/user-error';

function fixture(t: TestContext) {
  const win = new Window({ url: 'https://example.com/' });
  const doc = win.document as unknown as Document;
  const language = currentLanguage();
  t.after(() => {
    setLanguage(language);
    return win.happyDOM.close();
  });
  // ページから通知内容を参照できないようにし、試験中だけ内部の要素を確かめる。
  const proto = win.Element.prototype as unknown as Element;
  const attach = proto.attachShadow;
  let shadow: ShadowRoot;
  t.mock.method(proto, 'attachShadow', function (this: Element, init: ShadowRootInit) {
    return (shadow = attach.call(this, init));
  });
  return {
    doc,
    win,
    host: () => doc.getElementById('truefav-capture-warning'),
    root: () => shadow,
  };
}

test('SNSの警告は5言語で手動保存の方法を伝え、フォーカスと入力欄を維持する', (t) => {
  const { doc, host, root } = fixture(t);
  const input = doc.createElement('input');
  input.value = '編集中の下書き';
  doc.body.append(input);
  input.focus();
  for (const [lang, action] of Object.entries({
    ja: 'URLを追加',
    en: 'Add URL',
    ko: 'URL 추가',
    'zh-CN': '添加网址',
    'zh-TW': '新增網址',
  })) {
    setLanguage(lang);
    const close = showCaptureWarning(doc);
    assert.ok(host()?.isConnected);
    assert.equal(host()?.shadowRoot, null);
    assert.ok(doc.activeElement === input);
    const message = root().querySelector('[role="status"]')!;
    assert.equal(message.parentElement?.lang, lang);
    assert.ok(message.textContent?.includes(action));
    assert.ok(!message.textContent?.includes(input.value));
    assert.ok(!root().querySelector('img,a,iframe'));
    const button = root().querySelector('button')!;
    assert.ok(button.getAttribute('aria-label'));
    button.click();
    assert.equal(host(), null);
    close();
    assert.equal(input.value, '編集中の下書き');
  }
});

test('SNSの警告は保存パネルや同じ警告の上に重ねず、古い解除処理で新しい通知を閉じない', (t) => {
  const { doc, host } = fixture(t);
  const editor = doc.createElement('div');
  editor.id = 'truefav-capture-panel';
  doc.documentElement.append(editor);
  showCaptureWarning(doc)();
  assert.equal(host(), null);
  assert.ok(editor.isConnected);
  editor.remove();
  const first = showCaptureWarning(doc);
  const warning = host();
  showCaptureWarning(doc)();
  assert.ok(warning && warning === host());
  first();
  const second = showCaptureWarning(doc);
  first();
  assert.ok(host()?.isConnected);
  second();
  assert.equal(host(), null);
});

test('クリックの偽装や警告の表示だけでは、リンクも連携先の情報も送信しない', (t) => {
  const { doc, root } = fixture(t);
  let requests = 0;
  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    setLanguage(lang);
    for (const candidate of [undefined, 'https://x.com/sample/status/123']) {
      const close = showCaptureWarning(doc, {
        candidate: () => candidate,
        open: async () => {
          requests++;
        },
      });
      const actions = root().querySelectorAll<HTMLButtonElement>('.actions button');
      assert.equal(actions.length, candidate ? 2 : 1);
      assert.ok(!root().textContent?.includes('sample/status'));
      for (const action of actions) {
        assert.ok(action.textContent);
        if (lang !== 'en') assert.doesNotMatch(action.textContent, /Review post|Open library/);
        action.click();
      }
      close();
    }
  }
  assert.equal(requests, 0);
});

test('SNSの復旧では保存先や編集中の画面に応じた案内だけを表示し、再試行できる', async (t) => {
  const { doc, win, host, root } = fixture(t);
  setLanguage('ja');
  const url = 'https://x.com/sample/status/123';
  const destination = '保存先の一覧を開き、URLを追加してください。';
  const editing = '一覧の編集中の画面を閉じて再試行してください。';
  const calls: (string | undefined)[] = [];
  showCaptureWarning(doc, {
    candidate: () => url,
    open: async (target) => {
      calls.push(target);
      if (calls.length === 1) throw new UserError(destination);
      if (calls.length === 2) throw new UserError(editing);
      if (calls.length === 3) throw new Error('Network error: ' + url);
    },
  });
  const [review, library] = root().querySelectorAll<HTMLButtonElement>('.actions button');
  const details = root().querySelector('[role="status"] p')!;
  async function click(button: HTMLButtonElement) {
    const event = new win.MouseEvent('click');
    Object.defineProperty(event, 'isTrusted', { value: true });
    button.dispatchEvent(event as unknown as Event);
    assert.ok(review.disabled && library.disabled);
    await Promise.resolve();
  }
  await click(library);
  assert.equal(details.textContent, destination);
  await click(review);
  assert.equal(details.textContent, editing);
  await click(review);
  assert.match(details.textContent!, /URLを追加/);
  assert.doesNotMatch(details.textContent!, /Network error|sample\/status/);
  assert.ok(host()?.isConnected && !review.disabled && !library.disabled);
  await click(review);
  assert.equal(host(), null);
  assert.deepEqual(calls, [undefined, url, url, url]);
});

test('SNSの警告は読む時間を確保し、ポインターが離れてから自動で閉じる', (t) => {
  const { doc, win, root, host } = fixture(t);
  const schedule = t.mock.method(win, 'setTimeout');
  const clear = t.mock.method(win, 'clearTimeout');
  showCaptureWarning(doc);
  const timers = () => schedule.mock.calls.filter((call) => call.arguments[1] === 18000);
  const first = timers()[0];
  assert.ok(first);
  const notice = root().querySelector('.notice')!;
  notice.dispatchEvent(new win.PointerEvent('pointerenter') as unknown as Event);
  assert.ok(clear.mock.calls.some((call) => call.arguments[0] === first.result));
  assert.equal(timers().length, 1);
  notice.dispatchEvent(new win.PointerEvent('pointerleave') as unknown as Event);
  assert.equal(timers().length, 2);
  const fire = timers()[1].arguments[0];
  assert.ok(typeof fire === 'function');
  fire();
  assert.equal(host(), null);
});
