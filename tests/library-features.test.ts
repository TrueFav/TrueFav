import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { appPlatform } from '../src/lib/app-platform';
import { Window } from 'happy-dom';
import 'fake-indexeddb/auto';
import { clearChecks, loadChecks, writeChecks } from '../src/lib/link-check';
import { createSourceSummary } from '../src/integrations/features/example';
import {
  createLibraryFeatures,
  type FeatureContext,
  type LibraryCard,
  type LibraryFeature,
} from '../src/integrations/features/library';
import { createLinkChecks } from '../src/ui/link-checks';

test('共通の一覧プラグインは対応端末だけで初期化し、従来の登録形式でも使える', (t) => {
  const { context } = fixture(t);
  for (const [platform, expected] of [
    [appPlatform('web'), ['shared', 'links']],
    [appPlatform('extension'), ['shared', 'links']],
    [appPlatform('web', { demo: true }), []],
    [appPlatform('extension', { profile: true }), []],
    [appPlatform('android', { mobileBridge: true }), ['shared', 'links', 'widget']],
    [appPlatform('ios'), ['shared', 'links']],
  ] as const) {
    const created: string[] = [];
    const factory = (name: string) => (context: FeatureContext) => {
      created.push(name);
      return createSourceSummary(context);
    };
    const registry = {
      shared: factory('shared'),
      links: { requires: ['linkChecks', 'multiSelect'], create: factory('links') },
      widget: { requires: ['widgets'], create: factory('widget') },
    } as const;
    createLibraryFeatures(registry, context, platform).start();
    assert.deepEqual(created, expected);
  }
});
function fixture(t: TestContext) {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
    return window.happyDOM.close();
  });

  const items: LibraryCard[] = [
    { id: 'a', kind: 'bookmark', url: 'https://one.example.org/page', text: '' },
    { id: 'b', kind: 'bookmark', url: 'https://two.example.org/page', text: '' },
  ];
  const errors: string[] = [];
  const selection = new Set<string>();
  const nav = doc.createElement('nav');
  const bar = doc.createElement('div');
  const card = doc.createElement('article');
  const body = doc.createElement('div');
  const context: FeatureContext = {
    items: () => items,
    selection,
    dialog() {
      body.replaceChildren();
      return {
        box: doc.createElement('dialog'),
        body,
        footer: doc.createElement('div'),
        close() {},
        setDismissible() {},
      };
    },
    refresh() {},
    error: (message) => errors.push(message),
  };

  return { context, items, errors, selection, nav, bar, card, body };
}

test('同梱したリンク確認はサイドバーと選択欄に表示し、未確認のカードに警告を出さない', (t) => {
  const { context, errors, items, selection, nav, bar, card } = fixture(t);
  selection.add('a');
  // 配布する機能の組み合わせが変わっても、リンク確認単体の試験は続ける。
  const tools = createLibraryFeatures({ link: createLinkChecks }, context);
  tools.track();
  tools.addSidebarButtons(nav, () => {});
  tools.addSelectionButtons(bar);
  tools.addCardBadges(card, items[0]);
  const label = nav.querySelector('.link-nav')?.textContent;
  assert.ok(label);
  assert.equal(bar.querySelector('button')?.getAttribute('aria-label'), label);
  assert.equal(card.childElementCount, 0);
  assert.deepEqual(errors, []);
});

test('登録を空にした場合は本体の操作だけを残し、追加機能から一覧を参照しない', (t) => {
  const { context, errors, items, nav, bar, card } = fixture(t);
  const read = t.mock.method(context, 'items');
  nav.append('本体');
  const tools = createLibraryFeatures({}, context);
  tools.track();
  tools.start();
  tools.addSidebarButtons(nav, () => {});
  tools.addSelectionButtons(bar);
  tools.addCardBadges(card, items[0]);
  assert.equal(read.mock.callCount(), 0);
  assert.equal(nav.textContent, '本体');
  assert.equal(bar.childElementCount + card.childElementCount, 0);
  assert.deepEqual(errors, []);
});

test('リンク切れの印が変わったときだけ一覧の画像を読み込み直す', async (t) => {
  const { context, items, errors } = fixture(t);
  const refresh = t.mock.fn();
  const checks = createLinkChecks({ ...context, refresh });
  const ids = new Set(items.map((item) => item.id));
  // 同じDBの次のトランザクションまで待ち、時間に依存せず再描画の回数を調べる。
  const readAgain = async () => {
    document.dispatchEvent(new document.defaultView!.Event('visibilitychange'));
    await loadChecks(ids);
  };
  checks.track!(items);
  checks.start!();
  await loadChecks(ids);
  assert.equal(refresh.mock.callCount(), 0);

  await writeChecks(['a'], { verdict: 'broken', code: 404, at: Date.now() });
  await readAgain();
  assert.ok(checks.badge!(items[0]));
  assert.equal(refresh.mock.callCount(), 1);
  await readAgain();
  assert.equal(refresh.mock.callCount(), 1);

  await clearChecks();
  await readAgain();
  assert.equal(checks.badge!(items[0]), undefined);
  assert.equal(refresh.mock.callCount(), 2);
  assert.deepEqual(errors, []);
});

