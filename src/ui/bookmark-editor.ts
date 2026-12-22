import { markdownEditor } from './markdown-note';
import { memoRecovery } from './memo-draft';
import { UserError } from '../lib/user-error';
import { pageImageEditor } from './page-image-editor';
import { isVideoPage } from '../lib/video-thumbnail';
import { articles } from '../integrations/articles';
import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { authorHistory } from '../lib/author-history';
import { createBookmark, sitePermission } from '../lib/bookmark';
import { fileLink, isFileService } from '../lib/file-links';
import { describeFile, fileFormat, fileSource } from '../lib/file-card';
import { hasDeferredImages } from '../lib/attachment-summary';
import { loadAttachments, saveBookmarkForm, setRevisitSite, updateAnnotations } from '../lib/client';
import { isManualOnlyUrl, withDomainTag } from '../lib/domain-tags';
import { instagramItem } from '../lib/instagram';
import { isPixivWorkBookmark } from '../lib/pixiv';
import { bodyLabel, isSocialBookmark, postAuthor, postText } from '../lib/post-details';
import { findSavedLink, SavedLinkError } from '../lib/saved-link';
import { clipPost, youtubeVideoId } from '../lib/social';
import { editPostText } from '../lib/text-links';
import type { Favorite } from '../lib/types';
import { normalizeMemo, safeUrl } from '../lib/validation';
import { isBareLink, linkInText, shareError, type SharedDraft } from '../lib/web-share';
import { attachmentEditor } from './attachments';
import { authorEditor } from './author-editor';
import { localMinute } from './dates';
import { action, currentDialog, dialog, toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, sampleBodies, web, type LibraryView } from './library-state';
import { trackMemo } from './memo-conflict';
import { sharingPanel } from './mcp-card-preview';
import { tagField } from './tag-editor';

export function editBookmark(
  view: LibraryView,
  item?: Favorite,
  dropped: File[] | 'cover' = [],
  shared?: SharedDraft,
) {
  if (!item || !hasDeferredImages(item)) return showEditor(view, item, dropped, shared);

  // 画像がそろう前に編集できると、空のまま保存してしまう。版が変わったときは開かない。
  void action(async () => {
    const attachments = await loadAttachments(item);
    if (currentDialog?.open) return;
    showEditor(view, { ...item, attachments }, dropped, shared);
  });
}

