import { uiText } from '../lib/i18n';
import { pendingActions, toast } from './dialogs';
import { button, el, icon, iconButton } from './elements';
import { library, memoEditors } from './library-state';

// 更新を押した時点と、ワーカーの切り替えが終わった時点の両方で確認する。
function canReload(login: boolean) {
  if (memoEditors.size || document.querySelector('dialog[open]')) {
    toast(
      uiText(
        '編集を保存するか、キャンセルしてから更新してください。',
        'Save or cancel your edits before updating.',
      ),
    );
    return false;
  }
  const { status, loginPending } = library.sync;
  if (
    pendingActions ||
    library.transferring ||
    loginPending ||
    (login && status === 'standby') ||
    status === 'connecting' ||
    status === 'syncing'
  ) {
    toast(
      uiText(
        '処理が終わってから、もう一度「更新」を押してください。',
        'Wait for the current operation to finish, then select Update again.',
      ),
    );
    return false;
  }
  return true;
}

export function watchWebUpdates(registration: ServiceWorkerRegistration, main: HTMLElement, login: boolean) {
  const workers = navigator.serviceWorker;
  const notice = el('section', 'web-update');
  notice.id = 'web-update-notice';
  notice.hidden = true;
  const message = el('div', 'web-update-message');
  message.id = 'web-update-message';
  message.setAttribute('role', 'status');
  message.append(
    el('strong', '', uiText('新しいバージョンがあります。', 'A new version is available.')),
    el('span', '', uiText('「更新」を押してください。', 'Select Update to reload this tab.')),
  );
  const apply = button(uiText('更新', 'Update'), 'button primary', requestUpdate);
  apply.id = 'web-update-apply';
  apply.title = uiText('このタブを再読み込みして更新します。', 'Reload this tab to update.');
  apply.setAttribute('aria-describedby', message.id);
  const later = iconButton(uiText('あとで更新する', 'Update later'), 'close', () => {
    dismissed = registration.waiting ?? workers.controller;
    notice.hidden = true;
  });
  notice.append(icon('refresh'), message, apply, later);
  main.querySelector('.topbar')!.after(notice);

  let controller = workers.controller;
  let dismissed: ServiceWorker | null = null;
  let switched = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;

  function display() {
    const next = registration.waiting ?? (switched ? controller : null);
    notice.hidden = !next || next === dismissed || !registration.active;
  }

  function finish() {
    clearTimeout(timeout);
    timeout = undefined;
    apply.disabled = later.disabled = false;
    notice.removeAttribute('aria-busy');
  }

  function failed() {
    finish();
    display();
    toast(uiText('更新できませんでした。もう一度お試しください。', 'Couldn’t update. Try again.'), true);
  }

  function requestUpdate() {
    if (apply.disabled || !canReload(login)) return;
    const waiting = registration.waiting;
    if (!waiting) {
      if (switched) location.reload();
      else display();
      return;
    }

    apply.disabled = later.disabled = true;
    notice.setAttribute('aria-busy', 'true');
    timeout = setTimeout(failed, 12000);
    try {
      waiting.postMessage('truefav:apply-update');
    } catch {
      failed();
    }
  }

  // 初回の制御開始は更新ではない。他のタブで切り替えた場合も、このタブは操作を待つ。
  workers.addEventListener('controllerchange', () => {
    const previous = controller;
    controller = workers.controller;
    if (!controller || previous === controller || (!previous && timeout === undefined)) return;
    switched = true;
    const requested = timeout !== undefined;
    finish();
    display();
    if (requested && canReload(login)) location.reload();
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
    if (document.hidden || !navigator.onLine || registration.installing || Date.now() - lastCheck < 60000)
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