test('ひな形に差し替えると選択中のカードと最新の一覧から保存元を集計する', (t) => {
  const { context, errors, items, selection, nav, bar, body } = fixture(t);
  const tools = createLibraryFeatures({ sources: createSourceSummary }, context);
  const close = t.mock.fn();
  tools.addSidebarButtons(nav, close);
  assert.equal(nav.querySelector('.link-nav'), null);
  nav.querySelector<HTMLButtonElement>('.sources-nav')!.click();
  assert.equal(close.mock.callCount(), 1);
  assert.equal(body.childElementCount, 2);

  selection.add('b');
  tools.addSelectionButtons(bar);
  bar.querySelector('button')!.click();
  assert.equal(body.textContent, 'two.example.org · 1');

  selection.clear();
  items.splice(0, 1);
  nav.querySelector('button')!.click();
  assert.equal(body.textContent, 'two.example.org · 1');
  assert.deepEqual(errors, []);
});

test('一部の機能が失敗しても、後続の起動、一覧更新、印の表示、ボタン操作が続く', async (t) => {
  const { context, errors, items, nav, card, bar } = fixture(t);
  const fail = (): never => {
    throw new Error('テスト用の非公開情報');
  };
  const opened = t.mock.fn();
  const track = t.mock.fn();
  const start = t.mock.fn();
  const example: LibraryFeature = {
    icon: 'memo',
    title: () => '正常',
    count: () => 2,
    open: opened,
    start,
    track,
    badge: () => document.createElement('span'),
  };
  const tools = createLibraryFeatures(
    {
      bad: fail,
      first: () => ({ ...example, start: async () => fail(), track: fail, badge: fail, title: () => '先頭' }),
      working: () => example,
      last: () => ({
        ...example,
        start: undefined,
        track: undefined,
        badge: undefined,
        open: async () => fail(),
      }),
    },
    context,
  );
  tools.track();
  tools.start();
  tools.addSidebarButtons(nav, () => {});
  tools.addSelectionButtons(bar);
  tools.addCardBadges(card, items[0]);
  assert.equal(nav.firstElementChild?.className, 'nav-item first-nav');
  assert.equal(nav.querySelector('.working-nav .nav-count')?.textContent, '2');
  assert.equal(bar.childElementCount, 0);
  assert.equal(card.childElementCount, 1);
  assert.equal(start.mock.callCount(), 1);
  assert.deepEqual(track.mock.calls[0].arguments[0], items);
  nav.querySelector<HTMLButtonElement>('.last-nav')!.click();
  nav.querySelector<HTMLButtonElement>('.working-nav')!.click();
  await Promise.resolve();
  assert.equal(opened.mock.callCount(), 1);
  assert.deepEqual(
    errors.map((text) => text.split(' · ')[0]),
    ['bad', 'first', 'last'],
  );
  assert.ok(errors.every((text) => !text.includes('非公開')));
});

test('追加機能の一覧や印から元カードのメモ・添付画像や選択を書き換えられない', (t) => {
  const { context, items, selection, card, errors } = fixture(t);
  const privateItem = { ...items[0], memo: '非公開', attachments: { images: [] } };
  items[0] = privateItem;
  selection.add(privateItem.id);

  let observed: LibraryCard | undefined;
  let badge: LibraryCard | undefined;
  const tools = createLibraryFeatures(
    {
      sample(ctx) {
        observed = ctx.items()[0];
        (ctx.selection as Set<string>).clear();
        return {
          title: () => 'テスト',
          icon: 'memo',
          open() {},
          badge(item) {
            badge = item;
            return undefined;
          },
        };
      },
    },
    context,
  );
  tools.addCardBadges(card, privateItem);
  assert.deepEqual(errors, []);
  assert.ok(selection.has(privateItem.id));
  for (const copy of [observed, badge]) {
    assert.ok(copy);
    assert.notEqual(copy, privateItem);
    assert.equal('memo' in copy, false);
    assert.equal('attachments' in copy, false);
    assert.equal(copy.url, privateItem.url);
  }
});
