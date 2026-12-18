import { uiText } from '../lib/i18n';
import { pendingActions, toast } from './dialogs';
import { button, el, icon, iconButton } from './elements';
import { library, memoEditors } from './library-state';

// 更新を押してから切り替えが終わるまでに、新しい編集や同期が始まることもある。
function reloadBlocker(login: boolean) {
  if (memoEditors.size || document.querySelector('dialog[open]')) {
    return uiText(
      '編集を保存するか、キャンセルしてから更新してください。',
      'Save or cancel your edits before updating.',
    );
  }
  const { status, loginPending } = library.sync;
  if (loginPending || (login && status === 'standby'))
    return uiText(
      'このタブは再読み込みせず、ほかのTrueFavタブをすべて閉じてください。',
      'Keep this tab open without reloading it. Close all other TrueFav tabs.',
    );
  if (pendingActions || library.transferring || status === 'connecting' || status === 'syncing')
    return uiText(
      '処理が終わってから、もう一度「更新」を押してください。',
      'Wait for the current operation to finish, then select Update again.',
    );
}

export function watchWebUpdates(registration: ServiceWorkerRegistration, main: HTMLElement, login: boolean) {
  const workers = navigator.serviceWorker;
  const notice = el('section', 'web-update');
  notice.id = 'web-update-notice';
  notice.hidden = true;
  const message = el('div', 'web-update-message');
  message.id = 'web-update-message';
  message.setAttribute('role', 'status');
  const prompt = uiText('「更新」を押してください。', 'Select Update to reload this tab.');
  const hint = el('span', '', prompt);
  message.append(
    el('strong', '', uiText('新しいバージョンがあります。', 'A new version is available.')),
    hint,
  );
  const apply = button(uiText('更新', 'Update'), 'button primary', requestUpdate);
  apply.id = 'web-update-apply';
  apply.title = uiText('このタブを再読み込みして更新します。', 'Reload this tab to update.');
  apply.setAttribute('aria-describedby', message.id);
  const later = iconButton(uiText('あとで更新する', 'Update later'), 'close', () => {
    dismissed = registration.waiting ?? workers.controller;
    notice.hidden = true;
    hint.textContent = prompt;
  });
  notice.append(icon('refresh'), message, apply, later);
  main.querySelector('.topbar')!.after(notice);

  let controller = workers.controller;
  let dismissed: ServiceWorker | null = null;
  let switched = false;
  let pending: AbortController | undefined;

  function display() {
    const next = registration.waiting ?? (switched ? controller : null);
    notice.hidden = !pending && (!next || next === dismissed || !registration.active);
  }

  function finish() {
    pending?.abort();
    pending = undefined;
    apply.disabled = later.disabled = false;
    notice.removeAttribute('aria-busy');
  }

  function canReload() {
    const reason = reloadBlocker(login);
    if (!reason) return true;
    finish();
    display();
    hint.textContent = reason;
    toast(reason);
    return false;
  }

  function failed() {
    finish();
    display();
    hint.textContent = uiText(
      '更新が完了しませんでした。再度「更新」を押してください。続く場合は編集を保存し、TrueFavをすべて閉じて開き直してください。',
      'Update did not finish. Try Update again. If it still fails, save your edits, close all TrueFav windows and tabs, and reopen TrueFav.',
    );
    toast(uiText('更新できませんでした。もう一度お試しください。', 'Couldn’t update. Try again.'), true);
  }

  function requestUpdate() {
    if (pending || !canReload()) return;
    if (!registration.waiting) {
      if (switched) location.reload();
      else display();
      return;
    }

    pending = new AbortController();
    const { signal } = pending;
    apply.disabled = later.disabled = true;
    notice.setAttribute('aria-busy', 'true');
    hint.textContent = uiText('更新しています…', 'Updating…');

    // 一つ前の配信が待機していると、適用直後にまた通知が出る。オンライン時は
    // 最新版の準備を短時間だけ待ち、遅い回線やオフラインでも取得済みの版を使えるようにする。
    let sent = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const fallback = setTimeout(start, 3500);
    const timeout = setTimeout(failed, 12000);
    signal.addEventListener('abort', () => {
      clearTimeout(fallback);
      clearTimeout(retry);
      clearTimeout(timeout);
    });

    function send() {
      if (signal.aborted || !canReload()) return;
      const waiting = registration.waiting;
      if (!waiting) return;
      try {
        waiting.postMessage('truefav:apply-update');
      } catch {
        // 確認の直後に待機版が置き換わった場合も、再送時には新しい待機先を引き直す。
      }
    }

    function start() {
      if (signal.aborted || sent) return;
      sent = true;
      retry = setTimeout(send, 3000);
      send();
    }

    function ready() {
      if (signal.aborted || sent) return;
      const installing = registration.installing;
      if (installing?.state === 'installing') {
        installing.addEventListener('statechange', start, { once: true, signal });
      } else start();
    }

    if (registration.installing || !navigator.onLine) ready();
    else void registration.update().then(ready, ready);
  }

  // 初回の制御開始は更新ではない。他のタブで切り替えた場合も、このタブは操作を待つ。
  workers.addEventListener('controllerchange', () => {
    const previous = controller;
    controller = workers.controller;
    if (!controller || previous === controller || (!previous && !pending)) return;
    switched = true;
    const requested = !!pending;
    finish();
    display();
    hint.textContent = prompt;
    if (requested && canReload()) location.reload();
  });

  // 起動時にすでに待機している版と、開いたままダウンロードが終わった版の両方を拾う。
  function observeInstall() {
    registration.installing?.addEventListener('statechange', display);
    display();
  }
  registration.addEventListener('updatefound', observeInstall);
  observeInstall();

  // 通信断や取得失敗の間も手元の版を使えるようにし、復帰時と長時間の利用中に再確認する。
  let lastCheck = Date.now();
  function check() {
    display();
    if (
      pending ||
      document.hidden ||
      !navigator.onLine ||
      registration.installing ||
      Date.now() - lastCheck < 60000
    )
      return;
    lastCheck = Date.now();
    void registration.update().catch(() => {});
  }
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', check);
  window.addEventListener('online', () => {
    lastCheck = 0;
    check();
  });
  setInterval(check, 30 * 60000);
}
