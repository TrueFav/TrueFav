import { currentLanguage, uiText } from '../lib/i18n';
import {
  detectLibrary,
  manageUrl,
  officialSite,
  openLibrary,
  storeId,
  webLibraryUrl,
  preferredLibraryKey as key,
} from '../lib/launcher-protocol';
import { getMeta } from '../lib/repository';
import { savedSyncProvider } from '../lib/sync';
import { LAST_HANDOFF_CLEANUP_KEY } from '../lib/web-auth';
import { dialog, toast } from './dialogs';
import { button, el, icon } from './elements';
import { isDemo, library, web } from './library-state';

// Chromeの送信元には、画面側が履歴から消した認証・共有用URLが残ることがある。
// 現在のURLと起動時のURLが両方とも対象のときに限って接続する。
let launchAllowed = false;
const isHome = () =>
  window.top === window &&
  (location.href === officialSite + '/' || location.href === officialSite + '/index.html');
const mobile = () =>
  (navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData?.mobile ||
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function preferred() {
  try {
    const value = localStorage.getItem(key);
    if (value === 'extension' || value === 'web') return value;
  } catch {
    // 保存領域が利用できないときもWeb版を開けるようにする。
  }
}

function remember(value: 'extension' | 'web') {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    toast(
      uiText(
        '開く一覧を記憶できませんでした。次回はもう一度選んでください。',
        'Could not remember your choice. Please choose again next time.',
      ),
      true,
    );
    return false;
  }
}