function showEditor(
  view: LibraryView,
  item?: Favorite,
  dropped: File[] | 'cover' = [],
  shared?: SharedDraft,
) {
  const { refresh, render } = view;
  // URLの追加、共有からの保存、保存済みカードの編集に同じフォームを使う。
  const current = item?.kind === 'bookmark' ? item : undefined;
  const file = current && describeFile(current);
  const tweet = item?.kind === 'post' ? item : undefined;
  const pixivWork = current && isPixivWorkBookmark(current);
  const media = current && clipPost(current.url);
  const socialPost = current && !pixivWork && !media && isSocialBookmark(current);

  const addHelp =
    web || !articles.capture || !articles.search
      ? uiText(
          'URLだけでも保存できます。タイトルやメモは後から編集できます。',
          'The URL is enough. You can add a title and notes later.',
        )
      : uiText(
          '記事本文を検索するには、記事を開いて右クリックから保存してください。',
          'To search the article text, right-click the original page and save it.',
        );

  const modal = dialog(
    tweet
      ? uiText('投稿を編集', 'Edit post')
      : current
        ? file
          ? uiText('ファイル情報を編集', 'Edit file details')
          : uiText('ブックマークを編集', 'Edit bookmark')
        : shared
          ? uiText('共有されたリンクを保存', 'Save shared link')
          : uiText('URLを追加', 'Add URL'),
    tweet
      ? uiText(
          'TrueFavに保存した内容を編集します。Xの元の投稿には反映されません。',
          'Edit the copy in TrueFav. Your changes won’t affect the original post on X.',
        )
      : current
        ? media?.network === 'instagram'
          ? uiText(
              '投稿者名とキャプションは検索と同期の対象です。再生画面に表示される内容はInstagramが提供します。',
              'Author and caption are searchable and synced. Instagram provides the embedded player.',
            )
          : media?.network === 'niconico' || media?.network === 'seiga'
            ? uiText(
                'ニコニコで付けられたタグも検索できます。タイトルや説明、メモと組み合わせて探せます。',
                'Search Niconico tags alongside the title, description and notes.',
              )
            : media && !web
              ? uiText(
                  '投稿ページで文章を選択し、右クリックから説明に追加できます。タイトルや説明、メモで検索できます。',
                  'Select text on the post page and right-click to add it to the description. Search by title, description or notes.',
                )
              : socialPost
                ? uiText(
                    '投稿者名、アカウント名、本文、タイトル、メモで検索できます。',
                    'Search by author, handle, post text, title or notes.',
                  )
                : pixivWork
                  ? uiText(
                      '作品名・投稿者名・作品タグ・URLに加えて、手入力したキャプションやメモも検索できます。',
                      'Search pixiv titles, creators, tags, URLs, your captions and notes.',
                    )
                  : uiText(
                      'タイトル・概要・メモは、あとから検索できます。',
                      'Find this later by title, summary or notes.',
                    )
        : web && !shared
          ? uiText(
              'URLだけでも、リンクを1件含む文章ごとでも貼り付けられます。',
              'Paste a URL or text containing one link.',
            )
          : addHelp,
  );

  const urlHelp = !item && modal.box.querySelector<HTMLParagraphElement>('.dialog-heading p');
  const form = el('form', 'bookmark-form');
  form.id = 'bookmark-form';
  if (item && !isDemo) form.append(sharingPanel(item));
  if (!item && web) modal.box.classList.add('web-add-link');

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
  const existing = !item ? savedLinkHint(view, url, modal.box) : undefined;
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
    const instagram = instagramItem(href);
    // 判別できないサイトの投稿でも、URLが分かれば名前とアイコンを補える。
    creator.disabled = !href;
    profile.channel?.setVideo(href);
    if (!href) authorFields.remove();
    else if (extras) extras.prepend(authorFields);
    else (tweet ? desc : title).parentElement!.before(authorFields);

    if (!current && !creator.value)
      creator.placeholder =
        clipPost(href)?.network === 'reddit'
          ? uiText('表示名または u/ユーザー名', 'Display name or u/username')
          : instagram?.account
            ? '@' + instagram.account
            : uiText('表示名または @ユーザーネーム', 'Display name or @username');

    const label = social ? bodyLabel(href) : descLabel;
    desc.parentElement!.firstChild!.textContent = label;
    desc.placeholder = social
      ? label + uiText('を入力（任意）', ' (optional)')
      : uiText('ページの説明を入力', 'Describe the page');
  }

  url.addEventListener('input', updateDescription);
  updateDescription();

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
  if (!tweet) form.append(dateFields);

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
    !pixivWork &&
    !socialPost &&
    !media &&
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

  if (current && !pixivWork && !media) {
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

  const save = button(uiText('保存する', 'Save'), 'button primary', undefined, 'check');
  save.type = 'submit';
  save.setAttribute('form', form.id);
  const memoDraft = trackMemo(memo, save, item?.memo);
  const attachments = attachmentEditor(modal.box, item?.attachments, save);
  const format = markdownEditor(memo, save, item);
  const clearDraft = memoRecovery(memo, format.root, { id: item?.id, url });
  memo.parentElement!.after(format.root, attachments.panel);
  const savedVideoImage = current?.pageImage && isVideoPage(current.url);
  const image =
    !isDemo &&
    !tweet &&
    !file &&
    !pixivWork &&
    (savedVideoImage || (!socialPost && !media && (web || current?.pageImage)))
      ? pageImageEditor(url, current, modal.box, attachments, web, !!shared)
      : undefined;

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
    if (image) extras.append(image.element);
    extras.append(attachments.panel, dateFields);
    form.append(details);
    // 画像の貼り付け結果や投稿者欄の入力エラーを閉じたままにしない。
    extras.addEventListener('invalid', () => (details.open = true), true);
    modal.box.addEventListener('paste', (event) => {
      if (event.clipboardData?.files.length) details.open = true;
    });
    modal.box.addEventListener('drop', (event) => {
      if (event.dataTransfer?.files.length) details.open = true;
    });
  } else if (image) fileHint.after(image.element);

  if (web && !item) {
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
          uiText(
            '入力済みの文章を残し、URLだけを貼り付けました。',
            'Kept your text and pasted only the URL.',
          ),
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

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (save.disabled || profile.busy() || profile.channel?.valid() === false) return;
    const tags = myTags?.read();
    if (myTags && !tags) return;
    // 保存対象が決まった後に入力・復元した内容まで下書きから消さないようにする。
    form.inert = save.disabled = true;
    const submitted = url.value;

    void action(async () => {
      try {
        // 手を加えた項目だけを渡し、元の投稿者名や本文を意図せず上書きしない。
        const author = creator.value.trim();
        const changes = {
          ...attachments.changes(),
          ...(!creator.disabled && profile.change() !== undefined
            ? { avatarOverride: profile.change() }
            : {}),
          ...(!creator.disabled && author !== (item ? postAuthor(item) : '')
            ? { authorOverride: author }
            : {}),
          ...(desc.value !== (item ? postText(item) : '') ? { text: desc.value } : {}),
          ...(memoDraft.value !== memoDraft.base ? { memo: memoDraft.value } : {}),
        };

        // Xの投稿は手元のカードだけを更新し、ブックマークの保存処理には進まない。
        if (tweet) {
          if (isDemo) {
            const edited = {
              ...tweet,
              authorOverride: changes.authorOverride ?? tweet.authorOverride,
              avatarOverride: (changes.avatarOverride ?? tweet.avatarOverride) || undefined,
              memo: normalizeMemo(memoDraft.value),
            };
            if (changes.attachments)
              edited.attachments = changes.attachments.images.length ? changes.attachments : undefined;

            if (changes.text !== undefined) {
              editPostText(edited, changes.text);
              edited.textEdited = true;
            }

            library.posts = library.posts.map((p) => (p.id === tweet.id ? edited : p));
            library.searched = '';
          } else {
            await updateAnnotations(tweet.id, changes, undefined, memoDraft.base);
            await clearDraft?.();
            await refresh();
          }

          modal.close();
          render();
          toast(uiText('投稿を更新しました', 'Post updated'));
          return;
        }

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

        // 入力欄は分単位。日時を変更していなければ元の秒やタイムゾーンを残す。
        const input = date.value + (time.value ? 'T' + time.value : '');
        const postedAt =
          input === original ? current?.postedAt : time.value ? new Date(input).toISOString() : input;

        const draft = {
          ...(tags?.length ? { tags } : {}),
          attachments: changes.attachments,
          pageImage: image?.value(),
          avatarOverride: changes.avatarOverride,
          url: url.value.trim(),
          file: current?.file,
          fileCloudUrl: cloud?.value.trim(),
          title: title.value,
          text: changes.text ?? current?.text ?? '',
          memo: memoDraft.value,
          postedAt,
          authorOverride: changes.authorOverride ?? current?.authorOverride,
          youtubeChannel: profile.channel?.change(),
          textEdited:
            current?.textEdited ||
            (isSocialBookmark(current ?? { url: safeUrl(url.value.trim()) }) && changes.text !== undefined
              ? (true as const)
              : undefined),
        };

        // デモはデータベースを使わないため、重複やゴミ箱の確認もここで行う。
        if (isDemo) {
          const page = await createBookmark(draft, !!current);
          if (!current && library.settings.domainTags) page.tags = withDomainTag(page.url, page.tags);
          if (!current) {
            const found = savedCard(page.url);
            if (found) throw new SavedLinkError(found);
          }

          library.posts = current
            ? library.posts.map((p) =>
                p.id === current.id
                  ? {
                      ...current,
                      title: page.title,
                      text: page.text,
                      memo: page.memo,
                      postedAt: page.postedAt,
                      authorOverride: page.authorOverride,
                      youtubeChannel: page.youtubeChannel ?? current.youtubeChannel,
                      avatarOverride:
                        changes.avatarOverride === undefined ? current.avatarOverride : page.avatarOverride,
                      textEdited: page.textEdited,
                      attachments: changes.attachments ? page.attachments : current.attachments,
                    }
                  : p,
              )
            : [...library.posts, page];

          if (current && removeBody.checked) {
            library.indexes.delete(current.id);
            sampleBodies.delete(current.id);
          }
          library.searched = '';
        } else {
          await saveBookmarkForm(draft, removeBody.checked, current ? memoDraft.base : undefined);
          await clearDraft?.();
          if (origin && revisit.checked !== wasEnabled) await setRevisitSite(origin, revisit.checked);
          await refresh();
        }

        modal.close();
        render();
        toast(
          current
            ? uiText('ブックマークを更新しました', 'Bookmark updated')
            : uiText('ブックマークを保存しました', 'Bookmark saved'),
        );
      } catch (error) {
        form.inert = false;
        if (existing && error instanceof SavedLinkError) {
          if (url.value === submitted && modal.box.open) existing(error);
        } else {
          format.edit();
          memoDraft.showConflict(error);
        }
      } finally {
        save.disabled = memoDraft.comparing;
      }
    });
  });

  modal.body.append(form);
  modal.footer.append(button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close), save);

  if (shared) modal.box.querySelector<HTMLElement>('.dialog-heading .icon-button')?.focus();
  else (tweet ? creator : current ? title : url).focus();

  if (dropped === 'cover') {
    attachments.focusCover();
  } else if (dropped.length) {
    void attachments.add(dropped);
    attachments.panel.scrollIntoView({ block: 'center' });
  }
}

