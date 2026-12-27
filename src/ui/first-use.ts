import { button, el } from './elements';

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
