import { uiText } from '../lib/i18n';
import { fetchPageImage, pageImageTarget } from '../lib/page-image';
import type { Bookmark } from '../lib/types';
import { isVideoPage } from '../lib/video-thumbnail';
import type { attachmentEditor } from './attachments';
import { button, el } from './elements';
import { pageImageChoice } from './page-image-choice';

function enabled(preference: string, defaultOn: boolean) {
  try {
    const value = localStorage.getItem(preference);
    return defaultOn ? value !== '0' : value === '1';
  } catch {
    return false;
  }
}

type PageImageOptions = {
  allowLookup: boolean;
  shared?: boolean;
  showPreview?: boolean;
  pasteKey?: string;
  pasteByDefault?: boolean;
};

export function pageImageEditor(
  input: HTMLInputElement,
  current: Bookmark | undefined,
  dialog: HTMLDialogElement,
  attachments: ReturnType<typeof attachmentEditor>,
  options: PageImageOptions,
) {
  const { showPreview = true, pasteKey = 'truefav.pageImageOnPaste', pasteByDefault = true } = options;
  const lookupAllowed = options.allowLookup && showPreview;
  const element = el('section', 'page-image-editor');
  const result = el('div');
  const find = button(
    uiText('ページの画像を探す', 'Find a page image'),
    'button secondary',
    () => void lookup(),
    'image',
  );
  const hint = el('span', 'field-hint');
  hint.setAttribute('role', 'status');
  const option = el('label', 'page-image-auto');
  const auto = el('input');
  auto.type = 'checkbox';
  auto.checked = enabled(pasteKey, pasteByDefault);
  option.append(auto, uiText('URLを貼り付けたらページの画像を探す', 'Look for an image when pasting a URL'));
  auto.onchange = () => {
    try {
      if (auto.checked === pasteByDefault) localStorage.removeItem(pasteKey);
      else localStorage.setItem(pasteKey, auto.checked ? '1' : '0');
      if (!auto.checked && request) {
        stop();
        hint.textContent = contact;
      }
    } catch {
      auto.checked = enabled(pasteKey, pasteByDefault);
      hint.textContent = uiText(
        'このブラウザでは設定を保存できません。',
        'This browser can’t save this preference.',
      );
    }
  };

  // 共有画面では詳細を開いて「探す」を選んだ時だけ通信する。
  const onPaste = lookupAllowed && !current && !options.shared;
  if (onPaste) element.append(option);
  element.append(result, find, hint);

  const contact = uiText('リンク先に直接アクセスします。', 'This contacts the linked site directly.');
  let url = '';
  let request: AbortController | undefined;
  let choice: ReturnType<typeof pageImageChoice>;
  function stop() {
    request?.abort();
    request = undefined;
    find.disabled = false;
  }

  function refresh() {
    stop();
    url = input.value.trim();
    const saved = !attachments.hasImages() && current?.url === url && current.pageImage;
    choice = saved ? pageImageChoice(url, saved, true, showPreview) : undefined;
    result.replaceChildren(...(choice ? [choice.element] : []));
    find.hidden = !!choice || !lookupAllowed || !url;
    hint.hidden = !!choice || !lookupAllowed;
    hint.textContent = contact;
    updateVisibility();
  }

  function updateVisibility() {
    // 動画は保存済みの画像を解除できる。貼り付け時や再編集時に動画ページを取得しない。
    const canFind = lookupAllowed && (!url || (!isVideoPage(url) && !!pageImageTarget(url)));
    element.hidden = attachments.hasImages() || (!choice && !canFind);
    if (element.hidden && request) {
      stop();
      hint.textContent = contact;
    }
  }

  async function lookup() {
    if (!lookupAllowed || !url || element.hidden || request || choice || url !== input.value.trim()) return;
    const controller = new AbortController();
    request = controller;
    find.disabled = true;
    hint.textContent = uiText('画像を探しています…', 'Looking for an image…');
    const candidate = await fetchPageImage(url, controller.signal);
    if (controller.signal.aborted || url !== input.value.trim()) return;
    stop();
    choice = candidate ? pageImageChoice(url, candidate) : undefined;
    if (choice) {
      result.replaceChildren(choice.element);
      find.hidden = hint.hidden = true;
    } else {
      hint.textContent = uiText(
        '画像を取得できませんでした。URLだけでも保存できます。',
        'No image found. You can still save the link.',
      );
    }
  }

  input.addEventListener('input', (event) => {
    refresh();
    // 途中まで入力したURL、外部からの共有、編集画面を開いた時には通信しない。
    if (
      onPaste &&
      (event as InputEvent).inputType === 'insertFromPaste' &&
      auto.checked &&
      enabled(pasteKey, pasteByDefault)
    )
      void lookup();
  });
  attachments.onImagesChange(updateVisibility);
  dialog.addEventListener('close', stop, { once: true });
  refresh();
  return {
    element,
    value: () => (!element.hidden && input.value.trim() === url ? choice?.value() : undefined),
  };
}
