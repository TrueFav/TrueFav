import { detailLabel } from '../lib/card-detail-labels';
import { copyUrlButton } from './copy-card-link';
import { openCardDetail } from './card-detail';
import { relatedLabel } from './card-navigation';
import { appendBacklinks, savedMarkdown } from './markdown-note';
import { articles } from '../integrations/articles';
import { dailyText } from '../lib/daily-text';
import { journalFilterLabel } from '../lib/journal-filter';
import { cardDisplay } from '../lib/card-display';
import { cardSource } from '../lib/card-heading';
import { loadAttachments } from '../lib/client';
import { browseButton } from './image-browsing';
import { uiText } from '../lib/i18n';
import { isSiteTag, sourceSite } from '../lib/domain-tags';
import { presentationFor } from '../integrations/presentation';
import { bookmarkCardTitle, isPixivWorkBookmark } from '../lib/pixiv';
import { authorProfile, postAuthor, postText } from '../lib/post-details';
import { appendEmbed } from './social-embeds';
import { appendSearchReasons, highlightText } from './search-match';
import { bookmarkKind, workTagGroup } from '../lib/query';
import { clipPost, socialName, socialLabel } from '../lib/social';
import type { Favorite, Query } from '../lib/types';
import { safeUrl } from '../lib/validation';
import { appendAvatarImage, createCardMedia, releaseCardImages, type RetainedCovers } from './card-media';
import { cardText, releaseCardText, searchExcerpt } from './card-text';
import { dateLabel, dateTimeLabel, publicationTime } from './dates';
import { dialog } from './dialogs';
import { canReadPage, addPageActions } from './page-details';
import { button, el, icon, iconButton } from './elements';
import { isDemo, library, query, selected, type LibraryView } from './library-state';
import { createMemoEditor, discardPreviewEdit } from './memo-editor';
import { editNote } from './note-editor';
import { dropboxReferenceId } from '../lib/file-links';
import { dropboxDownloadButton } from './file-original';
import { fileSize } from '../lib/file-card';
import { cloudPreviewUrl } from '../lib/cloud-file';
import { cacheTarget } from '../lib/file-cache';
import { dataTitle, manageFileData } from './file-data';
import { openFileDialog } from './legacy-file';
import { addFileThumbnail } from './file-preview';
import { serviceIcon } from './service-icon';
import { createLibraryIcons } from './library-icons';
import type { PreservedPlayer } from './card-list';

type CardActions = {
  view: LibraryView;
  pinButton(id: string, title: string): HTMLButtonElement;
  renderSelection(): void;
  addCardBadges(card: HTMLElement, item: Favorite): void;
  openBookmark(item?: Favorite, files?: File[] | 'cover'): void;
  openTags(ids: string[]): void;
  deleteSelected(ids: string[]): Promise<void>;
  setView(kind: Query['kind'], filter?: { tag?: string; journal?: Query['journal'] }): void;
  filterByWorkTag(tag: NonNullable<Query['workTag']>): void;
  filterByAuthor(author: NonNullable<Query['author']>): void;
};

