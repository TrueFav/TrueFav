import { articles } from '../integrations/articles';
import { sitePermission } from '../lib/bookmark';
import { setRevisitSite } from '../lib/client';
import { isManualOnlyUrl } from '../lib/domain-tags';
import { webext } from '../lib/extension';
import { isFileService } from '../lib/file-links';
import { uiText } from '../lib/i18n';
import { UserError } from '../lib/user-error';
import type { BookmarkOptions } from './bookmark-options';
import { el } from './elements';
import { isDemo, library, web } from './library-state';

export function appendArticleOptions(
  form: HTMLFormElement,
  { article: current, socialPost }: BookmarkOptions,
) {
  const removeBody = el('input');
  removeBody.type = 'checkbox';
  const revisit = el('input');
  revisit.type = 'checkbox';

  // 再訪時の本文更新は、拡張版で保存済みの一般記事を編集するときに選べる。
  const origin =
    current &&
    articles.capture &&
    !web &&
    !isDemo &&
    !socialPost &&
    !isFileService(current.url) &&
    !isManualOnlyUrl(current.url)
      ? new URL(current.url).origin
      : '';
  const wasEnabled = library.revisitSites.includes(origin);
  if (origin) {
    revisit.checked = wasEnabled;
    const row = el('label', 'revisit-option');
    row.append(
      revisit,
      new URL(origin).host +
        uiText(' の保存済み記事を開いたときに本文を更新', ' · Refresh saved articles when reopened'),
    );
    const info = el('div', 'revisit-field');
    info.append(
      row,
      el(
        'p',
        'field-hint',
        library.settings.indexArticles
          ? uiText(
              'この端末で有効になります。保存時にChromeがこのサイトへのアクセス許可を求める場合があります。',
              'Enabled on this device. Chrome may ask for permission to access this site.',
            )
          : uiText(
              '「詳細設定」で記事本文の取得がオフの間は、自動更新も停止します。',
              'Updates pause when article capture is off in Advanced.',
            ),
      ),
    );
    form.append(info);
  }

  if (current) {
    const index = library.indexes.get(current.id);
    if (index) {
      const row = el('label', 'remove-body');
      row.append(
        removeBody,
        uiText('検索用の本文（', 'Remove searchable text (') +
          index.length.toLocaleString() +
          uiText('文字）を削除する', ' characters)') +
          (isDemo ? '' : uiText('。削除は同期先にも反映されます。', '. Synced copies will also be removed.')),
      );
      form.append(row);
    } else if (articles.capture && !web && !socialPost && !isFileService(current.url))
      form.append(
        el(
          'p',
          'field-hint',
          uiText(
            'この端末に検索用の本文はありません。記事を開いて右クリックで再保存すると、本文を取得できる場合があります。',
            'No article text on this device. Try saving the page again from its context menu.',
          ),
        ),
      );
  }

  async function requestPermission() {
    // このサイトで自動更新を新たに有効にするときだけ、保存前にアクセス許可を求める。
    if (
      origin &&
      revisit.checked &&
      !wasEnabled &&
      !(await webext().permissions.request(sitePermission(origin)))
    ) {
      revisit.checked = false;
      throw new UserError(
        uiText(
          'サイトへのアクセスが許可されませんでした。自動更新をオフにして保存できます。',
          'Site access denied. Turn off automatic updates to save.',
        ),
      );
    }
  }

  async function savePreference() {
    if (origin && revisit.checked !== wasEnabled) await setRevisitSite(origin, revisit.checked);
  }

  return { removeBody, requestPermission, savePreference };
}
