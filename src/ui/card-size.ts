import { cardAppearance, cardRange, type CardAppearance } from '../lib/card-size';
import { layoutText as text } from '../integrations/layouts/labels';
import { el } from './elements';
import { cardPacking } from './card-packing';

const details = ['author', 'title', 'tags'] as const;

export function cardSizeControl(grid: HTMLElement, demo: boolean) {
  const pack = cardPacking(grid);
  const panel = el('details', 'card-size');
  const summary = el('summary', '', text.size());
  const body = el('div', 'size-controls');
  const range = el('input');
  range.type = 'range';
  range.min = String(cardRange.min);
  range.max = String(cardRange.max);
  range.step = String(cardRange.step);
  range.setAttribute('aria-label', text.size());
  const output = el('output');
  const reset = el('input', 'reset-width');
  reset.type = 'button';
  reset.value = text.auto();
  const options = el('div', 'visual-fields');
  const fields = details.map((key) => {
    const label = el('label');
    const input = el('input');
    input.type = 'checkbox';
    label.append(input, text[key]());
    options.append(label);
    input.onchange = () => {
      state[key] = input.checked;
      apply();
      remember();
    };
    return { key, input };
  });
  body.append(range, output, reset, options, el('small', '', text.scope()));
  panel.append(summary, body);
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      panel.open = false;
      summary.focus();
    }
  });

  let state = cardAppearance();
  let layout = 'cards';
  const session = new Map<string, CardAppearance>();
  const key = () => 'truefav-card-size-' + layout;

  // スマホでは画面より大きな値を選んでも表示が変わらない。
  // 横向きや広い画面で保存した幅は消さず、今使える範囲だけを表示する。
  function fitRange() {
    const parent = grid.parentElement;
    if (!parent || !panel.open || !parent.clientWidth) return;
    const style = getComputedStyle(parent);
    const available = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const { min, max, step } = cardRange;
    range.max = String(Math.min(max, Math.max(min, Math.ceil(available / step) * step)));
    range.value = state.width ? String(state.width) : defaultWidth();
    const shown = state.width && Math.min(state.width, Math.floor(available));
    displayWidth(shown);
  }
  panel.addEventListener('toggle', fitRange);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fitRange).observe(panel);

  function remember() {
    session.set(layout, state);
    if (demo) return;
    try {
      localStorage.setItem(key(), JSON.stringify(state));
    } catch {
      // 保存領域が使えないときも、この一覧では選択を保つ。
    }
  }

  function displayWidth(width?: number) {
    const label = width ? text.width(width) : text.auto();
    output.textContent = width ? width + 'px' : '—';
    range.setAttribute('aria-valuetext', label);
    range.title = label;
  }

  function apply() {
    const width = state.width;
    grid.toggleAttribute('data-sized', !!width);
    if (width) grid.style.setProperty('--card-width', width + 'px');
    else grid.style.removeProperty('--card-width');
    pack(!options.hidden || (layout === 'cards' && (!!width || grid.id === 'cards')));
    displayWidth(width);
    fitRange();
    reset.disabled = !width;
    for (const { key, input } of fields) {
      input.checked = state[key];
      grid.toggleAttribute('data-hide-' + key, !options.hidden && !state[key]);
    }
  }

  range.oninput = () => {
    state.width = range.valueAsNumber;
    apply();
    remember();
  };
  reset.onclick = () => {
    state.width = undefined;
    range.value = defaultWidth();
    apply();
    remember();
    range.focus();
  };
  function defaultWidth() {
    const viewport = grid.ownerDocument.defaultView?.innerWidth ?? 1024;
    return String(options.hidden ? 320 : viewport <= 540 ? 160 : 220);
  }
  function setLayout(id: string, visual: boolean) {
    layout = id;
    options.hidden = !visual;
    let stored = session.get(id);
    if (!stored && !demo) {
      try {
        stored = JSON.parse(localStorage.getItem(key()) || 'null');
      } catch {
        // 不正な値では自動サイズで始める。
      }
    }
    state = cardAppearance(stored);
    range.value = state.width ? String(state.width) : defaultWidth();
    apply();
  }
  return { panel, setLayout };
}
