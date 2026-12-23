import { presentationFor } from '../integrations/presentation';
import { authorHistory } from '../lib/author-history';
import { isManualOnlyUrl } from '../lib/domain-tags';
import { fileFormat, fileSource } from '../lib/file-card';
import { fileLink, isFileService } from '../lib/file-links';
import { uiText } from '../lib/i18n';
import { bodyLabel, isSocialBookmark, postAuthor, postText } from '../lib/post-details';
import { youtubeVideoId } from '../lib/social';
import type { Bookmark } from '../lib/types';
import { safeUrl } from '../lib/validation';
import { isBareLink, linkInText, shareError, type SharedDraft } from '../lib/web-share';
import { authorEditor } from './author-editor';
import type { BookmarkOptions } from './bookmark-options';
import { localMinute } from './dates';
import { toast } from './dialogs';
import { el } from './elements';
import { isDemo, library, web } from './library-state';
import { tagField } from './tag-editor';

export function appendBookmarkFields(
  form: HTMLFormElement,
  box: HTMLDialogElement,
  options: BookmarkOptions,
  shared?: SharedDraft,
) {
  const { item, current, tweet, file, media, socialPost } = options;
  const urlHelp = !item && box.querySelector<HTMLParagraphElement>('.dialog-heading p');
  const url = el('input', 'text-input');
  url.type = 'url';
  url.required = true;
  url.maxLength = 8192;
  // 保存と検索を順番に体験するデモだけは、検索の目印になる架空のURLを固定する。
  url.readOnly = !!current || (isDemo && !!shared);
  url.autocapitalize = 'off';
  url.spellcheck = false;
  url.placeholder = 'https://example.com/article';
  url.value = current?.url ?? shared?.url ?? '';

  const title = el('input', 'text-input');
  title.maxLength = 2048;
  title.placeholder =
    media?.title ??
    (socialPost
      ? uiText('必要な場合だけ入力', 'Optional')
      : uiText('空欄の場合はURLを表示します', 'Leave blank to show the URL'));
  // 自動で入ったドメイン名は空欄に戻し、タイトルを入力しやすくする。
  title.value =
    current && (socialPost || media) && current.title === new URL(current.url).hostname
      ? ''
      : (current?.title ?? shared?.title ?? '');

  const desc = el('textarea', 'text-input');
  desc.rows = 5;
  desc.maxLength = 100000;
  desc.placeholder = uiText('ページの説明を入力', 'Describe the page');
  desc.name = 'text';
  desc.value = item ? postText(item) : (shared?.text ?? '');

  const creator = el('input', 'text-input');
  creator.name = 'author';
  creator.autocomplete = 'off';
  creator.maxLength = 300;
  creator.placeholder = uiText('表示名または @ユーザーネーム', 'Display name or @username');
  creator.value = item ? postAuthor(item) : '';
  const creatorLabel = el('label', 'bookmark-field', uiText('投稿者名', 'Author'));
  creatorLabel.append(creator);
  const authorFields = el('div', 'bookmark-author');
  const profile = authorEditor(creator, item, async (keyword, offset) =>
    authorHistory(library.posts, keyword, item?.id, offset, !!youtubeVideoId(url.value.trim())),
  );
  authorFields.append(creatorLabel, profile.element);

  const memo = el('textarea', 'text-input');
  memo.rows = 2;
  memo.name = 'memo';
  memo.maxLength = 100000;
  memo.placeholder = uiText(
    '例）次の表紙の参考に。夕焼けの色が好き。',
    'For my next cover. Love the sunset colors.',
  );

  const descLabel = media
    ? uiText('投稿の説明', 'Description')
    : socialPost
      ? uiText('投稿本文', 'Post text')
      : uiText('ページの概要', 'Summary');

  // 端末カードの識別URLは編集しない。ほかの端末から開けるリンクは別の欄で管理する。
  const cloud = current?.file && !isDemo ? el('input', 'text-input') : undefined;
  if (cloud) {
    cloud.type = 'url';
    cloud.name = 'fileCloudUrl';
    cloud.maxLength = 8192;
    cloud.autocomplete = 'off';
    cloud.spellcheck = false;
    cloud.placeholder = 'Google Drive · Dropbox · OneDrive';
    cloud.value = current?.fileCloudUrl ?? '';
    cloud.setAttribute('aria-describedby', 'file-cloud-help');
  }

  for (const [name, field] of [
    ['URL', url],
    [uiText('タイトル', 'Title'), title],
    [descLabel, desc],
    [uiText('自分のメモ', 'My note'), memo],
  ] as const) {
    if (tweet && (field === url || field === title)) continue;
    if (file?.local && field === url) continue;
    const label = el('label', 'bookmark-field', name);
    label.append(field);
    form.append(label);
    if (field === title && cloud) {
      const cloudLabel = el(
        'label',
        'bookmark-field',
        uiText('別の端末で開くリンク', 'Link for other devices'),
      );
      const help = el(
        'span',
        'field-hint',
        uiText(
          'クラウドにあるファイルのリンクを貼り付けます。URLは同期とバックアップに含まれます。本体は送信しません。空欄で保存するとリンクを外せます。',
          'Paste a link to an existing cloud file. The URL is synced and backed up. The file is not uploaded. Clear the field to remove the link.',
        ),
      );
      help.id = 'file-cloud-help';
      cloudLabel.append(cloud);
      form.append(cloudLabel, help);
    }
  }

  const myTags = item ? undefined : tagField();
  if (myTags) title.parentElement!.after(myTags.element);

  const fileHint = el('div', 'file-link-hint');
  fileHint.setAttribute('role', 'status');
  if (!tweet) {
    if (file?.local) form.prepend(fileHint);
    else url.parentElement!.after(fileHint);
  }

  const defaultPlaceholder = title.placeholder;
  const extras = shared ? el('div', 'shared-fields') : undefined;

  // 入力中のURLに応じて投稿者欄の有無と本文の呼び方を切り替える。
  function updateDescription() {
    const href = item?.url ?? safeUrl(url.value.trim());
    const link = !tweet && fileLink(href);
    fileHint.hidden = !link;
    if (urlHelp) urlHelp.hidden = isManualOnlyUrl(href) || isFileService(href);
    if (link) {
      const source = fileSource(link.provider);
      const label = link.name || file?.name || fileFormat(link.type);
      fileHint.replaceChildren(el('strong', '', source + ' · ' + label));
      if (link.provider !== 'local')
        fileHint.append(
          el(
            'span',
            '',
            uiText(
              'リンクを保存します。ファイル本体は取得しません。',
              'Only the link is saved. The file is not downloaded.',
            ),
          ),
        );
      title.placeholder = label;
    } else title.placeholder = defaultPlaceholder;

    const social = !!tweet || isSocialBookmark(current ?? { url: href });
    // 判別できないサイトの投稿でも、URLが分かれば名前とアイコンを補える。
    creator.disabled = !href;
    profile.channel?.setVideo(href);
    if (!href) authorFields.remove();
    else if (extras) extras.prepend(authorFields);
    else (tweet ? desc : title).parentElement!.before(authorFields);

    if (!current && !creator.value)
      creator.placeholder =
        presentationFor(href)?.authorHint?.(href) ??
        uiText('表示名または @ユーザーネーム', 'Display name or @username');

    const label = social ? bodyLabel(href) : descLabel;
    desc.parentElement!.firstChild!.textContent = label;
    desc.placeholder = social
      ? label + uiText('を入力（任意）', ' (optional)')
      : uiText('ページの説明を入力', 'Describe the page');
  }

  url.addEventListener('input', updateDescription);
  updateDescription();

  const { dateFields, postedAt } = publicationFields(current);
  if (!tweet) form.append(dateFields);

  function placeImages(panel: HTMLElement, image?: HTMLElement) {
    // 共有時は受信内容・マイタグ・メモを先に確認できるようにする。
    // 空の概要欄は詳細へ移し、受け取った文章があれば必ず展開した状態で見せる。
    if (extras) {
      const details = el('details', 'shared-details');
      details.append(
        el('summary', '', uiText('投稿者・画像・公開日など', 'Author, images, date and more')),
        extras,
      );
      if (desc.value) {
        desc.rows = 2;
        title.parentElement!.after(desc.parentElement!);
      } else extras.append(desc.parentElement!);
      if (image) extras.append(image);
      extras.append(panel, dateFields);
      form.append(details);
      // 画像の貼り付け結果や投稿者欄の入力エラーを閉じたままにしない。
      extras.addEventListener('invalid', () => (details.open = true), true);
      box.addEventListener('paste', (event) => {
        if (event.clipboardData?.files.length) details.open = true;
      });
      box.addEventListener('drop', (event) => {
        if (event.dataTransfer?.files.length) details.open = true;
      });
    } else if (image) fileHint.after(image);
  }

  if (web && !item) acceptLinkPaste(url, title, desc, fileHint);
  return { url, title, desc, memo, creator, profile, myTags, cloud, postedAt, placeImages };
}