// Chromeが送信元URLを付けるので、共有や認証を含むページからは問い合わせもしない。
// 未導入・更新中・応答なしでもWeb版を使えるよう、応答待ちを打ち切る。
async function requestExtension(command: typeof detectLibrary | typeof openLibrary) {
  if (!launchAllowed || !isHome() || mobile() || document.hidden) return false;
  let timer: number | undefined;
  try {
    if (!window.chrome?.runtime?.sendMessage) return false;
    const reply = await Promise.race([
      window.chrome.runtime.sendMessage(storeId, command),
      new Promise<false>((resolve) => {
        timer = window.setTimeout(() => resolve(false), 3000);
      }),
    ]);
    return reply === true && isHome();
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const choiceTitle = () => uiText('いつも開く一覧', 'Default library');
const useWeb = () => uiText('Web版を使い続ける', 'Keep using the web app');
const unavailable = () =>
  uiText(
    'Chrome拡張版を開けなかったため、Web版を表示しています。保存先は別です。拡張版のカードを見るには、編集中の内容を保存し、拡張機能が有効か確認してから、このページを再読み込みしてください。',
    'The extension could not open. You are in the web app, which stores cards separately. To see your extension cards, save your edits, check that the extension is enabled and reload this page.',
  );

// 初回と基本設定で選択肢を共用する。ここではカードや同期先を読み出さない。
function choice(panel: HTMLElement, finish: (result: 'web' | 'extension' | 'unavailable') => void) {
  panel.id = 'launcher-choice';
  panel.classList.add('launcher-content');
  const extension = button(
    uiText('今後は拡張版を使う', 'Use the extension by default'),
    'button primary',
    async () => {
      extension.disabled = stay.disabled = true;
      const ok = await requestExtension(openLibrary);
      if (!panel.isConnected || panel.closest('dialog:not([open])')) return;
      if (ok) remember('extension');
      finish(ok ? 'extension' : 'unavailable');
    },
    'arrow',
  );
  extension.id = 'launcher-extension';
  const stay = button(useWeb(), 'button secondary', () => {
    remember('web');
    finish('web');
  });
  stay.id = 'launcher-web';
  const note = el('aside', 'launcher-note');
  note.id = 'launcher-handoff-note';
  note.append(
    el('strong', '', uiText('Web版に保存したカードがある場合', 'Already saved cards in the web app?')),
    el(
      'span',
      '',
      uiText(
        '一覧を切り替えてもカードは移りません。拡張版の「保存先と同期」から「Web版から引き継ぐ」を選べます。',
        'Choosing a library does not move cards. In the extension, go to Storage & sync → Transfer from the web app.',
      ),
    ),
  );
  panel.append(
    el(
      'p',
      '',
      uiText(
        '右クリックやショートカットで保存したカードを見るには、拡張版の一覧を使います。次回から、このブラウザでTrueFavを開くときも拡張版を使いますか？',
        'The extension shows cards saved with a right-click or keyboard shortcut. Open it by default when you visit TrueFav in this browser?',
      ),
    ),
    note,
    extension,
    stay,
    el(
      'small',
      '',
      uiText('あとから「基本設定」で変更できます。', 'You can change this later in General settings.'),
    ),
  );
}

function landing(app: HTMLElement, opened: boolean, resume: (failed: boolean) => void) {
  const panel = el('main', 'handoff-card launcher-content');
  const brand = el('div', 'handoff-heading');
  brand.append(icon('heart'), el('strong', '', 'TrueFav'));
  panel.append(brand);
  app.classList.add('handoff-page');
  app.replaceChildren(panel);
  if (!opened) {
    panel.append(el('h1', '', uiText('Chrome拡張版が見つかりました', 'TrueFav for Chrome is installed')));
    choice(panel, (result) => {
      if (result === 'extension') landing(app, true, resume);
      else resume(result === 'unavailable');
    });
    return;
  }

  panel.id = 'launcher-opened';
  const again = button(
    uiText('拡張版の一覧を開く', 'Open the extension library'),
    'button primary',
    async () => {
      again.disabled = true;
      const ok = await requestExtension(openLibrary);
      again.disabled = false;
      if (!ok && panel.isConnected) resume(true);
    },
    'external',
  );
  const once = button(
    uiText('今回だけWeb版を開く', 'Use the web app just this once'),
    'button secondary',
    () => resume(false),
  );
  once.id = 'launcher-web-once';
  const change = button(
    uiText('今後はWeb版を使う', 'Use the web app by default'),
    'button text-button',
    () => {
      remember('web');
      resume(false);
    },
  );
  change.id = 'launcher-web';
  panel.append(
    el('h1', '', uiText('拡張版の一覧を開きました', 'Opened the extension library')),
    el(
      'p',
      '',
      uiText(
        'このタブは閉じても大丈夫です。拡張版とWeb版はカードを別々に保存します。',
        'You can close this tab. The extension and the web app store cards separately.',
      ),
    ),
    again,
    once,
    change,
  );
}

// 先に行き先を決める。拡張版を使うときは、裏に残ったWeb版で同期・AI共有を起動しない。
export async function chooseStartupLibrary(app: HTMLElement): Promise<boolean> {
  if (window !== window.top || mobile()) return false;
  if (location.href === webLibraryUrl) {
    history.replaceState(null, '', location.pathname);
    return false;
  }
  const manage = location.href === manageUrl;
  if (manage) history.replaceState(null, '', location.pathname);
  if (!isHome()) return false;
  launchAllowed = true;
  const pref = preferred();
  if (!manage && pref === 'web') return false;
  if (!window.chrome?.runtime?.sendMessage) return manage || pref === 'extension';

  // バックグラウンドで開いたブックマークは、そのタブを表示するまで別タブへ切り替えない。
  if (document.hidden) {
    await new Promise<void>((resolve) => {
      const ready = () => {
        if (document.hidden && isHome()) return;
        document.removeEventListener('visibilitychange', ready);
        window.removeEventListener('hashchange', ready);
        resolve();
      };
      document.addEventListener('visibilitychange', ready);
      window.addEventListener('hashchange', ready);
    });
  }
  // 表示を待っている間に別のタブで選択が済んでいる場合もある。
  const current = preferred();
  if (!isHome() || (!manage && current === 'web')) return false;
  const auto = !manage && current === 'extension';
  const checking = el('p', '', uiText('拡張版を確認中…', 'Checking the extension…'));
  checking.id = 'launcher-checking';
  checking.setAttribute('role', 'status');
  const delay = window.setTimeout(() => {
    app.classList.add('handoff-page');
    app.append(checking);
  }, 350);
  const available = await requestExtension(auto ? openLibrary : detectLibrary);
  clearTimeout(delay);
  checking.remove();
  app.classList.remove('handoff-page');
  if (!isHome()) return false;
  if (!available) return manage || auto;
  return new Promise<boolean>((resolve) => {
    const resume = (failed: boolean) => {
      window.removeEventListener('hashchange', navigate);
      app.classList.remove('handoff-page');
      app.replaceChildren();
      resolve(failed);
    };
    const navigate = () => {
      if (!isHome()) resume(false);
    };
    window.addEventListener('hashchange', navigate);
    landing(app, auto, resume);
  });
}

type OpenRecoverySettings = (tab: 'storage' | 'data') => void;

function extensionButton(onOpen?: () => void) {
  const retry = button(
    uiText('拡張版の一覧を開く', 'Open the extension library'),
    'button primary small',
    async () => {
      retry.disabled = true;
      const opened = await requestExtension(openLibrary);
      retry.disabled = false;
      if (!retry.isConnected) return;
      if (opened) onOpen?.();
      else toast(unavailable(), true);
    },
    'external',
  );
  return retry;
}

// 他方の一覧を開くだけ。既定の変更・同期・コピーはそれぞれ明示的に選ぶ。
// 認証や共有のURL、スマホ、デモからは拡張版を呼び出さない。
export function otherLibraryButton() {
  if (isDemo || window !== window.top) return;
  if (location.origin === 'chrome-extension://' + storeId)
    return launcherLink('', webLibraryUrl, uiText('Web版の一覧を開く', 'Open the web library'));
  if (
    web &&
    launchAllowed &&
    isHome() &&
    preferred() &&
    !mobile() &&
    typeof window.chrome?.runtime?.sendMessage === 'function'
  )
    return extensionButton();
}

function recoveryOptions(notice: HTMLElement, openSettings: OpenRecoverySettings) {
  const retry = extensionButton(() => notice.remove());
  retry.id = 'launcher-retry-extension';
  const storage = button(
    uiText('保存先と同期', 'Storage & sync'),
    'button secondary small',
    () => openSettings('storage'),
    'cloud',
  );
  const backup = button(
    uiText('バックアップとデータ管理', 'Backups & data'),
    'button secondary small',
    () => openSettings('data'),
    'download',
  );
  const actions = el('div', 'launcher-recovery-actions');
  actions.id = 'launcher-recovery';
  actions.append(storage, backup);
  notice.append(
    el(
      'strong',
      '',
      uiText(
        '拡張版を開けなかったため、Web版を表示しています。',
        'The extension could not open. You are in the web app.',
      ),
    ),
    el(
      'span',
      '',
      uiText(
        '以前の引き継ぎで、このブラウザのWeb版のコピーは削除済みです。拡張版の保存先は別です。ChromeでTrueFavが有効か確認して、もう一度開いてください。',
        'After the transfer, the web copy was removed from this browser. The extension has separate storage. Check that TrueFav is enabled in Chrome and try opening it again.',
      ),
    ),
    retry,
    el(
      'span',
      '',
      uiText(
        'Web版で復元するには、以前の同期先と同じアカウントに接続するか、残っているバックアップを使ってください。最後に同期またはバックアップした時点まで戻せます。',
        'To restore cards here, reconnect to the same cloud account or restore an available backup. Changes since the last sync or backup will be missing.',
      ),
    ),
    actions,
  );
}

// 容量解放の記録は端末内だけで確認し、接続や復元は本人が選ぶまで始めない。
async function needsRecovery() {
  if (library.loadFailed || library.posts.length || library.trash.length) return false;
  try {
    const released = await getMeta<number>(LAST_HANDOFF_CLEANUP_KEY);
    return !!released && !(await savedSyncProvider());
  } catch {
    return false;
  }
}

export async function showLauncherFallback(main: HTMLElement, openSettings: OpenRecoverySettings) {
  const notice = el('aside', 'launcher-note launcher-unavailable');
  notice.id = 'launcher-unavailable';
  notice.setAttribute('role', 'status');
  if (await needsRecovery()) recoveryOptions(notice, openSettings);
  else notice.append(el('strong', '', unavailable()));
  if (preferred() === 'extension') {
    const change = button(useWeb(), 'button secondary small', () => {
      if (remember('web')) notice.remove();
    });
    change.id = 'launcher-fallback-web';
    notice.append(change);
  }
  main.querySelector('.topbar')?.after(notice);
}

function launcherLink(id: string, href: string, label: string) {
  const link = el('a', 'button secondary small');
  if (id) link.id = id;
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.append(icon('external'), document.createTextNode(label));
  return link;
}

export function launcherSettings(panel: HTMLElement) {
  if (isDemo || window !== window.top) return;
  const storeExtension = location.origin === 'chrome-extension://' + storeId;
  if (!storeExtension && (!web || mobile())) return;
  const row = el('div', 'launcher-setting');
  // 一覧を選択済みなら、ストアへの案内の代わりに従来の切り替えを表示する。
  if (web && !preferred()) {
    if (!/Chrome\//.test(navigator.userAgent)) return;
    const link = launcherLink(
      'launcher-store',
      `https://chromewebstore.google.com/detail/truefav/${storeId}?hl=${currentLanguage()}&utm_source=truefav_web&utm_medium=referral&utm_campaign=chrome_extension`,
      uiText('Chrome ウェブストアで見る', 'View in Chrome Web Store'),
    );
    link.hreflang = currentLanguage();
    row.append(el('strong', '', uiText('Chrome拡張版', 'Chrome extension')), link);
    panel.append(row);
    return;
  }
  if (web && location.origin !== officialSite) return;
  row.append(el('strong', '', choiceTitle()));
  const label = uiText('開く一覧を変更', 'Change default library');
  if (storeExtension || !launchAllowed || !isHome()) {
    row.append(launcherLink('launcher-manage', manageUrl, label));
  } else {
    const change = button(label, 'button secondary small', () => {
      const modal = dialog(choiceTitle());
      modal.footer.remove();
      choice(modal.body, (result) => {
        modal.close();
        if (result === 'unavailable') toast(unavailable(), true);
        else document.querySelector('#launcher-unavailable')?.remove();
      });
    });
    change.id = 'launcher-settings';
    row.append(change);
  }
  panel.append(row);
}
