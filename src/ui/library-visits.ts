import { showProfiles } from './profile-panel';
import { inProfile } from '../lib/profile-context';
import { completeProfileLogin } from '../lib/profile-accounts';
import { userErrorMessage } from '../lib/user-error';
import { uiText } from '../lib/i18n';
import type { Query } from '../lib/types';
import { type WebLogin } from '../lib/web-auth';
import { sharedDraft } from '../lib/web-share';
import { editBookmark } from './bookmark-editor';
import { editNote } from './note-editor';
import { isNoteUrl } from '../lib/note-url';
import { action, currentDialog, toast } from './dialogs';
import { webSettingsTab } from '../lib/guide-settings';
import { detailTarget } from '../lib/card-detail-target';
import { isDetailVisit, listenForVisits, type DetailVisit } from '../lib/library-visit';
import { openCardDetail } from './card-detail';
import { createShortcutStore } from '../lib/library-shortcuts';
import { findSavedLink } from '../lib/saved-link';
import { openDaily } from './daily-dialog';
import { isReleasePageOpen } from './release-notice';
import { isDemo, library, web, type LibraryView } from './library-state';
import { type SettingsTab } from './settings';
import { editTags } from './tag-editor';
import { openMigrationLink } from './migration-picker';

export function createLibraryVisits(
  view: LibraryView,
  openSettings: (tab: SettingsTab) => void,
  openQuery: (query: Query) => void,
) {
  const openBookmark = editBookmark.bind(null, view);
  const openTags = editTags.bind(null, view);
  function readShare() {
    if (!web || isDemo || !location.hash.startsWith('#share=')) return;

    // 再読み込みで同じ共有画面が開かないよう、受け取った内容をアドレス欄から外す。
    const hash = location.hash;
    history.replaceState(null, '', location.pathname + location.search);

    try {
      const draft = sharedDraft(hash);
      if (!draft) return;

      const expanded = document.querySelector<HTMLDialogElement>('.markdown-workspace[open]');
      if (
        (currentDialog?.open || expanded) &&
        !window.confirm(
          uiText(
            '編集中の内容を閉じて、共有されたリンクを開きますか？',
            'Discard your current edits and open the shared link?',
          ),
        )
      )
        return;

      expanded?.querySelector<HTMLButtonElement>('.markdown-shrink')?.click();
      openBookmark(undefined, [], draft);
    } catch (error) {
      toast(
        userErrorMessage(
          error,
          uiText(
            '共有するURLを1件選んでください。HTTPまたはHTTPSのリンクを保存できます。',
            'Share one HTTP or HTTPS link at a time.',
          ),
        ),
        true,
      );
    }
  }

  // 呼び出した一覧のデータだけで再照合する。表示中の詳細や入力中のダイアログは置き換えない。
  function visitDetail(target: DetailVisit) {
    if (!isDetailVisit(target)) return false;
    const item = detailTarget(library.posts, target);
    if (!item) return false;
    openCardDetail(item, view);
    return true;
  }

  // 拡張のサイドバーや新しいタブから一覧を開く。非同期の読み込み後には編集状態を再確認する。
  function watchExtensionVisits() {
    void listenForVisits(async (target) => {
      // 別タブの操作で入力中のフォームを閉じない。
      const busy = () =>
        currentDialog?.open ||
        isReleasePageOpen() ||
        document.querySelector('dialog[open],#truefav-capture-panel');
      if (busy()) return 'busy';
      if (target.kind === 'new-tab-settings') {
        openSettings('advanced');
        const panel = document.querySelector<HTMLDetailsElement>('.side-panel-preferences');
        if (panel) {
          panel.open = true;
          panel.querySelector<HTMLElement>('#new-tab-home-settings')?.focus();
        }
        return 'opened';
      }
      if (target.kind === 'today') return openDaily(view, target.section) ? 'opened' : 'failed';
      if (target.kind === 'lookup') {
        openQuery({ text: target.text, sort: 'saved-desc' });
      } else if (target.kind === 'search') {
        const saved = (await createShortcutStore(false).load()).searches.find((s) => s.id === target.id);
        if (!saved) return 'missing';
        if (busy()) return 'busy';
        openQuery(saved.query);
      } else {
        await view.refresh();
        if (busy()) return 'busy';
        if (library.loadFailed) return 'failed';
        if (target.kind === 'detail') return visitDetail(target) ? 'opened' : 'missing';
        if (target.kind === 'recover') {
          const found = findSavedLink(library.posts, target.url);
          if (found) openBookmark(found);
          else openBookmark(undefined, [], { url: target.url, title: '', text: '' });
        } else {
          const item = library.posts.find((p) => p.id === target.id);
          if (!item) return 'missing';
          if (target.kind === 'tags') openTags([item.id]);
          else if (item.kind === 'bookmark' && isNoteUrl(item.url)) editNote(view, item);
          else openBookmark(item);
        }
      }
      return 'opened';
    });
  }

  // Web版は起動直後のリンクに加え、画面を開いたまま届く共有や移行の依頼にも応じる。
  function watchWebLinks({ profileLogin, login }: { profileLogin?: WebLogin; login?: WebLogin }) {
    readShare();
    window.addEventListener('hashchange', readShare);
    const openMigration = () => {
      if (!isDemo && !currentDialog?.open) openMigrationLink(() => openSettings('data'));
    };
    window.addEventListener('hashchange', openMigration);
    if (profileLogin)
      void action(async () => {
        await completeProfileLogin(profileLogin);
        await showProfiles();
      });
    else if (login) openSettings('storage');
    else if (location.hash === '#phone-setup' && !currentDialog?.open) {
      // 使い方ガイドから設定画面に直接案内する。再読込時には一覧に戻す。
      history.replaceState(null, '', location.pathname + location.search);
      openSettings('social');
    } else {
      const tab = webSettingsTab(location.hash);
      if (!tab || location.search || window !== window.top || currentDialog?.open || inProfile()) {
        openMigration();
        return;
      }
      history.replaceState(null, '', location.pathname);
      openSettings(tab);
    }
  }

  return { visitDetail, watchExtensionVisits, watchWebLinks };
}

export function registerOfflineWorker() {
  return web && navigator.serviceWorker && document.querySelector('link[rel=manifest]')
    ? navigator.serviceWorker
        .register('./sw.js', { scope: './', updateViaCache: 'none' })
        .catch(() =>
          toast(
            uiText(
              'オフライン起動の準備ができませんでした。オンラインで再読み込みしてください。',
              'Offline setup failed. Reload while online.',
            ),
            true,
          ),
        )
    : undefined;
}
