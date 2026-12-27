import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { dismissedKey, noticeVersion, releaseNoticeState, updatedKey } from '../lib/release-notice';
import { socialStartKey } from '../lib/social-sites';
import { button, el, icon, iconButton } from './elements';
import { isDemo, library, web } from './library-state';
import { type Open } from './release-archive';
import { releaseContents } from './release-history';
import './styles/release-notice.css';

const pageTitle = () => uiText('更新履歴', 'Update history');
let hideNotice: (() => void) | undefined;
function markViewed() {
  hideNotice?.();
  try {
    localStorage.setItem(dismissedKey, '1');
  } catch {
    // 容量不足でも開いている一覧の案内は閉じられる。
  }
}

export function releaseHistory(open: Open) {
  const go = button(
    pageTitle(),
    'button secondary small release-open',
    () => showReleasePage(open),
    'sparkle',
  );
  go.append(icon('arrow'));
  return go;
}

// 一覧や設定を作り直さず、検索条件とスクロール位置を保ったまま全画面の履歴に移動する。
let leavePage: (() => void) | undefined;
export function isReleasePageOpen() {
  return !!leavePage;
}
function showReleasePage(open: Open) {
  if (leavePage) return;
  const previousTitle = document.title;
  const page = el('dialog', 'release-page');
  page.id = 'updates';
  const title = el('h1', '', pageTitle());
  title.id = 'updates-heading';
  page.setAttribute('aria-labelledby', title.id);
  function leave() {
    if (leavePage !== leave) return;
    leavePage = undefined;
    page.close();
    page.remove();
    document.title = previousTitle;
  }
  function back() {
    leave();
    if (location.hash !== '#updates') return;
    // 直接開いた場合や再読み込み後は、直前の別サイトに移動しない。
    if (history.state?.truefavUpdates === performance.timeOrigin) history.back();
    else history.replaceState(null, '', location.pathname + location.search);
  }
  const header = el('div', 'release-header');
  const bar = el('div', 'release-bar');
  const link = button(uiText('戻る', 'Back'), 'release-back', back, 'arrow');
  link.autofocus = true;
  bar.append(link, el('span', 'release-brand', 'TrueFav'));
  header.append(bar);
  const content = el('div', 'release-body');
  content.append(
    title,
    releaseContents((tab) => {
      back();
      open(tab);
    }),
  );
  page.append(header, content);
  page.addEventListener('cancel', (event) => {
    event.preventDefault();
    back();
  });
  if (location.hash !== '#updates')
    history.pushState({ truefavUpdates: performance.timeOrigin }, '', '#updates');
  document.body.append(page);
  page.showModal();
  leavePage = leave;
  document.title = pageTitle() + ' · TrueFav';
  markViewed();
}

function watchReleasePage(open: Open) {
  function route() {
    if (location.hash !== '#updates') {
      leavePage?.();
      return;
    }
    if (leavePage) return;
    // 戻る・進むを使っても、入力中のダイアログを破棄しない。
    const settings = document.querySelector<HTMLButtonElement>('.settings-dialog[open] .release-open');
    if (settings) settings.click();
    else if (!document.querySelector('dialog[open]')) showReleasePage(open);
  }
  window.addEventListener('hashchange', route);
  route();
}

export async function showReleaseNotice(main: HTMLElement, open: Open) {
  if (isDemo || library.loadFailed || window !== window.top) return;
  watchReleasePage(open);
  const sharedOrSetup = !!location.hash;
  // Web版にはインストール通知がないので、導入前からカードがある端末だけに案内する。
  // クラウドには記録しない。Web版と拡張版のどちらで閉じたかは独立に扱う。
  const flags = web ? {} : await webext().storage.local.get([updatedKey, socialStartKey]);
  const state = releaseNoticeState(
    library.posts.length + library.trash.length > 0,
    flags[updatedKey] === noticeVersion,
    flags[socialStartKey] === true,
    localStorage.getItem(dismissedKey) === '1',
  );
  if (state === 'hidden') return;
  if (state === 'skip') {
    localStorage.setItem(dismissedKey, '1');
    return;
  }
  // 共有メニューから初めて保存する人を次回から旧版ユーザーと誤認しない。
  // 更新後の共有・設定中はお知らせを次回の通常起動まで待つ。
  if (sharedOrSetup || location.hash || localStorage.getItem(dismissedKey) === '1') return;
  const panel = el('section', 'release-notice');
  panel.id = 'release-notice';
  const title = button(
    uiText('{0}の更新内容を見る', 'See what’s new in {0}', noticeVersion),
    'release-open',
    () => showReleasePage(open),
    'sparkle',
  );
  title.append(icon('arrow'));
  title.id = 'release-title';
  panel.setAttribute('aria-labelledby', title.id);
  function hide() {
    window.removeEventListener('storage', changed);
    panel.remove();
    if (hideNotice === hide) hideNotice = undefined;
  }
  function changed(e: StorageEvent) {
    if (e.key === dismissedKey && e.newValue === '1') hide();
  }
  hideNotice = hide;
  const close = iconButton(uiText('閉じる', 'Close'), 'close', markViewed);
  close.classList.add('release-close');
  panel.append(title, close);
  main.querySelector('.topbar')?.after(panel);
  window.addEventListener('storage', changed);
}
