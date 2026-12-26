import { uiText } from '../lib/i18n';
import { button, el, iconButton } from './elements';

// 任意の設定で最初の保存を遮らない。開閉だけでは、権限や設定を一切変えない。
export function foldInitialOptions(panel: HTMLElement, label: string, later: HTMLButtonElement) {
  const body = el('div', 'initial-options-body');
  body.id = panel.id + '-options';
  body.hidden = true;
  body.append(...panel.childNodes);
  const toggle = button(
    label,
    'initial-options-toggle',
    () => {
      body.hidden = !body.hidden;
      toggle.setAttribute('aria-expanded', String(!body.hidden));
    },
    'chevron',
  );
  toggle.setAttribute('aria-controls', body.id);
  toggle.setAttribute('aria-expanded', 'false');
  const bar = el('div', 'initial-options-bar');
  bar.append(toggle, later);
  panel.classList.add('initial-options');
  panel.append(bar, body);
}

// 空の一覧から最初の1件に移った時だけ案内する。起動時の既存データや一括復元には出さない。
export function firstSaveHint(surface: 'mobile' | 'web' | 'extension', openStorage: () => void) {
  const panel = el('aside', 'first-save-hint');
  panel.hidden = true;
  let stage: 'initial' | 'empty' | 'saved' | 'done' = 'initial';
  function dismiss() {
    stage = 'done';
    panel.hidden = true;
  }
  function show() {
    const text =
      surface === 'mobile'
        ? uiText('この端末に保存しました。', 'Saved on this device.')
        : surface === 'web'
          ? uiText('このWeb版に保存しました。', 'Saved in this web app.')
          : uiText('この拡張版に保存しました。', 'Saved in this extension.');
    panel.append(
      el('strong', '', text),
      button(
        uiText('ほかの端末でも使う', 'Use on other devices'),
        'button secondary small',
        () => {
          dismiss();
          openStorage();
        },
        'cloud',
      ),
      iconButton(uiText('閉じる', 'Close'), 'close', dismiss),
    );
  }
  function update(count: number, eligible: boolean, visible: boolean) {
    if (stage === 'done') return;
    if (!eligible || count > 1 || (stage === 'initial' && count) || (stage === 'saved' && !count))
      return dismiss();
    if (!count) stage = 'empty';
    else if (stage === 'empty') {
      stage = 'saved';
      show();
    }
    panel.hidden = stage !== 'saved' || !visible;
  }
  return { panel, update, dismiss };
}
