import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { addViewingOption, permissionControl } from '../src/integrations/phixiv/mcp-ui';

test('pixivのリンクは作品ごと、共有先ごとに明示的な許可を求める', (t) => {
  const window = new Window();
  const previousLanguage = currentLanguage();
  for (const [name, value] of Object.entries({ window, document: window.document })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  t.after(() => {
    setLanguage(previousLanguage);
    return window.happyDOM.close();
  });
  const warnings = {
    ja: /渡すのはリンク.*画像を取得.*AIの学習.*方針や設定/,
    en: /shares links.*retrieves an image.*policies and settings.*model training/,
    ko: /링크를 전달.*이미지를 가져온.*AI 학습.*정책과 설정/,
    'zh-CN': /链接.*获取了图片.*模型训练.*政策和设置/,
    'zh-TW': /連結.*取得圖片.*模型訓練.*政策與設定/,
  };
  for (const [lang, warning] of Object.entries(warnings)) {
    setLanguage(lang);
    const form = document.createElement('form');
    document.body.replaceChildren(form);
    let submitted = false;
    form.onsubmit = (event) => {
      event.preventDefault();
      submitted = true;
    };
    for (const kind of ['cloud', 'local'] as const) {
      const settings = document.createElement('div');
      const panel = document.createElement('div');
      form.replaceChildren(settings, panel);
      const read = addViewingOption(settings, settings, kind === 'cloud' ? 'remote' : 'mcp');
      assert.equal(read(), undefined);
      assert.match(settings.textContent!, warning);
      const grants: boolean[] = [];
      const prompts: string[] = [];
      let accept = false;
      Object.assign(window, {
        confirm: (message: string) => {
          prompts.push(message);
          return accept;
        },
      });
      function render(permitted: boolean) {
        const selection = read();
        const artwork = { enabled: !!selection?.phixiv, imageEnabled: !!selection?.phixivImages, permitted };
        panel.replaceChildren(
          permissionControl({ kind, name: kind }, artwork, (value) => grants.push(value)),
        );
        return panel.querySelector<HTMLButtonElement>('.artwork-sharing-toggle');
      }
      assert.equal(render(false), null);
      settings
        .querySelector<HTMLInputElement>(kind === 'cloud' ? '#remote-phixiv-images' : '#mcp-phixiv')!
        .click();
      const grant = render(false)!;
      assert.equal(grant.getAttribute('aria-pressed'), 'false');
      assert.match(panel.textContent!, warning);
      assert.equal(panel.querySelector('a, img'), null);
      grant.click();
      assert.deepEqual(grants, []);
      assert.match(prompts[0], warning);
      assert.ok(prompts[0].includes(kind));
      assert.match(prompts[0], /phixiv/);
      if (lang === 'ja') {
        assert.equal(prompts[0].includes('添付画像'), kind === 'local');
        assert.equal(prompts[0].includes('画像パス'), kind === 'cloud');
      }
      accept = true;
      grant.click();
      assert.deepEqual(grants, [true]);
      const revoke = render(true)!;
      assert.equal(revoke.getAttribute('aria-pressed'), 'true');
      revoke.click();
      assert.deepEqual(grants, [true, false]);
      assert.equal(prompts.length, 2);
      assert.equal(submitted, false);
    }
  }
});
