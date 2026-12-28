import { presentationFor } from '../integrations/presentation';
import { xImageLinks } from '../integrations/x/images';
import { appendThumbnailLink, linkedImageDetails } from './linked-image-details';
import { appendEmbed } from './social-embeds';
import { unpack } from '../lib/article-search';
import { cardDisplay } from '../lib/card-display';
import { imageSrc } from '../lib/attachments';
import { detailLabel } from '../lib/card-detail-labels';
import { appendDetailCopyButtons } from './copy-card-link';
import { cardHeading, cardSource } from '../lib/card-heading';
import { loadAttachments, readArticleBodies } from '../lib/client';
import { journalTag } from '../lib/journal-filter';
import { dailyActions } from './daily-actions';
import { domainTag, isSiteTag } from '../lib/domain-tags';
import { dropboxReferenceId } from '../lib/file-links';
import { dropboxDownloadButton } from './file-original';
import { uiText } from '../lib/i18n';
import { postAuthor, postText } from '../lib/post-details';
import { inProfile } from '../lib/profile-context';
import type { Favorite } from '../lib/types';
import { safeUrl } from '../lib/validation';
import { dateTimeLabel } from './dates';
import { el, icon } from './elements';
import { isDemo, library, query, sampleBodies, type LibraryView } from './library-state';
import { savedMarkdown } from './markdown-note';
import { sharingPanel } from './mcp-card-preview';
import { appendDetailRelations } from './card-detail-relations';
import { appendOfflineReading } from './offline-reading';

type Visit = (post: Favorite) => void;

export function detailTitle(post: Favorite) {
  const heading = cardHeading(post);
  const info = el('header', 'detail-heading');
  const meta = el('div', 'detail-meta');
  const site =
    post.kind === 'bookmark' && !heading.note && !heading.file
      ? presentationFor(post.url)?.card?.(post)
      : undefined;
  const badge = el('span', 'detail-source');
  badge.append(
    icon(heading.note ? 'memo' : heading.file ? 'file' : 'bookmark'),
    site?.sourceName || cardSource(post, heading),
  );
  const time = el('time', '', dateTimeLabel(post.savedAt));
  time.dateTime = post.savedAt;
  meta.append(badge, time);
  info.append(meta);
  if (heading.headline) {
    const title = el('h2', 'detail-title', heading.headline);
    if (heading.headline === post.url) title.classList.add('embed-raw-url');
    title.tabIndex = -1;
    info.append(title);
  } else {
    // 見出しを置かないメモでも、リンクで移動した直後にキーボードの起点を保つ。
    info.tabIndex = -1;
    info.classList.add('untitled-note');
  }
  const tags = el('div', 'detail-tags');
  const source = domainTag(post.url);
  if (post.daily?.journal) tags.append(el('span', 'journal-tag', journalTag()));
  for (const tag of post.tags) if (!isSiteTag(tag, source)) tags.append(el('span', '', '#' + tag));
  if (tags.childElementCount) info.append(tags);
  return info;
}

// 詳細を開いただけでは外部への問い合わせをしない。保存した本文と添付だけを取得する。
async function articleText(post: Favorite, section: HTMLElement) {
  const raw = isDemo ? sampleBodies.get(post.id) : (await readArticleBodies([post.id]))[0];
  if (!raw || !section.isConnected) return;
  const text = await unpack(raw);
  if (!section.isConnected || !text) return;
  section.textContent = text;
  section.dataset.readingPart = 'article';
}

async function attachments(post: Favorite, gallery: HTMLElement) {
  const stored = post.attachments ?? (!isDemo && (await loadAttachments(post)));
  if (!stored || !gallery.isConnected) return;
  for (const image of stored.images) {
    const img = el('img');
    img.alt = image.source ?? '';
    img.loading = 'lazy';
    img.src = imageSrc(image);
    gallery.append(img);
  }
}

export function readCard(post: Favorite, view: LibraryView, visit: Visit, readonly: boolean) {
  const content = el('div', 'detail-read');
  const { note, file, bodyLink, repeatedLink, attachments: attached } = cardDisplay(post);
  if (!note) {
    const author = postAuthor(post);
    if (post.kind === 'bookmark' && author) content.append(el('p', 'detail-author', author));
    if (file)
      content.append(
        el('p', 'detail-author', [file.source, file.label, file.name].filter(Boolean).join(' · ')),
      );
    const text = postText(post);
    if (text) {
      const original = el('p', 'detail-original', text);
      const href = !isDemo && bodyLink;
      if (href) {
        if (repeatedLink) original.classList.add('embed-raw-url');
        const link = el('a', 'inline-link', text);
        link.href = link.title = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        original.replaceChildren(link);
      }
      content.append(original);
    }
    const url = safeUrl(file?.local && post.kind === 'bookmark' ? (post.fileCloudUrl ?? '') : post.url);
    if (dropboxReferenceId(url)) {
      if (!isDemo && !readonly) content.append(dropboxDownloadButton(url, 'button secondary'));
    } else if (url && !isDemo) {
      const site = post.kind === 'bookmark' ? presentationFor(post.url)?.card?.(post) : undefined;
      if (!readonly) appendEmbed(content, post, true);
      const link = el('a', 'detail-external', site?.originalLabel || detailLabel.original());
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.append(icon('external'));
      content.append(link);
    }
  }
  if (!isDemo) appendDetailCopyButtons(content, post);
  const links = xImageLinks(post);
  if (links.length) content.append(linkedImageDetails(links, attached?.count ?? 0));
  if (!isDemo) appendThumbnailLink(content, post);
  if (attached) {
    const gallery = el('div', 'detail-gallery');
    content.append(gallery);
    queueMicrotask(
      () => void attachments(post, gallery).catch(() => (gallery.textContent = detailLabel.imageError())),
    );
  }
  if (!note && library.indexes.has(post.id)) {
    const block = el('details', 'detail-article');
    block.dataset.readingArticle = '';
    const article = el('p', 'detail-original');
    block.append(el('summary', '', detailLabel.article()), article);
    block.addEventListener('toggle', () => {
      if (block.open && !article.textContent)
        void articleText(post, article).catch(() => {
          block.dataset.readingFailed = 'true';
          article.textContent = detailLabel.missing();
        });
    });
    content.append(block);
  }
  if (!readonly && !isDemo) content.append(dailyActions(post));
  if (!isDemo) appendOfflineReading(content, post, library.indexes.has(post.id));
  if (post.memo) {
    if (!note) content.append(el('h3', 'detail-annotation', uiText('自分のメモ', 'My note')));
    const memo = savedMarkdown(post, view, visit);
    memo.dataset.readingPart = 'memo';
    if (readonly)
      for (const check of memo.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
        check.disabled = true;
    content.append(memo);
  }
  if (!readonly && !isDemo && !inProfile() && navigator.locks) content.append(sharingPanel(post));
  return content;
}

export function detailRelations(post: Favorite, visit: Visit) {
  const rail = el('aside', 'detail-relations');
  appendDetailRelations(rail, post, library.posts, visit, {
    expand: true,
    related: library.relations,
    journal: query.journal,
  });
  return rail;
}