function savedCard(url: string) {
  return findSavedLink(library.posts, url) ?? findSavedLink(library.trash, url, true);
}

// URL入力時は手元の一覧だけで案内し、確定時は別タブからの保存も含めて再照合する。
function savedLinkHint(view: LibraryView, url: HTMLInputElement, box: HTMLDialogElement) {
  const panel = el('div', 'saved-link-hint');
  panel.setAttribute('role', 'status');
  panel.tabIndex = -1;
  panel.hidden = true;
  url.parentElement!.after(panel);
  let timer: ReturnType<typeof setTimeout>;
  function show(error: SavedLinkError) {
    const value = url.value;
    panel.replaceChildren(el('strong', '', error.message));
    panel.hidden = false;
    if (error.trashed) return;
    const edit = button(uiText('カードを編集', 'Edit card'), 'button secondary small', () => {
      void action(async () => {
        await view.refresh();
        if (!box.open || url.value !== value) return;
        const post = library.posts.find((p) => p.id === error.id);
        if (!post || library.loadFailed) {
          check();
          return;
        }
        const attachments = hasDeferredImages(post) ? await loadAttachments(post) : post.attachments;
        if (!box.open || url.value !== value) return;
        showEditor(view, { ...post, attachments });
      });
    });
    panel.append(
      el(
        'span',
        '',
        uiText(
          '保存済みのカードを開くと、この画面の入力は破棄されます。',
          'Opening the saved card discards this draft.',
        ),
      ),
      edit,
    );
  }
  function check() {
    clearTimeout(timer);
    panel.hidden = true;
    timer = setTimeout(() => {
      if (!box.open) return;
      const found = savedCard(url.value.trim());
      if (found) show(new SavedLinkError(found));
    }, 250);
  }
  url.addEventListener('input', check);
  box.addEventListener('close', () => clearTimeout(timer));
  if (url.value) check();
  return (error: SavedLinkError) => {
    clearTimeout(timer);
    show(error);
    panel.focus();
  };
}
