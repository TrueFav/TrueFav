import { uiText } from '../lib/i18n';
import { normalizePageImage } from '../lib/page-image';
import { el } from './elements';

// 一覧の編集画面と、拡張の独立した確認画面（Shadow DOM）で同じ選択肢を使う。
const style = `
.tf-page-image:not([hidden]){display:flex;align-items:center;gap:12px;padding:10px;border:1px solid #e8daca;border-radius:10px;background:#fffcf9;margin:8px 0;min-width:0}
.tf-page-image img{object-fit:contain;background:#f2ebe5;width:32%;max-width:112px;height:72px;border-radius:6px}
.tf-page-image img[hidden]{display:none}
.tf-page-image label.tf-use-image{display:flex;align-items:center;gap:7px;margin:0;font:inherit;font-size:13px;font-weight:600;color:#654534;cursor:pointer}
.tf-page-image .tf-use-image input{width:16px;height:16px;margin:0;flex:none;accent-color:#a55432}
.tf-page-image .tf-image-note{margin:5px 0 0;color:#796858;font:inherit;font-size:12px;line-height:1.5;overflow-wrap:anywhere}
`;

export function pageImageChoice(pageUrl: string, candidate: string, saved = false, showPreview = true) {
  const url = normalizePageImage(pageUrl, candidate);
  if (!url) return;

  const element = el('div', 'tf-page-image');
  const preview = el('img');
  preview.alt = uiText('ページの画像候補', 'Page image preview');
  preview.referrerPolicy = 'no-referrer';
  preview.decoding = 'async';
  const controls = el('div');
  const label = el('label', 'tf-use-image');
  const use = el('input');
  use.type = 'checkbox';
  use.checked = saved;
  use.disabled = !saved;
  label.append(use, uiText('この画像をサムネイルにする', 'Use this image as the thumbnail'));
  const note = el('div', 'tf-image-note', uiText('画像を読み込んでいます…', 'Loading image…'));
  note.setAttribute('role', 'status');
  controls.append(label, note);
  element.append(el('style', '', style), preview, controls);

  preview.onload = () => {
    use.disabled = false;
    note.textContent = uiText('画像のURLだけを保存します。', 'Only the image URL is saved.');
  };
  preview.onerror = () => {
    preview.hidden = true;
    note.textContent = uiText(
      '画像を表示できません。URLだけでも保存できます。',
      'Image unavailable. You can still save the link.',
    );
  };
  // 通信を許可していない端末でも、他の端末から届いた画像の指定は解除できる。
  if (showPreview) preview.src = url;
  else {
    preview.hidden = true;
    note.textContent = uiText('画像のURLだけを保存します。', 'Only the image URL is saved.');
  }

  // 既存カードの選択を変更していなければ、他の端末から届いた変更を上書きしない。
  return { element, value: () => (saved && use.checked ? undefined : use.checked ? url : '') };
}