export function createCards({
  view,
  pinButton,
  renderSelection,
  addCardBadges,
  openBookmark,
  openTags,
  deleteSelected,
  setView,
  filterByWorkTag,
  filterByAuthor,
}: CardActions) {
  const mountMemo = createMemoEditor(view);
  const siteIcon = createLibraryIcons();
  const {
    authorLabel,
    authorGroup,
    postHeader,
    attachedPreview,
    pageImagePreview,
    previewLink,
    showSample,
    workTags,
    sampleInlineLink,
    postLink,
    postAttachments,
  } = createCardMedia(filterByWorkTag, filterByAuthor);

  // 一覧と「関連するブックマーク」で同じカードを使う。関連画面では preview が true になる。
  function postCard(
    post: Favorite,
    preview = false,
    retained?: RetainedCovers,
    preserved?: PreservedPlayer,
  ): HTMLElement {
    const page = post.kind === 'bookmark';
    const {
      note,
      file,
      headline,
      title: cardTitle,
      titleIsUrl,
      repeatedLink,
      attachments: attached,
    } = cardDisplay(post);
    const showBody = !page || !isPixivWorkBookmark(post);
    const site = page && !file && !note ? presentationFor(post.url)?.card?.(post) : undefined;
    const sample = isDemo && post.id.startsWith('demo-');

    const card = preserved?.row ?? el('article', 'post-card');
    card.classList.toggle('bookmark-card', page);
    card.classList.toggle('note-card', !!note);
    if (file) {
      card.classList.add('file-card');
      card.dataset.fileType = file.type;
    }
    card.classList.toggle('selected', !preview && selected.has(post.id));

    // 見出しは、保存したページならサイトと公開日、投稿なら投稿者と投稿日時を中心に組み立てる。
    const header = el('div', 'card-header');
    if (note) {
      const avatar = el('div', 'avatar page-icon');
      avatar.append(icon('memo'));
      header.append(avatar, el('div', 'author author-name', uiText('メモ', 'My note')));
    } else if (page) {
      const avatar = el('div', 'avatar page-icon');
      const article = bookmarkKind(post, library.indexes) === 'articles';
      const fixed = file ? icon('file') : serviceIcon(post.url);
      avatar.append(
        fixed ?? icon(article ? 'memo' : post.social?.actions.includes('like') ? 'heart' : 'bookmark'),
      );
      const image = appendAvatarImage(avatar, post);
      if (!fixed && siteIcon) {
        if (image)
          image.addEventListener(
            'error',
            () => {
              if (avatar.isConnected) siteIcon(avatar, post.url);
            },
            { once: true },
          );
        else siteIcon(avatar, post.url);
      }

      const source = el('div', 'author');
      const info = el('div', 'source-info');
      const date = publicationTime(post);
      const profile = authorProfile(post);
      const name = postAuthor(post) || (post.youtubeChannel && profile?.split('/').at(-1));
      if (post.social) info.append(el('span', 'social-label', socialLabel(post.social)));
      if (file) info.append(el('span', 'file-format', file.label));
      if (post.file) info.append(el('span', 'file-size', fileSize(post.file.size)));
      if (date) info.append(date);
      else if (file && name) info.append(el('span', 'author-handle', file.source));
      else if (!file && !post.social)
        info.append(
          el(
            'span',
            'author-handle',
            article
              ? uiText('記事', 'Articles')
              : (site?.bookmarkLabel ?? uiText('ブックマーク', 'Bookmark')),
          ),
        );

      // 本文が保存されているかは、今の検索で一致したかどうかに関係なく表示する。
      const index = library.indexes.get(post.id);
      if (showBody && index) {
        const badge = el(
          'span',
          'article-indexed',
          index.truncated ? uiText('本文の一部', 'Partial text') : uiText('本文あり', 'Full text'),
        );
        // 検索機能を外した版でも、本文が保存されていることは分かるようにする。
        badge.title = articles.search
          ? uiText('この端末で記事本文の', 'Searchable on this device: ') +
            index.length.toLocaleString() +
            uiText('文字を検索できます', ' characters')
          : uiText('記事本文', 'Article text');
        info.append(badge);
      }

      const user = post.social?.author;
      const identity = authorLabel(
        post,
        name || file?.source || site?.sourceName || new URL(post.url).hostname,
        name ? profile : undefined,
      );
      source.append(authorGroup(post, identity, preview));
      if (user) {
        const handle = authorLabel(post, '@' + user.handle, profile, true);
        handle.classList.add('social-handle');
        source.append(handle);
      }
      source.append(info);
      header.append(avatar, source);
    } else {
      postHeader(post, header, preview);
    }

    // メモの編集中に別の編集画面を開いて下書きを失わないようにする。
    function edit(section?: 'cover') {
      if (note) return editNote(view, note);
      const draft = card.querySelector<HTMLTextAreaElement>('.memo-editor textarea');
      if (draft) draft.focus();
      else openBookmark(post, section);
    }

    // 関連画面で編集画面が重なったり、一覧の選択が変わったりしないようにする。
    if (!preview) {
      header.append(
        pinButton(post.id, cardTitle),
        iconButton(
          note
            ? uiText('メモを編集', 'Edit note')
            : file
              ? uiText('ファイル情報を編集', 'Edit file details')
              : page
                ? uiText('ブックマークを編集', 'Edit bookmark')
                : uiText('投稿を編集', 'Edit post'),
          'edit',
          () => edit(),
        ),
      );

      header.append(browseButton(card, attached && { ...attached, read: () => loadAttachments(post) }));
      const checkLabel = el('label', 'card-checkbox');
      const check = el('input');
      check.type = 'checkbox';
      check.value = post.id;
      check.checked = selected.has(post.id);
      check.setAttribute('aria-label', cardTitle + uiText('を選択', ' · Select'));
      check.addEventListener('change', () => {
        if (check.checked) selected.add(post.id);
        else selected.delete(post.id);
        card.classList.toggle('selected', check.checked);
        renderSelection();
      });
      checkLabel.append(check);
      header.append(checkLabel);
    }

    card.append(header);
    if (page && !post.text?.trim() && !post.memo?.trim())
      card.append(el('span', 'card-identity', cardSource(post)));
    if (!preview)
      appendSearchReasons(card, post, query.text ?? '', {
        article: !!(showBody && page && library.bodyHits.get(post.id)?.excerpt),
        selectedTags: query.tags,
      });
    if (attached) {
      const images = attachedPreview(post, attached);
      if (attached.cover !== undefined) site?.styleCover?.(images, attached.count);
      card.append(images);
    }
    const privateOriginal = page && !!dropboxReferenceId(post.url);
    const fileUrl = page && file && !sample && !isDemo ? cacheTarget(post) : undefined;
    if (!attached && page && fileUrl) addFileThumbnail(card, post, fileUrl);

    if (!preview && !note) {
      // 再生中のカードを再利用しても、古い投稿に対するドロップ操作を残さない。
      card.ondragover = (event) => {
        if (!event.dataTransfer?.types.includes('Files')) return;
        event.preventDefault();
        card.classList.add('drop-image');
      };
      card.ondragleave = (event) => {
        if (!(event.relatedTarget instanceof Node && card.contains(event.relatedTarget)))
          card.classList.remove('drop-image');
      };
      card.ondrop = (event) => {
        card.classList.remove('drop-image');
        if (!event.dataTransfer?.files.length) return;
        event.preventDefault();
        openBookmark(post, Array.from(event.dataTransfer.files));
      };
    }

    // 手動で選んだ画像や、表紙を外した設定を優先する。
    if (note) {
      // 独立したメモは本文を一度だけ表示し、元ページや追記欄は作らない。
      if (headline)
        card.append(highlightText(el('h3', 'page-title', headline), preview ? '' : (query.text ?? '')));
      card.append(
        cardText(
          (preview ? 'preview-' : '') + post.id,
          note.memo ?? '',
          preview ? '' : (query.text ?? ''),
          undefined,
          savedMarkdown(note, view),
        ),
      );
      appendBacklinks(card, note);
    } else if (page) {
      if (site?.cover && attached?.cover === undefined) {
        const cover = site.cover({
          title: cardTitle,
          sample,
          demo: isDemo,
          attached: !!attached,
          editCover: preview ? undefined : () => edit('cover'),
          showSample: () => showSample(post),
          previewLink,
          retained,
        });
        if (cover) card.append(cover);
      } else if (post.pageImage && !isDemo) {
        const image = pageImagePreview(post, cardTitle);
        if (image) card.append(image);
      }

      const title = sample
        ? button(cardTitle, 'page-title', () => showSample(post))
        : privateOriginal
          ? button(cardTitle, 'page-title local-file-title', () => openCardDetail(post, view))
          : file?.local && !fileUrl
            ? button(cardTitle, 'page-title local-file-title', () => openFileDialog(post, view))
            : el('a', 'page-title', cardTitle);
      if (title instanceof HTMLAnchorElement) {
        title.href = fileUrl ?? safeUrl(post.url);
        title.target = '_blank';
        title.rel = 'noopener noreferrer';
      }
      title.title = cardTitle;
      if (titleIsUrl) title.classList.add('embed-raw-url');
      if (!preview) highlightText(title.querySelector('span') ?? title, query.text ?? '');

      if (site?.afterTitle && isDemo) {
        if (!site.hideTitle) card.append(title);
        card.append(site.afterTitle({ demo: isDemo, showSample: () => showSample(post), dialog }));
      } else if (!post.social?.author || !post.text || !titleIsUrl) card.append(title);
      if (file?.name && file.name !== cardTitle) card.append(el('div', 'file-name', file.name));
      const fileActions = el('div', 'file-actions');
      if (fileUrl && !preview)
        fileActions.append(button(dataTitle(), 'file-data-open', () => manageFileData(post, view), 'search'));
      // プレビューも利用者が押して初めて開く。通常の「開く」には元の共有URLを残す。
      const previewUrl = fileUrl && cloudPreviewUrl(fileUrl);
      if (previewUrl) {
        const link = el('a', 'cloud-file-preview', uiText('プレビュー', 'Preview'));
        link.href = previewUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.append(icon('external'));
        fileActions.append(link);
      }
      if (fileActions.childElementCount) card.append(fileActions);

      const group = workTagGroup(post);
      if (group) card.append(workTags(group, preview || !!query.workTag));
    }

    if (!note && postText(post)) {
      const openSample = sampleInlineLink(post);
      const body = cardText(
        (preview ? 'preview-' : '') + post.id,
        post.text,
        preview ? '' : (query.text ?? ''),
        page
          ? undefined
          : {
              post,
              sample: openSample,
              preview: (url, label) => postLink(url, openSample, label),
            },
      );
      if (repeatedLink) body.classList.add('embed-raw-url');
      card.append(body);
    }

    if (preserved) {
      // 動画を付け直さず、ここまでの見出しや本文を動画の前に置く。
      for (const child of [...card.children])
        if (child !== preserved.player) card.insertBefore(child, preserved.player);
    } else if (!preview && !isDemo && !note) appendEmbed(card, post);
    const excerpt = showBody && page && !preview && library.bodyHits.get(post.id)?.excerpt;
    if (excerpt) card.append(searchExcerpt(excerpt, query.text ?? '', uiText('記事本文', 'Article text')));
    if (!page) postAttachments(post, card, attached?.cover !== undefined);

    if (!preview) {
      const related = note ? undefined : library.relations.get(post.id);
      if (related?.length) {
        const label = relatedLabel(post, related.length);
        const btn = button(
          label,
          'related-button',
          () => openRelated(post, library.relations.get(post.id) ?? []),
          page ? 'heart' : 'bookmark',
        );
        btn.append(icon('chevron'));
        card.append(btn);
      }

      // 日付メモの固定タグはマイタグと分けて表示し、タグの編集や共有条件には加えない。
      const site = sourceSite(post);
      const tags = el('div', 'card-tags');
      if (post.daily?.journal) {
        const journal = button(dailyText('journal'), 'tag-pill journal-tag', () =>
          setView('all', { journal: 'only' }),
        );
        journal.title = journalFilterLabel('only');
        tags.append(journal);
      }
      for (const tag of post.tags) {
        if (site && isSiteTag(tag, site)) continue;
        tags.append(button(tag, 'tag-pill', () => setView('all', { tag, journal: query.journal })));
      }

      const edit = button(
        tags.childElementCount ? '' : uiText('タグを追加', 'Add tags'),
        'add-tag',
        () => openTags([post.id]),
        'plus',
      );
      edit.setAttribute('aria-label', uiText('タグを編集', 'Edit tags'));
      tags.append(edit);
      card.append(tags);
    }

    const footer = el('div', 'card-footer');
    const saved = el('time', 'saved-date');
    saved.dateTime = post.savedAt;
    saved.title = dateTimeLabel(post.savedAt) + uiText(' に保存', ' · Saved');
    saved.append(
      icon(page || post.source === 'bookmark' ? 'bookmark' : 'heart'),
      document.createTextNode(dateLabel(post.savedAt) + uiText('に保存', ' · Saved')),
    );

    const footActions = el('div', 'card-actions');
    const details = iconButton(detailLabel.details(), 'text', () => openCardDetail(post, view));
    details.classList.add('card-detail-open');
    footActions.append(details);
    if (!preview && !isDemo) {
      const copy = copyUrlButton(post, true);
      if (copy) footActions.append(copy);
    }
    if (!preview && !isDemo && articles.capture && canReadPage(post)) {
      const label = uiText('ページ情報と本文を取得', 'Fetch page details and article');
      const read = iconButton(label, 'download', () => {
        const modal = dialog(label);
        addPageActions(modal.body, modal.box, post, async () => {
          modal.close();
          await view.refresh();
          view.render();
        });
      });
      read.classList.add('page-details-open');
      footActions.append(read);
    }
    if (!preview)
      footActions.append(
        iconButton(
          note
            ? uiText('このメモを削除', 'Move note to trash')
            : page
              ? uiText('このブックマークを削除', 'Move bookmark to trash')
              : uiText('この投稿を削除', 'Move post to trash'),
          'trash',
          () => void deleteSelected([post.id]),
        ),
      );

    // 架空のサンプルでは、元サイトを開く操作も保存内容のプレビューに置き換える。
    const url = note ? '' : safeUrl(post.url);
    if (sample) {
      footActions.append(
        button(uiText('保存内容を見る', 'View saved item'), 'original-link', () => showSample(post), 'text'),
      );
    } else if (privateOriginal) {
      if (!preview && !isDemo) footActions.append(dropboxDownloadButton(post.url, 'original-link'));
    } else if (page && file?.local) {
      footActions.append(
        button(
          post.fileCloudUrl ? uiText('端末のファイル', 'Local file') : uiText('ファイルを開く', 'Open file'),
          'original-link',
          () => openFileDialog(post, view),
          'file',
        ),
      );
    } else if (url) {
      const sns = page && (post.social?.network ?? clipPost(post.url)?.network);
      const link = el(
        'a',
        'original-link',
        file
          ? uiText('ファイルを開く', 'Open file')
          : (site?.originalLabel ??
              (sns
                ? socialName(sns) + uiText('で見る', ' · Open')
                : page
                  ? uiText('ページを開く', 'Open page')
                  : uiText('Xで見る', 'Open on X'))),
      );
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.append(icon('external'));
      footActions.append(link);
    }

    if (!preview) addCardBadges(card, post);
    footer.append(saved, footActions);
    card.append(footer);

    if (!note) mountMemo(card, post, preview);
    return card;
  }

  function openRelated(item: Favorite, related: Favorite[]) {
    const page = item.kind === 'bookmark';
    const modal = dialog(
      page
        ? uiText('このページを紹介した投稿', 'Posts linking to this page')
        : uiText('関連するブックマーク', 'Related bookmarks'),
      page
        ? bookmarkCardTitle(item)
        : (postAuthor(item) || item.author.handle) + uiText('の投稿に含まれるリンク', ' · Links in post'),
    );
    modal.body.classList.add('related-cards');

    modal.box.addEventListener(
      'close',
      () => {
        releaseCardImages(modal.body);
        releaseCardText(modal.body);
        for (const other of related) discardPreviewEdit(other.id);
      },
      { once: true },
    );

    for (const other of related) modal.body.append(postCard(other, true));
    modal.footer.append(button(uiText('閉じる', 'Close'), 'button secondary', modal.close));
  }

  return postCard;
}
