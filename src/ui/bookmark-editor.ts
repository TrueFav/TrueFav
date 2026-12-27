import { showSaveDestination } from './save-destination';
import { xImageCount } from '../integrations/x/images';
import { markdownEditor } from './markdown-note';
import { memoRecovery } from './memo-draft';
import { pageImageEditor } from './page-image-editor';
import { appendArticleOptions } from './bookmark-article';
import { appendBookmarkFields } from './bookmark-fields';
import { bookmarkOptions } from './bookmark-options';
import { uiText } from '../lib/i18n';
import { createBookmark } from '../lib/bookmark';
import { hasDeferredImages } from '../lib/attachment-summary';
import { loadAttachments, saveBookmarkForm, updateAnnotations } from '../lib/client';
import { withDomainTag } from '../lib/domain-tags';
import { socialTextEdited } from './source-fields';
import { findSavedLink, SavedLinkError } from '../lib/saved-link';
import { appendQuote, quoteAction, quoteTransferHint } from '../lib/quote';
import { insertQuotedMemo, quoteButton, readQuote, type QuoteFields } from './quote-action';
import { editPostText } from '../lib/text-links';
import { savedWithUndo, laterAction } from './save-undo';
import type { Bookmark, Favorite } from '../lib/types';
import { normalizeMemo } from '../lib/validation';
import type { SharedDraft } from '../lib/web-share';
import { attachmentEditor } from './attachments';
import { action, currentDialog, dialog, toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, sampleBodies, web, type LibraryView } from './library-state';
import { trackMemo } from './memo-conflict';
import { sharingPanel } from './mcp-card-preview';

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
  quotedMemo?: string,
) {
  const { refresh, render } = view;

  // URLの追加、共有からの保存、保存済みカードの編集に同じフォームを使う。
  const options = bookmarkOptions(item, { web, demo: isDemo, shared: !!shared });
  const { current, tweet } = options;
  const modal = dialog(options.heading, options.description);
  if (!item) showSaveDestination(modal.body);
  const form = el('form', 'bookmark-form');
  form.id = 'bookmark-form';
  if (item && !isDemo) form.append(sharingPanel(item));
  if (!item && web) modal.box.classList.add('web-add-link');

  const { url, title, desc, sourceChanges, memo, creator, profile, myTags, cloud, postedAt, placeImages } =
    appendBookmarkFields(form, modal.box, options, shared);
  const fields = { url, title, desc, memo };
  const existing = !item ? savedLinkHint(view, fields, modal.box) : undefined;

  const article = appendArticleOptions(form, options);
  const save = button(uiText('保存する', 'Save'), 'button primary', undefined, 'check');
  save.type = 'submit';
  save.setAttribute('form', form.id);
  const memoDraft = trackMemo(memo, save, item?.memo);
  const attachments = attachmentEditor(modal.box, item?.attachments, save, {
    linkedImages: xImageCount(item),
  });
  const format = markdownEditor(memo, save, item);
  const clearDraft = memoRecovery(memo, format, { post: item, url, images: attachments });
  memo.parentElement!.after(format.root, attachments.panel);

  const image = options.allowPageImage
    ? pageImageEditor(url, current, modal.box, attachments, { allowLookup: web, shared: !!shared })
    : undefined;
  placeImages(attachments.panel, image?.element);
  if (!item)
    memo.parentElement!.before(
      quoteButton(
        fields,
        (url) => !!savedCard(url),
        (message) => toast(message, true),
      ),
    );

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
        const changes = {
          ...attachments.changes(),
          ...(!creator.disabled && profile.change() !== undefined
            ? { avatarOverride: profile.change() }
            : {}),
          ...sourceChanges(),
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
            await updateAnnotations(tweet.id, changes, undefined, memoDraft.base, format.revision());
            await clearDraft?.();
            await refresh();
          }

          modal.close();
          render();
          toast(uiText('投稿を更新しました', 'Post updated'));
          return;
        }

        await article.requestPermission();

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
          postedAt: postedAt(),
          authorOverride: changes.authorOverride ?? current?.authorOverride,
          youtubeChannel: profile.channel?.change(),
          textEdited: socialTextEdited(current, url.value.trim(), changes.text),
        };

        let created: Bookmark | undefined;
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

          if (current && article.removeBody.checked) {
            library.indexes.delete(current.id);
            sampleBodies.delete(current.id);
          }
          library.searched = '';
        } else {
          const saved = await saveBookmarkForm(
            draft,
            article.removeBody.checked,
            current ? memoDraft.base : undefined,
            format.revision(),
          );
          if (!current) created = saved;
          await clearDraft?.();
          await article.savePreference();
          await refresh();
        }

        modal.close();
        render();
        savedWithUndo(
          current
            ? uiText('ブックマークを更新しました', 'Bookmark updated')
            : uiText('ブックマークを保存しました', 'Bookmark saved'),
          created,
          refresh,
          undefined,
          laterAction(refresh),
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

  if (quotedMemo) insertQuotedMemo(memo, quotedMemo);
  else if (shared) modal.box.querySelector<HTMLElement>('.dialog-heading .icon-button')?.focus();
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
function savedLinkHint(view: LibraryView, fields: QuoteFields, box: HTMLDialogElement) {
  const { url, desc } = fields;
  const panel = el('div', 'saved-link-hint');
  panel.setAttribute('role', 'status');
  panel.tabIndex = -1;
  panel.hidden = true;
  url.parentElement!.after(panel);
  let timer: ReturnType<typeof setTimeout>;
  let hasText = !!desc.value.trim();
  function show(error: SavedLinkError) {
    const value = url.value;
    panel.replaceChildren(el('strong', '', error.message));
    panel.hidden = false;
    if (error.trashed) return;
    function openSaved(quote = false) {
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
        const next = quote ? appendQuote(post.memo, readQuote(fields), fields.memo.value) : undefined;
        showEditor(view, { ...post, attachments }, [], undefined, next);
      });
    }
    const edit = button(uiText('カードを編集', 'Edit card'), 'button secondary small', () => openSaved());
    panel.append(
      el(
        'span',
        '',
        hasText
          ? quoteTransferHint()
          : uiText(
              '保存済みのカードを開くと、この画面の入力は破棄されます。',
              'Opening the saved card discards this draft.',
            ),
      ),
      edit,
    );
    if (hasText)
      panel.append(button(quoteAction(true), 'button secondary small append-quote', () => openSaved(true)));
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
  desc.addEventListener('input', () => {
    const present = !!desc.value.trim();
    if (present === hasText) return;
    hasText = present;
    check();
  });
  box.addEventListener('close', () => clearTimeout(timer));
  if (url.value) check();
  return (error: SavedLinkError) => {
    clearTimeout(timer);
    show(error);
    panel.focus();
  };
}
