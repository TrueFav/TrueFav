import { detailLabel } from '../lib/card-detail-labels';
import { cardLink } from '../lib/markdown-links';
import type { Favorite } from '../lib/types';
import { el } from './elements';

// クリップボードを許可しない端末でも、本人が選んだリンクだけを手動でコピーできる。
export async function copyCardLink(post: Favorite, trigger?: HTMLElement): Promise<boolean> {
  const text = cardLink(post);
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
    input.ariaLabel = detailLabel.copy();
    input.value = text;
    input.style.cssText = 'width:100%;min-width:0;flex:1 0 100%;grid-column:1/-1';
    area.append(input);
    input.focus();
    input.select();
    return false;
  }
}
