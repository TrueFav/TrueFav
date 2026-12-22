import { uiText } from '../lib/i18n';
import { authorFilter } from '../lib/author-filter';
import { imageSrc, type Attachments } from '../lib/attachments';
import { loadAttachments } from '../lib/client';
import { instagramEmbed } from '../lib/instagram';
import { normalizePageImage } from '../lib/page-image';
import { normalizeVideoThumbnail } from '../lib/video-thumbnail';
import { bookmarkCardTitle, pixivPreviewUrls } from '../lib/pixiv';
import { artworkCovers, type ArtworkPreview } from '../integrations/artwork';
import { authorProfile, postAuthor, postAvatar, postText } from '../lib/post-details';
import { fold, searchTerms, workTagGroup } from '../lib/query';
import { pixivArtworkId, socialInfo } from '../lib/social';
import type { Bookmark, Favorite, Post, Query, WorkTagSite } from '../lib/types';
import { safeUrl } from '../lib/validation';
import { attachmentPreview, releaseCardImages as releasePreviews } from './attachment-preview';
import { releaseLibraryIcons } from './library-icons';
import { fillText } from './card-text';
import { publicationTime } from './dates';
import { demoPixivArt } from './demo';
import { currentDialog, dialog, toast } from './dialogs';
import { button, el, icon } from './elements';
import { isDemo, library, query } from './library-state';

export function releaseCardImages(container: HTMLElement) {
  releaseLibraryIcons(container);
  releasePreviews(container);
}

interface CoverSlot {
  key: string;
  frame: HTMLAnchorElement;
  action: { choose: () => HTMLElement };
  help?: HTMLElement;
  session: Set<string>;
}
const slots = new WeakMap<Element, CoverSlot>();

// 同じ一覧を同期的に描き直す間だけ表紙を退避する。終了時に一覧から消えた照会を中止する。
export function retainCovers(grid: HTMLElement) {
  const frames = new Map<string, CoverSlot>();
  const unused = el('div');
  for (const node of grid.querySelectorAll('.pixiv-preview, .phixiv-cover-help')) {
    const slot = slots.get(node);
    if (!slot) continue;
    frames.set(slot.key, slot);
    unused.append(node);
  }
  return { frames, release: () => artworkCovers?.release(unused) };
}
export type RetainedCovers = ReturnType<typeof retainCovers>;

// 読み込みが成功するまでは、投稿者の頭文字やページの記号を残しておく。
export function appendAvatarImage(avatar: HTMLElement, item: Favorite) {
  const source = postAvatar(item);
  if (!source) return;

  const local = item.avatarOverride && source.startsWith('data:image/webp;base64,');
  if (!local && !safeUrl(source, true)) return;

  const fallback = avatar.firstChild;
  const img = el('img');
  img.alt = '';
  img.loading = 'lazy';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('load', () => fallback?.remove(), { once: true });
  img.addEventListener('error', () => img.remove(), { once: true });
  img.src = source;
  avatar.append(img);
  return img;
}

