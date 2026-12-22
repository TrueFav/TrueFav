import { webext } from '../lib/extension';
import { parseBookmarkUrls, parseChromeBookmarks } from '../lib/bookmarks-direct';
import { uiText } from '../lib/i18n';
import { UserError } from '../lib/user-error';
import { button, el } from './elements';

export type BookmarkInput = { type: 'chrome' } | { type: 'urls'; text: string };

export async function readBookmarks(input: BookmarkInput) {
  if (input.type === 'urls') {
    if (!input.text.trim())
      throw new UserError(uiText('URLを1行に1件ずつ貼り付けてください。', 'Paste one URL per line.'));
    return parseBookmarkUrls(input.text);
  }

  const api = webext();
  const permission: chrome.permissions.Permissions = { permissions: ['bookmarks'] };
  let release = false;
  try {
    if (!(await api.permissions.contains(permission))) {
      if (!(await api.permissions.request(permission)))
        throw new UserError(
          uiText(
            '許可されなかったため読み込みませんでした。URLの貼り付けも使えます。',
            'Permission declined. No bookmarks were read. You can paste URLs instead.',
          ),
        );
      release = true;
    }
    // 許可を得てから初めてAPIに触れ、選択画面を開く前に今回の権限を返す。
    return parseChromeBookmarks(await api.bookmarks.getTree());
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(
      uiText(
        'Chromeのブックマークを読み込めませんでした。再試行するか、URLを貼り付けてください。',
        'Could not read Chrome bookmarks. Try again or paste URLs.',
      ),
    );
  } finally {
    if (release) {
      const removed = await api.permissions.remove(permission).catch(() => false);
      if (!removed && (await api.permissions.contains(permission).catch(() => true)))
        throw new UserError(
          uiText(
            'ブックマークの権限を解除できませんでした。Chromeの拡張機能の設定を確認してください。',
            'Could not release bookmark access. Check the extension settings in Chrome.',
          ),
        );
    }
  }
}

export function bookmarkInputs(onImport: (source: BookmarkInput) => void) {
  const panel = el('div', 'bookmark-inputs');
  const direct = button(
    uiText('Chromeから直接読み込む', 'Read bookmarks from Chrome'),
    'button primary',
    () => onImport({ type: 'chrome' }),
    'bookmark',
  );
  direct.id = 'import-chrome-bookmarks';
  const supported = webext()?.runtime?.getManifest?.().optional_permissions?.includes('bookmarks');
  const paste = el('details');
  paste.id = 'bookmark-url-list';
  paste.open = !supported;
  const title = el('summary', '', uiText('URLを貼り付ける', 'Paste URLs'));
  const urls = el('textarea', 'text-input');
  urls.id = 'import-bookmark-urls';
  urls.rows = 3;
  urls.autocomplete = 'off';
  urls.spellcheck = false;
  urls.placeholder = 'https://example.com/\nhttps://example.org/';
  const label = el('label', '', uiText('URLを1行に1件ずつ貼り付けてください。', 'Paste one URL per line.'));
  label.htmlFor = urls.id;
  const preview = button(
    uiText('取り込む項目を確認', 'Review links'),
    'button secondary',
    () => onImport({ type: 'urls', text: urls.value }),
    'link',
  );
  preview.id = 'import-bookmark-urls-preview';
  for (const control of [direct, preview])
    control.setAttribute(
      'aria-describedby',
      'migration-source-hint transfer-sharing-notice transfer-import-status',
    );
  if (supported) panel.append(direct);
  paste.append(title, label, urls, preview);
  panel.append(paste);
  const hint = supported
    ? uiText(
        '許可するとブックマークを読み込み、取り込むフォルダーを選べます。元のブックマークは変更せず、今回の許可は読み取り後に解除します。',
        'Allow access, then choose folders to import. TrueFav leaves your bookmarks unchanged and releases newly granted access after reading.',
      )
    : uiText(
        'URLだけで取り込めます。フォルダーを残すには、Chrome拡張版から直接読み込むか、HTMLを選んでください。',
        'Paste links to import them. To keep folders, use the Chrome extension or select an HTML file.',
      );
  return { panel, hint, urls, direct, preview };
}
