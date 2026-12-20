// 複数のサービスで使うボタンの読み方。投稿の種類とURLの判定は各サービスに置く。
export const label = (e: Element) => (e.getAttribute('aria-label') || e.getAttribute('title') || '').trim();

export function pressed(e: Element): boolean | undefined {
  const attr = e.getAttribute('aria-pressed') ?? e.getAttribute('aria-checked');
  if (attr === 'true' || attr === 'false') return attr === 'true';
  if (e.matches('input[type="checkbox"]')) return (e as HTMLInputElement).checked;
  if (e.matches('tp-yt-paper-checkbox')) return e.hasAttribute('checked');
}

// 動画のボタンでは選択状態がアイコンに移る場合もある。矛盾や中間状態は未選択と区別する。
// undefined は状態表示なし、null は表示の競合なのでラベルによる補完も行わない。
export function videoSelection(nodes: Element[], action: 'like' | 'bookmark'): boolean | undefined | null {
  let state: boolean | undefined;
  for (const node of nodes) {
    for (const attr of [
      'aria-pressed',
      'aria-checked',
      action === 'like' ? 'data-liked' : 'data-bookmarked',
      'data-state',
    ]) {
      const raw = node.getAttribute(attr);
      if (raw === null) continue;
      if (attr === 'data-state' && !['on', 'off', 'checked', 'unchecked'].includes(raw)) continue;
      if (attr !== 'data-state' && raw !== 'true' && raw !== 'false') return null;
      const active = raw === 'true' || raw === 'on' || raw === 'checked';
      if (state !== undefined && state !== active) return null;
      state = active;
    }
  }
  return state;
}

export const buttons = 'button,[role="button"],[role="menuitem"],[role="menuitemcheckbox"]';
export const blocked = 'nav,aside,[aria-disabled="true"],[disabled],[data-comment-id]';

// ラベルがアイコンや件数と別の要素になっていても、ボタン内で完結する参照だけを使う。
export function innerLabel(el: Element) {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (!ids) return;
  const parts = Array.from(el.querySelectorAll('[id]'));
  const labels: string[] = [];
  for (const id of ids.split(/\s+/)) {
    const matches = parts.filter((part) => part.id === id);
    if (matches.length !== 1) return;
    labels.push(matches[0].textContent?.trim() ?? '');
  }
  return labels.join(' ').trim();
}

// ボタン名に含まれる件数や記号を除き、件数が変わっても同じ操作と判定できるようにする。
export function buttonName(el: Element) {
  const icon = el.querySelector('svg');
  return (
    el.getAttribute('aria-label') ||
    innerLabel(el) ||
    el.getAttribute('title') ||
    el.getAttribute('data-tooltip') ||
    icon?.getAttribute('aria-label') ||
    icon?.querySelector('title')?.textContent ||
    el.textContent ||
    ''
  )
    .trim()
    .replace(/[！!「」]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s（(]*[\d,.]+[万kKmM]?[）)]?$/, '')
    .trim();
}

export function toggled(el: Element) {
  for (const attr of ['aria-pressed', 'aria-checked', 'data-liked', 'data-clipped', 'data-bookmarked']) {
    const value = el.getAttribute(attr);
    if (value === 'true' || value === 'false') return value === 'true';
  }

  if (
    el.matches(
      '[data-state="on"],[data-state="checked"],[data-active="true"],.active,.is-active,.is-liked,.is-clipped,.clipped,.is-registered,.registered',
    )
  )
    return true;
}

const notices = [
  '[role="status"]',
  '[role="alert"]',
  '[aria-live="polite"]',
  '[aria-live="assertive"]',
  '[class*="toast" i]',
  '[class*="snackbar" i]',
  '.notifyjs-wrapper',
  'ytd-notification-action-renderer',
  'yt-toast-view-model',
  'tp-yt-paper-toast',
].join(',');

// 前の操作の通知を拾わないよう、クリック後に追加・更新された表示だけを調べる。
export function successNotice(records: MutationRecord[], pattern: RegExp) {
  for (const record of records) {
    const nodes = record.type === 'characterData' ? [record.target] : record.addedNodes;
    for (const node of nodes) {
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
      const notice = el?.closest(notices) ?? el?.querySelector(notices);
      if (!notice || notice.closest('[hidden],[aria-hidden="true"]')) continue;

      const text = notice.textContent?.trim() ?? '';
      if (text.length <= 200 && pattern.test(text)) return true;
    }
  }
  return false;
}
