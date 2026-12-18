import { uiText } from '../lib/i18n';
import { youtubeVideoId } from '../lib/social';
import { userErrorMessage } from '../lib/user-error';
import { AUTHOR_PAGE_SIZE, type AuthorChoice } from '../lib/author-history';
import type { Reviewable } from '../lib/types';
import { avatarFromFile } from './attachments';
import { el, button } from './elements';
import { authorEditorStyle } from './author-editor-style';
import { channelEditor } from './youtube-channel';

type History = (query: string, offset: number) => Promise<AuthorChoice[]>;

// SNS上で履歴の画像URLを読み込むと、閲覧中のページから通信先が見えることがある。
// そこで外部ページでは手元の画像だけを表示し、URLのアイコンも選択はできるようにする。
function portrait(src: string | undefined, name: string, insideWebsite: boolean) {
  const circle = el('span', 'tf-portrait', Array.from(name.trim())[0] || '♡');
  circle.setAttribute('aria-hidden', 'true');
  if (!src) return circle;

  const embedded = src.startsWith('data:image/webp;base64,');
  if (!embedded && (!src.startsWith('https://') || insideWebsite)) return circle;

  const image = el('img');
  image.alt = '';
  image.loading = 'lazy';
  image.referrerPolicy = 'no-referrer';
  image.draggable = false;
  image.onerror = () => image.remove();
  image.src = src;
  circle.append(image);
  return circle;
}

