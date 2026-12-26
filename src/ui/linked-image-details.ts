import { attachmentTotal, manualImageLabel, thumbnailLabel, xImageLabel } from '../lib/attachment-labels';
import { savedSocialThumbnail } from '../lib/card-thumbnails';
import type { Favorite } from '../lib/types';

// 保存したリンクを文字で確認できるようにする。詳細を開くだけでは画像を取得しない。
export function linkedImageDetails(links: string[], attachedCount: number, open?: (url: string) => void) {
  const labels = [attachmentTotal(links.length, attachedCount), xImageLabel(links.length)];
  if (attachedCount) labels.push(manualImageLabel(attachedCount));
  return linkList(labels.join(' · '), links, open);
}

// サムネイルは、画像ファイルにも投稿写真の枚数にも含めない。
export function appendThumbnailLink(parent: HTMLElement, card: Favorite, open?: (url: string) => void) {
  const thumbnail = savedSocialThumbnail(card);
  if (thumbnail) parent.append(linkList(thumbnailLabel(), [thumbnail], open));
}

function linkList(title: string, links: string[], open?: (url: string) => void) {
  const details = document.createElement('details');
  details.className = 'linked-image-details';
  const summary = document.createElement('summary');
  summary.textContent = title;
  const list = document.createElement('ul');
  for (const url of links) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.textContent = link.href = url;
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    if (open)
      link.addEventListener('click', (event) => {
        event.preventDefault();
        open(url);
      });
    item.append(link);
    list.append(item);
  }
  details.append(summary, list);
  return details;
}