export function createCardMedia(
  filterByWorkTag: (tag: NonNullable<Query['workTag']>) => void,
  filterByAuthor: (author: NonNullable<Query['author']>) => void,
) {
  // 通常の画像は HTTPS に限る。デモに埋め込んだ SVG だけは例外として扱う。
  function safeMediaUrl(value: string, demoImage = false): string | undefined {
    try {
      const u = new URL(value);
      return u.protocol === 'https:' || (demoImage && isDemo && value.startsWith('data:image/svg+xml'))
        ? value
        : undefined;
    } catch {
      return undefined;
    }
  }

  function authorLabel(item: Favorite, label: string, profile?: string, handle = false) {
    const style = handle ? 'author-handle' : 'author-name';
    if (!profile) {
      const node = el(handle ? 'span' : 'strong', style, label);
      node.title = label;
      return node;
    }

    const sample = isDemo && item.id.startsWith('demo-');
    const node = el(sample ? 'button' : 'a', style + ' author-profile', label);
    if (node instanceof HTMLAnchorElement) {
      node.href = profile;
      node.target = '_blank';
      node.rel = 'noopener noreferrer';
      node.title = label + uiText('のプロフィールを新しいタブで開く', ' · Open profile in a new tab');
    } else {
      node.type = 'button';
      node.title = label + uiText('のサンプルプロフィールを表示', ' · View sample profile');
      node.addEventListener('click', () => {
        const modal = dialog(
          postAuthor(item) || label,
          uiText(
            '架空の投稿者のため、外部サイトには移動しません。',
            'This fictional profile opens inside the demo.',
          ),
        );
        modal.body.append(
          el('p', 'field-hint', uiText('この投稿者の保存例', 'Examples by this author')),
          el('p', 'post-text', item.kind === 'bookmark' ? bookmarkCardTitle(item) : item.text),
        );
        modal.footer.append(
          button(uiText('閉じる', 'Close'), 'button secondary', modal.close),
          button(uiText('保存内容を見る', 'View saved item'), 'button primary', () => showSample(item)),
        );
      });
    }

    return node;
  }

  function authorGroup(item: Favorite, identity: HTMLElement, preview: boolean) {
    // 関連カードの確認中は背後の一覧を切り替えない。投稿者名のリンクは従来どおり残す。
    const target = !preview && authorFilter(item);
    if (!target) return identity;
    const group = el('div', 'author-filter-group');
    const show = button('', 'author-filter', () => filterByAuthor(target), 'search');
    show.title = uiText('「{0}」の保存一覧を表示', 'Show saved items by {0}', target.label);
    show.setAttribute('aria-label', show.title);
    group.append(identity, show);
    return group;
  }

  function postHeader(post: Post, header: HTMLElement, preview: boolean) {
    const avatar = el('div', 'avatar');
    avatar.style.setProperty(
      '--avatar-hue',
      String([...post.author.handle].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 360),
    );
    avatar.textContent = postAuthor(post).slice(0, 1) || '♡';
    appendAvatarImage(avatar, post);

    const author = el('div', 'author');
    const profile = authorProfile(post);
    const name = authorLabel(post, postAuthor(post) || post.author.handle, profile);
    const handle = authorLabel(post, '@' + post.author.handle, profile, true);
    const published = publicationTime(post);
    if (published) {
      const identity = el('div', 'author-identity');
      identity.append(name, handle);
      author.append(authorGroup(post, identity, preview), published);
    } else author.append(authorGroup(post, name, preview), handle);
    header.append(avatar, author);
  }

  // サンプルの投稿からは、同じデモ内に保存されたリンク先を開く。
  function sampleInlineLink(item: Favorite) {
    if (!isDemo || !item.id.startsWith('demo-') || item.kind === 'bookmark') return;
    return () => {
      const linked = library.relations.get(item.id)?.[0];
      if (linked) showSample(linked);
      else toast(uiText('リンク先のサンプルは削除されました。', 'The linked example was removed.'));
    };
  }

  function showSample(item: Favorite) {
    const page = item.kind === 'bookmark';
    const modal = dialog(
      page
        ? item.pixiv
          ? bookmarkCardTitle(item)
          : postAuthor(item) || bookmarkCardTitle(item)
        : postAuthor(item) || item.author.handle,
      page ? item.url : '@' + item.author.handle,
    );

    const published = publicationTime(item);
    if (published) modal.body.append(published);

    const artwork = page && pixivArtworkId(item.url);
    if (artwork) {
      const image = el('img', 'pixiv-sample');
      image.alt = bookmarkCardTitle(item);
      image.src = demoPixivArt();
      modal.body.append(image);
    }

    if (page && item.pixiv && postAuthor(item))
      modal.body.append(el('strong', 'author-name', postAuthor(item)));
    const group = page && workTagGroup(item);
    if (group) modal.body.append(workTags(group, true));

    if (postText(item) || (!artwork && !group)) {
      const body = el('p', 'post-text');
      fillText(
        body,
        postText(item) ||
          uiText('このブックマークにはURLだけが保存されています。', 'Only the URL was saved.'),
        '',
        page ? undefined : item,
        sampleInlineLink(item),
      );
      modal.body.append(body);
    }

    modal.body.append(
      el(
        'p',
        'field-hint',
        uiText(
          '架空のサンプルのため、保存内容を表示しています。',
          'This demo shows the saved content instead of opening a site.',
        ),
      ),
    );
    modal.footer.append(button(uiText('閉じる', 'Close'), 'button secondary', modal.close));
  }

  function postLink(url: string, sample: (() => void) | undefined, inlineLabel?: string) {
    const host = new URL(url).hostname;
    const preview = inlineLabel !== undefined;
    const style = preview ? 'link-preview' : 'attachment-link';

    // 短縮URLはリンク先としてそのまま使い、表示には元の本文にあったラベルも使う。
    const label =
      host !== 't.co'
        ? host
        : (inlineLabel
            ?.replace(/^https?:\/\//i, '')
            .match(/^((?!t\.co\b)[a-z0-9.-]+\.[a-z]{2,})(?=[/?#…]|$)/i)?.[1] ??
          (preview
            ? uiText('本文のリンクを開く', 'Open link in text')
            : uiText('添付リンクを開く', 'Open attached link')));

    if (sample) {
      const btn = button(label, style, sample, 'link');
      btn.append(icon('chevron'));
      return btn;
    }

    const link = el('a', style);
    link.href = url;
    link.title = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.append(icon('link'), el('span', '', label), icon('external'));
    return link;
  }

  function attachedPreview(post: Favorite, summary: { count: number; cover?: number }) {
    return attachmentPreview(
      summary,
      () => loadAttachments(post),
      showAttachments,
      () => toast(uiText('画像を読み込めませんでした。', 'Couldn’t read the image.'), true),
    );
  }

  // 表紙を選んでいないときも、枚数のボタンから1枚目を開ける。
  function showAttachments({ images, cover }: Attachments) {
    const viewer = el('dialog', 'dialog attached-viewer');
    viewer.setAttribute('aria-label', uiText('添付画像を表示', 'View images'));
    const photo = el('img');
    const count = el('span', 'attached-count');
    count.setAttribute('aria-live', 'polite');
    const controls = el('div', 'attached-controls');
    let at = cover ?? 0;

    const show = (step: number) => {
      at = (at + step + images.length) % images.length;
      photo.alt = uiText('添付画像 ', 'Attachment ') + (at + 1);
      photo.src = imageSrc(images[at]);
      count.textContent = at + 1 + ' / ' + images.length;
    };

    if (images.length > 1) {
      controls.append(
        button(uiText('前へ', 'Previous'), 'button secondary small', () => show(-1)),
        count,
        button(uiText('次へ', 'Next'), 'button secondary small', () => show(1)),
      );
      viewer.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          show(event.key === 'ArrowLeft' ? -1 : 1);
        }
      });
    }
    controls.append(button(uiText('閉じる', 'Close'), 'button secondary small', () => viewer.close()));
    viewer.append(photo, controls);

    viewer.addEventListener('close', () => viewer.remove(), { once: true });
    viewer.addEventListener('click', (event) => {
      if (event.target === viewer) viewer.close();
    });

    document.body.append(viewer);
    show(0);
    viewer.showModal();
  }

  function postAttachments(post: Post, card: HTMLElement, hasCover: boolean) {
    if (post.media.length && !hasCover) {
      const media = el('div', `card-media${post.media.length > 1 ? ' multiple' : ''}`);
      post.media.slice(0, 4).forEach((item) => {
        const source = safeMediaUrl(item.previewUrl || (item.type === 'image' ? item.url : ''), true);
        if (!source) {
          const placeholder = el('div', 'media-placeholder');
          placeholder.append(
            icon('image'),
            el(
              'span',
              '',
              item.type === 'video'
                ? uiText('動画はXで見る', 'Watch on X')
                : uiText('画像はXで見る', 'View on X'),
            ),
          );
          media.append(placeholder);
          return;
        }

        const frame = el('div', 'media-frame');
        const img = el('img');
        img.src = source;
        img.loading = 'lazy';
        img.alt = uiText(
          '{0}の投稿の{1}',
          '{1} posted by {0}',
          postAuthor(post) || post.author.handle,
          item.type === 'video' ? uiText('動画サムネイル', 'Video thumbnail') : uiText('画像', 'Image'),
        );
        img.referrerPolicy = 'no-referrer';

        img.addEventListener(
          'error',
          () => {
            frame.replaceChildren(
              icon('image'),
              el('span', '', uiText('画像を読み込めません', 'Image unavailable')),
            );
            frame.classList.add('media-placeholder');
          },
          { once: true },
        );
        frame.append(img);
        if (item.type === 'video') frame.append(el('span', 'video-badge', uiText('▶ 動画', '▶ Video')));
        media.append(frame);
      });
      card.append(media);
    }

    // Xの記事には本文中のリンクがなく、添付にだけURLが含まれるものがある。
    const attachment = safeUrl(post.links[0]);
    if (attachment && !card.querySelector('.post-text .inline-link'))
      card.append(postLink(attachment, sampleInlineLink(post)));
  }

  function instagramPreview(post: Bookmark, embed: NonNullable<ReturnType<typeof instagramEmbed>>) {
    const label = embed.video ? uiText('リールを再生', 'Play reel') : uiText('投稿を表示', 'Show post');
    const open = button(
      label,
      'instagram-open',
      () => {
        if (isDemo && !post.id.startsWith('demo-')) return showSample(post);
        const modal = dialog(
          isDemo
            ? uiText('リールのサンプル', 'Sample reel')
            : embed.video
              ? uiText('Instagram リール', 'Instagram reel')
              : uiText('Instagram 投稿', 'Instagram post'),
          postAuthor(post),
        );
        modal.box.classList.add('instagram-dialog');

        if (isDemo) {
          const clip = el('video', 'instagram-sample');
          clip.controls = true;
          clip.playsInline = true;
          clip.muted = true;
          clip.autoplay = true;
          clip.loop = true;
          clip.src = './instagram-demo.mp4';
          modal.body.append(clip);
          if (post.text) modal.body.append(el('p', 'post-text', post.text));
          modal.footer.append(
            el(
              'span',
              'field-hint',
              uiText('サンプル動画を端末内で再生しています。', 'Playing the sample video locally.'),
            ),
            button(uiText('閉じる', 'Close'), 'button secondary small', modal.close),
          );
          return;
        }

        // 利用者が開いたときに初めて Instagram に接続する。
        // 再生と説明文の表示は iframe に任せ、拡張側からその中身を読まない。
        const frame = el('iframe', 'instagram-frame');
        frame.title = embed.video
          ? uiText('投稿者とキャプション付きのInstagramリール', 'Instagram reel with creator and caption')
          : uiText('キャプション付きのInstagram投稿', 'Instagram post with caption');
        frame.referrerPolicy = 'no-referrer';
        frame.allowFullscreen = true;
        frame.allow = 'fullscreen; picture-in-picture; encrypted-media';
        frame.setAttribute(
          'sandbox',
          'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox',
        );
        frame.src = embed.src;

        const external = el('a', 'button secondary small', uiText('Instagramで開く', 'Open on Instagram'));
        external.href = embed.url;
        external.target = '_blank';
        external.rel = 'noopener noreferrer';
        external.append(icon('external'));
        modal.body.append(frame);
        modal.footer.append(
          el(
            'span',
            'field-hint',
            uiText(
              '再生や表示ができない場合は元の投稿を開いてください。',
              'If the preview doesn’t load, open the original post.',
            ),
          ),
          external,
        );

        modal.box.addEventListener('close', () => frame.remove(), { once: true });
      },
      embed.video ? 'play' : 'image',
    );
    open.setAttribute('aria-haspopup', 'dialog');
    open.title = isDemo
      ? uiText('サンプル動画を見る', 'Watch sample video')
      : uiText(
          'Instagramからこの投稿とキャプションを読み込みます',
          'Load this post and its caption from Instagram',
        );
    open.append(icon('chevron'));
    return open;
  }

  // 一覧の再描画ですぐに同じ失敗を繰り返さない。タブを閉じると記録も消える。
  const failedPreviews = new Set<string>();

  function pixivPreview(
    post: Bookmark,
    artwork: string,
    title: string,
    choose?: () => HTMLElement,
    retained?: RetainedCovers,
  ) {
    const urls = pixivPreviewUrls(artwork, post.pixiv?.previewUrl);
    const source = post.pixiv?.coverSource ?? post.pageImage;
    const key = JSON.stringify([post.id, post.url, artwork, post.pixiv?.previewUrl, source]);
    const action = choose && { choose };
    const select = action && (() => action.choose());
    const extra = artworkCovers?.preview(artwork, post.url, post.pixiv?.previewUrl, source, select);
    // 許可の変更・オフ・手動再試行では失敗記録も交換される。その場合は古い表紙を引き継がない。
    const previous = retained?.frames.get(key);
    if (choose && previous && previous.session === extra?.failedImages) {
      retained?.frames.delete(key);
      previous.action.choose = choose;
      const img = previous.frame.querySelector('img');
      if (img) img.alt = title;
      if (!previous.help) return previous.frame;
      previous.help.querySelector('.pixiv-choose-cover')?.replaceWith(choose());
      if (!previous.frame.parentNode) return previous.help;
      const pair = document.createDocumentFragment();
      pair.append(previous.frame, previous.help);
      return pair;
    }
    const frame = previewLink(post, title, 'pixiv-preview', urls, select, extra);
    if (action && extra?.failedImages) {
      slots.set(frame, { key, frame, action, session: extra.failedImages });
    }
    return frame;
  }

  function pageImagePreview(post: Bookmark, title: string, videoSource?: string) {
    // 動画の画像は保存済みのURLだけを再検査する。取得失敗時も別の画像を推測しない。
    const src = videoSource
      ? normalizeVideoThumbnail(post.url, post.pageImage)
      : normalizePageImage(post.url, post.pageImage);
    if (!src) return;
    const label = videoSource ? videoSource + ' · ' + title : title;
    const frame = previewLink(post, label, 'page-image-preview', [src]);
    if (videoSource) frame.classList.add('video-thumbnail');
    return frame;
  }

  function previewLink(
    post: Bookmark,
    title: string,
    className: string,
    urls: string[],
    choose?: () => HTMLElement,
    extra?: ArtworkPreview,
  ) {
    const frame = el('a', className);
    frame.href = safeUrl(post.url);
    frame.target = '_blank';
    frame.rel = 'noopener noreferrer';

    const img = el('img');
    img.alt = title;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';

    let hasHelp = false;
    let fullCover: string | undefined;
    const failuresFor = (src: string) =>
      src === fullCover && extra?.failedImages ? extra.failedImages : failedPreviews;
    let recovered = false;
    function showCover(image?: string) {
      fullCover = image;
      if (image) urls.unshift(image);
      showNext();
    }
    function tryRecovery(src: string) {
      if (!frame.isConnected) return true;
      if (src !== fullCover || recovered || !extra?.recover) return false;
      recovered = true;
      extra.recover(frame, showCover);
      return true;
    }
    function showNext() {
      if (!frame.isConnected) return;
      // 各候補はこのカードで一度だけ試す。通信に時間がかかっても前の候補には戻らない。
      let src = urls.shift();
      while (src && failuresFor(src).has(src)) {
        if (tryRecovery(src)) return;
        src = urls.shift();
      }
      if (extra && !hasHelp) {
        const help = extra.fallback(src);
        if (help) {
          const slot = slots.get(frame);
          if (slot) slot.help = help;
          frame.after(help);
          hasHelp = true;
        }
      }
      if (!src) {
        if (choose && !hasHelp) frame.replaceWith(choose());
        else {
          // 通常の候補も失敗した場合は、再試行用の案内だけを引き継ぐ。
          const slot = slots.get(frame);
          if (slot?.help) slots.set(slot.help, slot);
          frame.remove();
        }
        return;
      }

      img.onerror = () => {
        if (!frame.isConnected) return;
        const failed = failuresFor(src);
        failed.add(src);
        setTimeout(() => failed.delete(src), 15_000);
        if (!tryRecovery(src)) showNext();
      };
      img.classList.toggle('artwork-full', src === fullCover);
      img.src = src;
    }
    frame.append(img);
    requestAnimationFrame(() => {
      if (!extra || !frame.isConnected) return showNext();
      extra.resolve(frame, showCover);
    });
    return frame;
  }

  function pixivSample(post: Bookmark, title: string) {
    const frame = el('button', 'pixiv-preview');
    frame.type = 'button';
    frame.addEventListener('click', () => showSample(post));

    const img = el('img');
    img.alt = title;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = demoPixivArt();
    frame.append(img);
    return frame;
  }

  function workTags({ site, tags }: { site: WorkTagSite; tags: string[] }, expanded = false) {
    const label =
      socialInfo[site].name +
      (site === 'pixiv' ? uiText('の作品タグ', ' work tags') : uiText('のタグ', ' tags'));
    const list = el('div', 'work-tags');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', label);

    const terms = searchTerms(query.text).filter((word) => !word.negative);
    const items = tags.map((tag, index) => {
      const text = '#' + tag;
      const item = button(text, 'work-tag', () => {
        currentDialog?.close();

        filterByWorkTag({ site, name: tag });
      });

      // 4件目以降のタグが検索に一致したら、最初から一覧を開いて見えるようにする。
      if (terms.some(({ term }) => fold(text).includes(term))) {
        item.replaceChildren(el('mark', '', text));
        if (index >= 3) expanded = true;
      }
      item.title = label + uiText('「', '“') + tag + uiText('」で絞り込む', '” · Filter');
      return item;
    });
    list.append(...items);

    if (tags.length > 3) {
      const toggle = el('button', 'work-tags-more');
      toggle.type = 'button';
      const update = () => {
        for (const item of items.slice(3)) item.hidden = !expanded;
        toggle.textContent = expanded
          ? uiText('折りたたむ', 'Show less')
          : uiText('ほか', 'Show ') + (tags.length - 3) + uiText('件', ' items');
        toggle.setAttribute('aria-expanded', String(expanded));
      };

      toggle.addEventListener('click', () => {
        expanded = !expanded;
        update();
      });
      update();
      list.append(toggle);
    }

    return list;
  }

  return {
    authorLabel,
    authorGroup,
    postHeader,
    attachedPreview,
    pageImagePreview,
    pixivPreview,
    pixivSample,
    showSample,
    instagramPreview,
    workTags,
    sampleInlineLink,
    postLink,
    postAttachments,
  };
}