function publicationFields(current?: Bookmark) {
  // 公開日は日付だけでもよい。日付を消したら時刻も残さない。
  const original = localMinute(current?.postedAt);
  const [day, clock] = original.split('T');
  const dateFields = el('div', 'publication-fields');
  const date = el('input', 'text-input');
  date.type = 'date';
  date.max = '9999-12-31';
  date.value = day;

  const time = el('input', 'text-input');
  time.type = 'time';
  time.value = clock ?? '';
  time.disabled = !day;
  date.addEventListener('input', () => {
    time.disabled = !date.value;
    if (!date.value) time.value = '';
  });

  for (const [name, field] of [
    [uiText('公開日（任意）', 'Published date (optional)'), date],
    [uiText('公開時刻（任意）', 'Published time (optional)'), time],
  ] as const) {
    const label = el('label', 'bookmark-field', name);
    label.append(field);
    dateFields.append(label);
  }

  function postedAt() {
    // 入力欄は分単位。日時を変更していなければ元の秒やタイムゾーンを残す。
    const input = date.value + (time.value ? 'T' + time.value : '');
    return input === original ? current?.postedAt : time.value ? new Date(input).toISOString() : input;
  }
  return { dateFields, postedAt };
}

function acceptLinkPaste(
  url: HTMLInputElement,
  title: HTMLInputElement,
  desc: HTMLTextAreaElement,
  fileHint: HTMLElement,
) {
  // 入力欄が改行を除く前に、本人が貼り付けた文章だけを読む。URLだけの貼り付けは
  // 通常の画像候補の設定に従う。文章から抜き出したリンク先には自動で接続しない。
  url.addEventListener('paste', (event) => {
    if (!event.clipboardData || event.clipboardData.files.length) return;
    if (url.value && (url.selectionStart !== 0 || url.selectionEnd !== url.value.length)) return;
    const text = event.clipboardData.getData('text/plain').trim();
    if (!/https?:\/\//i.test(text) || isBareLink(text)) return;
    event.preventDefault();
    const link = linkInText(text);
    if (!link) return toast(shareError(), true);
    url.value = link.url;
    url.dispatchEvent(new Event('input', { bubbles: true }));
    if (!link.text || link.text === title.value.trim()) return;
    if (desc.value) {
      toast(
        uiText('入力済みの文章を残し、URLだけを貼り付けました。', 'Kept your text and pasted only the URL.'),
      );
      return;
    }
    desc.value = link.text;
    desc.rows = 2;
    fileHint.after(desc.parentElement!);
    toast(
      uiText(
        'URLと文章を分けました。保存前に確認してください。',
        'Separated the link and text. Check both before saving.',
      ),
    );
  });
}