export function authorEditor(
  author: HTMLInputElement,
  post: Reviewable | undefined,
  history?: History,
  insideWebsite = false,
) {
  const element = el('div', 'tf-author');
  const style = el('style', '', authorEditorStyle);
  const toolbar = el('div', 'tf-author-tools');
  const preview = el('span', 'tf-author-preview');
  const status = el('div', 'tf-author-status');
  status.setAttribute('role', 'status');
  // 保存後の自動保存パネルには、明示的な確認を必要とするチャンネル欄を置かない。
  const channel =
    (insideWebsite && !post?.review) || (post && !youtubeVideoId(post.url))
      ? undefined
      : channelEditor(author, post);

  // undefined は編集していない状態、空文字は手動設定を解除する操作。
  const original = post?.kind === 'post' ? post.author.avatarUrl : undefined;
  let override = post?.avatarOverride;
  let change: string | undefined;
  let busy = false;

  const picker = el('input', 'tf-avatar-file');
  picker.type = 'file';
  picker.hidden = true;
  picker.accept = 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp';

  const choose = button(uiText('アイコンを選ぶ', 'Choose icon'), 'tf-avatar-choose', () => picker.click());
  const clear = button(uiText('手動設定を解除', 'Reset icon'), 'tf-avatar-reset', () => {
    setAvatar('');
    choose.focus();
  });
  const toggle = button(uiText('履歴から選ぶ', 'Choose from history'), 'tf-history-toggle', toggleHistory);
  toggle.hidden = !history;
  toggle.setAttribute('aria-expanded', 'false');

  function drawPreview() {
    preview.replaceChildren(portrait(override || original, author.value, insideWebsite));
    clear.hidden = !override;
  }

  function setAvatar(value: string) {
    override = value || undefined;
    change = value;
    drawPreview();
    status.textContent = value
      ? uiText(
          'アイコンを設定しました。同期とバックアップにも含まれます。',
          'Icon selected. Icons are included in sync and backups.',
        )
      : uiText('元の表示に戻しました。', 'Original icon restored.');
    element.dispatchEvent(new Event('avatar-change'));
  }

  author.addEventListener('input', () => {
    if (!override && !original) drawPreview();
  });

  // 変換が完了するまでは前の画像を残す。不正なファイルを選んでも下書きを失わない。
  async function selectFile(file?: File) {
    if (!file || busy) return;
    busy = true;
    toolbar.inert = true;
    element.setAttribute('aria-busy', 'true');
    status.textContent = uiText('画像を圧縮しています…', 'Compressing images…');
    closeHistory();

    let value: string | undefined;
    try {
      value = await avatarFromFile(file);
    } catch (error) {
      status.textContent = userErrorMessage(
        error,
        uiText('画像を読み込めませんでした。', 'Couldn’t read the image.'),
      );
    } finally {
      busy = false;
      toolbar.inert = false;
      element.removeAttribute('aria-busy');
    }
    if (value) setAvatar(value);
  }

  picker.onchange = () => {
    const file = picker.files?.[0];
    picker.value = '';
    void selectFile(file);
  };

  // アイコン欄に落とした画像は、カードの添付欄に重複して追加しない。
  toolbar.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
  });
  toolbar.addEventListener('drop', (event) => {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    void selectFile(event.dataTransfer.files[0]);
  });
  toolbar.addEventListener('paste', (event) => {
    const file = event.clipboardData?.files[0];
    if (!file?.type.startsWith('image/')) return;
    event.preventDefault();
    event.stopPropagation();
    void selectFile(file);
  });

  const panel = el('div', 'tf-history');
  panel.hidden = true;
  const search = el('input', 'tf-history-search');
  search.type = 'search';
  search.autocomplete = 'off';
  search.maxLength = 300;
  search.placeholder = uiText('投稿者名・アカウント・サイトで検索', 'Search name, account or site');
  search.setAttribute('aria-label', search.placeholder);
  const list = el('div', 'tf-history-list');
  const message = el('div', 'tf-author-status');
  message.setAttribute('role', 'status');
  const more = button(uiText('さらに表示', 'Show more authors'), 'tf-history-more', () => {
    void loadChoices(++generation, list.childElementCount);
  });
  more.hidden = true;
  panel.append(search, message, list, more);

  function useChoice(choice: AuthorChoice, useName: boolean, useIcon: boolean) {
    // 相手の情報が欠けている場合も、入力済みの名前や画像を空にしない。
    if (useName) channel?.fromHistory(choice.name, useIcon ? choice.youtubeChannel : undefined);
    if (useName && choice.name) {
      author.value = choice.name;
      author.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (useIcon && choice.avatar) setAvatar(choice.avatar);
    closeHistory();
    author.focus();
  }

  function historyRow(choice: AuthorChoice) {
    const row = el('div', 'tf-history-row');
    const full = button('', 'tf-history-pair', () => useChoice(choice, true, true));
    const details = el('span', 'tf-history-details');
    details.append(
      el('strong', '', choice.name || uiText('投稿者名なし', 'No author name')),
      el(
        'small',
        '',
        choice.youtubeChannel ||
          [choice.handle && '@' + choice.handle, choice.site].filter(Boolean).join(' · '),
      ),
    );
    if (choice.avatar?.startsWith('https://'))
      details.append(el('small', '', uiText('外部のアイコン', 'Linked icon')));
    full.replaceChildren(portrait(choice.avatar, choice.name, insideWebsite), details);
    row.append(full);

    if ((choice.name && choice.avatar) || (choice.youtubeChannel && (choice.name || choice.avatar))) {
      const actions = el('div', 'tf-history-actions');
      if (choice.name)
        actions.append(
          button(uiText('名前だけ', 'Name only'), 'tf-history-name', () => useChoice(choice, true, false)),
        );
      if (choice.avatar)
        actions.append(
          button(uiText('アイコンだけ', 'Icon only'), 'tf-history-icon', () =>
            useChoice(choice, false, true),
          ),
        );
      row.append(actions);
    }
    return row;
  }

  // 明示的に履歴を開いたときだけ取得する。検索中に古い応答が届いても表示しない。
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function loadChoices(request: number, offset = 0) {
    if (!history) return;
    more.disabled = true;
    try {
      const choices = await history(search.value.trim(), offset);
      if (generation !== request) return;
      const rows = choices.map(historyRow);
      list.append(...rows);
      more.hidden = choices.length < AUTHOR_PAGE_SIZE;
      if (offset && rows.length) rows[0].querySelector('button')?.focus();
      message.textContent = list.childElementCount
        ? channel && !channel.element.hidden
          ? uiText(
              '行を選ぶと、登録済みのチャンネルも候補に入ります。',
              'Select a row to include its saved channel for review.',
            )
          : uiText('行を選ぶと名前とアイコンを使えます。', 'Select a row to use the name and icon.')
        : uiText('該当する投稿者がいません。', 'No matching authors.');
    } catch {
      if (generation === request)
        message.textContent = uiText('履歴を読み込めませんでした。', 'Couldn’t load author history.');
    } finally {
      if (generation === request) more.disabled = false;
    }
  }

  function closeHistory() {
    clearTimeout(timer);
    generation++;
    panel.hidden = true;
    more.hidden = true;
    list.replaceChildren();
    toggle.setAttribute('aria-expanded', 'false');
  }

  function toggleHistory() {
    if (!panel.hidden) return closeHistory();
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    status.textContent = '';
    search.value = '';
    search.focus();
    message.textContent = uiText('処理中…', 'Working…');
    void loadChoices(++generation);
  }

  search.oninput = () => {
    clearTimeout(timer);
    const request = ++generation;
    list.replaceChildren();
    more.hidden = true;
    message.textContent = uiText('処理中…', 'Working…');
    timer = setTimeout(() => void loadChoices(request), 160);
  };

  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target === search && !event.isComposing) {
      event.preventDefault();
      if (list.childElementCount === 1) list.querySelector('button')?.click();
    }
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      closeHistory();
      toggle.focus();
    }
  });

  toolbar.append(preview, picker, choose, toggle, clear);
  element.append(style, toolbar, status, panel);
  if (channel) element.append(channel.element);
  drawPreview();
  return { element, channel, change: () => change, busy: () => busy };
}
