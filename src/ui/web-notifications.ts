import type { NotificationInbox } from '../lib/notification-inbox';
import { inProfile } from '../lib/profile-context';
import { webNoticeState } from '../lib/web-notice-state';
import { openCardDetail } from './card-detail';
import { openDaily } from './daily-dialog';
import { action, currentDialog, dialog } from './dialogs';
import { isDemo, library, type LibraryView } from './library-state';
import { notificationRows } from './notification-issues';
import { noticeBell, noticeHeader, noticeTitle, reminderList } from './notification-list';
import { showSettings } from './settings';
import './styles/web-notifications.css';

type Target = NotificationInbox['issues'][number]['target'];

function followNotice(view: LibraryView, target: Target) {
  if (target === 'sync') return showSettings(view, 'storage');
  if (target === 'backup') return showSettings(view, 'data', undefined, target);
  showSettings(view, 'ai', undefined, target === 'background' ? 'ai' : target);
}

export function webNotifications(view: LibraryView, aiAvailable: boolean) {
  const { trigger, update } = noticeBell(open);
  trigger.disabled = true;
  const includeAI = aiAvailable && !!navigator.locks;
  const available = () => !isDemo && !inProfile() && !library.loadFailed && !library.transferring;
  let syncError = false;
  let ready = false;
  let version = 0;
  let draw: ((data: NotificationInbox) => void) | undefined;

  async function read(mark: string[] = []) {
    if (!available()) return;
    const revision = ++version;
    const data = await webNoticeState(library.posts, { syncError, includeAI }, mark);
    if (!available() || revision !== version) return;
    update(data.unread.length);
    return data;
  }

  function refresh() {
    if (!available()) return;
    ready = true;
    trigger.disabled = false;
    // 一時的な読み込み失敗で件数を0にしたり、同期処理を止めたりしない。
    void read()
      .then((data) => {
        if (data) draw?.(data);
      })
      .catch(() => {});
  }

  function syncAttention(needed: boolean) {
    if (syncError === needed) return;
    syncError = needed;
    if (ready) refresh();
  }

  function open() {
    if (!ready || !available() || currentDialog?.open) return;
    const { box, body, footer, close } = dialog(noticeTitle());
    box.classList.add('notification-sheet');
    footer.hidden = true;
    let limit = 6;
    let busy = false;
    const active = () => box.open && currentDialog === box && available();

    function mark(keys: string[], next?: () => void) {
      if (busy || !active()) return;
      busy = true;
      return action(async () => {
        try {
          const data = await read(keys);
          if (!active()) return;
          if (data) render(data);
          next?.();
        } finally {
          busy = false;
        }
      });
    }

    function render(data: NotificationInbox) {
      if (!box.open) return;
      const reminders = reminderList(
        data,
        limit,
        ({ card, key }) => mark([key], () => openCardDetail(card, view)),
        () => {
          limit += 20;
          render(data);
        },
        (section) => {
          close();
          openDaily(view, section);
        },
        !data.issues.length,
      );
      // 定期確認や既読後に並びが変わってもキーボードの操作位置を保つ。
      const buttons = () => [...body.querySelectorAll('button')];
      const current = buttons().findIndex((node) => node === document.activeElement);
      body.replaceChildren(
        noticeHeader(data, () => mark(data.keys)),
        ...notificationRows(data, (target, key) => mark([key], () => followNotice(view, target))),
        ...reminders,
      );
      if (current >= 0) {
        const rows = buttons();
        rows[Math.min(current, rows.length - 1)]?.focus({ preventScroll: true });
      }
    }

    draw = render;
    box.addEventListener(
      'close',
      () => {
        if (draw === render) draw = undefined;
      },
      { once: true },
    );
    void action(async () => {
      const data = await read();
      if (data) render(data);
    });
  }

  // 通知箱を開くだけでは通信しない。通常の同期やAI受信で変化した結果を再集計する。
  if (includeAI)
    window.addEventListener('truefav-ai-notices', () => {
      if (ready) refresh();
    });
  return { trigger, refresh, syncAttention };
}
