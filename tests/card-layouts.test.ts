import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { compact } from '../src/integrations/layouts/compact';
import { gallery, moodboard } from '../src/integrations/layouts/visual';
import { appendLayoutSwitch, type LayoutList } from '../src/integrations/layouts/switch';
import { currentLanguage, setLanguage } from '../src/lib/i18n';

function fixture(t: TestContext) {
  const window = new Window();
  const language = currentLanguage();
  setLanguage('en');
  t.after(() => {
    setLanguage(language);
    return window.happyDOM.close();
  });
  for (const name of ['document', 'localStorage'] as const) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  // 配布版からコンパクト表示を外しても、このひな形単体を検査できるようにする。
  return function mount(layouts: LayoutList = { compact }, demo = false) {
    const grid = document.createElement('div');
    const toolbar = document.createElement('div');
    const controller = appendLayoutSwitch(toolbar, grid, layouts, demo);
    const button = (id: string) => toolbar.querySelector<HTMLButtonElement>(`button[data-layout="${id}"]`)!;
    return { grid, toolbar, button, controller };
  };
}

test('標準はカード表示。切り替えても選択、メモの下書き、操作のイベントを保つ', (t) => {
  const mount = fixture(t);
  const { grid, toolbar, button } = mount();
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = true;
  const memo = document.createElement('textarea');
  memo.value = '下書き';
  const edit = document.createElement('button');
  const open = t.mock.fn();
  edit.addEventListener('click', open);
  grid.append(checkbox, memo, edit);

  assert.equal(toolbar.querySelector('[role=group]')?.getAttribute('aria-label'), 'Layout');
  assert.equal(button('cards').getAttribute('aria-label'), 'Card view');
  assert.equal(button('compact').getAttribute('aria-label'), 'Compact list');
  assert.equal(button('cards').getAttribute('aria-pressed'), 'true');
  assert.equal(grid.dataset.layout, undefined);
  button('compact').click();
  assert.equal(grid.dataset.layout, 'compact');
  assert.equal(button('compact').getAttribute('aria-pressed'), 'true');
  assert.equal(button('cards').getAttribute('aria-pressed'), 'false');
  assert.equal(grid.querySelector('input')?.checked, true);
  assert.equal(grid.querySelector('textarea')?.value, '下書き');
  grid.querySelector('button')!.click();
  assert.equal(open.mock.callCount(), 1);
  button('cards').click();
  assert.equal(grid.dataset.layout, undefined);
  assert.equal(mount().grid.dataset.layout, undefined);
});

test('デモは普段の設定を読み書きしない。登録が空なら設定が残っていても切り替えを出さない', (t) => {
  const mount = fixture(t);
  mount().button('compact').click();
  assert.equal(mount().grid.dataset.layout, 'compact');
  const demo = mount({ compact }, true);
  assert.equal(demo.grid.dataset.layout, undefined);
  demo.button('compact').click();
  assert.equal(demo.grid.dataset.layout, 'compact');
  demo.button('cards').click();
  assert.equal(mount().grid.dataset.layout, 'compact');

  const plain = mount({});
  assert.equal(plain.toolbar.childElementCount, 0);
  assert.equal(plain.grid.dataset.layout, undefined);
});

test('登録の差し替え後は入っている形式だけを使い、壊れた項目や標準の上書きを除く', (t) => {
  const mount = fixture(t);
  mount().button('compact').click();
  const { toolbar, grid, button } = mount({
    cards: compact,
    broken: {
      icon: 'menu',
      title() {
        throw new Error('missing title');
      },
    },
    wide: { icon: 'text', title: () => 'Wide' },
  });
  assert.equal(grid.dataset.layout, undefined);
  assert.equal(toolbar.querySelectorAll('button').length, 2);
  assert.equal(button('cards').title, 'Card view');
  button('wide').click();
  assert.equal(grid.dataset.layout, 'wide');
});

test('端末の保存領域が使えなくても表示を切り替えられる', (t) => {
  const mount = fixture(t);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('storage unavailable');
    },
  });
  const { grid, button } = mount();
  button('compact').click();
  assert.equal(grid.dataset.layout, 'compact');
  button('cards').click();
  assert.equal(grid.dataset.layout, undefined);
});

test('画像表示の情報とカード幅は形式ごとに記憶し、デモや端末の既定と混ぜない', (t) => {
  const mount = fixture(t);
  const layouts = { compact, gallery, moodboard };
  const { grid, toolbar, button, controller } = mount(layouts);
  const slider = toolbar.querySelector<HTMLInputElement>('input[type=range]')!;
  const title = toolbar.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1];
  button('gallery').click();
  assert.ok(grid.hasAttribute('data-visual'));
  assert.equal(title.checked, true);
  slider.value = '160';
  slider.dispatchEvent(new document.defaultView!.Event('input'));
  title.checked = false;
  title.dispatchEvent(new document.defaultView!.Event('change'));
  assert.equal(grid.style.getPropertyValue('--card-width'), '160px');
  assert.ok(grid.hasAttribute('data-hide-title'));
  const save = t.mock.fn();
  controller.context('moodboard', save);
  assert.equal(controller.current(), 'moodboard');
  assert.ok(!grid.hasAttribute('data-sized'));
  assert.equal(title.checked, true);
  button('compact').click();
  assert.deepEqual(save.mock.calls[0].arguments, ['compact']);
  assert.ok(!grid.hasAttribute('data-visual'));
  controller.context('missing');
  assert.equal(controller.current(), 'gallery');
  assert.equal(slider.value, '160');
  assert.equal(title.checked, false);
  const saved = mount(layouts);
  assert.equal(saved.controller.current(), 'gallery');
  assert.ok(saved.grid.hasAttribute('data-hide-title'));
  const demo = mount(layouts, true);
  demo.button('gallery').click();
  assert.ok(!demo.grid.hasAttribute('data-sized'));
  assert.ok(!demo.grid.hasAttribute('data-hide-title'));
  toolbar.querySelector<HTMLInputElement>('.reset-width')!.click();
  assert.ok(!grid.hasAttribute('data-sized'));
});

test('不正な保存値は無視し、追加の形式を外しても既定の一覧を開ける', (t) => {
  const mount = fixture(t);
  localStorage.setItem('truefav-card-layout', 'moodboard');
  localStorage.setItem('truefav-card-size-moodboard', '{"width":9999,"title":"false"}');
  const { grid } = mount({ moodboard });
  assert.ok(!grid.hasAttribute('data-sized'));
  assert.ok(!grid.hasAttribute('data-hide-title'));
  assert.equal(mount().controller.current(), 'cards');
});
