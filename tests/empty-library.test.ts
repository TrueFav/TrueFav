import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { emptyLibrary } from '../src/ui/empty-library';
import { foldInitialOptions } from '../src/ui/first-use';

function fixture(t: TestContext) {
  const window = new Window();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const language = currentLanguage();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: window.document });
  setLanguage('ja');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
    setLanguage(language);
    return window.happyDOM.close();
  });

  return {
    web: false,
    loadFailed: false,
    trashCount: 0,
    addBookmark: t.mock.fn(() => {}),
    transfer: t.mock.fn(() => {}),
    addNote: t.mock.fn(() => {}),
    openTrash: t.mock.fn(() => {}),
    openSettings: t.mock.fn((tab: 'social' | 'data' | 'storage' | 'advanced') => {
      if (tab !== 'data') return;
      const dialog = document.createElement('dialog');
      dialog.open = true;
      dialog.innerHTML = '<label class="upload-area"><input type="file"></label>';
      document.body.append(dialog);
    }),
  };
}

test('初回はブラウザへの保存とデモの扱いを案内し、Web版と拡張版に合った操作を示す', (t) => {
  const options = fixture(t);
  const extension = emptyLibrary(options);
  assert.match(extension.textContent!, /このブラウザに保存/);
  assert.match(extension.textContent!, /右クリック/);
  assert.match(extension.textContent!, /デモでの変更は保存されません/);
  assert.equal(
    extension.querySelector('.demo-link')?.getAttribute('href'),
    './index.html?demo=1&tour=1&lang=ja',
  );
  const primary = extension.querySelector<HTMLButtonElement>('button.primary')!;
  assert.equal(primary.textContent, 'URLを貼り付ける');
  primary.click();
  extension.querySelector<HTMLButtonElement>('.first-note')!.click();
  extension.querySelector<HTMLButtonElement>('.guide-transfer')!.click();
  assert.equal(options.addNote.mock.callCount(), 1);
  assert.equal(options.transfer.mock.callCount(), 1);
  assert.equal(options.addBookmark.mock.callCount(), 1);
  const buttons = [...extension.querySelectorAll('button')];
  buttons.find((button) => button.textContent === 'SNS連携を設定')!.click();
  assert.deepEqual(options.openSettings.mock.calls[0].arguments, ['social']);
  buttons.find((button) => button.textContent === 'バックアップを取り込む')!.click();
  assert.deepEqual(options.openSettings.mock.calls[1].arguments, ['data']);
  assert.ok(document.activeElement?.matches('.upload-area input'));

  const web = emptyLibrary({ ...options, web: true });
  assert.match(web.textContent!, /共有メニュー/);
  assert.doesNotMatch(web.textContent!, /SNS連携|右クリック/);
  assert.match(web.textContent!, /バックアップを取り込む/);
  const external = extension.querySelector<HTMLAnchorElement>('a.empty-phone-setup')!;
  assert.equal(external.href, 'https://truefav.github.io/index.html#phone-setup');
  assert.equal(external.target, '_blank');
  assert.equal(external.rel, 'noopener noreferrer');
  web.querySelector<HTMLButtonElement>('button.empty-phone-setup')!.click();
  assert.deepEqual(options.openSettings.mock.calls.at(-1)!.arguments, ['social']);
  for (const screen of [extension, web]) {
    const privacy = screen.querySelector('.empty-privacy')!;
    assert.equal(privacy.querySelector('h3')?.textContent, 'あなたのお気に入りを、私たちは預かりません。');
    assert.match(privacy.textContent!, /このブラウザに保存し、端末内で検索/);
    assert.match(privacy.textContent!, /内容や検索語を開発者に送らず、TrueFavの公式サーバーにも保存しません/);
    assert.match(privacy.textContent!, /ご自身のクラウドに直接/);
    assert.match(
      privacy.textContent!,
      /クラウドAI連携を選んだときだけ.*一時的に処理.*認証情報・有効期限・照合情報/,
    );
    const transfer = screen.querySelector('.empty-transfer')!;
    assert.match(transfer.textContent!, /Web版と拡張版は別々に保存/);
    assert.match(transfer.textContent!, /JSONL/);
    [...transfer.querySelectorAll('button')].find((button) => button.textContent === '保存先と同期')!.click();
    assert.deepEqual(options.openSettings.mock.calls.at(-1)!.arguments, ['storage']);
  }
});

test('別の一覧を開く操作は引き継ぎ・クラウド設定を開始しない', (t) => {
  const options = fixture(t);
  const otherLibrary = document.createElement('button');
  const handoff = document.createElement('button');
  const open = t.mock.fn(() => {});
  const copy = t.mock.fn(() => {});
  otherLibrary.onclick = open;
  handoff.onclick = copy;
  const screen = emptyLibrary({ ...options, otherLibrary, handoff });
  assert.ok(screen.querySelector('.empty-existing')?.contains(otherLibrary));
  assert.equal(screen.querySelector('#handoff-open'), handoff);
  assert.equal(screen.querySelector('details')?.open, false);
  otherLibrary.click();
  assert.equal(open.mock.callCount(), 1);
  assert.equal(copy.mock.callCount(), 0);
  assert.equal(options.openSettings.mock.callCount(), 0);
});

