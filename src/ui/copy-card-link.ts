import { detailLabel } from '../lib/card-detail-labels';
import { shareableCardLink } from '../lib/card-external';
import { cardLink } from '../lib/markdown-links';
import { isNoteUrl } from '../lib/note-url';
import type { Favorite } from '../lib/types';
import { toast } from './dialogs';
import { button, el, iconButton } from './elements';

export function copyUrlButton(post: Favorite, compact = false) {
  const url = shareableCardLink(post);
  if (!url) return;
  const label = isNoteUrl(post.url) ? detailLabel.copyNoteUrl() : detailLabel.copyOriginal();
  const control = compact
    ? iconButton(label, 'copy', copy)
    : button(label, 'button secondary small', copy, 'copy');
  control.classList.add('copy-url');
  async function copy() {
    if (url && (await copyText(url, label, control)) && control.isConnected) toast(detailLabel.urlCopied());
  }
  return control;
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
