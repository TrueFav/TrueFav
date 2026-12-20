import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { dismissedKey, noticeVersion, releaseNoticeState, updatedKey } from '../lib/release-notice';
import { socialStartKey } from '../lib/social-sites';
import { button, el, iconButton } from './elements';
import { isDemo, library, web } from './library-state';
import './styles/release-notice.css';

type Open = (tab: 'storage' | 'social') => void;
const heading = () => uiText('{0}の更新内容', 'What’s new in {0}', noticeVersion);

function releaseDetails(open: Open, dismiss?: () => void) {
  const body = el('div', 'release-details');
  const actions = el('div', 'release-actions');
  function go(tab: 'storage' | 'social') {
    open(tab);
    dismiss?.();
  }
  if (!web) {
    const editor = !library.settings.confirmBeforeSave && library.settings.tagPromptEnabled;
    body.append(
      el(
        'p',
        '',
        editor && dismiss
          ? uiText(
              '保存後に通知だけを表示するには、SNS連携で「即時保存後に編集欄を表示」をオフにできます。',
              'To see only a notification after saving, turn off the editor for instant saves in Social sites.',
            )
          : uiText(
              '保存できるサイトと、再読み込みが必要なタブがわかるようになりました。保存の設定はこれまでどおりです。',
              'See which sites can save and which tabs need a reload. Your save settings are unchanged.',
            ),
      ),
    );
    actions.append(
      button(
        uiText('SNS連携を確認', 'Review social sites'),
        'button secondary small release-social',
        () => go('social'),
        'link',
      ),
    );
    if (!dismiss)
      body.append(
        el(
          'p',
          '',
          uiText(
            '引き継ぎ後の容量解放で、Web版と拡張版のどの項目が違うかを確認できます。両方を{0}以降に更新してください。',
            'Before freeing up space after a transfer, you can now see which fields differ between the web app and extension. Update both to {0} or later.',
            noticeVersion,
          ),
        ),
      );
  }
  if (web || !dismiss)
    body.append(
      el(
        'p',
        '',
        uiText(
          'この端末がオフラインの間に別の端末で復元したカードを、同期後も残せるようにしました。',
          'Sync now keeps cards restored on another device while this device was offline.',
        ),
      ),
    );
  actions.append(
    button(
      uiText('保存先と同期', 'Storage & sync'),
      'button secondary small release-storage',
      () => go('storage'),
      'cloud',
    ),
  );
  body.append(actions);
  return body;
}

export function releaseHistory(open: Open) {
  const history = el('details', 'release-history');
  history.append(el('summary', '', heading()), releaseDetails(open));
  return history;
}

export async function showReleaseNotice(main: HTMLElement, open: Open) {
  if (isDemo || library.loadFailed || window !== window.top) return;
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
  if (sharedOrSetup) return;
  const panel = el('section', 'release-notice');
  panel.id = 'release-notice';
  const title = el('h2', '', heading());
  title.id = 'release-title';
  panel.setAttribute('aria-labelledby', title.id);
  function hide() {
    window.removeEventListener('storage', changed);
    panel.remove();
  }
  function changed(e: StorageEvent) {
    if (e.key === dismissedKey && e.newValue === '1') hide();
  }
  function dismiss() {
    hide();
    try {
      localStorage.setItem(dismissedKey, '1');
    } catch {
      // 容量不足でも、開いている一覧では閉じられる。
    }
  }
  const close = iconButton(uiText('閉じる', 'Close'), 'close', dismiss);
  close.classList.add('release-close');
  panel.append(title, close, releaseDetails(open, dismiss));
  main.querySelector('.topbar')?.after(panel);
  window.addEventListener('storage', changed);
}