test('目的を選ぶ前からURLとメモを保存でき、復元・デモ・スマホ設定は必要なときだけ開く', (t) => {
  const options = fixture(t);
  for (const locale of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'] as const) {
    setLanguage(locale);
    for (const web of [true, false]) {
      const welcome = document.createElement('section');
      welcome.dataset.primaryGoal = 'notes';
      const screen = emptyLibrary({ ...options, web, welcome });
      assert.equal(screen.firstElementChild, welcome);
      assert.ok(screen.querySelector('.empty-start .first-url'));
      assert.ok(screen.querySelector('.empty-start .first-note'));
      assert.equal(screen.querySelectorAll('.empty-more').length, 2);
      assert.equal(screen.querySelector('details[open]'), null);
      assert.ok(screen.querySelector('.empty-help .empty-phone-setup'));
      assert.ok(screen.querySelector('.empty-help .empty-privacy'));
      assert.ok(screen.querySelector('.empty-help .demo-link'));
      assert.ok(screen.querySelector('.empty-restore .empty-migrate'));
      assert.equal(!!screen.querySelector('.empty-social-setup'), !web);
      for (const label of screen.querySelectorAll('summary,.empty-location')) {
        assert.ok(label.textContent?.length);
        if (locale !== 'en') assert.doesNotMatch(label.textContent!, /Sync, restore|Demo, phone|own library/);
      }
    }
  }
  assert.equal(options.openSettings.mock.callCount(), 0);
  assert.equal(options.transfer.mock.callCount(), 0);
  assert.equal(options.addBookmark.mock.callCount(), 0);
  assert.equal(options.addNote.mock.callCount(), 0);
});

test('初回のSNS選択パネルがあれば開き直さず、選択途中の状態も保持する', (t) => {
  const options = fixture(t);
  const panel = document.createElement('section');
  panel.id = 'social-start';
  const pick = document.createElement('input');
  pick.type = 'checkbox';
  panel.append(pick);
  foldInitialOptions(panel, 'Options', document.createElement('button'));
  const welcome = document.createElement('section');
  welcome.dataset.primaryGoal = 'social';
  const screen = emptyLibrary({ ...options, welcome });
  document.body.append(panel, screen);
  const choose = screen.querySelector<HTMLButtonElement>('.empty-social-setup')!;
  choose.click();
  assert.equal(document.activeElement, panel.querySelector('.initial-options-toggle'));
  assert.equal(panel.querySelector('.initial-options-body')?.hasAttribute('hidden'), false);
  pick.click();
  choose.click();
  assert.equal(pick.checked, true);
  assert.equal(panel.querySelector('.initial-options-body')?.hasAttribute('hidden'), false);
  assert.equal(options.openSettings.mock.callCount(), 0);
});

test('初回設定は開閉と適用を分け、折りたたんでも選択を保つ', (t) => {
  fixture(t);
  const panel = document.createElement('section');
  panel.id = 'first-settings';
  const apply = document.createElement('button');
  const later = document.createElement('button');
  const pick = document.createElement('input');
  pick.type = 'checkbox';
  const change = t.mock.fn(() => {});
  apply.onclick = later.onclick = change;
  panel.append(pick, later, apply);
  foldInitialOptions(panel, 'Options', later);
  const toggle = panel.querySelector<HTMLButtonElement>('[aria-expanded]')!;
  const body = panel.querySelector<HTMLElement>('#' + toggle.getAttribute('aria-controls'))!;
  assert.ok(body.hidden && body.contains(apply) && !body.contains(later));
  toggle.click();
  assert.ok(!body.hidden);
  pick.click();
  toggle.click();
  assert.ok(body.hidden && pick.checked);
  assert.equal(change.mock.callCount(), 0);
});

test('ゴミ箱にだけ残るときと読み込み失敗時は、初回の案内と区別する', (t) => {
  const options = { ...fixture(t), trashCount: 3, welcome: document.createElement('section') };
  const trashed = emptyLibrary(options);
  assert.equal(trashed.contains(options.welcome), false);
  assert.equal(trashed.querySelector('.empty-privacy'), null);
  assert.equal(trashed.querySelector('.empty-transfer'), null);
  assert.doesNotMatch(trashed.textContent!, /最初の「好き」/);
  assert.match(trashed.textContent!, /ゴミ箱に3件/);
  trashed.querySelector<HTMLButtonElement>('button.primary')!.click();
  assert.equal(options.openTrash.mock.callCount(), 1);

  const failed = emptyLibrary({ ...options, loadFailed: true });
  assert.equal(failed.contains(options.welcome), false);
  assert.equal(failed.querySelector('.empty-privacy'), null);
  assert.equal(failed.querySelector('.empty-transfer'), null);
  assert.match(failed.textContent!, /ライブラリを読み込めませんでした/);
  assert.doesNotMatch(failed.textContent!, /ゴミ箱|最初の「好き」|URLを貼り付ける/);
  assert.equal(failed.querySelector('button.primary')?.textContent, '再読み込み');
  failed.querySelector<HTMLButtonElement>('button.secondary')!.click();
  assert.deepEqual(options.openSettings.mock.calls[0].arguments, ['data']);
  assert.equal(options.addBookmark.mock.callCount(), 0);
});
