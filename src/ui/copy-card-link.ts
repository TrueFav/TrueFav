import { detailLabel } from '../lib/card-detail-labels';
import { shareableCardLink } from '../lib/card-external';
import { cardLink } from '../lib/markdown-links';
import { isNoteUrl } from '../lib/note-url';
import { originalShortUrl } from '../lib/short-link';
import type { Favorite } from '../lib/types';
import { toast } from './dialogs';
import { button, el, iconButton } from './elements';

function urlButton(url: string, label: string, compact: boolean, className: string) {
  const control = compact
    ? iconButton(label, 'copy', copy)
    : button(label, 'button secondary small', copy, 'copy');
  control.classList.add(className);
  async function copy() {
    if ((await copyText(url, label, control)) && control.isConnected) toast(detailLabel.urlCopied());
  }
  return control;
}

export function copyUrlButton(post: Favorite, compact = false) {
  const url = shareableCardLink(post);
  if (!url) return;
  const label = isNoteUrl(post.url) ? detailLabel.copyNoteUrl() : detailLabel.copyOriginal();
  return urlButton(url, label, compact, 'copy-url');
}

// 一覧では従来どおり投稿URLだけを扱い、詳細でのみ共有時の短縮URLも選べる。
export function appendDetailCopyButtons(container: HTMLElement, post: Favorite) {
  const copy = copyUrlButton(post);
  if (!copy) return;
  container.append(copy);
  if (post.kind !== 'bookmark' || !post.originalShortUrl) return;
  const short = originalShortUrl(post.url, post.originalShortUrl);
  if (short) container.append(' ', urlButton(short, detailLabel.copyShortUrl(), false, 'copy-short-url'));
}

export async function copyCardLink(post: Favorite, trigger?: HTMLElement): Promise<boolean> {
  return copyText(cardLink(post), detailLabel.copy(), trigger);
}

// クリップボードを許可しない端末でも、本人が選んだリンクだけを手動でコピーできる。
async function copyText(text: string, label: string, trigger?: HTMLElement): Promise<boolean> {
  if (!text) return false;
  const area = trigger?.parentElement;
  area?.querySelector('.card-link-manual')?.remove();
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!area?.isConnected || !trigger?.isConnected) return false;
    const input = el('input', 'card-link-manual');
    input.readOnly = true;
    input.ariaLabel = label;
    input.value = text;
    input.style.cssText = 'width:100%;min-width:0;flex:1 0 100%;grid-column:1/-1';
    area.append(input);
    input.focus();
    input.select();
    return false;
  }
}
